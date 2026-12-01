import { describe, expect, it } from "vitest";

import { assertSafeHref } from "./safe-href";

describe("assertSafeHref", () => {
  it.each([
    "https://example.com/rendeles/42?utm=email",
    "mailto:hello@example.com",
    "tel:+3612345678",
  ])("engedi: %s", (href) => {
    expect(assertSafeHref(href)).toBe(href);
  });

  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    " javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "http://example.com",
    "/relativ/utvonal",
    "//example.com",
  ])("elutasítja: %s", (href) => {
    expect(() => assertSafeHref(href)).toThrow();
  });
});
