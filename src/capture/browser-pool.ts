import { chromium, firefox, type Browser, type BrowserType, type LaunchOptions } from 'playwright';
import { config } from '../config.js';

let browsers: Browser[] = [];
let browserType: BrowserType;
let launchOptions: LaunchOptions;
let currentIndex = 0;
let poolReady = false;

function getLaunchOptions(): LaunchOptions {
  return { headless: config.playwright.headless };
}

export async function initBrowserPool(): Promise<void> {
  browserType = config.playwright.browserType === 'firefox' ? firefox : chromium;
  launchOptions = getLaunchOptions();

  try {
    for (let i = 0; i < config.playwright.maxConcurrentBrowsers; i++) {
      const browser = await browserType.launch(launchOptions);
      browsers.push(browser);
    }
    poolReady = true;
    console.log(`[BrowserPool] Initialized ${browsers.length} browser(s)`);
  } catch (err: any) {
    // If headless shell fails, try with executablePath pointing to regular chromium
    if (config.playwright.browserType !== 'firefox') {
      try {
        let execPath: string | undefined;
        try { execPath = chromium.executablePath(); } catch { /* no exec path */ }
        if (execPath) {
          console.log(`[BrowserPool] Retrying with executablePath: ${execPath}`);
          launchOptions = { headless: config.playwright.headless, executablePath: execPath };
          for (let i = 0; i < config.playwright.maxConcurrentBrowsers; i++) {
            const browser = await browserType.launch(launchOptions);
            browsers.push(browser);
          }
          poolReady = true;
          console.log(`[BrowserPool] Initialized ${browsers.length} browser(s) with explicit path`);
          return;
        }
      } catch {
        // fall through to warning
      }
    }
    console.warn(`[BrowserPool] Failed to initialize: ${err.message}`);
    console.warn('[BrowserPool] Screenshot capture will not work. Run: npx playwright install');
    poolReady = false;
  }
}

export async function acquireBrowser(): Promise<Browser> {
  if (!poolReady || browsers.length === 0) {
    // Try lazy init if pool wasn't ready at startup
    try {
      const browser = await browserType.launch(launchOptions);
      browsers.push(browser);
      poolReady = true;
      return browser;
    } catch (err: any) {
      throw new Error(`Browser pool not available. Run: npx playwright install. (${err.message})`);
    }
  }

  // Round-robin browser selection
  const browser = browsers[currentIndex % browsers.length];
  currentIndex++;

  // Health check: if browser is disconnected, replace it
  if (!browser.isConnected()) {
    const idx = browsers.indexOf(browser);
    console.warn(`[BrowserPool] Browser ${idx} disconnected, replacing...`);
    const newBrowser = await browserType.launch(launchOptions);
    browsers[idx] = newBrowser;
    return newBrowser;
  }

  return browser;
}

export async function closeBrowserPool(): Promise<void> {
  for (const browser of browsers) {
    try {
      await browser.close();
    } catch {
      // ignore errors on shutdown
    }
  }
  browsers = [];
}
