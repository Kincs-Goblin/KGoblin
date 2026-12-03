import { idempotencyKeys, tasks } from "@trigger.dev/sdk";
import { describe, expect, it, vi } from "vitest";

import {
  buildOrderPaidTriggerOptions,
  selectOrderPaidTasks,
  triggerOrderPaidJobs,
} from "./order-paid-jobs";

describe("triggerOrderPaidJobs", () => {
  it("forward-order és send-order-confirmation taskot indít brand-előtagú idempotencia-kulccsal és rendelésenkénti concurrencyKey-jel", async () => {
    const trigger = vi.fn().mockResolvedValue({ id: "run_1" });

    const results = await triggerOrderPaidJobs({ brandId: "gamer", orderId: 1001 }, { trigger });

    expect(trigger).toHaveBeenCalledTimes(2);
    expect(trigger).toHaveBeenCalledWith(
      "forward-order",
      { brandId: "gamer", orderId: 1001 },
      { idempotencyKey: "forward-order:gamer:1001", concurrencyKey: "gamer:1001" },
    );
    // KG-86: a payload csak hivatkozás, a címzettet és a tartalmat a task a Woo-ból olvassa.
    expect(trigger).toHaveBeenCalledWith(
      "send-order-confirmation",
      { brandId: "gamer", orderId: 1001 },
      { idempotencyKey: "send-order-confirmation:gamer:1001", concurrencyKey: "gamer:1001" },
    );
    expect(results).toEqual([
      { taskId: "forward-order", ok: true, runId: "run_1" },
      { taskId: "send-order-confirmation", ok: true, runId: "run_1" },
    ]);
  });

  it("az állapot-metával (bármilyen értékkel) rendelkező rendelésre a send-order-confirmation nem indul újra", async () => {
    for (const metaKeys of [
      ["kg_email_order_confirmation"],
      ["kg_forward_status", "kg_email_order_confirmation"],
    ]) {
      const trigger = vi.fn().mockResolvedValue({ id: "run_1" });

      const results = await triggerOrderPaidJobs(
        { brandId: "gamer", orderId: 1001 },
        { trigger },
        { metaKeys },
      );

      expect(trigger).toHaveBeenCalledExactlyOnceWith(
        "forward-order",
        { brandId: "gamer", orderId: 1001 },
        { idempotencyKey: "forward-order:gamer:1001", concurrencyKey: "gamer:1001" },
      );
      expect(results).toEqual([{ taskId: "forward-order", ok: true, runId: "run_1" }]);
    }
  });

  it("más meta-kulcs (pl. a forward-order saját metája) nem szűri a taskokat", () => {
    expect(selectOrderPaidTasks(["kg_forward_status", "_billing_is_company"])).toEqual([
      "forward-order",
      "send-order-confirmation",
    ]);
    expect(selectOrderPaidTasks()).toEqual(["forward-order", "send-order-confirmation"]);
  });

  it("egyik task indításának hibája nem akadályozza a másikat", async () => {
    const trigger = vi.fn(async (taskId: string) => {
      if (taskId === "forward-order") throw new Error("Trigger.dev API 503");
      return { id: "run_email" };
    });

    const results = await triggerOrderPaidJobs({ brandId: "gamer", orderId: 1 }, { trigger });

    expect(results).toEqual([
      { taskId: "forward-order", ok: false, reason: "error", message: "Trigger.dev API 503" },
      { taskId: "send-order-confirmation", ok: true, runId: "run_email" },
    ]);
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
      {
        taskId: "send-order-confirmation",
        ok: false,
        reason: "error",
        message: "Trigger.dev API 503",
      },
    ]);

    const hanging = await triggerOrderPaidJobs(
      { brandId: "gamer", orderId: 1 },
      { trigger: () => new Promise(() => {}), timeoutMs: 5 },
    );
    expect(hanging).toMatchObject([
      { taskId: "forward-order", ok: false, reason: "timeout" },
      { taskId: "send-order-confirmation", ok: false, reason: "timeout" },
    ]);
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
      expect(createKey).toHaveBeenCalledWith("send-order-confirmation:gamer:42", {
        scope: "global",
      });
      expect(results).toEqual([
        { taskId: "forward-order", ok: true, runId: "run_sdk" },
        { taskId: "send-order-confirmation", ok: true, runId: "run_sdk" },
      ]);
    } finally {
      createKey.mockRestore();
      triggerTask.mockRestore();
    }
  });
});
