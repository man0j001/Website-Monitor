import type { BrowserContext, Page } from 'playwright';

type AuthConfig = {
  type: 'basic'; username: string; password: string;
} | {
  type: 'form'; loginUrl: string; usernameSelector: string; passwordSelector: string;
  username: string; password: string; submitSelector: string; successIndicator: string;
} | {
  type: 'cookies'; cookies: Array<{ name: string; value: string; domain: string; path: string }>;
};

export async function applyAuth(
  context: BrowserContext,
  page: Page,
  authConfig: AuthConfig,
  targetUrl: string,
): Promise<string> {
  switch (authConfig.type) {
    case 'basic': {
      // Inject basic auth into the URL
      const url = new URL(targetUrl);
      url.username = authConfig.username;
      url.password = authConfig.password;
      return url.toString();
    }

    case 'form': {
      // Navigate to login page and fill form
      await page.goto(authConfig.loginUrl, { waitUntil: 'load', timeout: 30000 });
      await page.fill(authConfig.usernameSelector, authConfig.username);
      await page.fill(authConfig.passwordSelector, authConfig.password);
      await page.click(authConfig.submitSelector);

      // Wait for successful login
      try {
        await page.waitForSelector(authConfig.successIndicator, { timeout: 15000 });
      } catch {
        throw new Error(`Login failed: success indicator "${authConfig.successIndicator}" not found`);
      }

      return targetUrl;
    }

    case 'cookies': {
      // Inject cookies into the browser context
      const cookiesToAdd = authConfig.cookies.map((c) => ({
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
      }));
      await context.addCookies(cookiesToAdd);
      return targetUrl;
    }
  }
}
