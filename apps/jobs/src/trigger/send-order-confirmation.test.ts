import type * as BrandConfig from "@kg/brand-config";
import { AbortTaskRunError, logger } from "@trigger.dev/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createResendClient } from "../adapters/resend/client";
import { createFakeResend, type FakeResend } from "../adapters/resend/fake-resend";
import {
  ORDER_CONFIRMATION_META,
  mapOrderToConfirmationProps,
} from "../domain/email/order-confirmation";
import { buildOrder, createFakeWoo, wooCouponLine } from "../domain/invoice/testing";
import {
  SEND_ORDER_CONFIRMATION_CONCURRENCY,
  runSendOrderConfirmationTask,
  sendOrderConfirmationTask,
  type SendOrderConfirmationRuntime,
} from "./send-order-confirmation";

type TestSender = { name: string; address: string; replyTo: string; apiKeyEnv: string };

/** A gamer brand a repóban feladó nélkül van (a mai alapállapot); a tesztek többsége feladót ad hozzá. */
const brandSender = vi.hoisted(() => ({ current: undefined as TestSender | undefined }));

vi.mock("@kg/brand-config", async (importOriginal) => {
  const actual = await importOriginal<typeof BrandConfig>();
  return {
    ...actual,
    getBrandById: (id: string) => {
      const brand = actual.getBrandById(id);
      if (!brand) return undefined;
      const sender = brandSender.current;
      return { ...brand, email: sender ? { ...brand.email, sender } : brand.email };
    },
  };
});

const API_KEY = "re_test_secret_key";
const payload = { brandId: "gamer", orderId: 1001 };

/** A buildOrder vásárlójának adatai: nem kerülhetnek logba és hibaüzenetbe. */
const PII = [API_KEY, "janos@example.test", "Kovács", "Fő utca 1.", "+36301234567"];

/** Az `Intl` pénzformázás (nem törő) szóközeit sima szóközre cseréli az összevetéshez. */
const normalizeSpaces = (value: string) => value.replace(/[\u00a0\u202f]/g, " ");

let fake: FakeResend;
let woo: ReturnType<typeof createFakeWoo>;
let runtime: SendOrderConfirmationRuntime;
let createWoo: ReturnType<typeof vi.fn<SendOrderConfirmationRuntime["createWoo"]>>;
let logs: unknown[];

function setup(order = buildOrder(), env: NodeJS.ProcessEnv = { RESEND_GAMER_API_KEY: API_KEY }) {
  woo = createFakeWoo(order);
  createWoo = vi.fn<SendOrderConfirmationRuntime["createWoo"]>(() => woo.port);
  runtime = {
    createWoo,
    email: {
      createSender: (apiKey) => createResendClient({ apiKey, fetchImpl: fake.fetch }),
      env,
    },
  };
}

beforeEach(() => {
  brandSender.current = {
    name: "Minta Shop",
    address: "rendeles@mail.example.com",
    replyTo: "hello@example.com",
    apiKeyEnv: "RESEND_GAMER_API_KEY",
  };
  fake = createFakeResend();
  logs = [];
  for (const level of ["info", "warn", "error"] as const) {
    vi.spyOn(logger, level).mockImplementation((...args: unknown[]) => {
      logs.push(args);
    });
  }
  setup();
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function runExpectingError(): Promise<unknown> {
  return runSendOrderConfirmationTask(payload, runtime).then(
    () => expect.unreachable("Hibát kellett volna dobnia"),
    (error: unknown) => error,
  );
}

function expectAbort(error: unknown, code: string) {
  expect(error).toBeInstanceOf(AbortTaskRunError);
  expect((error as Error).message).toContain(`[${code}]`);
}

describe("runSendOrderConfirmationTask", () => {
  it("a Woo-rendelésből renderel, a számlázási címre küld, és a metában rögzíti", async () => {
    const result = await runSendOrderConfirmationTask(payload, runtime);

    expect(result).toEqual({
      brandId: "gamer",
      orderId: 1001,
      outcome: "sent",
      messageId: "fake_email_1",
    });
    expect(fake.delivered).toHaveLength(1);
    const request = fake.delivered[0]!.request;
    expect(request.headers.get("Idempotency-Key")).toBe("send-email:gamer:order-confirmation:1001");
    expect(request.body.to).toEqual(["janos@example.test"]);
    expect(request.body.subject).toBe("Megkaptuk a rendelésed (#1001)");
    const text = normalizeSpaces(String(request.body.text));
    for (const value of ["Gamer egérpad × 1 db", "9990 Ft", "1490 Ft", "11 480 Ft"]) {
      expect(text).toContain(value);
    }
    expect(woo.updates.map((update) => update.meta_data)).toEqual([
      [{ key: ORDER_CONFIRMATION_META, value: "sending" }],
      [{ key: ORDER_CONFIRMATION_META, value: "sent" }],
    ]);
  });

  it("feladó nélküli brandnél (mai alapállapot) nem hívja a Woo-t és nem küld, hiba nélkül", async () => {
    brandSender.current = undefined;

    const result = await runSendOrderConfirmationTask(payload, runtime);

    expect(result).toEqual({ brandId: "gamer", orderId: 1001, outcome: "skipped_not_configured" });
    expect(createWoo).not.toHaveBeenCalled();
    expect(fake.requests).toHaveLength(0);
  });

  it("feladóval, de hiányzó API-kulccsal megáll (JOB.CONFIG_MISSING), a metát nem írja", async () => {
    setup(buildOrder(), {});

    expectAbort(await runExpectingError(), "JOB.CONFIG_MISSING");
    expect(woo.updates).toEqual([]);
  });

  it("ismételt futás (pl. újra beérkező webhook, Replay) a sent meta után nem küld újra", async () => {
    await runSendOrderConfirmationTask(payload, runtime);
    const again = await runSendOrderConfirmationTask(payload, runtime);

    expect(again.outcome).toBe("already_sent");
    expect(fake.delivered).toHaveLength(1);
  });

  it("sending meta mellett (korábbi futás küldés közben állt le) nem küld, hanem bizonytalan hibával riaszt", async () => {
    setup(buildOrder({ meta_data: [{ key: ORDER_CONFIRMATION_META, value: "sending" }] }));

    expectAbort(await runExpectingError(), "EMAIL.SEND_UNCERTAIN");
    expect(fake.requests).toHaveLength(0);
  });

  it("biztosan el nem ment levélnél not_sent a meta, újrapróbálható, és a következő kísérlet elküldi", async () => {
    fake.failNext({ kind: "connect-error" });

    const error = await runExpectingError();
    expect(error).not.toBeInstanceOf(AbortTaskRunError);
    expect(woo.meta(ORDER_CONFIRMATION_META)).toBe("not_sent");

    const retried = await runSendOrderConfirmationTask(payload, runtime);
    expect(retried.outcome).toBe("sent");
    expect(fake.delivered).toHaveLength(1);
  });

  it("tartós, nem újrapróbálható Resend-hiba (403, nem hitelesített domain): not_sent, AbortTaskRunError", async () => {
    // Újraindítási hurok ellen a web nem indít új futást, ha a webhook rendelésén már van állapot-meta
    // (`order-paid-jobs` `ORDER_PAID_TASK_STATE_META`); a javítás után a kézi út a Replay.
    fake.failNext({ kind: "status", status: 403, name: "validation_error" });

    expectAbort(await runExpectingError(), "RESEND.AUTH_FAILED");
    expect(woo.meta(ORDER_CONFIRMATION_META)).toBe("not_sent");
    expect(fake.delivered).toHaveLength(0);

    const replayed = await runSendOrderConfirmationTask(payload, runtime);
    expect(replayed.outcome).toBe("sent");
    expect(fake.delivered).toHaveLength(1);
  });

  it("küldés utáni időtúllépésnél a sending meta marad, és a következő futás sem küld újra", async () => {
    fake.failNext({ kind: "timeout-after-send" });

    expectAbort(await runExpectingError(), "EMAIL.SEND_UNCERTAIN");
    expect(woo.meta(ORDER_CONFIRMATION_META)).toBe("sending");

    expectAbort(await runExpectingError(), "EMAIL.SEND_UNCERTAIN");
    expect(fake.delivered).toHaveLength(1);
  });

  it("a sikeres küldés után a sent jelölés hibája nem buktatja a futást", async () => {
    woo.failNextUpdateWhen((input) => input.meta_data?.[0]?.value === "sent");

    const result = await runSendOrderConfirmationTask(payload, runtime);

    expect(result.outcome).toBe("sent");
    expect(fake.delivered).toHaveLength(1);
  });

  it("Woo-kiesésnél a rendelés olvasásakor újrapróbálható, küldés nélkül", async () => {
    woo.failNextGets(1);

    const error = await runExpectingError();
    expect(error).not.toBeInstanceOf(AbortTaskRunError);
    expect(fake.requests).toHaveLength(0);
  });

  it("nem létező rendelésnél EMAIL.ORDER_NOT_FOUND", async () => {
    setup(buildOrder({ id: 9999 }));

    expectAbort(await runExpectingError(), "EMAIL.ORDER_NOT_FOUND");
  });

  it("a küldés előkészítésének váratlan (nem AppError) hibája nem hagy sending metát", async () => {
    runtime.email.createSender = () => {
      throw new Error("váratlan hiba a küldő kliensben");
    };

    expectAbort(await runExpectingError(), "APP.UNEXPECTED");
    expect(woo.updates).toEqual([]);
    expect(woo.meta(ORDER_CONFIRMATION_META)).toBeUndefined();
  });

  it("409 concurrent_idempotent_requests (egy korábbi kérés még fut): a sending marad, nincs not_sent", async () => {
    fake.failNext({ kind: "status", status: 409, name: "concurrent_idempotent_requests" });

    const error = await runExpectingError();
    expect(error).not.toBeInstanceOf(AbortTaskRunError);
    expect(woo.meta(ORDER_CONFIRMATION_META)).toBe("sending");

    // A Trigger.dev-újrapróba a sending metát látja, és küldés nélkül bizonytalan hibával áll meg.
    expectAbort(await runExpectingError(), "EMAIL.SEND_UNCERTAIN");
    expect(fake.delivered).toHaveLength(0);
  });

  it("üres számlázási címnél EMAIL.ORDER_INVALID, a metát nem írja (a cím kötelező)", async () => {
    const order = buildOrder();
    setup({
      ...order,
      billing: {
        ...order.billing!,
        first_name: "",
        last_name: "",
        address_1: "",
        address_2: "",
        city: "",
        postcode: "",
        country: "",
      },
    });

    expectAbort(await runExpectingError(), "EMAIL.ORDER_INVALID");
    expect(woo.updates).toEqual([]);
  });

  it("közben lemondott rendelésnek nem küld, hiba nélkül", async () => {
    setup(buildOrder({ status: "cancelled" }));

    const result = await runSendOrderConfirmationTask(payload, runtime);
    expect(result.outcome).toBe("skipped_status");
    expect(fake.requests).toHaveLength(0);
  });

  it("hiányzó vásárlói email-címnél EMAIL.ORDER_INVALID, a metát nem írja", async () => {
    const order = buildOrder();
    setup({ ...order, billing: { ...order.billing!, email: "" } });

    expectAbort(await runExpectingError(), "EMAIL.ORDER_INVALID");
    expect(woo.updates).toEqual([]);
  });

  it("érvénytelen payloadra JOB.INVALID_PAYLOAD", async () => {
    const error = await runSendOrderConfirmationTask(
      { brandId: "gamer", orderId: -1 },
      runtime,
    ).catch((caught: unknown) => caught);
    expectAbort(error, "JOB.INVALID_PAYLOAD");
  });

  it("a logba és a hibaüzenetbe nem kerül személyes adat vagy kulcs", async () => {
    await runSendOrderConfirmationTask(payload, runtime);
    fake.failNext({ kind: "timeout-after-send" });
    setup(buildOrder());
    const error = await runExpectingError();

    const serialized = JSON.stringify([logs, String(error)]);
    for (const value of PII) expect(serialized).not.toContain(value);
  });

  it("rendelésenként és összesen is sorosított", () => {
    expect(SEND_ORDER_CONFIRMATION_CONCURRENCY).toEqual({ perKey: 1, total: 1 });
    expect(sendOrderConfirmationTask.id).toBe("send-order-confirmation");
  });
});

describe("mapOrderToConfirmationProps", () => {
  it("kedvezményt, díjat, szállítási címet és fizetési módot a Woo-adatból képez", async () => {
    const { getBrandById } = await vi.importActual<typeof BrandConfig>("@kg/brand-config");
    const order = buildOrder({
      discount_total: "787.401575",
      discount_tax: "212.598425",
      coupon_lines: [wooCouponLine(5, "GOBLIN", 1000)],
      fee_lines: [
        { id: 7, name: "Utánvét díja", total: "393.700787", total_tax: "106.299213", taxes: [] },
      ],
      shipping: {
        first_name: "Éva",
        last_name: "Minta",
        address_1: "Próba köz 2.",
        postcode: "6720",
        city: "Szeged",
        country: "HU",
      },
      payment_method_title: "Bankkártya (Barion)",
    });

    const props = JSON.parse(
      normalizeSpaces(JSON.stringify(mapOrderToConfirmationProps(order, getBrandById("gamer")!))),
    ) as unknown;

    expect(props).toMatchObject({
      orderNumber: "1001",
      firstName: "János",
      items: [{ name: "Gamer egérpad", quantity: 1, total: "9990 Ft" }],
      subtotal: "9990 Ft",
      discount: "-1000 Ft",
      shipping: { method: "Házhozszállítás (GLS)", total: "1490 Ft" },
      fees: [{ name: "Utánvét díja", total: "500 Ft" }],
      total: "11 480 Ft",
      paymentMethod: "Bankkártya (Barion)",
      billingAddress: ["János Kovács", "1011 Budapest", "Fő utca 1.", "2. emelet", "Magyarország"],
      shippingAddress: ["Éva Minta", "6720 Szeged", "Próba köz 2.", "Magyarország"],
    });
  });

  it("üres kedvezmény-adórésznél sincs NaN: a kedvezmény a nettó részből formázódik", async () => {
    const { getBrandById } = await vi.importActual<typeof BrandConfig>("@kg/brand-config");
    const order = buildOrder({ discount_total: "1000", discount_tax: "" });

    const { discount } = mapOrderToConfirmationProps(order, getBrandById("gamer")!);

    expect(discount && normalizeSpaces(discount)).toBe("-1000 Ft");
  });

  it("sortörést és túl hosszú nevet egy sorra vág, nem buktatja a sémát", async () => {
    const { getBrandById } = await vi.importActual<typeof BrandConfig>("@kg/brand-config");
    const order = buildOrder();
    order.line_items[0]!.name = `Sor\r\nmásik ${"x".repeat(300)}`;

    const [item] = mapOrderToConfirmationProps(order, getBrandById("gamer")!).items;

    expect(item!.name).not.toMatch(/[\r\n]/);
    expect(item!.name.length).toBeLessThanOrEqual(200);
  });
});
