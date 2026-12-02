import { idempotencyKeys, tasks } from "@trigger.dev/sdk";
import { describe, expect, it, vi } from "vitest";

import { buildOrderPaidTriggerOptions, triggerOrderPaidJobs } from "./order-paid-jobs";

describe("triggerOrderPaidJobs", () => {
  it("forward-order taskot indít brand-előtagú idempotencia-kulccsal és rendelésenkénti concurrencyKey-jel", async () => {
    const trigger = vi.fn().mockResolvedValue({ id: "run_1" });

    const results = await triggerOrderPaidJobs({ brandId: "gamer", orderId: 1001 }, { trigger });

    expect(trigger).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveBeenCalledWith(
      "forward-order",
      { brandId: "gamer", orderId: 1001 },
      { idempotencyKey: "forward-order:gamer:1001", concurrencyKey: "gamer:1001" },
    );
    expect(results).toEqual([{ taskId: "forward-order", ok: true, runId: "run_1" }]);
  });

  it("dupla webhook ugyanazt a kulcsot adja (a Trigger.dev ugyanazt a futást adja vissza), más brand mást", () => {
    expect(buildOrderPaidTriggerOptions("forward-order", { brandId: "gamer", orderId: 7 })).toEqual(
      buildOrderPaidTriggerOptions("forward-order", { brandId: "gamer", orderId: 7 }),
    );
    expect(
      buildOrderPaidTriggerOptions("forward-order", { brandId: "masik", orderId: 7 })
        .idempotencyKey,
    ).toBe("forward-order:masik:7");
  });

  it("az indítás hibáját és időtúllépését nem dobja tovább, hanem az eredményben jelzi", async () => {
    const failing = await triggerOrderPaidJobs(
      { brandId: "gamer", orderId: 1 },
      { trigger: vi.fn().mockRejectedValue(new Error("Trigger.dev API 503")) },
    );
    expect(failing).toEqual([
      { taskId: "forward-order", ok: false, reason: "error", message: "Trigger.dev API 503" },
    ]);

    const hanging = await triggerOrderPaidJobs(
      { brandId: "gamer", orderId: 1 },
      { trigger: () => new Promise(() => {}), timeoutMs: 5 },
    );
    expect(hanging).toMatchObject([{ taskId: "forward-order", ok: false, reason: "timeout" }]);
  });

  it("alapból a Trigger.dev SDK-val, globális idempotencia-kulccsal indít", async () => {
    const createKey = vi.spyOn(idempotencyKeys, "create").mockResolvedValue("idem_hashed" as never);
    const triggerTask = vi.spyOn(tasks, "trigger").mockResolvedValue({ id: "run_sdk" } as never);

    try {
      const results = await triggerOrderPaidJobs({ brandId: "gamer", orderId: 42 });

      expect(createKey).toHaveBeenCalledWith("forward-order:gamer:42", { scope: "global" });
      expect(triggerTask).toHaveBeenCalledWith(
        "forward-order",
        { brandId: "gamer", orderId: 42 },
        { idempotencyKey: "idem_hashed", concurrencyKey: "gamer:42" },
      );
      expect(results).toEqual([{ taskId: "forward-order", ok: true, runId: "run_sdk" }]);
    } finally {
      createKey.mockRestore();
      triggerTask.mockRestore();
    }
  });
});
