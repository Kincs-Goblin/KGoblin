import { AbortTaskRunError, idempotencyKeys } from "@trigger.dev/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBillingoClient } from "../adapters/billingo/client";
import { createFakeBillingoServer } from "../adapters/billingo/fake-server";
import { reportTaskFailure } from "../adapters/telemetry";
import { getBrandBillingoConfig } from "../domain/env";
import { AppError } from "../domain/errors";
import { INVOICE_META, INVOICE_STATUS } from "../domain/invoice/issue-invoice";
import { buildOrder, createFakeWoo } from "../domain/invoice/testing";
import {
  handleTaskError,
  ISSUE_INVOICE_CONCURRENCY,
  issueInvoiceTask,
  MANUAL_RETRY_IDEMPOTENCY_TTL,
  runIssueInvoiceTask,
  triggerIssueInvoice,
  triggerIssueInvoiceManualRetry,
  type IssueInvoiceRuntime,
} from "./issue-invoice";

afterEach(() => {
  vi.restoreAllMocks();
});

function mockTrigger() {
  const createKeySpy = vi
    .spyOn(idempotencyKeys, "create")
    .mockImplementation(async (key) => `hashed:${String(key)}` as never);
  const triggerSpy = vi
    .spyOn(issueInvoiceTask, "trigger")
    .mockResolvedValue({ id: "run_invoice_001" } as never);
  return { createKeySpy, triggerSpy };
}

describe("triggerIssueInvoice", () => {
  it("dupla esemény ugyanazt az issue-invoice:<brand>:<orderId> globális kulcsot és rendelésenkénti concurrencyKey-t kapja", async () => {
    const { createKeySpy, triggerSpy } = mockTrigger();

    await triggerIssueInvoice({ brandId: "gamer", orderId: 1001 });
    await triggerIssueInvoice({ brandId: "gamer", orderId: 1001 });

    expect(createKeySpy).toHaveBeenNthCalledWith(1, "issue-invoice:gamer:1001", {
      scope: "global",
    });
    expect(createKeySpy).toHaveBeenNthCalledWith(2, "issue-invoice:gamer:1001", {
      scope: "global",
    });
    expect(triggerSpy).toHaveBeenCalledWith(
      { brandId: "gamer", orderId: 1001 },
      { idempotencyKey: "hashed:issue-invoice:gamer:1001", concurrencyKey: "gamer:1001" },
    );
  });

  it("érvénytelen payloadra és ismeretlen brandre kulcsépítés előtt megáll", async () => {
    const { createKeySpy } = mockTrigger();

    await expect(triggerIssueInvoice({ brandId: "gamer", orderId: 0 })).rejects.toMatchObject({
      code: "JOB.INVALID_PAYLOAD",
    });
    await expect(triggerIssueInvoice({ brandId: "Gamer", orderId: 1 })).rejects.toMatchObject({
      code: "BRAND.UNKNOWN_ID",
    });
    expect(createKeySpy).not.toHaveBeenCalled();
  });

  it("a kézi újrapróba külön kulcsot, TTL-t, manualRetry jelzőt és ugyanazt a concurrencyKey-t kapja", async () => {
    const { createKeySpy, triggerSpy } = mockTrigger();

    await triggerIssueInvoiceManualRetry({
      brandId: "gamer",
      orderId: 1001,
      retryId: "20261201-1",
    });

    expect(createKeySpy).toHaveBeenCalledWith("issue-invoice:gamer:1001:manual:20261201-1", {
      scope: "global",
    });
    expect(triggerSpy).toHaveBeenCalledWith(
      { brandId: "gamer", orderId: 1001, manualRetry: true },
      {
        idempotencyKey: "hashed:issue-invoice:gamer:1001:manual:20261201-1",
        idempotencyKeyTTL: MANUAL_RETRY_IDEMPOTENCY_TTL,
        concurrencyKey: "gamer:1001",
      },
    );
  });

  it("a task rendelésenként és összesen is egyetlen futást enged (a kulcs nélküli dashboard-futást is sorosítja)", () => {
    expect(ISSUE_INVOICE_CONCURRENCY).toEqual({ perKey: 1, total: 1 });
  });
});

describe("runIssueInvoiceTask: hibák átalakítása", () => {
  function runtimeFor(order = buildOrder()) {
    const server = createFakeBillingoServer();
    const woo = createFakeWoo(order);
    const runtime: IssueInvoiceRuntime = {
      createWoo: () => woo.port,
      createBillingo: () => ({
        billingo: createBillingoClient({
          apiKey: server.apiKey,
          baseUrl: "https://billingo.test/v3",
          fetchImpl: server.fetch,
        }),
        blockId: 4242,
      }),
      sleep: async () => undefined,
    };
    return { server, woo, runtime };
  }

  it("sikeres kiállításnál az eredményt adja vissza", async () => {
    const { server, runtime } = runtimeFor();

    const result = await runIssueInvoiceTask({ brandId: "gamer", orderId: 1001 }, runtime);

    expect(result.outcome).toBe("created");
    expect(server.documents).toHaveLength(1);
  });

  it("bizonytalan kiállításnál AbortTaskRunError-t dob [INVOICE.UNCERTAIN] előtaggal (nincs Trigger.dev újrapróba)", async () => {
    const { server, runtime } = runtimeFor();
    server.failNext("POST /documents", { kind: "network" });

    const error = await runIssueInvoiceTask({ brandId: "gamer", orderId: 1001 }, runtime).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(AbortTaskRunError);
    expect((error as Error).message).toMatch(/^\[INVOICE\.UNCERTAIN\] /);
  });

  it("újrapróbálható hibát (pl. kapcsolódási hiba) változatlanul továbbdob, hogy a Trigger.dev backoffal újrapróbálja", async () => {
    const { server, runtime } = runtimeFor();
    server.failNext("POST /documents", { kind: "connect" });

    await expect(
      runIssueInvoiceTask({ brandId: "gamer", orderId: 1001 }, runtime),
    ).rejects.toMatchObject({ code: "BILLINGO.CONNECT_FAILED", retryable: true });
  });

  it("Billingo-konfiguráció nélküli brandnél JOB.CONFIG_MISSING-gel leáll", async () => {
    const { runtime } = runtimeFor();
    const unconfigured: IssueInvoiceRuntime = {
      ...runtime,
      createBillingo: (brand) => {
        getBrandBillingoConfig(brand, {});
        throw new Error("nem érhető el");
      },
    };

    await expect(
      runIssueInvoiceTask({ brandId: "gamer", orderId: 1001 }, unconfigured),
    ).rejects.toThrowError(/^\[JOB\.CONFIG_MISSING\] /);
  });

  it("kézi újrapróba invoice_uncertain rendelésre, ha a Billingóban nincs számla: létrehozza", async () => {
    const { server, woo, runtime } = runtimeFor(
      buildOrder({
        meta_data: [
          { id: 1, key: "_billing_is_company", value: "no" },
          { id: 9, key: INVOICE_META.status, value: INVOICE_STATUS.uncertain },
        ],
      }),
    );

    await expect(
      runIssueInvoiceTask({ brandId: "gamer", orderId: 1001 }, runtime),
    ).rejects.toThrowError(/^\[INVOICE\.UNCERTAIN\] /);
    const manual = await runIssueInvoiceTask(
      { brandId: "gamer", orderId: 1001, manualRetry: true },
      runtime,
    );

    expect(manual.outcome).toBe("created");
    expect(server.documents).toHaveLength(1);
    expect(woo.meta(INVOICE_META.status)).toBe(INVOICE_STATUS.issued);
  });

  it("handleTaskError: nem újrapróbálható AppError → AbortTaskRunError, minden más változatlan", () => {
    expect(() => handleTaskError(new AppError("INVOICE.TOTAL_MISMATCH"))).toThrowError(
      AbortTaskRunError,
    );
    const retryable = new AppError("BILLINGO.UNAVAILABLE");
    expect(() => handleTaskError(retryable)).toThrow(retryable);
    const unknown = new Error("váratlan");
    expect(() => handleTaskError(unknown)).toThrow(unknown);
  });
});

describe("issue-invoice riasztás", () => {
  it("az invoice_uncertain leállás a hibakóddal, PII nélkül jut a reportTaskFailure-be", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    reportTaskFailure(
      new AbortTaskRunError(
        "[INVOICE.UNCERTAIN] A Billingo-számla kiállításának eredménye bizonytalan; kézi ellenőrzés szükséges.",
      ),
      { taskId: "issue-invoice", runId: "run_1", brandId: "gamer" },
    );

    const logged = JSON.parse(String(errorSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(logged).toEqual({
      level: "error",
      taskId: "issue-invoice",
      runId: "run_1",
      brandId: "gamer",
      code: "INVOICE.UNCERTAIN",
      retryable: false,
    });
  });
});
