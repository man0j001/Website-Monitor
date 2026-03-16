import type { Page } from 'playwright';

/**
 * Comprehensive scroll-and-wait strategy for triggering ALL lazy-loaded content:
 * - Intersection Observer based lazy images/components
 * - Scroll-event triggered third-party scripts (booking tools, chat widgets)
 * - Google Maps iframes that only initialize when scrolled into viewport
 * - Calendar/scheduling widgets injected by external JS on scroll
 *
 * Strategy: Scroll slowly through the entire page in viewport-sized steps,
 * pausing at each position to let scroll-triggered scripts execute and
 * inject their content (iframes, widgets, etc.)
 */
export async function triggerLazyLoading(page: Page): Promise<void> {
  const viewport = page.viewportSize();
  const viewportHeight = viewport?.height || 1080;

  // Use ~70% of viewport as scroll step to ensure overlap
  // This guarantees every element enters the viewport during scroll
  const scrollStep = Math.floor(viewportHeight * 0.7);
  const waitPerScroll = 2000; // 2s per scroll position — enough for IntersectionObserver callbacks

  let totalHeight = await page.evaluate(() => document.body.scrollHeight);
  let currentPosition = 0;
  let iframesBefore = await page.evaluate(() => document.querySelectorAll('iframe').length);

  console.log(`[LazyLoad] Starting scroll-through: page height=${totalHeight}px, step=${scrollStep}px`);

  while (currentPosition < totalHeight) {
    currentPosition += scrollStep;
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'smooth' }), currentPosition);

    // Wait for scroll to complete and scripts to fire
    await page.waitForTimeout(waitPerScroll);

    // Check if new iframes appeared (booking tools, maps, etc.)
    const iframesNow = await page.evaluate(() => document.querySelectorAll('iframe').length);
    if (iframesNow > iframesBefore) {
      console.log(`[LazyLoad] New iframes at scroll ${currentPosition}px: ${iframesBefore} -> ${iframesNow}`);
      // Give extra time for newly injected iframes to start loading
      await page.waitForTimeout(3000);

      // Wait for these iframes to load their content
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
                // cross-origin iframe — can't check readyState
              }
              const timer = setTimeout(resolve, timeout);
              iframe.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
            })
          )
        );
      }, 15000);

      iframesBefore = iframesNow;
    }

    // Wait for network activity triggered by scroll to settle
    try {
      await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
      // non-fatal
    }

    // Re-check total height (content may have been dynamically added)
    const newHeight = await page.evaluate(() => document.body.scrollHeight);
    if (newHeight > totalHeight) {
      // Page grew — update total but cap at 5x original to prevent infinite scroll
      if (newHeight > totalHeight * 5) {
        console.log(`[LazyLoad] Infinite scroll detected, stopping at ${currentPosition}px`);
        break;
      }
      totalHeight = newHeight;
    }
  }

  const finalIframes = await page.evaluate(() => document.querySelectorAll('iframe').length);
  console.log(`[LazyLoad] Scroll complete. Final: ${finalIframes} iframes, page height: ${totalHeight}px`);

  // DON'T scroll back to top yet — let waitForFullPageLoad handle final stabilization
}
