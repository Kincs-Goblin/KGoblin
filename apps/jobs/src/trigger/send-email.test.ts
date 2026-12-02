import type * as BrandConfig from "@kg/brand-config";
import { AbortTaskRunError, idempotencyKeys, logger } from "@trigger.dev/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createResendClient } from "../adapters/resend/client";
import { createFakeResend, type FakeResend } from "../adapters/resend/fake-resend";
import { reportTaskFailure } from "../adapters/telemetry";
import type { SendEmailDeps, SendEmailPayload } from "../domain/email/send-email";
import {
  runSendEmailTask,
  sendEmailTask,
  triggerSendEmail,
  triggerSendEmailManualRetry,
} from "./send-email";

/** A gamer brand a repóban feladó nélkül van (fail-closed); a tesztek egy része feladót ad hozzá. */
const brandSender = vi.hoisted(() => ({
  current: undefined as
    { name: string; address: string; replyTo: string; apiKeyEnv: string } | undefined,
}));

vi.mock("@kg/brand-config", async (importOriginal) => {
  const actual = await importOriginal<typeof BrandConfig>();
  return {
    ...actual,
    getBrandById: (id: string) => {
      const brand = actual.getBrandById(id);
      return brand && brandSender.current
        ? { ...brand, email: { ...brand.email, sender: brandSender.current } }
        : brand;
    },
  };
});

const API_KEY = "re_test_secret_key";
const ENV = { NODE_ENV: "test", RESEND_GAMER_API_KEY: API_KEY };

const payload: SendEmailPayload = {
  brandId: "gamer",
  type: "notice",
  referenceId: "1001",
  to: "vasarlo@example.com",
  props: {
    preview: "Előnézet: Minta Kalandor rendelése",
    heading: "Szia, Minta Kalandor!",
    paragraphs: ["A 1001-es rendelésed csomagja úton van a Minta utca 1. címre."],
  },
};

/** Ami a címzettről és a tartalomról nem kerülhet logba vagy hibába. */
const PII = [API_KEY, payload.to, "Minta Kalandor", "Minta utca 1."];

let fake: FakeResend;
let runtime: SendEmailDeps;

beforeEach(() => {
  brandSender.current = {
    name: "Minta Shop",
    address: "rendeles@mail.example.com",
    replyTo: "hello@example.com",
    apiKeyEnv: "RESEND_GAMER_API_KEY",
  };
  fake = createFakeResend();
  runtime = {
    createSender: (apiKey) => createResendClient({ apiKey, fetchImpl: fake.fetch }),
    env: ENV,
  };
  vi.spyOn(logger, "info").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function runExpectingError(input: SendEmailPayload = payload): Promise<unknown> {
  return runSendEmailTask(input, runtime).then(
    () => expect.unreachable("Hibát kellett volna dobnia"),
    (error: unknown) => error,
  );
}

describe("runSendEmailTask", () => {
  it("a brand feladójával, reply-to-jával és a regiszter sablonjával küld", async () => {
    const result = await runSendEmailTask(payload, runtime);

    expect(result).toEqual({
      brandId: "gamer",
      type: "notice",
      referenceId: "1001",
      idempotencyKey: "send-email:gamer:notice:1001",
      messageId: "fake_email_1",
    });
    const body = fake.delivered[0]?.request.body;
    expect(body).toMatchObject({
      from: "Minta Shop <rendeles@mail.example.com>",
      to: [payload.to],
      reply_to: "hello@example.com",
      subject: "Szia, Minta Kalandor!",
      tags: [
        { name: "brand", value: "gamer" },
        { name: "email_type", value: "notice" },
      ],
    });
    expect(body?.html).toContain("Minta utca 1.");
    expect(body?.text).toContain("Minta utca 1.");
  });

  it("idempotencia: ugyanaz a kulcs kétszer → egy kézbesítés, ugyanaz az azonosító", async () => {
    const first = await runSendEmailTask(payload, runtime);
    const second = await runSendEmailTask(payload, runtime);

    expect(second.messageId).toBe(first.messageId);
    expect(fake.delivered).toHaveLength(1);
    expect(fake.requests.map((request) => request.headers.get("Idempotency-Key"))).toEqual([
      "send-email:gamer:notice:1001",
      "send-email:gamer:notice:1001",
    ]);
  });

  it("más email-típus vagy rendelés külön kulcsot és külön levelet kap", async () => {
    await runSendEmailTask(payload, runtime);
    await runSendEmailTask({ ...payload, referenceId: "1002" }, runtime);

    expect(fake.delivered).toHaveLength(2);
  });

  it("biztos hiba (kapcsolódás előtt, 429): újrapróbálható AppError, a következő próbálkozás egyszer kézbesít", async () => {
    fake.failNext({ kind: "connect-error" });
    fake.failNext({ kind: "status", status: 429, name: "rate_limit_exceeded" });

    for (const code of ["RESEND.CONNECT_FAILED", "RESEND.RATE_LIMITED"]) {
      const error = await runExpectingError();
      expect(error).not.toBeInstanceOf(AbortTaskRunError);
      expect(error).toMatchObject({ code, retryable: true });
    }
    expect(fake.delivered).toHaveLength(0);

    await expect(runSendEmailTask(payload, runtime)).resolves.toMatchObject({
      messageId: "fake_email_1",
    });
    expect(fake.delivered).toHaveLength(1);
  });

  it("bizonytalan hiba (időtúllépés küldés után, 5xx): AbortTaskRunError, nincs automatikus újrapróba", async () => {
    fake.failNext({ kind: "timeout-after-send" });
    const timeoutError = await runExpectingError();
    expect(timeoutError).toBeInstanceOf(AbortTaskRunError);
    expect((timeoutError as Error).message).toMatch(/^\[EMAIL\.SEND_UNCERTAIN\]/);

    fake.failNext({ kind: "status", status: 500, name: "application_error" });
    const serverError = await runExpectingError({ ...payload, referenceId: "1002" });
    expect(serverError).toBeInstanceOf(AbortTaskRunError);
    expect((serverError as Error).message).toMatch(/^\[EMAIL\.SEND_UNCERTAIN\]/);
  });

  it("kézi újraküldés bizonytalan eset után: ugyanaz a Resend-kulcs, a már kiment levél nem megy ki újra", async () => {
    fake.failNext({ kind: "timeout-after-send" });
    await runExpectingError();
    expect(fake.delivered).toHaveLength(1);

    const retried = await runSendEmailTask(payload, runtime);
    expect(retried.messageId).toBe(fake.delivered[0]?.id);
    expect(fake.delivered).toHaveLength(1);
  });

  it("fail-closed: feladó nélküli brand nem küld (JOB.CONFIG_MISSING), a Resend nem kap kérést", async () => {
    brandSender.current = undefined;

    const error = await runExpectingError();
    expect(error).toBeInstanceOf(AbortTaskRunError);
    expect((error as Error).message).toMatch(/^\[JOB\.CONFIG_MISSING\]/);
    expect(fake.requests).toHaveLength(0);
  });

  it("fail-closed: hiányzó API-kulcs env-változónál sem küld", async () => {
    runtime = { ...runtime, env: { NODE_ENV: "test" } };

    const error = await runExpectingError();
    expect((error as Error).message).toMatch(/^\[JOB\.CONFIG_MISSING\]/);
    expect(fake.requests).toHaveLength(0);
  });

  it("hibás props vagy ismeretlen típus: JOB.INVALID_PAYLOAD küldés nélkül", async () => {
    for (const input of [
      { ...payload, props: { heading: "Cím" } },
      { ...payload, type: "order-confirmation" },
      { ...payload, referenceId: "vasarlo@example.com" },
    ]) {
      const error = await runExpectingError(input);
      expect((error as Error).message).toMatch(/^\[JOB\.INVALID_PAYLOAD\]/);
    }
    expect(fake.requests).toHaveLength(0);
  });
});

describe("send-email log és hibák: nincs címzett, tartalom és kulcs", () => {
  it("siker és minden hibaág után a log, a hiba és a hibajelentés PII-mentes", async () => {
    const logged: unknown[] = [];
    const capture = (...args: unknown[]) => {
      logged.push(args);
    };
    for (const level of ["debug", "log", "info", "warn", "error"] as const) {
      vi.spyOn(logger, level).mockImplementation(capture);
      vi.spyOn(console, level).mockImplementation(capture);
    }

    await runSendEmailTask(payload, runtime);

    const failures = [
      { kind: "connect-error" },
      { kind: "timeout-after-send" },
      {
        kind: "status",
        status: 422,
        name: "invalid_parameter",
        message: `Invalid \`to\` field: ${payload.to}`,
      },
    ] as const;
    const errors: unknown[] = [];
    for (const [index, failure] of failures.entries()) {
      fake.failNext(failure);
      errors.push(await runExpectingError({ ...payload, referenceId: `2${index}` }));
    }
    errors.push(await runExpectingError({ ...payload, props: { heading: "Minta Kalandor" } }));
    brandSender.current = undefined;
    errors.push(await runExpectingError());

    for (const error of errors) {
      reportTaskFailure(error, { taskId: "send-email", runId: "run_1", brandId: "gamer" });
    }

    expect(logged.length).toBeGreaterThan(errors.length);
    const exposed = JSON.stringify([
      logged,
      errors.map((error) =>
        error instanceof Error
          ? { ...error, message: error.message, stack: error.stack, cause: String(error.cause) }
          : error,
      ),
    ]);
    for (const value of PII) {
      expect(exposed).not.toContain(value);
    }
  });
});

describe("triggerSendEmail", () => {
  it("globális send-email:<brand>:<típus>:<referenceId> kulccsal indít; ugyanaz az esemény ugyanazt a kulcsot kapja", async () => {
    const createKeySpy = vi
      .spyOn(idempotencyKeys, "create")
      .mockResolvedValue("idem_hashed_key" as never);
    const triggerSpy = vi
      .spyOn(sendEmailTask, "trigger")
      .mockResolvedValue({ id: "run_test_001" } as never);

    await triggerSendEmail(payload);
    await triggerSendEmail(payload);

    expect(createKeySpy.mock.calls).toEqual([
      ["send-email:gamer:notice:1001", { scope: "global" }],
      ["send-email:gamer:notice:1001", { scope: "global" }],
    ]);
    expect(triggerSpy).toHaveBeenCalledWith(payload, { idempotencyKey: "idem_hashed_key" });
  });

  it("kulcsépítés előtt validál: ismeretlen brand vagy típus nem indul el", async () => {
    const triggerSpy = vi.spyOn(sendEmailTask, "trigger");

    await expect(triggerSendEmail({ ...payload, brandId: "unknown" })).rejects.toMatchObject({
      code: "BRAND.UNKNOWN_ID",
    });
    await expect(triggerSendEmail({ ...payload, type: "nincs-ilyen" })).rejects.toMatchObject({
      code: "JOB.INVALID_PAYLOAD",
    });
    expect(triggerSpy).not.toHaveBeenCalled();
  });

  it("a kézi újrapróba saját Trigger-kulcsot kap rövid TTL-lel", async () => {
    const createKeySpy = vi
      .spyOn(idempotencyKeys, "create")
      .mockResolvedValue("idem_manual" as never);
    const triggerSpy = vi
      .spyOn(sendEmailTask, "trigger")
      .mockResolvedValue({ id: "run_test_002" } as never);

    await triggerSendEmailManualRetry({ ...payload, retryId: "20261202T1000" });

    expect(createKeySpy).toHaveBeenCalledWith("send-email:gamer:notice:1001:manual:20261202T1000", {
      scope: "global",
    });
    expect(triggerSpy).toHaveBeenCalledWith(payload, {
      idempotencyKey: "idem_manual",
      idempotencyKeyTTL: "1h",
    });
    await expect(triggerSendEmailManualRetry({ ...payload, retryId: "a b" })).rejects.toMatchObject(
      { code: "JOB.INVALID_PAYLOAD" },
    );
  });
});
