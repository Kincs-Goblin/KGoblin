import { getBrandById, type Brand } from "@kg/brand-config";
import { describe, expect, it } from "vitest";

import {
  getBrandBillingoConfig,
  getBrandEmailSenderConfig,
  getBrandWooCredentials,
  parseJobsEnv,
} from "./env";
import { AppError, isAppError, jobErrorCatalog, type JobErrorCode } from "./errors";
import { buildBrandIdempotencyKey, runBrandHeartbeat } from "./heartbeat";

describe("jobs domain: buildBrandIdempotencyKey & runBrandHeartbeat", () => {
  it("brand-előtagú idempotencia-kulcsot épít és validálja a gamer brandet", () => {
    const res = runBrandHeartbeat({
      brandId: "gamer",
      correlationId: "evt_001",
    });

    expect(res).toEqual({
      ok: true,
      brandId: "gamer",
      brandName: "KincsGoblin",
      idempotencyKey: "brand-heartbeat:gamer:evt_001",
      searchIndex: "products_gamer",
    });
  });

  it("ismeretlen brand-azonosítóra BRAND.UNKNOWN_ID AppErrort dob (retryable: false)", () => {
    try {
      runBrandHeartbeat({ brandId: "unknown-brand", correlationId: "evt_002" });
      expect.unreachable("Hibát kellett volna dobnia");
    } catch (error) {
      expect(isAppError(error)).toBe(true);
      if (isAppError(error)) {
        expect(error.code).toBe("BRAND.UNKNOWN_ID");
        expect(error.retryable).toBe(false);
        expect(error.status).toBe(400);
      }
    }
  });

  it("üres idempotencia-kulcs komponens esetén JOB.INVALID_PAYLOAD hibát dob", () => {
    expect(() => buildBrandIdempotencyKey("forward-order", "gamer", "   ")).toThrow(AppError);
  });

  it("típusszinten elutasítja az ismeretlen job-hibakódot", () => {
    const valid: JobErrorCode = "SUPPLIER.FEED_INVALID";
    expect(jobErrorCatalog[valid].status).toBe(422);

    // @ts-expect-error ismeretlen hibakód nem fordulhat le
    const invalid: JobErrorCode = "SUPPLIER.NON_EXISTENT";
    expect(invalid).toBeDefined();
  });
});

describe("jobs domain: parseJobsEnv & getBrandWooCredentials", () => {
  it("üres környezetben is érvényes opcionális konfigurációt ad vissza", () => {
    const env = parseJobsEnv({ NODE_ENV: "test" });
    expect(env.TRIGGER_SECRET_KEY).toBeUndefined();
    expect(env.SENTRY_DSN).toBeUndefined();
  });

  it("érvénytelen SENTRY_DSN URL esetén JOB.CONFIG_MISSING AppErrort dob (retryable: false)", () => {
    try {
      parseJobsEnv({ NODE_ENV: "test", SENTRY_DSN: "not-a-url" });
      expect.unreachable("Hibát kellett volna dobnia");
    } catch (error) {
      expect(isAppError(error)).toBe(true);
      if (isAppError(error)) {
        expect(error.code).toBe("JOB.CONFIG_MISSING");
        expect(error.retryable).toBe(false);
        expect(error.internalReason).toMatch(/SENTRY_DSN/);
      }
    }
  });

  it("feloldja a brand Woo REST v3 hitelesítő adatait, hiányzónál pedig nem újrapróbálható JOB.CONFIG_MISSING AppErrort dob a változó nevével", () => {
    const creds = getBrandWooCredentials("gamer", {
      NODE_ENV: "test",
      WOO_GAMER_URL: "http://localhost:8080",
      WOO_GAMER_CONSUMER_KEY: "ck_test",
      WOO_GAMER_CONSUMER_SECRET: "cs_test",
    });
    expect(creds.baseUrl).toBe("http://localhost:8080");
    expect(creds.consumerKey).toBe("ck_test");

    try {
      getBrandWooCredentials("gamer", {
        NODE_ENV: "test",
        WOO_GAMER_URL: "http://localhost:8080",
      });
      expect.unreachable("Hibát kellett volna dobnia");
    } catch (error) {
      expect(isAppError(error)).toBe(true);
      if (isAppError(error)) {
        expect(error.code).toBe("JOB.CONFIG_MISSING");
        expect(error.retryable).toBe(false);
        expect(error.internalReason).toMatch(/WOO_GAMER_CONSUMER_KEY/);
      }
    }
  });

  it("hiányzó vagy érvénytelen Woo-címnél JOB.CONFIG_MISSING-et dob a változó nevével, az érték nélkül", () => {
    const secretLikeInvalidUrl = "not-a-valid-url-with-secret-token-12345";
    for (const url of [undefined, secretLikeInvalidUrl]) {
      try {
        getBrandWooCredentials("gamer", {
          NODE_ENV: "test",
          WOO_GAMER_URL: url,
          WOO_GAMER_CONSUMER_KEY: "ck_test",
          WOO_GAMER_CONSUMER_SECRET: "cs_test",
        });
        expect.unreachable("Hibát kellett volna dobnia");
      } catch (error) {
        expect(isAppError(error)).toBe(true);
        if (isAppError(error)) {
          expect(error.code).toBe("JOB.CONFIG_MISSING");
          expect(error.retryable).toBe(false);
          expect(error.internalReason).toMatch(/WOO_GAMER_URL/);
          expect(error.internalReason).not.toContain(secretLikeInvalidUrl);
        }
      }
    }
  });
});

describe("jobs domain: getBrandBillingoConfig", () => {
  const gamer = getBrandById("gamer")!;
  const withBillingo: Brand = {
    ...gamer,
    billingo: { apiKeyEnv: "BILLINGO_GAMER_API_KEY", blockId: 4242 },
  };

  it("a blockId-t a brand-configból, a kulcsot a megnevezett env-változóból olvassa", () => {
    expect(
      getBrandBillingoConfig(withBillingo, { NODE_ENV: "test", BILLINGO_GAMER_API_KEY: " key " }),
    ).toEqual({ apiKey: "key", blockId: 4242 });
  });

  it("billingo blokk vagy kulcs nélkül fail-closed JOB.CONFIG_MISSING, a kulcs értéke nélkül", () => {
    const withoutBillingo = structuredClone(withBillingo);
    delete withoutBillingo.billingo;
    expect(() => getBrandBillingoConfig(withoutBillingo, { NODE_ENV: "test" })).toThrowError(
      expect.objectContaining({ code: "JOB.CONFIG_MISSING", retryable: false }),
    );

    try {
      getBrandBillingoConfig(withBillingo, { NODE_ENV: "test", BILLINGO_GAMER_API_KEY: "  " });
      expect.unreachable("Hibát kellett volna dobnia");
    } catch (error) {
      expect(isAppError(error)).toBe(true);
      if (isAppError(error)) {
        expect(error.code).toBe("JOB.CONFIG_MISSING");
        expect(error.internalReason).toMatch(/BILLINGO_GAMER_API_KEY/);
      }
    }
  });
});

describe("jobs domain: getBrandEmailSenderConfig", () => {
  const gamer = getBrandById("gamer")!;
  const withSender: Brand = {
    ...gamer,
    email: {
      sender: {
        name: "Minta Shop",
        address: "rendeles@mail.example.com",
        replyTo: "hello@example.com",
        apiKeyEnv: "RESEND_GAMER_API_KEY",
      },
    },
  };

  it("a feladót és a reply-to-t a brand-configból, a kulcsot a megnevezett env-változóból olvassa", () => {
    expect(
      getBrandEmailSenderConfig(withSender, { NODE_ENV: "test", RESEND_GAMER_API_KEY: " re_key " }),
    ).toEqual({
      from: "Minta Shop <rendeles@mail.example.com>",
      replyTo: "hello@example.com",
      apiKey: "re_key",
    });
  });

  it("feladó, kulcs vagy fejlécbe illő kulcs nélkül fail-closed JOB.CONFIG_MISSING, a kulcs értéke nélkül", () => {
    for (const [brand, env] of [
      [gamer, { NODE_ENV: "test", RESEND_GAMER_API_KEY: "re_key" }],
      [withSender, { NODE_ENV: "test" }],
      [withSender, { NODE_ENV: "test", RESEND_GAMER_API_KEY: "re_titkos\r\nX-Evil: 1" }],
      [withSender, { NODE_ENV: "test", RESEND_GAMER_API_KEY: "re titkos" }],
    ] as const) {
      try {
        getBrandEmailSenderConfig(brand, env);
        expect.unreachable("Hibát kellett volna dobnia");
      } catch (error) {
        expect(error).toMatchObject({ code: "JOB.CONFIG_MISSING", retryable: false });
        expect(JSON.stringify(error) + String(error)).not.toContain("titkos");
      }
    }
  });
});
