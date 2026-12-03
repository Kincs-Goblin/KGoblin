import { brands } from "@kg/brand-config";
import { describe, expect, it } from "vitest";

import { emailTemplates, isEmailType, isPayloadEmailType, renderEmailTemplate } from "./registry";

const brand = brands[0]!;

const noticeProps = {
  preview: "Előnézet",
  heading: "Szia, Minta Kalandor!",
  paragraphs: ["Ez egy minta értesítés."],
  action: { label: "Irány a webshop", href: "https://example.com/" },
};

describe("emailTemplates", () => {
  it("a notice típus tárgyat, HTML-t és plain-textet ad", async () => {
    const result = await renderEmailTemplate("notice", brand, noticeProps);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.email.subject).toBe(noticeProps.heading);
    expect(result.email.html).toContain("Ez egy minta értesítés.");
    expect(result.email.html).toContain('href="https://example.com/"');
    expect(result.email.text).toContain("Ez egy minta értesítés.");
  });

  it("ismeretlen típusra nem dob, hanem unknown-type okot ad (a prototípus-láncot sem fogadja el)", async () => {
    expect(isEmailType("toString")).toBe(false);
    await expect(renderEmailTemplate("toString", brand, noticeProps)).resolves.toEqual({
      ok: false,
      reason: "unknown-type",
    });
    await expect(renderEmailTemplate("order-refunded", brand, {})).resolves.toEqual({
      ok: false,
      reason: "unknown-type",
    });
  });

  it("hibás propsra csak a mezők útvonalát adja vissza, az értéket nem", async () => {
    const result = await renderEmailTemplate("notice", brand, {
      ...noticeProps,
      paragraphs: [],
      action: { label: "Kattints", href: "javascript:alert('vasarlo@example.com')" },
    });

    expect(result).toEqual({
      ok: false,
      reason: "invalid-props",
      paths: expect.arrayContaining(["paragraphs", "action.href"]),
    });
    expect(JSON.stringify(result)).not.toContain("vasarlo@example.com");
  });

  it("a tárgy egy sor és legfeljebb 150 karakter", async () => {
    for (const heading of ["Cím\r\nBcc: x@evil.test", "Cím\nmásodik sor", "x".repeat(151), ""]) {
      await expect(
        renderEmailTemplate("notice", brand, { ...noticeProps, heading }),
      ).resolves.toMatchObject({ ok: false, reason: "invalid-props", paths: ["heading"] });
    }
  });

  it("a notice linkje nem hordozhat tokent query stringben vagy fragmentben", async () => {
    for (const href of [
      "https://example.com/jelszo-visszaallitas?key=titkos-token",
      "https://example.com/fiok#token=titkos-token",
    ]) {
      const result = await renderEmailTemplate("notice", brand, {
        ...noticeProps,
        action: { label: "Új jelszó", href },
      });
      expect(result).toEqual({ ok: false, reason: "invalid-props", paths: ["action.href"] });
      expect(JSON.stringify(result)).not.toContain("titkos-token");
    }
  });

  it("minden regisztrált típus kulcsa idempotencia-kulcsba illeszthető (kisbetű, szám, kötőjel)", () => {
    for (const type of Object.keys(emailTemplates)) {
      expect(type).toMatch(/^[a-z][a-z0-9-]*$/);
    }
  });

  it("a rendelés- és titkot hordozó típusok csak szerveroldalon renderelhetők, payloadból nem (KG-86)", () => {
    for (const type of [
      "order-confirmation",
      "payment-failed",
      "order-shipped",
      "invoice-issued",
      "password-reset",
    ]) {
      expect(isEmailType(type)).toBe(true);
      expect(isPayloadEmailType(type)).toBe(false);
    }
    expect(isPayloadEmailType("notice")).toBe(true);
    expect(isPayloadEmailType("account-welcome")).toBe(true);
    expect(isPayloadEmailType("toString")).toBe(false);
  });
});
