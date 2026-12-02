import { getBrandById, type Brand } from "@kg/brand-config";
import { getBrandEnvPrefix, isWooError, resolveBrandBaseUrl } from "@kg/woo-client";
import { z } from "zod";

import { AppError } from "./errors";

const jobsEnvSchema = z.object({
  TRIGGER_SECRET_KEY: z.string().min(1).optional(),
  SENTRY_DSN: z.string().url("SENTRY_DSN érvényes URL legyen").optional(),
});

export type JobsEnv = z.infer<typeof jobsEnvSchema>;

export type BrandWooCredentials = {
  baseUrl: string;
  consumerKey: string;
  consumerSecret: string;
};

export type MeilisearchAdminConfig = {
  host: string;
  masterKey: string;
};

/**
 * A háttérjobok globális környezeti változóinak validálása.
 * Értéket (titkot) soha nem ír ki a hibaüzenetbe, csak a változó nevét.
 */
export function parseJobsEnv(raw: NodeJS.ProcessEnv = process.env): JobsEnv {
  const normalized = {
    TRIGGER_SECRET_KEY: raw.TRIGGER_SECRET_KEY?.trim() || undefined,
    SENTRY_DSN: raw.SENTRY_DSN?.trim() || undefined,
  };
  const result = jobsEnvSchema.safeParse(normalized);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new AppError("JOB.CONFIG_MISSING", {
      internalReason: `Érvénytelen @kg/jobs környezeti változó (${issues})`,
    });
  }
  return result.data;
}

/**
 * Brandenkénti WooCommerce REST v3 hitelesítő adatok feloldása (`WOO_<BRAND>_URL`, `_CONSUMER_KEY`, `_CONSUMER_SECRET`).
 * Hiányzó vagy hibás változónál nem újrapróbálható `AppError`-ral (`BRAND.UNKNOWN_ID` / `JOB.CONFIG_MISSING`) áll meg,
 * a titok értékének naplózása nélkül.
 */
export function getBrandWooCredentials(
  brandOrId: Brand | string,
  raw: NodeJS.ProcessEnv = process.env,
): BrandWooCredentials {
  const brand = typeof brandOrId === "string" ? getBrandById(brandOrId) : brandOrId;
  if (!brand) {
    throw new AppError("BRAND.UNKNOWN_ID", {
      internalReason: `Ismeretlen brand-azonosító: ${String(brandOrId)}`,
    });
  }

  const prefix = getBrandEnvPrefix(brand);
  const consumerKeyName = `${prefix}_CONSUMER_KEY`;
  const consumerSecretName = `${prefix}_CONSUMER_SECRET`;

  let baseUrl: string;
  try {
    baseUrl = resolveBrandBaseUrl(brand, raw);
  } catch (error) {
    // A Woo-cím hiánya a jobban konfigurációs hiba, nem újrapróbálható Woo-kiesés.
    if (!isWooError(error)) throw error;
    throw new AppError("JOB.CONFIG_MISSING", { internalReason: error.message });
  }

  const consumerKey = raw[consumerKeyName]?.trim();
  if (!consumerKey) {
    throw new AppError("JOB.CONFIG_MISSING", {
      internalReason: `Hiányzó kötelező környezeti változó: ${consumerKeyName}`,
    });
  }

  const consumerSecret = raw[consumerSecretName]?.trim();
  if (!consumerSecret) {
    throw new AppError("JOB.CONFIG_MISSING", {
      internalReason: `Hiányzó kötelező környezeti változó: ${consumerSecretName}`,
    });
  }

  return {
    baseUrl,
    consumerKey,
    consumerSecret,
  };
}

/**
 * Meilisearch admin konfiguráció (`MEILISEARCH_URL` + `MEILISEARCH_MASTER_KEY`).
 * Az admin/master kulcs kizárólag a háttérjobokban (`apps/jobs`) élhet (ADR-0012).
 */
export function getMeilisearchAdminConfig(
  raw: NodeJS.ProcessEnv = process.env,
): MeilisearchAdminConfig {
  const rawHost = raw.MEILISEARCH_URL?.trim();
  if (!rawHost) {
    throw new AppError("SEARCH.CONFIG_MISSING", {
      internalReason: "Hiányzó kötelező környezeti változó: MEILISEARCH_URL",
    });
  }
  const hostParsed = z.string().url().safeParse(rawHost);
  if (!hostParsed.success) {
    throw new AppError("SEARCH.CONFIG_MISSING", {
      internalReason: "Érvénytelen URL a MEILISEARCH_URL környezeti változóban.",
    });
  }

  const masterKey = raw.MEILISEARCH_MASTER_KEY?.trim();
  if (!masterKey) {
    throw new AppError("SEARCH.CONFIG_MISSING", {
      internalReason: "Hiányzó kötelező környezeti változó: MEILISEARCH_MASTER_KEY",
    });
  }

  return {
    host: hostParsed.data.replace(/\/+$/, ""),
    masterKey,
  };
}

export type BrandEmailSenderConfig = {
  /** `Név <cím>` alakban, ahogy a Resend `from` mezője várja. */
  from: string;
  replyTo: string;
  apiKey: string;
};

/**
 * Brandenkénti küldési konfiguráció (KG-85): feladó és reply-to a brand-config `email.sender` blokkjából, a Resend
 * API-kulcs az `email.sender.apiKeyEnv` nevű env-változóból (Trigger.dev env). Hiányzó blokknál vagy kulcsnál
 * fail-closed `JOB.CONFIG_MISSING`: a brand nem küld emailt. A kulcs értéke nem kerül a hibaüzenetbe.
 */
export function getBrandEmailSenderConfig(
  brand: Brand,
  raw: NodeJS.ProcessEnv = process.env,
): BrandEmailSenderConfig {
  const sender = brand.email?.sender;
  if (!sender) {
    throw new AppError("JOB.CONFIG_MISSING", {
      internalReason: `A(z) ${brand.id} brandhez nincs email-feladó (brand-config email.sender)`,
    });
  }

  const apiKey = raw[sender.apiKeyEnv]?.trim();
  if (!apiKey) {
    throw new AppError("JOB.CONFIG_MISSING", {
      internalReason: `Hiányzó kötelező környezeti változó: ${sender.apiKeyEnv}`,
    });
  }
  // Fejlécbe kerül: vezérlőkarakter vagy szóköz konfigurációs hiba, nem bizonytalan küldés (a fetch dobna).
  if (!/^[\x21-\x7E]+$/.test(apiKey)) {
    throw new AppError("JOB.CONFIG_MISSING", {
      internalReason: `Érvénytelen karakter a(z) ${sender.apiKeyEnv} környezeti változóban`,
    });
  }

  return { from: `${sender.name} <${sender.address}>`, replyTo: sender.replyTo, apiKey };
}

export type BrandBillingoConfig = {
  apiKey: string;
  blockId: number;
};

/**
 * Brandenkénti Billingo API v3 konfiguráció (ADR-0015): a `blockId` a brand-configból, a kulcs a
 * `billingo.apiKeyEnv` nevű env-változóból (Trigger.dev env). Hiányzó konfigurációnál fail-closed
 * `JOB.CONFIG_MISSING`, a titok értéke nélkül.
 */
export function getBrandBillingoConfig(
  brand: Brand,
  raw: NodeJS.ProcessEnv = process.env,
): BrandBillingoConfig {
  if (!brand.billingo) {
    throw new AppError("JOB.CONFIG_MISSING", {
      internalReason: `A(z) ${brand.id} brandhez nincs Billingo-konfiguráció (brand-config billingo)`,
    });
  }

  const apiKey = raw[brand.billingo.apiKeyEnv]?.trim();
  if (!apiKey) {
    throw new AppError("JOB.CONFIG_MISSING", {
      internalReason: `Hiányzó kötelező környezeti változó: ${brand.billingo.apiKeyEnv}`,
    });
  }

  return { apiKey, blockId: brand.billingo.blockId };
}
