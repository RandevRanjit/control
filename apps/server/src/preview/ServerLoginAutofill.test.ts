import {
  chromium,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type Page,
} from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { watchServerLogins } from "./ServerLoginAutofill.ts";

const SITE = "https://login.example.test";
const SAVED = { username: "owner@example.com", password: "s3cret-pass" };
const LOGIN_PAGE = `<!doctype html><title>Sign in</title>
<form method="post" action="${SITE}/session">
  <input name="user" type="email" autocomplete="username">
  <input name="pass" type="password" autocomplete="current-password">
  <button type="submit">Sign in</button>
</form>`;

describe("headless tabs sign in with saved logins", () => {
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;
  let cdp: CDPSession;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  });
  afterAll(async () => {
    await browser?.close();
  });
  beforeEach(async () => {
    context = await browser.newContext();
    page = await context.newPage();
    cdp = await context.newCDPSession(page);
  });
  afterEach(async () => {
    await context.close();
  });

  /** Serves the login page at SITE and records each sign-in posted to it. */
  const serveSite = async (afterPost: string) => {
    const posts: Array<string> = [];
    let posted: () => void = () => undefined;
    const nextPost = () => new Promise<void>((resolve) => (posted = resolve));
    await page.route(`${SITE}/**`, async (route) => {
      const request = route.request();
      if (request.method() === "POST") {
        posts.push(request.postData() ?? "");
        await route.fulfill({ contentType: "text/html", body: afterPost });
        posted();
        return;
      }
      await route.fulfill({ contentType: "text/html", body: LOGIN_PAGE });
    });
    return { posts, nextPost };
  };

  it("fills and submits the saved login on its own https page", async () => {
    const site = await serveSite("<title>Home</title>Signed in");
    const asked: Array<string> = [];
    const autofill = watchServerLogins({
      page,
      cdp,
      savedLogin: async (origin) => {
        asked.push(origin);
        return origin === SITE ? SAVED : null;
      },
    });
    const post = site.nextPost();
    await page.goto(`${SITE}/`);
    await autofill.settled();
    await post;

    expect(asked).toEqual([SITE]);
    expect(site.posts).toEqual([
      `user=${encodeURIComponent(SAVED.username)}&pass=${encodeURIComponent(SAVED.password)}`,
    ]);
  });

  it("leaves a page alone without a saved login, or over plain http", async () => {
    await page.route("http://plain.example.test/**", (route) =>
      route.fulfill({ contentType: "text/html", body: LOGIN_PAGE }),
    );
    await serveSite("<title>Home</title>");
    const asked: Array<string> = [];
    const autofill = watchServerLogins({
      page,
      cdp,
      savedLogin: async (origin) => {
        asked.push(origin);
        return null;
      },
    });

    await page.goto("http://plain.example.test/");
    await autofill.settled();
    expect(asked).toEqual([]);

    await page.goto(`${SITE}/`);
    await autofill.settled();
    expect(asked).toEqual([SITE]);
    expect(await page.locator('input[name="user"]').inputValue()).toBe("");
    expect(await page.locator('input[name="pass"]').inputValue()).toBe("");
  });

  it("stops when the site asks for the same login again", async () => {
    // A wrong password brings the same form straight back.
    const site = await serveSite(LOGIN_PAGE);
    let asked = 0;
    const autofill = watchServerLogins({
      page,
      cdp,
      savedLogin: async () => {
        asked += 1;
        return SAVED;
      },
    });
    const post = site.nextPost();
    await page.goto(`${SITE}/`);
    await autofill.settled();
    await post;
    // The form the site sent back has loaded, and its sign-in has run.
    await page.waitForURL(`${SITE}/session`);
    await autofill.settled();

    expect(asked).toBe(1);
    expect(site.posts).toHaveLength(1);
  });
});
