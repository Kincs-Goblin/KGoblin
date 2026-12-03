import { brands } from "@kg/brand-config";
import { computeWooWebhookSignature } from "@kg/woo-client/webhooks";
import { describe, expect, it, vi } from "vitest";

import { triggerOrderPaidJobs } from "./order-paid-jobs";
import { handleWooWebhookRequest } from "./woo-webhook";

const gamerBrand = brands[0]!;
const otherBrand = { ...structuredClone(gamerBrand), id: "masik" };

const resolveBrand = (id: string) =>
  id === gamerBrand.id ? gamerBrand : id === otherBrand.id ? otherBrand : undefined;

describe("handleWooWebhookRequest", () => {
  it("érvénytelen aláírásra 401-et ad, és nem hívja a revalidate-et", async () => {
    const revalidate = vi.fn();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const secret = "whsec_gamer_secret";

    const request = new Request("http://localhost:3000/api/webhooks/woo/gamer", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-WC-Webhook-Topic": "product.updated",
        "X-WC-Webhook-Signature": "rossz-alairas==",
      },
      body: JSON.stringify({ id: 18, slug: "apexstrike-pro" }),
    });

    const response = await handleWooWebhookRequest(request, "gamer", {
      revalidate,
      resolveBrand,
      env: { WOO_GAMER_WEBHOOK_SECRET: secret },
    });

    expect(response.status).toBe(401);
    expect(revalidate).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith("[woo-webhook] elutasított kérés", {
      brandId: "gamer",
      status: 401,
      code: "WEBHOOK.INVALID_SIGNATURE",
    });
    warnSpy.mockRestore();
  });

  it("egyik brand aláírásával nem fogadja el a másik brand végpontja (401)", async () => {
    const revalidate = vi.fn();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = JSON.stringify({ id: 18, slug: "apexstrike-pro" });
    const sigGamer = await computeWooWebhookSignature(body, "whsec_gamer");

    const request = new Request("http://localhost:3000/api/webhooks/woo/masik", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-WC-Webhook-Topic": "product.updated",
        "X-WC-Webhook-Signature": sigGamer,
      },
      body,
    });

    const response = await handleWooWebhookRequest(request, "masik", {
      revalidate,
      resolveBrand,
      env: {
        WOO_GAMER_WEBHOOK_SECRET: "whsec_gamer",
        WOO_MASIK_WEBHOOK_SECRET: "whsec_masik",
      },
    });

    expect(response.status).toBe(401);
    expect(revalidate).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("érvényes product.updated webhooknál csak a célbrand tagjeit revalidálja idempotensen", async () => {
    const revalidate = vi.fn();
    const body = JSON.stringify({
      id: 18,
      parent_id: 63,
      slug: "apexstrike-pro",
      categories: [{ id: 16, slug: "gamer-periferiak" }],
    });
    const sig = await computeWooWebhookSignature(body, "whsec_gamer");

    const makeReq = () =>
      new Request("http://localhost:3000/api/webhooks/woo/gamer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-WC-Webhook-Topic": "product.updated",
          "X-WC-Webhook-Signature": sig,
        },
        body,
      });

    const first = await handleWooWebhookRequest(makeReq(), "gamer", {
      revalidate,
      resolveBrand,
      env: { WOO_GAMER_WEBHOOK_SECRET: "whsec_gamer" },
    });
    const firstJson = (await first.json()) as { ok: boolean; revalidated: string[] };

    expect(first.status).toBe(200);
    expect(firstJson.ok).toBe(true);
    expect(firstJson.revalidated).toEqual(
      expect.arrayContaining([
        "gamer:catalog",
        "gamer:product-slug:apexstrike-pro",
        "gamer:category:16",
      ]),
    );
    expect(firstJson.revalidated.every((tag) => tag.startsWith("gamer:"))).toBe(true);

    // Ismételt kézbesítés idempotensen ugyanúgy 200
    const second = await handleWooWebhookRequest(makeReq(), "gamer", {
      revalidate,
      resolveBrand,
      env: { WOO_GAMER_WEBHOOK_SECRET: "whsec_gamer" },
    });
    expect(second.status).toBe(200);
    expect(revalidate).toHaveBeenCalledTimes(6);
  });

  it("kategória webhooknál (<brand>:catalog + <brand>:category:<id>) és pingnél helyesen válaszol", async () => {
    const revalidate = vi.fn();
    const catBody = JSON.stringify({ action: "edited_product_cat", arg: 16 });
    const catSig = await computeWooWebhookSignature(catBody, "whsec_gamer");

    const catRes = await handleWooWebhookRequest(
      new Request("http://localhost:3000/api/webhooks/woo/gamer", {
        method: "POST",
        headers: {
          "X-WC-Webhook-Topic": "action.edited_product_cat",
          "X-WC-Webhook-Signature": catSig,
        },
        body: catBody,
      }),
      "gamer",
      { revalidate, resolveBrand, env: { WOO_GAMER_WEBHOOK_SECRET: "whsec_gamer" } },
    );

    expect(catRes.status).toBe(200);
    expect(revalidate).toHaveBeenCalledWith("gamer:catalog");
    expect(revalidate).toHaveBeenCalledWith("gamer:category:16");

    const pingRes = await handleWooWebhookRequest(
      new Request("http://localhost:3000/api/webhooks/woo/gamer", {
        method: "POST",
        body: "webhook_id=1",
      }),
      "gamer",
      { revalidate, resolveBrand, env: { WOO_GAMER_WEBHOOK_SECRET: "whsec_gamer" } },
    );
    expect(pingRes.status).toBe(200);
    expect(revalidate).toHaveBeenCalledTimes(2);
  });

  it("ismeretlen brand esetén 404 BRAND.UNKNOWN_ID választ ad", async () => {
    const revalidate = vi.fn();
    const res = await handleWooWebhookRequest(
      new Request("http://localhost:3000/api/webhooks/woo/nincs", { method: "POST", body: "{}" }),
      "nincs",
      { revalidate, resolveBrand, env: {} },
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ ok: false, code: "BRAND.UNKNOWN_ID" });
    expect(revalidate).not.toHaveBeenCalled();
  });

  it("1 MiB-nál nagyobb törzs esetén 413 WEBHOOK.PAYLOAD_TOO_LARGE választ ad és nem pufferel / revalidál", async () => {
    const revalidate = vi.fn();
    const oversized = "x".repeat(1024 * 1024 + 10);
    const res = await handleWooWebhookRequest(
      new Request("http://localhost:3000/api/webhooks/woo/gamer", {
        method: "POST",
        body: oversized,
      }),
      "gamer",
      { revalidate, resolveBrand, env: { WOO_GAMER_WEBHOOK_SECRET: "whsec_gamer" } },
    );
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ ok: false, code: "WEBHOOK.PAYLOAD_TOO_LARGE" });
    expect(revalidate).not.toHaveBeenCalled();
  });

  it("nem lokális környezetben a seed nyilvános kg_local_ titkát elutasítja, lokálisan elfogadja", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const body = JSON.stringify({ id: 1, slug: "x", categories: [] });
    const secret = "kg_local_gamer_webhook_secret";
    const signature = await computeWooWebhookSignature(body, secret);
    const send = (appEnv: string) =>
      handleWooWebhookRequest(
        new Request("http://localhost:3000/api/webhooks/woo/gamer", {
          method: "POST",
          headers: { "X-WC-Webhook-Topic": "product.updated", "X-WC-Webhook-Signature": signature },
          body,
        }),
        "gamer",
        { revalidate: vi.fn(), resolveBrand, appEnv, env: { WOO_GAMER_WEBHOOK_SECRET: secret } },
      );

    const demoRes = await send("demo");
    expect(demoRes.status).toBe(500);
    expect(await demoRes.json()).toMatchObject({ code: "WEBHOOK.CONFIG_ERROR" });
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(secret);

    expect((await send("local")).status).toBe(200);
    errorSpy.mockRestore();
  });

  it("termék-webhooknál meghívja az onProductChange hookot, hibánál fail-open marad", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const revalidate = vi.fn();
    const onProductChange = vi.fn().mockRejectedValue(new Error("trigger down"));
    const body = JSON.stringify({ id: 42, slug: "billentyuzet", categories: [] });
    const secret = "whsec_gamer";
    const signature = await computeWooWebhookSignature(body, secret);

    const res = await handleWooWebhookRequest(
      new Request("http://localhost:3000/api/webhooks/woo/gamer", {
        method: "POST",
        headers: { "X-WC-Webhook-Topic": "product.updated", "X-WC-Webhook-Signature": signature },
        body,
      }),
      "gamer",
      {
        revalidate,
        onProductChange,
        resolveBrand,
        env: { WOO_GAMER_WEBHOOK_SECRET: secret },
      },
    );

    expect(res.status).toBe(200);
    expect(revalidate).toHaveBeenCalled();
    expect(onProductChange).toHaveBeenCalledWith("gamer", 42);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});

describe("handleWooWebhookRequest: fizetett rendelés → order-paid jobok (KG-73)", () => {
  const secret = "whsec_gamer";
  const env = { WOO_GAMER_WEBHOOK_SECRET: secret, WOO_MASIK_WEBHOOK_SECRET: "whsec_masik" };

  function orderBody(status: string, metaData: Array<{ key: string; value: unknown }> = []) {
    return JSON.stringify({
      id: 1001,
      status,
      currency: "HUF",
      total: "25980",
      billing: { email: "vevo@example.test", phone: "+36301234567" },
      shipping: { address_1: "Fő utca 1." },
      meta_data: metaData,
    });
  }

  async function orderRequest(options: {
    brandPath?: string;
    topic?: string;
    status?: string;
    signWith?: string;
    signature?: string;
    metaData?: Array<{ key: string; value: unknown }>;
  }) {
    const body = orderBody(options.status ?? "processing", options.metaData);
    const signature =
      options.signature ?? (await computeWooWebhookSignature(body, options.signWith ?? secret));
    return new Request(`http://localhost:3000/api/webhooks/woo/${options.brandPath ?? "gamer"}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-WC-Webhook-Topic": options.topic ?? "order.updated",
        "X-WC-Webhook-Signature": signature,
      },
      body,
    });
  }

  it("aláírt, processing állapotú order.created és order.updated webhookra indít, a válaszban jelzi", async () => {
    for (const topic of ["order.created", "order.updated"]) {
      const onOrderPaid = vi
        .fn()
        .mockResolvedValue([{ taskId: "forward-order", ok: true, runId: "run_1" }]);

      const res = await handleWooWebhookRequest(await orderRequest({ topic }), "gamer", {
        revalidate: vi.fn(),
        onOrderPaid,
        resolveBrand,
        env,
      });

      expect(res.status).toBe(200);
      expect(onOrderPaid).toHaveBeenCalledExactlyOnceWith("gamer", 1001, []);
      expect(await res.json()).toMatchObject({
        ok: true,
        topic,
        jobs: [{ taskId: "forward-order", ok: true }],
      });
    }
  });

  it("nem fizetett állapotnál (pending, on-hold, completed, cancelled, refunded) nem indít", async () => {
    for (const status of ["pending", "on-hold", "completed", "cancelled", "refunded", "failed"]) {
      const onOrderPaid = vi.fn();
      const res = await handleWooWebhookRequest(await orderRequest({ status }), "gamer", {
        revalidate: vi.fn(),
        onOrderPaid,
        resolveBrand,
        env,
      });
      expect(res.status).toBe(200);
      expect(onOrderPaid).not.toHaveBeenCalled();
      expect(await res.json()).not.toHaveProperty("jobs");
    }
  });

  it("hibás aláírás, másik brand titka vagy ismeretlen brand esetén nem indít", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onOrderPaid = vi.fn();
    const deps = { revalidate: vi.fn(), onOrderPaid, resolveBrand, env };

    const badSignature = await handleWooWebhookRequest(
      await orderRequest({ signature: "rossz-alairas==" }),
      "gamer",
      deps,
    );
    expect(badSignature.status).toBe(401);

    const otherBrand = await handleWooWebhookRequest(
      await orderRequest({ brandPath: "masik", signWith: secret }),
      "masik",
      deps,
    );
    expect(otherBrand.status).toBe(401);

    const unknownBrand = await handleWooWebhookRequest(
      await orderRequest({ brandPath: "nincs" }),
      "nincs",
      deps,
    );
    expect(unknownBrand.status).toBe(404);

    expect(onOrderPaid).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("dupla webhook ugyanazzal az idempotencia-kulccsal indít (egy futás, egy továbbítás)", async () => {
    const trigger = vi.fn().mockResolvedValue({ id: "run_same" });
    const deps = {
      revalidate: vi.fn(),
      onOrderPaid: (brandId: string, orderId: number) =>
        triggerOrderPaidJobs({ brandId, orderId }, { trigger }),
      resolveBrand,
      env,
    };

    await handleWooWebhookRequest(await orderRequest({ topic: "order.created" }), "gamer", deps);
    await handleWooWebhookRequest(await orderRequest({ topic: "order.updated" }), "gamer", deps);

    // Webhookonként két task (forward-order, send-order-confirmation), mindkét webhookon ugyanazokkal a kulcsokkal.
    expect(trigger).toHaveBeenCalledTimes(4);
    expect(trigger.mock.calls.slice(0, 2)).toEqual(trigger.mock.calls.slice(2));
    expect(trigger.mock.calls.map((call) => call[2].idempotencyKey)).toEqual([
      "forward-order:gamer:1001",
      "send-order-confirmation:gamer:1001",
      "forward-order:gamer:1001",
      "send-order-confirmation:gamer:1001",
    ]);
  });

  it("a task saját állapot-metájával érkező webhook nem indítja újra a send-order-confirmation-t (nincs hurok)", async () => {
    const trigger = vi.fn().mockResolvedValue({ id: "run_1" });
    const deps = {
      revalidate: vi.fn(),
      onOrderPaid: (brandId: string, orderId: number, metaKeys: string[]) =>
        triggerOrderPaidJobs({ brandId, orderId }, { trigger }, { metaKeys }),
      resolveBrand,
      env,
    };

    for (const value of ["sending", "not_sent", "sent"]) {
      trigger.mockClear();
      const res = await handleWooWebhookRequest(
        await orderRequest({ metaData: [{ key: "kg_email_order_confirmation", value }] }),
        "gamer",
        deps,
      );

      expect(res.status).toBe(200);
      expect(trigger.mock.calls.map((call) => call[0])).toEqual(["forward-order"]);
    }
  });

  it("a task-indítás hibájánál is 200 (fail-open), hibanaplóval, vásárlói adat nélkül", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    for (const onOrderPaid of [
      vi
        .fn()
        .mockResolvedValue([
          { taskId: "forward-order", ok: false, reason: "error", message: "Trigger.dev API 503" },
        ]),
      vi.fn().mockRejectedValue(new Error("váratlan")),
    ]) {
      const res = await handleWooWebhookRequest(await orderRequest({}), "gamer", {
        revalidate: vi.fn(),
        onOrderPaid,
        resolveBrand,
        env,
      });
      expect(res.status).toBe(200);
    }

    expect(errorSpy).toHaveBeenCalledWith("[woo-webhook] order-paid task indítása sikertelen", {
      code: "JOBS.TRIGGER_FAILED",
      brandId: "gamer",
      orderId: 1001,
      taskId: "forward-order",
      reason: "error",
      message: "Trigger.dev API 503",
    });
    expect(errorSpy).toHaveBeenCalledWith(
      "[woo-webhook] order-paid jobok indítása sikertelen",
      expect.objectContaining({ code: "JOBS.TRIGGER_FAILED", orderId: 1001 }),
    );
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).not.toContain("vevo@example.test");
    expect(logged).not.toContain("+36301234567");
    expect(logged).not.toContain("Fő utca");
    errorSpy.mockRestore();
  });

  it("termék-webhook nem indít rendelés-jobot", async () => {
    const onOrderPaid = vi.fn();
    const body = JSON.stringify({ id: 42, slug: "x", status: "processing", categories: [] });
    const res = await handleWooWebhookRequest(
      new Request("http://localhost:3000/api/webhooks/woo/gamer", {
        method: "POST",
        headers: {
          "X-WC-Webhook-Topic": "product.updated",
          "X-WC-Webhook-Signature": await computeWooWebhookSignature(body, secret),
        },
        body,
      }),
      "gamer",
      { revalidate: vi.fn(), onOrderPaid, resolveBrand, env },
    );
    expect(res.status).toBe(200);
    expect(onOrderPaid).not.toHaveBeenCalled();
  });
});
