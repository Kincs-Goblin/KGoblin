import { getBrandById } from "@kg/brand-config";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getBrandStripePublishableKey, parseServerEnv } from "./env";
import { parseClientEnv } from "./env.client";

describe("parseServerEnv", () => {
  it("alapértelmezett KG_STORE_FIXTURES=0 értéket ad", () => {
    const env = parseServerEnv({ NODE_ENV: "test" });
    expect(env.KG_STORE_FIXTURES).toBe("0");
  });

  it("hibás KG_STORE_FIXTURES esetén érthető hibával áll meg", () => {
    expect(() => parseServerEnv({ NODE_ENV: "test", KG_STORE_FIXTURES: "invalid" })).toThrow(
      /KG_STORE_FIXTURES/,
    );
  });

  it("production környezetben fixture-katalógussal nem indul el", () => {
    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        KG_STORE_FIXTURES: "1",
        NEXT_PUBLIC_APP_ENV: "production",
      }),
    ).toThrow(/KG_STORE_FIXTURES: production/);
  });

  it("demo és local környezetben a fixture-mód megengedett", () => {
    for (const appEnv of ["local", "demo"]) {
      const env = parseServerEnv({
        NODE_ENV: "production",
        KG_STORE_FIXTURES: "1",
        NEXT_PUBLIC_APP_ENV: appEnv,
      });
      expect(env.KG_STORE_FIXTURES).toBe("1");
    }
  });
});

describe("parseClientEnv", () => {
  it("alapértelmezett NEXT_PUBLIC_APP_ENV=local értéket ad", () => {
    const env = parseClientEnv({});
    expect(env.NEXT_PUBLIC_APP_ENV).toBe("local");
  });

  it("érvénytelen NEXT_PUBLIC_APP_ENV értéknél hibát dob", () => {
    expect(() => parseClientEnv({ NEXT_PUBLIC_APP_ENV: "staging-invalid" })).toThrow(
      /NEXT_PUBLIC_APP_ENV/,
    );
  });
});

describe("getBrandStripePublishableKey", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("üres vagy csak szóközös env-értéknél undefined-ot ad vissza", () => {
    const gamer = getBrandById("gamer")!;
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_GAMER", "   ");
    expect(getBrandStripePublishableKey(gamer)).toBeUndefined();

    vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_GAMER", "");
    expect(getBrandStripePublishableKey(gamer)).toBeUndefined();
  });

  it("beállított env-értéknél a trimelt publishable kulcsot adja vissza", () => {
    const gamer = getBrandById("gamer")!;
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_GAMER", " pk_test_12345 ");
    expect(getBrandStripePublishableKey(gamer)).toBe("pk_test_12345");
  });

  it("ha a brandnek nincs stripePublishableKeyEnv mezője, undefined-ot ad vissza", () => {
    const gamer = getBrandById("gamer")!;
    const withoutStripe = { ...gamer, stripePublishableKeyEnv: undefined };
    expect(getBrandStripePublishableKey(withoutStripe)).toBeUndefined();
  });
});
