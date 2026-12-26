import { gamer } from "./brands/gamer";
import { brandSchema, colorTokenNames, type Brand, type BrandTheme } from "./schema";

export {
  brandSchema,
  colorTokenNames,
  emailPaletteSchema,
  emailSchema,
  fontKeys,
  pricingDefaults,
  pricingSchema,
  supplierSyncSchema,
  themeAssetsSchema,
  themeSchema,
} from "./schema";
export type {
  Brand,
  BrandEmail,
  BrandPricing,
  BrandSupplierSync,
  BrandTheme,
  BrandThemeAssets,
  ColorTokenName,
  EmailPalette,
  FontKey,
} from "./schema";

function normalizeDomain(domain: string): string {
  return domain.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

function stripWww(hostname: string): string {
  return hostname.startsWith("www.") ? hostname.slice(4) : hostname;
}

/**
 * Validálja és ellenőrzi a brandek regisztrációját: minden brand átmegy a Zod-sémán, és sem
 * az azonosító, sem a domain (beleértve a `www.` változatot), sem a Woo alap-URL env neve, sem
 * a Meilisearch index, sem az email-feladó címe és Resend-kulcsának env-neve nem fedheti át egymást a brandek között.
 */
export function validateBrands(rawBrands: readonly Brand[]): readonly Brand[] {
  const parsed = rawBrands.map((brand) => brandSchema.parse(brand));
  const seenIds = new Set<string>();
  const seenDomains = new Map<string, string>();
  const seenWooEnvs = new Map<string, string>();
  const seenSearchIndexes = new Map<string, string>();
  const seenStripePubEnvs = new Map<string, string>();
  const seenSenders = new Map<string, string>();

  for (const brand of parsed) {
    if (seenIds.has(brand.id)) {
      throw new Error(`Duplikált brand azonosító: ${brand.id}`);
    }
    seenIds.add(brand.id);

    const wooEnvKey = brand.woo.baseUrlEnv.trim();
    const wooOwner = seenWooEnvs.get(wooEnvKey);
    if (wooOwner && wooOwner !== brand.id) {
      throw new Error(
        `Duplikált Woo baseUrlEnv a brand-configban (${brand.woo.baseUrlEnv}): már a(z) "${wooOwner}" brandhez tartozik.`,
      );
    }
    seenWooEnvs.set(wooEnvKey, brand.id);

    const searchIndexKey = brand.search.index.trim().toLowerCase();
    const searchOwner = seenSearchIndexes.get(searchIndexKey);
    if (searchOwner && searchOwner !== brand.id) {
      throw new Error(
        `Duplikált Meilisearch index a brand-configban (${brand.search.index}): már a(z) "${searchOwner}" brandhez tartozik.`,
      );
    }
    seenSearchIndexes.set(searchIndexKey, brand.id);

    // Az email-feladó címe és a Resend-kulcs env-neve brandenként egyedi (brand-elkülönítés, KG-85).
    const sender = brand.email?.sender;
    for (const value of sender ? [sender.apiKeyEnv, sender.address.toLowerCase()] : []) {
      const senderOwner = seenSenders.get(value);
      if (senderOwner && senderOwner !== brand.id) {
        throw new Error(
          `Duplikált email-feladó a brand-configban (${value}): már a(z) "${senderOwner}" brandhez tartozik.`,
        );
      }
      seenSenders.set(value, brand.id);
    }

    const brandDomains = brand.canonicalDomain
      ? [...brand.domains, brand.canonicalDomain]
      : brand.domains;
    for (const rawDomain of brandDomains) {
      const normalized = normalizeDomain(rawDomain);
      const canonical = stripWww(normalized);
      for (const key of [normalized, canonical]) {
        const owner = seenDomains.get(key);
        if (owner && owner !== brand.id) {
          throw new Error(
            `Duplikált domain a brand-configban (${rawDomain}): már a(z) "${owner}" brandhez tartozik.`,
          );
        }
        seenDomains.set(key, brand.id);
      }
    }

    if (brand.stripePublishableKeyEnv) {
      const stripeEnvKey = brand.stripePublishableKeyEnv.trim();
      const stripeOwner = seenStripePubEnvs.get(stripeEnvKey);
      if (stripeOwner && stripeOwner !== brand.id) {
        throw new Error(
          `Duplikált stripePublishableKeyEnv a brand-configban (${brand.stripePublishableKeyEnv}): már a(z) "${stripeOwner}" brandhez tartozik.`,
        );
      }
      seenStripePubEnvs.set(stripeEnvKey, brand.id);
    }
  }

  return parsed;
}

/** Minden brand itt regisztrálódik; betöltéskor Zod validálja, hibás config nem indul el. */
export const brands: readonly Brand[] = validateBrands([gamer]);

export const brandIds = brands.map((brand) => brand.id);

export function getBrandById(id: string): Brand | undefined {
  return brands.find((brand) => brand.id === id);
}

/** Alapértelmezett engedélyezett külső fizetési redirect hostok gatewayenként (ADR-0017, KG-128). */
export const DEFAULT_PAYMENT_GATEWAY_REDIRECT_HOSTS: Record<
  Brand["payments"][number],
  readonly string[]
> = {
  stripe: ["checkout.stripe.com", "hooks.stripe.com"],
  barion: ["secure.barion.com", "secure.test.barion.com"],
  simplepay: ["secure.simplepay.hu", "sandbox.simplepay.hu"],
};

/**
 * Visszaadja a brandhez engedélyezett fizetési `redirect_url` hostok kisbetűs listáját
 * (a brand saját domainjei + a választott vagy az összes engedélyezett gateway hostjai + opcionális brand override).
 */
export function getAllowedPaymentRedirectHosts(
  brand: Brand,
  gateway?: Brand["payments"][number],
): string[] {
  const hosts = new Set<string>();
  const addHost = (raw: string): void => {
    const normalized = normalizeDomain(raw);
    if (normalized) {
      hosts.add(normalized);
    }
  };

  const addBrandDomainWithWww = (raw: string): void => {
    const normalized = normalizeDomain(raw);
    if (!normalized) return;
    const bare = stripWww(normalized);
    hosts.add(normalized);
    hosts.add(bare);
    hosts.add(`www.${bare}`);
  };

  for (const domain of brand.domains) {
    addBrandDomainWithWww(domain);
  }
  if (brand.canonicalDomain) {
    addBrandDomainWithWww(brand.canonicalDomain);
  }
  const targetGateways = gateway
    ? brand.payments.includes(gateway)
      ? [gateway]
      : []
    : brand.payments;
  for (const gw of targetGateways) {
    for (const gatewayHost of DEFAULT_PAYMENT_GATEWAY_REDIRECT_HOSTS[gw]) {
      addHost(gatewayHost);
    }
  }
  for (const extraHost of brand.paymentRedirectHosts ?? []) {
    addHost(extraHost);
  }

  return [...hosts];
}

/** Host header (port nélkül vagy porttal, `www.` változattal) alapján; ismeretlen hostra `undefined` (fail-closed). */
export function resolveBrandByHost(host: string | null | undefined): Brand | undefined {
  if (!host) return undefined;
  const hostname = normalizeDomain(host);
  if (!hostname) return undefined;
  const bare = stripWww(hostname);
  return brands.find((brand) =>
    brand.domains.some((domain) => {
      const normalized = normalizeDomain(domain);
      return normalized === hostname || normalized === bare;
    }),
  );
}

/**
 * A brand elsődleges, kanonikus originje (`https://...`, csak helyi `.localhost` domain esetén `http://...`).
 * Elsősorban a `canonicalDomain`, egyébként az első nem-localhost domain a `domains` listából.
 */
export function getBrandCanonicalOrigin(brand: Brand): string {
  const isLocalHost = (host: string) => host === "localhost" || host.endsWith(".localhost");
  const candidate =
    brand.canonicalDomain ??
    brand.domains.find((domain) => !isLocalHost(normalizeDomain(domain))) ??
    brand.domains[0]!;
  const normalized = normalizeDomain(candidate);
  const protocol = isLocalHost(normalized) ? "http" : "https";
  return `${protocol}://${normalized}`;
}

/** A téma CSS-változói (`--background`, `--radius` …), a Tailwind `@theme` ezekre hivatkozik. */
export function themeToCssVars(theme: BrandTheme): Record<`--${string}`, string> {
  const vars: Record<`--${string}`, string> = {};
  for (const name of colorTokenNames) {
    vars[`--${name}`] = theme.colors[name];
  }
  vars["--radius"] = theme.radius;
  vars["--shadow-card"] = theme.shadows.card;
  vars["--shadow-glow"] = theme.shadows.glow;
  // A grafikák útvonalát a séma szűkre fogja (/brands/<brand>/…), így biztonságosan mehet `url()`-be.
  const assets = theme.assets;
  if (assets) {
    vars["--asset-parchment"] = `url("${assets.parchment}")`;
    vars["--asset-roll"] = `url("${assets.rollPaper}")`;
    vars["--asset-pillar-cap"] = `url("${assets.pillar.cap}")`;
    vars["--asset-pillar-shaft"] = `url("${assets.pillar.shaft}")`;
    vars["--asset-pillar-base"] = `url("${assets.pillar.base}")`;
    vars["--asset-divider"] = `url("${assets.divider}")`;
  }
  return vars;
}
