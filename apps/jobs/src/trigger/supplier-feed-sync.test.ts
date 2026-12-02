import { idempotencyKeys } from "@trigger.dev/sdk";
import { describe, expect, it, vi } from "vitest";

import {
  SUPPLIER_FEED_SYNC_CONCURRENCY,
  supplierFeedSyncTask,
  triggerSupplierFeedSync,
} from "./supplier-feed-sync";

describe("triggerSupplierFeedSync", () => {
  it("érvénytelen payloadra vagy ismeretlen brandre indítás nélkül hibát dob", async () => {
    const triggerSpy = vi.spyOn(supplierFeedSyncTask, "trigger");
    try {
      await expect(
        triggerSupplierFeedSync({ brandId: "gamer", supplierId: "fake", runKey: "" }),
      ).rejects.toMatchObject({ code: "JOB.INVALID_PAYLOAD", retryable: false });
      await expect(
        triggerSupplierFeedSync({ brandId: "nincs", supplierId: "fake", runKey: "r1" }),
      ).rejects.toMatchObject({ code: "BRAND.UNKNOWN_ID", retryable: false });
      expect(triggerSpy).not.toHaveBeenCalled();
    } finally {
      triggerSpy.mockRestore();
    }
  });

  it("futásonkénti globális idempotencia-kulccsal és brand+beszállító concurrencyKey-jel indítja a taskot", async () => {
    const createKeySpy = vi
      .spyOn(idempotencyKeys, "create")
      .mockResolvedValue("idem_hashed_key" as never);
    const triggerSpy = vi
      .spyOn(supplierFeedSyncTask, "trigger")
      .mockResolvedValue({ id: "run_sync_001" } as never);

    try {
      const payload = {
        brandId: "gamer",
        supplierId: "fake",
        runKey: "scheduled-2026-12-02T10:15:00.000Z",
      };
      const handle = await triggerSupplierFeedSync(payload);

      expect(createKeySpy).toHaveBeenCalledWith(
        "supplier-feed-sync:gamer:fake:scheduled-2026-12-02T10:15:00.000Z",
        { scope: "global" },
      );
      expect(triggerSpy).toHaveBeenCalledWith(payload, {
        idempotencyKey: "idem_hashed_key",
        concurrencyKey: "gamer:fake",
      });
      expect(handle).toEqual({ id: "run_sync_001" });
    } finally {
      createKeySpy.mockRestore();
      triggerSpy.mockRestore();
    }
  });
});

describe("supplierFeedSyncTask sorosítás", () => {
  it("kulcsonként és összesen is egy futás (a concurrencyKey nélküli dashboard-futás sem párhuzamos)", () => {
    expect(SUPPLIER_FEED_SYNC_CONCURRENCY).toEqual({ perKey: 1, total: 1 });
  });
});
