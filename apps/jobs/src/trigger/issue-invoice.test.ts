import { AbortTaskRunError, idempotencyKeys } from "@trigger.dev/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { reportTaskFailure } from "../adapters/telemetry";
import {
  issueInvoiceTask,
  triggerIssueInvoice,
  triggerIssueInvoiceManualRetry,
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
  it("dupla esemény ugyanazt az issue-invoice:<brand>:<orderId> globális kulcsot kapja", async () => {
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
      { idempotencyKey: "hashed:issue-invoice:gamer:1001" },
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

  it("a kézi újrapróba külön kulcsot és manualRetry jelzőt kap", async () => {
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
      { idempotencyKey: "hashed:issue-invoice:gamer:1001:manual:20261201-1" },
    );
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
