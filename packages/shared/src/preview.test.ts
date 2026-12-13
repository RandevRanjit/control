import { describe, expect, it } from "vite-plus/test";

import {
  PreviewUrlNormalizationError,
  isLoopbackHost,
  loginOrigin,
  newPreviewTabId,
  normalizePreviewUrl,
  resolveAddressBarInput,
} from "./preview.ts";

describe("newPreviewTabId", () => {
  it("returns a unique tab id every call", () => {
    const a = newPreviewTabId();
    const b = newPreviewTabId();
    expect(a).not.toBe(b);
    expect(a.startsWith("tab_")).toBe(true);
  });
});

describe("isLoopbackHost", () => {
  it.each(["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"])("%s is loopback", (host) => {
    expect(isLoopbackHost(host)).toBe(true);
  });

  it.each(["example.com", "192.168.1.10", "10.0.0.1", ""])("%s is not loopback", (host) => {
    expect(isLoopbackHost(host)).toBe(false);
  });
});

describe("normalizePreviewUrl", () => {
  it("treats bare loopback hosts as http", () => {
    expect(normalizePreviewUrl("localhost:5173")).toBe("http://localhost:5173/");
    expect(normalizePreviewUrl("127.0.0.1:3000")).toBe("http://127.0.0.1:3000/");
  });

  it("treats bare public hosts as https", () => {
    expect(normalizePreviewUrl("example.com")).toBe("https://example.com/");
  });

  it("respects explicit schemes", () => {
    expect(normalizePreviewUrl("https://localhost:5173")).toBe("https://localhost:5173/");
    expect(normalizePreviewUrl("http://example.com/path?q=1")).toBe("http://example.com/path?q=1");
  });

  it("rejects empty input", () => {
    try {
      normalizePreviewUrl("   ");
      expect.unreachable("expected URL normalization to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(PreviewUrlNormalizationError);
      expect(error).toMatchObject({ inputLength: 3, reason: "empty" });
      expect(error).not.toHaveProperty("rawUrl");
      expect("cause" in (error as object)).toBe(false);
    }
  });

  it("rejects unsupported protocols", () => {
    try {
      normalizePreviewUrl("ftp://example.com");
      expect.unreachable("expected URL normalization to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(PreviewUrlNormalizationError);
      expect(error).toMatchObject({
        inputLength: "ftp://example.com".length,
        reason: "unsupported-protocol",
        protocol: "ftp:",
      });
    }
  });

  it("rejects unparseable input without retaining credentials or tokens", () => {
    const rawUrl = "https://user:password@example.com:bad/path?access_token=secret#fragment";
    try {
      normalizePreviewUrl(rawUrl);
      expect.unreachable("expected URL normalization to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(PreviewUrlNormalizationError);
      expect(error).toMatchObject({
        inputLength: rawUrl.length,
        reason: "parse",
        protocol: "https:",
      });
      expect(error).not.toHaveProperty("rawUrl");
      expect((error as PreviewUrlNormalizationError).cause).toBeInstanceOf(Error);
      expect((error as PreviewUrlNormalizationError).message).not.toContain(
        ((error as PreviewUrlNormalizationError).cause as Error).message,
      );
      expect((error as PreviewUrlNormalizationError).message).not.toMatch(
        /user|password|access_token|secret|fragment/,
      );
    }
  });
});

describe("resolveAddressBarInput", () => {
  it.each([
    ["github", "https://www.google.com/search?q=github"],
    ["youtube", "https://www.google.com/search?q=youtube"],
    ["how to center a div", "https://www.google.com/search?q=how+to+center+a+div"],
    ["c++ & rust?", "https://www.google.com/search?q=c%2B%2B+%26+rust%3F"],
  ])("searches the web for %j", (input, expected) => {
    expect(resolveAddressBarInput(input)).toBe(expected);
  });

  it.each([
    ["github.com", "https://github.com/"],
    ["en.wikipedia.org/wiki/Delft", "https://en.wikipedia.org/wiki/Delft"],
    ["localhost:5173", "http://localhost:5173/"],
    ["127.0.0.1:8765/pace.html?v=8", "http://127.0.0.1:8765/pace.html?v=8"],
    ["10.0.0.2", "https://10.0.0.2/"],
    ["devbox:3000/app", "https://devbox:3000/app"],
    ["https://example.com/a?b=c", "https://example.com/a?b=c"],
  ])("opens %j as an address", (input, expected) => {
    expect(resolveAddressBarInput(input)).toBe(expected);
  });

  it("still refuses addresses it can't open", () => {
    expect(() => resolveAddressBarInput("   ")).toThrow(PreviewUrlNormalizationError);
    expect(() => resolveAddressBarInput("ftp://example.com/file")).toThrow(
      PreviewUrlNormalizationError,
    );
  });
});

describe("loginOrigin", () => {
  it("is the https origin of whatever address was given", () => {
    expect(loginOrigin("login.example.com")).toBe("https://login.example.com");
    expect(loginOrigin("https://login.example.com/sso?next=/home#top")).toBe(
      "https://login.example.com",
    );
    expect(loginOrigin("https://login.example.com:8443/")).toBe("https://login.example.com:8443");
  });

  it.each(["", "http://login.example.com", "localhost:3000", "file:///etc/hosts", "not a site"])(
    "has none for %j",
    (address) => {
      expect(loginOrigin(address)).toBeNull();
    },
  );
});
