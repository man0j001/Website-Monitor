import type { Page } from 'playwright';

const CONSENT_BUTTON_SELECTORS = [
  // Common consent framework buttons
  '#onetrust-accept-btn-handler',
  '.cc-accept', '.cc-btn.cc-dismiss',
  '[data-cookiefirst-action="accept"]',
  '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll',
  '#CybotCookiebotDialogBodyButtonAccept',
  '.js-accept-cookies', '.accept-cookies',
  '[data-action="accept"]',
  'button[aria-label="Accept all cookies"]',
  'button[aria-label="Accept cookies"]',
  'button[aria-label="Accept All"]',
  // Generic patterns
  'button:has-text("Accept All")',
  'button:has-text("Accept all")',
  'button:has-text("Accept Cookies")',
  'button:has-text("Accept cookies")',
  'button:has-text("I Accept")',
  'button:has-text("Got it")',
  'button:has-text("OK")',
  'button:has-text("Agree")',
];

const CONSENT_BANNER_SELECTORS = [
  '#onetrust-banner-sdk',
  '#CybotCookiebotDialog',
  '.cc-window', '.cc-banner',
  '[class*="cookie-consent"]',
  '[class*="cookie-banner"]',
  '[id*="cookie-consent"]',
  '[id*="cookie-banner"]',
  '[class*="gdpr"]',
  '[id*="gdpr"]',
];

export async function dismissCookieConsent(page: Page): Promise<void> {
  // Try to click accept buttons
  for (const selector of CONSENT_BUTTON_SELECTORS) {
    try {
      const button = page.locator(selector).first();
      if (await button.isVisible({ timeout: 500 })) {
        await button.click({ timeout: 2000 });
        // Wait briefly for banner to dismiss
        await page.waitForTimeout(500);
        return;
      }
    } catch {
      // Selector not found or not clickable, try next
    }
  }

  // Fallback: hide consent banners via CSS
  await page.evaluate((bannerSelectors) => {
    for (const selector of bannerSelectors) {
      document.querySelectorAll(selector).forEach((el) => {
        (el as HTMLElement).style.display = 'none';
      });
    }
  }, CONSENT_BANNER_SELECTORS);
}
