import { describe, expect, it } from "vitest";

import {
  brandSchema,
  brands,
  emailSchema,
  getAllowedPaymentRedirectHosts,
  getBrandCanonicalOrigin,
  pricingSchema,
  resolveBrandByHost,
  supplierSyncSchema,
  themeSchema,
  themeToCssVars,
  validateBrands,
} from "./index";

describe("resolveBrandByHost", () => {
  it("a brand domainjét portszámmal és www. előtaggal is felismeri", () => {
    expect(resolveBrandByHost("gamer.localhost:3000")?.id).toBe("gamer");
    expect(resolveBrandByHost("GAMER.localhost")?.id).toBe("gamer");
    expect(resolveBrandByHost("www.gamer.localhost:3000")?.id).toBe("gamer");
  });

  it("a demo Worker hostja a gamer brand, a Workers preview-hostja nem (ADR-0009)", () => {
    expect(resolveBrandByHost("kincsgoblin.devdemos.workers.dev")?.id).toBe("gamer");
    expect(resolveBrandByHost("abc123-kincsgoblin.devdemos.workers.dev")).toBeUndefined();
  });

  it("a Tekercs-előnézet Worker hostja is a gamer brand (ADR-0021)", () => {
    expect(resolveBrandByHost("kincsgoblin-redesign-scroll.devdemos.workers.dev")?.id).toBe(
      "gamer",
    );
  });

  it("ismeretlen vagy hiányzó hostra nem ad alapértelmezett brandet", () => {
    expect(resolveBrandByHost("evil.example.com")).toBeUndefined();
    expect(resolveBrandByHost("localhost:3000")).toBeUndefined();
    expect(resolveBrandByHost("www.localhost:3000")).toBeUndefined();
    expect(resolveBrandByHost(null)).toBeUndefined();
  });
});

describe("themeToCssVars", () => {
  it("minden színtokent és a radiust CSS-változóvá alakít", () => {
    const vars = themeToCssVars(brands[0]!.theme);
    expect(vars["--background"]).toBeDefined();
    expect(vars["--rarity-legendary"]).toBeDefined();
    expect(vars["--radius"]).toBe(brands[0]!.theme.radius);
  });

  it("a brand-grafikákat url() változóvá alakítja, grafikák nélkül nem ad asset-változót", () => {
    const theme = structuredClone(brands[0]!.theme);
    theme.assets = {
      parchment: "/brands/gamer/scroll/parchment.webp",
      rollPaper: "/brands/gamer/scroll/roll-paper.webp",
      pillar: {
        cap: "/brands/gamer/scroll/pillar-cap.webp",
        shaft: "/brands/gamer/scroll/pillar-shaft.webp",
        base: "/brands/gamer/scroll/pillar-base.webp",
      },
      hero: "/brands/gamer/scroll/hero.webp",
      divider: "/brands/gamer/scroll/divider.webp",
      relics: [],
    };
    expect(themeToCssVars(theme)["--asset-parchment"]).toBe(
      'url("/brands/gamer/scroll/parchment.webp")',
    );

    delete theme.assets;
    expect(Object.keys(themeToCssVars(theme)).some((name) => name.startsWith("--asset-"))).toBe(
      false,
    );
  });
});

describe("themeSchema", () => {
  it("elutasítja a stíluslapot megtörő értéket", () => {
    const theme = structuredClone(brands[0]!.theme);
    theme.colors.background = "red; } body { display: none";
    expect(themeSchema.safeParse(theme).success).toBe(false);
  });

  it("a grafika csak a /brands/<brand>/ alatti képfájl lehet (nincs külső host, nincs url-törés)", () => {
    const valid = structuredClone(brands[0]!.theme);
    expect(themeSchema.safeParse(valid).success).toBe(true);

    for (const bad of [
      "https://cache.kittl.com/x.png",
      '/brands/gamer/scroll/x.webp");}body{display:none',
      "/brands/../secret.webp",
      "/brands/gamer/scroll/x.js",
    ]) {
      const theme = structuredClone(valid);
      theme.assets!.hero = bad;
      expect(themeSchema.safeParse(theme).success, bad).toBe(false);
      const withMark = structuredClone(valid);
      withMark.assets!.mark = bad;
      expect(themeSchema.safeParse(withMark).success, `mark: ${bad}`).toBe(false);
    }
  });

  it("a szikra-adat csak a /brands/<brand>/ alatti json fájl lehet", () => {
    const valid = structuredClone(brands[0]!.theme);
    valid.assets!.relics[0]!.sparks = "/brands/gamer/scroll/relic-ruby-sparks.json";
    expect(themeSchema.safeParse(valid).success).toBe(true);

    for (const bad of [
      "https://example.com/sparks.json",
      "/brands/../secret.json",
      "/brands/gamer/scroll/relic-ruby-sparks.svg",
    ]) {
      const theme = structuredClone(valid);
      theme.assets!.relics[0]!.sparks = bad;
      expect(themeSchema.safeParse(theme).success, bad).toBe(false);
    }
  });

  it("a színséma alapból sötét, a grafikák és a display-font opcionálisak", () => {
    const theme = structuredClone(brands[0]!.theme) as Record<string, unknown>;
    delete theme.colorScheme;
    delete theme.assets;
    (theme.fonts as Record<string, unknown>).display = undefined;
    const parsed = themeSchema.parse(theme);
    expect(parsed.colorScheme).toBe("dark");
    expect(parsed.assets).toBeUndefined();
  });
});

describe("validateBrands", () => {
  it("a regisztrált domainek nem fedik át egymást a brandek között", () => {
    const all = brands.flatMap((brand) => brand.domains);
    expect(new Set(all).size).toBe(all.length);
  });

  it("elutasítja a két brand közötti duplikált domaint (www. változatot is)", () => {
    const first = structuredClone(brands[0]!);
    const second = structuredClone(brands[0]!);
    second.id = "masodik";
    second.woo.baseUrlEnv = "WOO_MASODIK_URL";
    second.search.index = "products_masodik";
    second.domains = ["www.gamer.localhost"];

    expect(() => validateBrands([first, second])).toThrow(/Duplikált domain/);
  });

  it("elutasítja a duplikált brand azonosítót", () => {
    const first = structuredClone(brands[0]!);
    const second = structuredClone(brands[0]!);
    second.domains = ["masik.localhost"];

    expect(() => validateBrands([first, second])).toThrow(/Duplikált brand azonosító/);
  });

  it("elutasítja a duplikált Woo baseUrlEnv értéket két brand között", () => {
    const first = structuredClone(brands[0]!);
    const second = structuredClone(brands[0]!);
    second.id = "masodik";
    second.domains = ["masodik.localhost"];
    second.search.index = "products_masodik";

    expect(() => validateBrands([first, second])).toThrow(/Duplikált Woo baseUrlEnv/);
  });

  it("elutasítja a duplikált Meilisearch indexet két brand között (kis- és nagybetűtől függetlenül)", () => {
    const first = structuredClone(brands[0]!);
    const second = structuredClone(brands[0]!);
    second.id = "masodik";
    second.domains = ["masodik.localhost"];
    second.woo.baseUrlEnv = "WOO_MASODIK_URL";
    second.search.index = first.search.index.toUpperCase();

    expect(() => validateBrands([first, second])).toThrow(/Duplikált Meilisearch index/);
  });

  it("elutasítja a duplikált stripePublishableKeyEnv értéket két brand között", () => {
    const first = structuredClone(brands[0]!);
    const second = structuredClone(brands[0]!);
    second.id = "masodik";
    second.domains = ["masodik.localhost"];
    second.woo.baseUrlEnv = "WOO_MASODIK_URL";
    second.search.index = "products_masodik";

    expect(() => validateBrands([first, second])).toThrow(/Duplikált stripePublishableKeyEnv/);
  });

  it("elutasítja, ha két brand ugyanazt a feladó címet vagy Resend-kulcs env-nevet használja", () => {
    const sender = {
      name: "Minta Shop",
      address: "rendeles@mail.example.com",
      replyTo: "hello@example.com",
      apiKeyEnv: "RESEND_GAMER_API_KEY",
    };
    const first = structuredClone(brands[0]!);
    first.email = { ...first.email, sender, withdrawalInfoUrl: "/elallas" };
    const second = structuredClone(brands[0]!);
    second.id = "masodik";
    second.domains = ["masodik.localhost"];
    second.woo.baseUrlEnv = "WOO_MASODIK_URL";
    second.search.index = "products_masodik";
    second.stripePublishableKeyEnv = "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_MASODIK";

    second.email = {
      sender: { ...sender, address: "rendeles@mail.masodik.example" },
      withdrawalInfoUrl: "/elallas",
    };
    expect(() => validateBrands([first, second])).toThrow(/Duplikált email-feladó/);

    second.email = {
      sender: {
        ...sender,
        address: "Rendeles@mail.example.com",
        apiKeyEnv: "RESEND_MASODIK_API_KEY",
      },
      withdrawalInfoUrl: "/elallas",
    };
    expect(() => validateBrands([first, second])).toThrow(/Duplikált email-feladó/);

    second.email = {
      sender: {
        ...sender,
        address: "rendeles@mail.masodik.example",
        apiKeyEnv: "RESEND_MASODIK_API_KEY",
      },
      withdrawalInfoUrl: "/elallas",
    };
    expect(validateBrands([first, second])).toHaveLength(2);
  });

  it("a regisztrált brandek feladó címe és Resend-kulcs env-neve egyedi", () => {
    const values = brands.flatMap((brand) =>
      brand.email?.sender ? [brand.email.sender.apiKeyEnv, brand.email.sender.address] : [],
    );
    expect(new Set(values).size).toBe(values.length);
  });
});

describe("brandSchema: billingo", () => {
  it("a billingo blokk opcionális, megadva pedig env-nevet és pozitív block ID-t vár", () => {
    const withoutBillingo = structuredClone(brands[0]!);
    delete withoutBillingo.billingo;
    expect(brandSchema.safeParse(withoutBillingo).success).toBe(true);

    const withBillingo = structuredClone(brands[0]!);
    withBillingo.billingo = { apiKeyEnv: "BILLINGO_GAMER_API_KEY", blockId: 12345 };
    expect(brandSchema.safeParse(withBillingo).success).toBe(true);
  });

  it("elutasítja a kulcsértéknek látszó apiKeyEnv-et és az érvénytelen block ID-t", () => {
    const secretLike = structuredClone(brands[0]!);
    secretLike.billingo = { apiKeyEnv: "a1b2c3-secret-value", blockId: 12345 };
    expect(brandSchema.safeParse(secretLike).success).toBe(false);

    const badBlock = structuredClone(brands[0]!);
    badBlock.billingo = { apiKeyEnv: "BILLINGO_GAMER_API_KEY", blockId: 0 };
    expect(brandSchema.safeParse(badBlock).success).toBe(false);
  });
});

describe("getBrandCanonicalOrigin", () => {
  it("az első nem-localhost domaint adja https sémával", () => {
    expect(getBrandCanonicalOrigin(brands[0]!)).toBe("https://kincsgoblin.devdemos.workers.dev");
  });

  it("kifejezett canonicalDomain esetén azt használja", () => {
    const custom = structuredClone(brands[0]!);
    custom.canonicalDomain = "kincsgoblin.hu";
    expect(getBrandCanonicalOrigin(custom)).toBe("https://kincsgoblin.hu");
  });

  it("csak localhost domain esetén http sémával tér vissza", () => {
    const localOnly = structuredClone(brands[0]!);
    localOnly.domains = ["gamer.localhost"];
    expect(getBrandCanonicalOrigin(localOnly)).toBe("http://gamer.localhost");
  });
});

describe("getAllowedPaymentRedirectHosts", () => {
  it("tartalmazza a brand domainjeit, az engedélyezett gatewayek hostjait és az extra hostokat", () => {
    const custom = structuredClone(brands[0]!);
    custom.payments = ["barion"];
    custom.paymentRedirectHosts = ["custom.gateway.hu:443"];

    const hosts = getAllowedPaymentRedirectHosts(custom);
    expect(hosts).toContain("gamer.localhost");
    expect(hosts).toContain("www.gamer.localhost");
    expect(hosts).toContain("kincsgoblin.devdemos.workers.dev");
    expect(hosts).toContain("www.kincsgoblin.devdemos.workers.dev");
    expect(hosts).toContain("secure.barion.com");
    expect(hosts).toContain("secure.test.barion.com");
    expect(hosts).toContain("custom.gateway.hu");
    expect(hosts).not.toContain("secure.simplepay.hu");

    custom.payments = ["barion", "stripe"];
    const barionOnly = getAllowedPaymentRedirectHosts(custom, "barion");
    expect(barionOnly).toContain("secure.barion.com");
    expect(barionOnly).not.toContain("hooks.stripe.com");
  });
});

describe("emailSchema", () => {
  it("az email-blokk opcionális, a teljes blokk validálódik", () => {
    const brand = structuredClone(brands[0]!);
    expect(brandSchema.safeParse({ ...brand, email: undefined }).success).toBe(true);
    expect(
      emailSchema.safeParse({
        logo: { src: "/email/logo.png", width: 160, height: 48 },
        colors: { light: { primary: "#123456" } },
        legal: { companyName: "Minta Kft.", taxNumber: "12345678-2-41" },
        contact: { email: "hello@example.com", phone: "+36 1 234 5678" },
      }).success,
    ).toBe(true);
  });

  it("emailben csak hex színt fogad el (az oklch()-t a levelezőkliensek nem ismerik)", () => {
    expect(
      emailSchema.safeParse({ colors: { light: { primary: "oklch(0.8 0.14 82)" } } }).success,
    ).toBe(false);
  });

  it("a logó csak https URL vagy / kezdetű útvonal lehet", () => {
    for (const src of ["http://example.com/logo.png", "javascript:alert(1)", "logo.png"]) {
      expect(emailSchema.safeParse({ logo: { src, width: 1, height: 1 } }).success).toBe(false);
    }
  });

  it("a feladó opcionális, de ha van, minden mezője kötelező (nincs félig beállított küldés)", () => {
    expect(brands[0]!.email?.sender).toBeUndefined();
    const sender = {
      name: "Minta Shop",
      address: "rendeles@mail.example.com",
      replyTo: "hello@example.com",
      apiKeyEnv: "RESEND_GAMER_API_KEY",
    };
    expect(emailSchema.safeParse({ sender, withdrawalInfoUrl: "/elallas" }).success).toBe(true);
    for (const field of ["name", "address", "replyTo", "apiKeyEnv"] as const) {
      const partial: Record<string, string> = { ...sender };
      delete partial[field];
      expect(
        emailSchema.safeParse({ sender: partial, withdrawalInfoUrl: "/elallas" }).success,
      ).toBe(false);
    }
  });

  it("feladóval az elállási tájékoztató kötelező (KG-86, fail-closed), feladó nélkül nem", () => {
    const sender = {
      name: "Minta Shop",
      address: "rendeles@mail.example.com",
      replyTo: "hello@example.com",
      apiKeyEnv: "RESEND_GAMER_API_KEY",
    };
    const missing = emailSchema.safeParse({ sender, deliveryEstimate: "2-5 munkanap" });
    expect(missing.success).toBe(false);
    expect(missing.error?.issues.map((issue) => issue.path.join("."))).toEqual([
      "withdrawalInfoUrl",
    ]);
    expect(
      emailSchema.safeParse({ sender, withdrawalInfoUrl: "https://example.com/elallas" }).success,
    ).toBe(true);
    expect(emailSchema.safeParse({ deliveryEstimate: "2-5 munkanap" }).success).toBe(true);
    for (const withdrawalInfoUrl of ["javascript:alert(1)", "http://example.com/elallas", ""]) {
      expect(emailSchema.safeParse({ sender, withdrawalInfoUrl }).success).toBe(false);
    }
  });

  it("a feladó neve nem törheti meg a From fejlécet, a kulcsnál csak env-név állhat", () => {
    const sender = {
      name: "Minta Shop",
      address: "rendeles@mail.example.com",
      replyTo: "hello@example.com",
      apiKeyEnv: "RESEND_GAMER_API_KEY",
    };
    for (const name of [
      'Minta "Shop"',
      "Minta <x@evil.test>",
      "Minta, x@evil.test",
      "support@brand",
      "Minta: Shop",
      "Minta (Shop)",
      "Minta\r\nBcc: x@evil.test",
      "Minta\tShop",
      " ",
      " Minta",
      "M".repeat(65),
    ]) {
      expect(
        emailSchema.safeParse({ withdrawalInfoUrl: "/elallas", sender: { ...sender, name } })
          .success,
      ).toBe(false);
    }
    for (const name of [
      "KincsGoblin",
      "Kincs Goblin Kft.",
      "Ébredő Sárkány & Társa",
      "Bob's Shop+1",
    ]) {
      expect(
        emailSchema.safeParse({ withdrawalInfoUrl: "/elallas", sender: { ...sender, name } })
          .success,
      ).toBe(true);
    }
    for (const apiKeyEnv of ["re_123456789", "BILLINGO_GAMER_API_KEY", "resend_gamer_api_key"]) {
      expect(
        emailSchema.safeParse({ withdrawalInfoUrl: "/elallas", sender: { ...sender, apiKeyEnv } })
          .success,
      ).toBe(false);
    }
  });
});

describe("pricingSchema", () => {
  it("a pricing blokk opcionális, és a minimális blokk is érvényes", () => {
    expect(brands[0]!.pricing).toBeUndefined();
    const withPricing = structuredClone(brands[0]!);
    withPricing.pricing = { defaultRule: { percentBasisPoints: 3000 } };
    expect(validateBrands([withPricing])[0]!.pricing).toEqual({
      defaultRule: { percentBasisPoints: 3000 },
    });
  });

  it("elutasítja a float arányt, a hibás kerekítési sávot és a többször szereplő kategóriát", () => {
    expect(pricingSchema.safeParse({ defaultRule: { percentBasisPoints: 0.3 } }).success).toBe(
      false,
    );
    expect(
      pricingSchema.safeParse({
        defaultRule: { percentBasisPoints: 3000 },
        rounding: [{ step: 1000, ending: 1000 }],
      }).success,
    ).toBe(false);
    expect(
      pricingSchema.safeParse({
        defaultRule: { percentBasisPoints: 3000 },
        categoryRules: [{ categories: ["kartya", "kartya"] }],
      }).success,
    ).toBe(false);
  });

  it("a kerekítési sávok határán nem engedi visszaugrani az árat", () => {
    // 9 999 → 10 990, de 10 000 → 10 000: az olcsóbb beszerzés drágább lenne.
    expect(
      pricingSchema.safeParse({
        defaultRule: { percentBasisPoints: 0 },
        rounding: [
          { belowMinor: 10000, step: 1000, ending: 990 },
          { step: 10, ending: 0 },
        ],
      }).success,
    ).toBe(false);
    expect(
      pricingSchema.safeParse({
        defaultRule: { percentBasisPoints: 0 },
        rounding: [
          { belowMinor: 10000, step: 100, ending: 90 },
          { step: 1000, ending: 990 },
        ],
      }).success,
    ).toBe(true);
  });
});

describe("supplierSyncSchema", () => {
  it("a supplierSync blokk opcionális (kikapcsolt állapot), a minimális blokk érvényes", () => {
    expect(brands[0]!.supplierSync).toBeUndefined();
    const withSync = structuredClone(brands[0]!);
    withSync.supplierSync = { suppliers: [{ id: "fake" }] };
    expect(validateBrands([withSync])[0]!.supplierSync).toEqual({ suppliers: [{ id: "fake" }] });
  });

  it("elutasítja a duplikált beszállítót, a hibás kategória-slugot és az ismeretlen készlet-szabályt", () => {
    expect(supplierSyncSchema.safeParse({ suppliers: [] }).success).toBe(false);
    expect(
      supplierSyncSchema.safeParse({ suppliers: [{ id: "fake" }, { id: "fake" }] }).success,
    ).toBe(false);
    expect(
      supplierSyncSchema.safeParse({
        suppliers: [{ id: "fake", categoryMap: { Billentyűzet: "Billentyűzetek" } }],
      }).success,
    ).toBe(false);
    expect(
      supplierSyncSchema.safeParse({ suppliers: [{ id: "fake", onMissing: "delete" }] }).success,
    ).toBe(false);
  });
});
