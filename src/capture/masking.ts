import type { Page } from 'playwright';

/**
 * Selectors for elements that should be HIDDEN (visibility:hidden).
 * These are truly dynamic/unpredictable elements that would cause
 * false positive diffs: ads, chat widgets, video players.
 *
 * NOTE: Carousels/sliders are NOT hidden — they are FROZEN on their
 * current slide so their images remain visible in screenshots.
 */
const DEFAULT_MASK_SELECTORS = [
  // Video players (NOT Google Maps or booking tool iframes — those stay visible)
  'video',
  'iframe[src*="youtube"]', 'iframe[src*="vimeo"]', 'iframe[src*="dailymotion"]',
  // Ads
  '.ad', '.advertisement', '[id*="google_ads"]', '[id*="gpt-ad"]',
  '[class*="ad-banner"]', '[class*="ad-slot"]',
  // Live chat widgets
  '.live-chat', '#intercom-container', '.drift-widget',
  '#hubspot-messages-iframe-container', '.crisp-client',
  '#tidio-chat', '.tawk-widget',
  // Scrolling / animated tickers
  'marquee', '.ticker',
];

/**
 * CSS to freeze all animations, transitions, and carousel auto-play.
 * This stops carousels on their current slide without hiding them.
 */
const FREEZE_CSS = `
  *, *::before, *::after {
    animation-duration: 0s !important;
    animation-delay: 0s !important;
    animation-play-state: paused !important;
    transition-duration: 0s !important;
    transition-delay: 0s !important;
    scroll-behavior: auto !important;
  }
`;

/**
 * Freeze carousel/slider auto-rotation so the current slide stays visible.
 * Targets common carousel libraries: Swiper, Slick, Owl, Flickity, Elementor, Splide.
 */
async function freezeCarousels(page: Page): Promise<void> {
  await page.evaluate(() => {
    // ---- Swiper ----
    document.querySelectorAll('.swiper, .swiper-container').forEach((el: any) => {
      try {
        const swiper = el.swiper;
        if (swiper?.autoplay) {
          swiper.autoplay.stop();
        }
      } catch { /* ignore */ }
    });

    // ---- Slick ----
    document.querySelectorAll('.slick-slider, [data-slick]').forEach((el: any) => {
      try {
        // jQuery Slick
        if (typeof (window as any).jQuery !== 'undefined') {
          (window as any).jQuery(el).slick?.('slickPause');
        }
      } catch { /* ignore */ }
    });

    // ---- Owl Carousel ----
    document.querySelectorAll('.owl-carousel').forEach((el: any) => {
      try {
        if (typeof (window as any).jQuery !== 'undefined') {
          (window as any).jQuery(el).trigger?.('stop.owl.autoplay');
        }
      } catch { /* ignore */ }
    });

    // ---- Flickity ----
    document.querySelectorAll('.flickity-slider, .flickity-enabled').forEach((el: any) => {
      try {
        const flickity = (window as any).Flickity?.data?.(el);
        if (flickity) {
          flickity.pausePlayer();
        }
      } catch { /* ignore */ }
    });

    // ---- Elementor Slides/Carousel ----
    document.querySelectorAll('.elementor-slides, .elementor-image-carousel').forEach((el: any) => {
      try {
        const swiper = el.querySelector('.swiper, .swiper-container')?.swiper;
        if (swiper?.autoplay) {
          swiper.autoplay.stop();
        }
      } catch { /* ignore */ }
    });

    // ---- Splide ----
    document.querySelectorAll('.splide').forEach((el: any) => {
      try {
        if (el.splide?.Components?.Autoplay) {
          el.splide.Components.Autoplay.pause();
        }
      } catch { /* ignore */ }
    });

    // ---- Generic: stop any auto-scroll intervals ----
    // Clear common carousel timer patterns
    try {
      // Stop setInterval-based carousels by overriding
      const highestId = window.setTimeout(() => {}, 0);
      // Only clear intervals, not timeouts — limit to recent ones
      // This is aggressive but effective for auto-rotating sliders
      for (let i = highestId - 50; i <= highestId; i++) {
        window.clearInterval(i);
      }
    } catch { /* ignore */ }
  });
}

export async function applyMasking(page: Page, customSelectors: string[] = []): Promise<void> {
  const allSelectors = [...DEFAULT_MASK_SELECTORS, ...customSelectors];

  // Hide truly dynamic elements (ads, chat, video) with visibility:hidden
  await page.evaluate((selectors) => {
    for (const selector of selectors) {
      document.querySelectorAll(selector).forEach((el) => {
        (el as HTMLElement).style.visibility = 'hidden';
      });
    }
  }, allSelectors);

  // Freeze all CSS animations and transitions
  await page.addStyleTag({ content: FREEZE_CSS });

  // Freeze carousel/slider auto-rotation (keeps current slide visible)
  await freezeCarousels(page);

  // Pause all video/audio elements
  await page.evaluate(() => {
    document.querySelectorAll('video, audio').forEach((el) => {
      const media = el as HTMLMediaElement;
      media.pause();
      media.currentTime = 0;
    });

    // Freeze GIFs by converting to static canvas
    document.querySelectorAll('img[src$=".gif"], img[src*=".gif?"]').forEach((el) => {
      const img = el as HTMLImageElement;
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          canvas.getContext('2d')?.drawImage(img, 0, 0);
          img.src = canvas.toDataURL('image/png');
        } catch {
          // cross-origin images will fail, just hide them
          img.style.visibility = 'hidden';
        }
      }
    });
  });
}
