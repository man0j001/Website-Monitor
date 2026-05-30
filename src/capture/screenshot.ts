import type { Browser, Page } from 'playwright';
import { PNG } from 'pngjs';
import { acquireBrowser } from './browser-pool.js';
import { applyMasking } from './masking.js';
import { dismissCookieConsent } from './cookie-consent.js';
import { triggerLazyLoading } from './lazy-content.js';
import { applyAuth } from './auth.js';

export interface CaptureOptions {
  url: string;
  viewport: { width: number; height: number; label: string };
  waitBeforeCapture: number;
  scrollForLazy: boolean;
  dismissCookies: boolean;
  maskSelectors: string[];
  authConfig?: {
    type: 'basic'; username: string; password: string;
  } | {
    type: 'form'; loginUrl: string; usernameSelector: string; passwordSelector: string;
    username: string; password: string; submitSelector: string; successIndicator: string;
  } | {
    type: 'cookies'; cookies: Array<{ name: string; value: string; domain: string; path: string }>;
  } | null;
}

export interface PageResources {
  title: string;
  meta: Array<{ name: string; content: string }>;
  stylesheets: string[];
  scripts: string[];
  images: Array<{ src: string; alt: string }>;
  videos: string[];
  links: Array<{ rel: string; href: string }>;
  // SEO-focused fields
  h1Tags: string[];
  schemaJsonLd: string[];
  internalLinks: Array<{ href: string; text: string }>;
  h2Content: Array<{ h2: string; paragraphs: string[] }>;
  headerHtml: string;
  footerHtml: string;
}

export interface SeoResources {
  sitemapStatus: { exists: boolean; statusCode: number; urls: string[] };
  robotsTxt: { exists: boolean; statusCode: number; content: string };
}

export interface CaptureResult {
  screenshot: Buffer;
  html: string;
  textContent: string;
  resources: PageResources;
  brokenImages: Array<{ src: string; alt: string }>;
  pageHeight: number;
  loadTime: number;
}

export class CaptureError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'CaptureError';
  }
}

/**
 * Waits for the full page to stabilize including:
 * - Third-party scripts that dynamically inject iframes (booking tools, Google Maps)
 * - Iframes to finish loading their content
 * - JS widgets to fully render after iframe load
 *
 * The waitMs is the TOTAL wait time (e.g., 60000 = 1 minute).
 * During this time, we poll for new iframes and DOM stability.
 */
async function waitForFullPageLoad(page: Page, waitMs: number): Promise<void> {
  if (waitMs <= 0) return;

  const startTime = Date.now();
  const pollInterval = 2000; // check every 2s
  let previousIframeCount = 0;
  let previousBodyHeight = 0;
  let stableChecks = 0;
  const requiredStableChecks = 3; // need 3 consecutive stable checks (6s of no change)

  console.log(`[Capture] Waiting up to ${waitMs / 1000}s for page to fully load...`);

  while (Date.now() - startTime < waitMs) {
    // Check current iframe count and body height
    const { iframeCount, bodyHeight } = await page.evaluate(() => ({
      iframeCount: document.querySelectorAll('iframe').length,
      bodyHeight: document.body.scrollHeight,
    }));

    // Wait for any existing iframes to finish loading
    if (iframeCount > 0) {
      await page.evaluate((timeout) => {
        return Promise.all(
          Array.from(document.querySelectorAll('iframe')).map((iframe) =>
            new Promise<void>((resolve) => {
              try {
                if (iframe.contentDocument?.readyState === 'complete') {
                  resolve();
                  return;
                }
              } catch {
                // cross-origin iframe
              }
              const timer = setTimeout(resolve, timeout);
              iframe.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
            })
          )
        );
      }, 10000);
    }

    // Check if page has stabilized (no new iframes, no height changes)
    if (iframeCount === previousIframeCount && Math.abs(bodyHeight - previousBodyHeight) < 50) {
      stableChecks++;
      if (stableChecks >= requiredStableChecks) {
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        console.log(`[Capture] Page stabilized after ${elapsed}s (${iframeCount} iframes, height: ${bodyHeight}px)`);
        break;
      }
    } else {
      // Something changed, reset stability counter
      stableChecks = 0;
      if (iframeCount !== previousIframeCount) {
        console.log(`[Capture] New iframes detected: ${previousIframeCount} -> ${iframeCount}`);
      }
    }

    previousIframeCount = iframeCount;
    previousBodyHeight = bodyHeight;

    await page.waitForTimeout(pollInterval);
  }

  // Final networkidle check — catch any last XHR/fetch from widgets
  try {
    await page.waitForLoadState('networkidle', { timeout: 10000 });
  } catch {
    // non-fatal
  }

  const totalWait = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`[Capture] Total wait time: ${totalWait}s`);
}

/**
 * Captures a full-page screenshot by scrolling through the page and stitching
 * viewport-sized captures together. This ensures cross-origin iframes (Calendly,
 * Google Maps, booking tools) are properly rendered in each capture since they
 * are in the visible viewport when captured.
 *
 * Playwright's built-in fullPage:true doesn't reliably render cross-origin
 * iframe content that's below the visible viewport.
 */
async function captureStitchedScreenshot(
  page: Page, vpWidth: number, vpHeight: number, totalHeight: number
): Promise<Buffer> {
  const captures: { y: number; buf: Buffer }[] = [];
  const scrollStep = vpHeight; // capture exactly one viewport per step

  console.log(`[Capture] Stitching screenshot: ${vpWidth}x${totalHeight} (${Math.ceil(totalHeight / scrollStep)} segments)`);

  for (let y = 0; y < totalHeight; y += scrollStep) {
    await page.evaluate((scrollY) => window.scrollTo(0, scrollY), y);
    await page.waitForTimeout(300); // let repaint happen

    const buf = await page.screenshot({ type: 'png' });
    captures.push({ y, buf: Buffer.from(buf) });

    // After the first capture, neutralize fixed/sticky elements so they don't
    // repeat in every stitched segment (e.g. sticky navigation headers).
    // We change fixed -> absolute (stays at top of document, not viewport)
    // and sticky -> relative (stays in normal flow, doesn't stick on scroll).
    // Uses !important to override any site CSS rules.
    if (y === 0) {
      await page.evaluate(() => {
        const modified: Array<{ el: HTMLElement; orig: string }> = [];
        document.querySelectorAll('*').forEach((el) => {
          const pos = window.getComputedStyle(el).position;
          if (pos === 'fixed' || pos === 'sticky') {
            const htmlEl = el as HTMLElement;
            modified.push({ el: htmlEl, orig: htmlEl.style.position });
            if (pos === 'fixed') {
              htmlEl.style.setProperty('position', 'absolute', 'important');
            } else {
              htmlEl.style.setProperty('position', 'relative', 'important');
            }
          }
        });
        (window as any).__captureModifiedElements = modified;
        console.log(`[Capture] Neutralized ${modified.length} fixed/sticky elements`);
      });
    }
  }

  // Stitch all captures into one tall PNG
  const result = new PNG({ width: vpWidth, height: totalHeight });

  // Fill with white background
  for (let i = 0; i < result.data.length; i += 4) {
    result.data[i] = 255;     // R
    result.data[i + 1] = 255; // G
    result.data[i + 2] = 255; // B
    result.data[i + 3] = 255; // A
  }

  for (const cap of captures) {
    const segment = PNG.sync.read(cap.buf);
    const copyHeight = Math.min(segment.height, totalHeight - cap.y);

    for (let row = 0; row < copyHeight; row++) {
      const srcOffset = row * segment.width * 4;
      const dstOffset = (cap.y + row) * vpWidth * 4;
      const rowBytes = Math.min(segment.width, vpWidth) * 4;
      segment.data.copy(result.data, dstOffset, srcOffset, srcOffset + rowBytes);
    }
  }

  // Restore fixed/sticky elements to their original position values
  await page.evaluate(() => {
    const modified = (window as any).__captureModifiedElements as Array<{ el: HTMLElement; orig: string }> | undefined;
    if (modified) {
      modified.forEach(({ el, orig }) => {
        if (orig) {
          el.style.position = orig;
        } else {
          el.style.removeProperty('position');
        }
      });
      delete (window as any).__captureModifiedElements;
    }
  });

  // Scroll back to top
  await page.evaluate(() => window.scrollTo(0, 0));

  const pngBuffer = PNG.sync.write(result);
  console.log(`[Capture] Stitched screenshot: ${vpWidth}x${totalHeight}, ${(pngBuffer.length / 1024 / 1024).toFixed(1)}MB`);
  return pngBuffer;
}

/**
 * Final quick scroll pass after stabilization to ensure all widgets
 * that appeared during the wait phase also get their scroll trigger.
 * Faster than the initial scroll since we just need to visit each position briefly.
 */
async function finalScrollPass(page: Page): Promise<void> {
  const viewport = page.viewportSize();
  const viewportHeight = viewport?.height || 1080;
  const scrollStep = Math.floor(viewportHeight * 0.8);
  const totalHeight = await page.evaluate(() => document.body.scrollHeight);

  console.log(`[Capture] Final scroll pass to render all widgets...`);

  // Quick scroll down
  let pos = 0;
  while (pos < totalHeight) {
    pos += scrollStep;
    await page.evaluate((y) => window.scrollTo(0, y), pos);
    await page.waitForTimeout(800);
  }

  // Wait for any final network activity
  try {
    await page.waitForLoadState('networkidle', { timeout: 10000 });
  } catch {
    // non-fatal
  }

  // Wait a bit for final rendering
  await page.waitForTimeout(3000);

  // Scroll back to top for screenshot
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1000);

  const finalIframes = await page.evaluate(() => document.querySelectorAll('iframe').length);
  const finalHeight = await page.evaluate(() => document.body.scrollHeight);
  console.log(`[Capture] Final state: ${finalIframes} iframes, height: ${finalHeight}px`);
}

export async function captureScreenshot(options: CaptureOptions): Promise<CaptureResult> {
  const startTime = Date.now();
  let browser: Browser;

  try {
    // Step 1: Acquire browser and create context
    browser = await acquireBrowser();
  } catch (err) {
    throw new CaptureError('BROWSER_ERROR', `Failed to acquire browser: ${err}`);
  }

  const context = await browser.newContext({
    viewport: { width: options.viewport.width, height: options.viewport.height },
    colorScheme: 'light', // Force light mode for consistency
  });

  const page = await context.newPage();

  try {
    // Step 2: Apply authentication if configured
    let targetUrl = options.url;
    if (options.authConfig) {
      targetUrl = await applyAuth(context, page, options.authConfig, options.url);
    }

    // Step 3 & 4: Navigate to URL
    try {
      await page.goto(targetUrl, { waitUntil: 'load', timeout: 60000 });
    } catch (err: any) {
      if (err.message?.includes('Timeout') || err.message?.includes('net::')) {
        throw new CaptureError('NETWORK_TIMEOUT', `Failed to load ${options.url}: ${err.message}`);
      }
      throw new CaptureError('NAVIGATION_ERROR', `Navigation failed: ${err.message}`);
    }

    // Step 5: Wait for network to settle (non-fatal timeout)
    try {
      await page.waitForLoadState('networkidle', { timeout: 15000 });
    } catch {
      // Some SPAs never reach networkidle, continue anyway
    }

    // Step 3 (post-nav): Dismiss cookie consent
    if (options.dismissCookies) {
      try {
        await dismissCookieConsent(page);
      } catch {
        // Non-fatal: cookie consent dismissal is best-effort
      }
    }

    // Step 6: Trigger lazy loading by scrolling through the entire page
    // This activates IntersectionObserver-based widgets, scroll-triggered scripts,
    // booking tools, Google Maps, and other on-scroll injected content
    if (options.scrollForLazy) {
      await triggerLazyLoading(page);
    }

    // Step 7: Wait for all dynamically injected content to fully render
    // This polls for DOM stability (iframes, height) after scroll triggers
    await waitForFullPageLoad(page, options.waitBeforeCapture);

    // Step 7b: Do a final quick scroll-through to catch anything that
    // appeared during the wait phase but needs a scroll to render
    if (options.scrollForLazy) {
      await finalScrollPass(page);
    }

    // Step 8: Apply masking (hide dynamic content, freeze animations)
    await applyMasking(page, options.maskSelectors);

    // Step 8b: Capture HTML source and resource manifest
    const html = await page.content();
    const textContent = await page.evaluate(() => document.body.innerText);
    const resources: PageResources = await page.evaluate(() => {
      var origin = window.location.origin;

      // Extract H2 -> paragraph content structure
      var h2Content: Array<{ h2: string; paragraphs: string[] }> = [];
      var container = document.querySelector('main') || document.querySelector('article') || document.body;
      var h2Elements = container.querySelectorAll('h2');
      h2Elements.forEach(function(h2) {
        var paragraphs: string[] = [];
        var sibling = h2.nextElementSibling;
        while (sibling && !(/^H[1-6]$/.test(sibling.tagName))) {
          if (sibling.tagName === 'P' && sibling.textContent) {
            paragraphs.push(sibling.textContent.trim());
          }
          sibling = sibling.nextElementSibling;
        }
        h2Content.push({ h2: (h2.textContent || '').trim(), paragraphs: paragraphs });
      });

      // Extract internal links (same-origin or relative)
      var internalLinks: Array<{ href: string; text: string }> = [];
      var seen = new Set<string>();
      document.querySelectorAll('a[href]').forEach(function(a) {
        var href = a.getAttribute('href') || '';
        if (href.startsWith('/') || href.startsWith(origin)) {
          var normalized = href.startsWith('/') ? href : href.replace(origin, '');
          if (!seen.has(normalized)) {
            seen.add(normalized);
            internalLinks.push({ href: normalized, text: (a.textContent || '').trim().substring(0, 200) });
          }
        }
      });

      return {
        title: document.title,
        meta: Array.from(document.querySelectorAll('meta[name], meta[property]'))
          .map(function(m) { return { name: m.getAttribute('name') || m.getAttribute('property') || '', content: m.getAttribute('content') || '' }; }),
        stylesheets: Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
          .map(function(l) { return l.getAttribute('href') || ''; }).filter(Boolean),
        scripts: Array.from(document.querySelectorAll('script[src]'))
          .map(function(s) { return s.getAttribute('src') || ''; }).filter(Boolean),
        images: Array.from(document.querySelectorAll('img[src]'))
          .map(function(img) { return { src: img.getAttribute('src') || '', alt: img.getAttribute('alt') || '' }; }),
        videos: [
          ...Array.from(document.querySelectorAll('video[src]')).map(function(v) { return v.getAttribute('src') || ''; }),
          ...Array.from(document.querySelectorAll('video source[src]')).map(function(s) { return s.getAttribute('src') || ''; }),
        ].filter(Boolean),
        links: Array.from(document.querySelectorAll('link[rel]:not([rel="stylesheet"])'))
          .map(function(l) { return { rel: l.getAttribute('rel') || '', href: l.getAttribute('href') || '' }; }),
        h1Tags: Array.from(document.querySelectorAll('h1'))
          .map(function(el) { return (el.textContent || '').trim(); }).filter(Boolean),
        schemaJsonLd: Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
          .map(function(el) { return (el.textContent || '').trim(); }).filter(Boolean),
        internalLinks: internalLinks,
        h2Content: h2Content,
        headerHtml: (document.querySelector('header') || { innerHTML: '' }).innerHTML || '',
        footerHtml: (document.querySelector('footer') || { innerHTML: '' }).innerHTML || '',
      };
    });

    // Detect broken images before screenshot
    const brokenImages = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('img'))
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => ({ src: img.src, alt: img.alt || '' }));
    });

    const pageHeight = await page.evaluate(() => document.body.scrollHeight);

    // Step 9: Take full-page screenshot using viewport stitching
    // Playwright's fullPage:true doesn't reliably capture cross-origin iframes
    // (booking tools, Google Maps, Calendly) that are below the visible viewport.
    // Instead, we scroll to each section and capture viewport-sized screenshots,
    // then stitch them together into one full-page PNG.
    const screenshot = await captureStitchedScreenshot(page, options.viewport.width, options.viewport.height, pageHeight);

    const loadTime = Date.now() - startTime;

    return {
      screenshot,
      html,
      textContent,
      resources,
      brokenImages,
      pageHeight,
      loadTime,
    };
  } finally {
    // Step 10: Clean up
    await context.close();
  }
}
