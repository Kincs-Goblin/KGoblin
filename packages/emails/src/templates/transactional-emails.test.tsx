import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { brands, type Brand } from "@kg/brand-config";
import { describe, expect, it } from "vitest";

import { sampleTemplateProps } from "../preview/sample-data";
import { emailTemplates, renderEmailTemplate, type EmailType } from "../registry";

const transactionalTypes = (Object.keys(emailTemplates) as EmailType[]).filter(
  (type) => type !== "notice",
);

async function renderSample(
  type: EmailType,
  brand: Brand,
  props: unknown = sampleTemplateProps[type],
) {
  const result = await renderEmailTemplate(type, brand, props);
  if (!result.ok) throw new Error(`A minta nem renderelhető: ${JSON.stringify(result)}`);
  return result.email;
}

describe.each(brands.map((brand) => [brand.id, brand] as const))(
  "Tranzakciós sablonok (%s)",
  (brandId, config) => {
    it.each(transactionalTypes)(
      "%s: a tárgy, a HTML és a plain-text egyezik a snapshottal",
      async (type) => {
        const { subject, html, text } = await renderSample(type, config);

        expect(subject).toMatchSnapshot("subject");
        expect(html).toMatchSnapshot("html");
        expect(text).toMatchSnapshot("text");
      },
    );

    it.each(transactionalTypes)(
      "%s: a plain-text HTML nélküli, és a láblécet is tartalmazza",
      async (type) => {
        const { text } = await renderSample(type, config);

        expect(text).not.toMatch(/<[a-z][^>]*>/i);
        expect(text).toContain(config.texts.footerNote);
      },
    );

    it.each(transactionalTypes)("%s: van előnézeti fájlja", (type) => {
      const previewFile = fileURLToPath(
        new URL(`../../emails/${brandId}/${type}.tsx`, import.meta.url),
      );
      expect(existsSync(previewFile)).toBe(true);
    });
  },
);

describe("order-confirmation", () => {
  const base = brands[0]!;

  it("a tételeket, az összegeket és mindkét címet a Woo-ból kapott formában mutatja", async () => {
    const { subject, text } = await renderSample("order-confirmation", base);
    const props = sampleTemplateProps["order-confirmation"];

    expect(subject).toBe("Megkaptuk a rendelésed (#1001)");
    for (const value of [
      "Minta kockakészlet × 2 db",
      "7 980 Ft",
      "Részösszeg",
      "Kedvezmény",
      "-2 000 Ft",
      "Szállítás (Házhozszállítás)",
      "Végösszeg",
      props.total,
      "Bankkártya",
      "Minta utca 1.",
      "Próba köz 2.",
    ]) {
      expect(text).toContain(value);
    }
  });

  it("a várható szállítási időt és az elállási tájékoztatót a brand-configból mutatja", async () => {
    const { html, text } = await renderSample("order-confirmation", {
      ...base,
      email: { withdrawalInfoUrl: "/elallasi-tajekoztato", deliveryEstimate: "2-5 munkanap" },
    });

    expect(text).toContain("Várható szállítási idő");
    expect(text).toContain("2-5 munkanap");
    expect(html).toMatch(/href="https:\/\/[^"]+\/elallasi-tajekoztato"/);
  });

  it("brand-config adat nélkül a szállítási idő és az elállási link kimarad (nincs kitalált érték)", async () => {
    const { html, text } = await renderSample("order-confirmation", { ...base, email: undefined });

    expect(text).not.toContain("Várható szállítási idő");
    expect(html).not.toContain("Elállási tájékoztató");
  });

  it("a szállítási cím, a kedvezmény és a fizetési mód opcionális", async () => {
    const { shippingAddress, discount, paymentMethod, shipping, ...required } =
      sampleTemplateProps["order-confirmation"];
    void [shippingAddress, discount, paymentMethod, shipping];
    const { text } = await renderSample("order-confirmation", base, required);

    // A plain-text az alcímeket nagybetűsíti (html-to-text alapviselkedés).
    expect(text).not.toContain("SZÁLLÍTÁSI CÍM");
    expect(text).not.toContain("Kedvezmény");
    expect(text).toContain("SZÁMLÁZÁSI CÍM");
  });

  it("a cím- és névsorban sortörés nem lehet, a tétellista nem üres", async () => {
    const props = sampleTemplateProps["order-confirmation"];
    for (const [invalid, path] of [
      [{ ...props, items: [] }, "items"],
      [{ ...props, firstName: "Név\nBcc: x@evil.test" }, "firstName"],
      [{ ...props, billingAddress: ["Sor\r\nmásik"] }, "billingAddress.0"],
      [{ ...props, orderNumber: "1001\nX" }, "orderNumber"],
    ] as const) {
      await expect(renderEmailTemplate("order-confirmation", base, invalid)).resolves.toMatchObject(
        { ok: false, reason: "invalid-props", paths: [path] },
      );
    }
  });
});

describe("escape", () => {
  it("a Woo-ból jövő tétel-, cím- és névadat HTML-ként nem értelmeződik", async () => {
    const hostile = '<script>alert("x")</script>"><img src=x onerror=alert(1)>&amp;';
    const props = sampleTemplateProps["order-confirmation"];
    const { html } = await renderSample("order-confirmation", brands[0]!, {
      ...props,
      firstName: hostile,
      items: [{ ...props.items[0], name: hostile }],
      billingAddress: [hostile, ...props.billingAddress],
      paymentMethod: hostile,
    });

    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&amp;amp;");
  });
});

describe("linkes sablonok", () => {
  const base = brands[0]!;

  it.each([
    ["payment-failed", "retryUrl"],
    ["invoice-issued", "invoiceUrl"],
    ["password-reset", "resetUrl"],
    ["order-shipped", "trackingUrl"],
  ] as const)("%s: a %s csak https link lehet", async (type, field) => {
    for (const href of ["javascript:alert(1)", "http://example.com/", "/relativ"]) {
      await expect(
        renderEmailTemplate(type, base, { ...sampleTemplateProps[type], [field]: href }),
      ).resolves.toMatchObject({ ok: false, reason: "invalid-props", paths: [field] });
    }
  });

  it("a feladott csomag levele csomagkövető adat nélkül is renderel, gomb nélkül", async () => {
    const { html } = await renderSample("order-shipped", base, { orderNumber: "1001" });

    expect(html).not.toContain("Csomagkövetés");
  });

  it("a jelszó-visszaállító levél a lejárati időt és a linket mutatja", async () => {
    const { html, text } = await renderSample("password-reset", base);

    expect(html).toContain('href="https://example.com/elfelejtett-jelszo/minta"');
    expect(text).toContain("60 percig");
  });
});
