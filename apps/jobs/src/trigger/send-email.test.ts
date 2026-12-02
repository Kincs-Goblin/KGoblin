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

type TestSender = { name: string; address: string; replyTo: string; apiKeyEnv: string };

/**
 * A gamer brand a repóban feladó nélkül van (fail-closed); a tesztek egy része feladót ad hozzá. A `masodik` egy
 * második, tesztbeli brand (a gamer másolata) a brand-elkülönítéshez.
 */
const brandSender = vi.hoisted(() => ({
  current: undefined as TestSender | undefined,
  masodik: undefined as TestSender | undefined,
}));

vi.mock("@kg/brand-config", async (importOriginal) => {
  const actual = await importOriginal<typeof BrandConfig>();
  return {
    ...actual,
    getBrandById: (id: string) => {
      const brand = actual.getBrandById(id === "masodik" ? "gamer" : id);
      if (!brand) return undefined;
      const sender = id === "masodik" ? brandSender.masodik : brandSender.current;
      return { ...brand, id, email: sender ? { ...brand.email, sender } : brand.email };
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

/** Az `Error`-láncot (a beágyazott `cause`-t is) és az `AppError` mezőit is szerializálja. */
function serializeError(error: unknown, depth = 0): unknown {
  if (!(error instanceof Error) || depth > 5) return String(error);
  return {
    ...error,
    name: error.name,
    message: error.message,
    stack: error.stack,
    cause: serializeError(error.cause, depth + 1),
  };
}

let fake: FakeResend;
let runtime: SendEmailDeps;

beforeEach(() => {
  brandSender.current = {
    name: "Minta Shop",
    address: "rendeles@mail.example.com",
    replyTo: "hello@example.com",
    apiKeyEnv: "RESEND_GAMER_API_KEY",
  };
  brandSender.masodik = undefined;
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

async function runExpectingError(
  input: SendEmailPayload = payload,
  options: { isReplay?: boolean } = {},
): Promise<unknown> {
  return runSendEmailTask(input, runtime, options).then(
    () => expect.unreachable("Hibát kellett volna dobnia"),
    (error: unknown) => error,
  );
}

function throwingSender(): SendEmailDeps["createSender"] {
  return () => {
    throw new Error(`sablonhiba: ${payload.to}`, { cause: new Error("Minta utca 1.") });
  };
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

  it("újraküldés bizonytalan eset után (24 órán belül): ugyanaz a Resend-kulcs, a már kiment levél nem megy ki újra", async () => {
    fake.failNext({ kind: "timeout-after-send" });
    await runExpectingError();
    expect(fake.delivered).toHaveLength(1);

    const retried = await runSendEmailTask(payload, runtime);
    expect(retried.messageId).toBe(fake.delivered[0]?.id);
    expect(fake.delivered).toHaveLength(1);
  });

  it("409 concurrent_idempotent_requests: újrapróbálható, a következő próbálkozás nem küld második levelet", async () => {
    await runSendEmailTask(payload, runtime);
    fake.failNext({ kind: "status", status: 409, name: "concurrent_idempotent_requests" });

    const error = await runExpectingError();
    expect(error).not.toBeInstanceOf(AbortTaskRunError);
    expect(error).toMatchObject({ code: "RESEND.IDEMPOTENCY_IN_PROGRESS", retryable: true });

    await expect(runSendEmailTask(payload, runtime)).resolves.toMatchObject({
      messageId: "fake_email_1",
    });
    expect(fake.delivered).toHaveLength(1);
  });

  it("409 invalid_idempotent_request (ugyanaz a kulcs, más tartalom): AbortTaskRunError, nincs második levél", async () => {
    await runSendEmailTask(payload, runtime);

    const error = await runExpectingError({
      ...payload,
      props: { ...(payload.props as object), heading: "Más tárgy" },
    });
    expect(error).toBeInstanceOf(AbortTaskRunError);
    expect((error as Error).message).toMatch(/^\[RESEND\.IDEMPOTENCY_MISMATCH\]/);
    expect(fake.delivered).toHaveLength(1);
  });

  it("brand-elkülönítés: minden brand a saját feladójával, reply-to-jával és kulcsával küld", async () => {
    brandSender.masodik = {
      name: "Masodik Shop",
      address: "rendeles@mail.masodik.example",
      replyTo: "hello@masodik.example",
      apiKeyEnv: "RESEND_MASODIK_API_KEY",
    };
    runtime = { ...runtime, env: { ...ENV, RESEND_MASODIK_API_KEY: "re_masodik_key" } };

    await runSendEmailTask(payload, runtime);
    await runSendEmailTask({ ...payload, brandId: "masodik" }, runtime);

    const [gamer, masodik] = fake.delivered.map((delivery) => delivery.request);
    expect(gamer?.headers.get("Authorization")).toBe(`Bearer ${API_KEY}`);
    expect(gamer?.body).toMatchObject({ from: "Minta Shop <rendeles@mail.example.com>" });
    expect(masodik?.headers.get("Authorization")).toBe("Bearer re_masodik_key");
    expect(masodik?.headers.get("Idempotency-Key")).toBe("send-email:masodik:notice:1001");
    expect(masodik?.body).toMatchObject({
      from: "Masodik Shop <rendeles@mail.masodik.example>",
      reply_to: "hello@masodik.example",
    });
  });

  it("Replay-futás nem küld (EMAIL.REPLAY_BLOCKED), a Resend nem kap kérést", async () => {
    const error = await runExpectingError(payload, { isReplay: true });

    expect(error).toBeInstanceOf(AbortTaskRunError);
    expect((error as Error).message).toMatch(/^\[EMAIL\.REPLAY_BLOCKED\]/);
    expect(fake.requests).toHaveLength(0);
  });

  it("megerősített, friss kulcsos kézi újraküldés: a Resend-kulcs ...:confirmed:<id>", async () => {
    await runSendEmailTask({ ...payload, confirmedRetryId: "r1" }, runtime);

    expect(fake.requests[0]?.headers.get("Idempotency-Key")).toBe(
      "send-email:gamer:notice:1001:confirmed:r1",
    );
  });

  it("váratlan (nem AppError) hiba: AbortTaskRunError APP.UNEXPECTED, a nyers üzenet nélkül", async () => {
    runtime = { ...runtime, createSender: throwingSender() };

    const error = await runExpectingError();
    expect(error).toBeInstanceOf(AbortTaskRunError);
    expect((error as Error).message).toMatch(/^\[APP\.UNEXPECTED\]/);
    expect((error as Error).message).not.toContain(payload.to);
  });

  it("fail-closed: feladó nélküli brand nem küld (JOB.CONFIG_MISSING), a Resend nem kap kérést", async () => {
    brandSender.current = undefined;

    const error = await runExpectingError();
    expect(error).toBeInstanceOf(AbortTaskRunError);
    expect((error as Error).message).toMatch(/^\[JOB\.CONFIG_MISSING\]/);
    expect(fake.requests).toHaveLength(0);
  });

  it("fail-closed: hiányzó vagy fejlécbe nem illő API-kulcsnál sem küld", async () => {
    for (const env of [
      { NODE_ENV: "test" },
      { NODE_ENV: "test", RESEND_GAMER_API_KEY: "re_a\nb" },
    ]) {
      runtime = { ...runtime, env };
      const error = await runExpectingError();
      expect((error as Error).message).toMatch(/^\[JOB\.CONFIG_MISSING\]/);
    }
    expect(fake.requests).toHaveLength(0);
  });

  it("hibás props, brand-azonosító vagy ismeretlen típus: JOB.INVALID_PAYLOAD küldés nélkül", async () => {
    for (const input of [
      { ...payload, props: { heading: "Cím" } },
      { ...payload, type: "order-confirmation" },
      { ...payload, referenceId: "vasarlo@example.com" },
      { ...payload, brandId: "vasarlo@example.com" },
    ]) {
      const error = await runExpectingError(input);
      expect((error as Error).message).toMatch(/^\[JOB\.INVALID_PAYLOAD\]/);
    }
    expect(fake.requests).toHaveLength(0);
  });
});

describe("send-email log és hibák: nincs címzett, tartalom és kulcs", () => {
  it("siker és minden hibaág után a log, a hiba (a cause-lánccal) és a hibajelentés PII-mentes", async () => {
    const logged: unknown[] = [];
    const capture = (...args: unknown[]) => {
      logged.push(args);
    };
    for (const level of ["debug", "log", "info", "warn", "error"] as const) {
      vi.spyOn(logger, level).mockImplementation(capture);
      vi.spyOn(console, level).mockImplementation(capture);
    }
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation((chunk: unknown) => {
        logged.push(String(chunk));
        return true;
      });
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
      { kind: "status", status: 409, name: "concurrent_idempotent_requests" },
    ] as const;
    const errors: unknown[] = [];
    for (const [index, failure] of failures.entries()) {
      fake.failNext(failure);
      errors.push(await runExpectingError({ ...payload, referenceId: `2${index}` }));
    }
    errors.push(await runExpectingError({ ...payload, props: { heading: "Minta Kalandor" } }));
    errors.push(await runExpectingError({ ...payload, brandId: payload.to }));
    errors.push(await runExpectingError(payload, { isReplay: true }));
    const workingRuntime = runtime;
    runtime = { ...runtime, createSender: throwingSender() };
    errors.push(await runExpectingError());
    runtime = workingRuntime;
    brandSender.current = undefined;
    errors.push(await runExpectingError());

    for (const error of errors) {
      reportTaskFailure(error, { taskId: "send-email", runId: "run_1", brandId: "gamer" });
    }

    expect(logged.length).toBeGreaterThan(errors.length);
    const exposed = JSON.stringify([logged, errors.map((error) => serializeError(error))]);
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

    await triggerSendEmail(payload, ENV);
    await triggerSendEmail({ ...payload, confirmedRetryId: "csempeszett" }, ENV);

    expect(createKeySpy.mock.calls).toEqual([
      ["send-email:gamer:notice:1001", { scope: "global" }],
      ["send-email:gamer:notice:1001", { scope: "global" }],
    ]);
    // A friss Resend-kulcsot csak a megerősített kézi újraküldés állíthatja be.
    expect(triggerSpy.mock.calls).toEqual([
      [payload, { idempotencyKey: "idem_hashed_key" }],
      [payload, { idempotencyKey: "idem_hashed_key" }],
    ]);
  });

  it("kulcsépítés előtt validál: ismeretlen brand vagy típus nem indul el", async () => {
    const triggerSpy = vi.spyOn(sendEmailTask, "trigger");

    await expect(triggerSendEmail({ ...payload, brandId: "unknown" }, ENV)).rejects.toMatchObject({
      code: "BRAND.UNKNOWN_ID",
    });
    await expect(triggerSendEmail({ ...payload, type: "nincs-ilyen" }, ENV)).rejects.toMatchObject({
      code: "JOB.INVALID_PAYLOAD",
    });
    expect(triggerSpy).not.toHaveBeenCalled();
  });

  it("szerveroldali (serverOnly) típus payloadból nem indul: rendelésadat és titkos link nem kerül a Trigger.dev-be", async () => {
    const triggerSpy = vi.spyOn(sendEmailTask, "trigger");
    const serverOnly = {
      ...payload,
      type: "password-reset",
      props: {
        resetUrl: "https://example.com/elfelejtett-jelszo/titkos-token",
        expiresInMinutes: 60,
      },
    };

    await expect(triggerSendEmail(serverOnly, ENV)).rejects.toMatchObject({
      code: "JOB.INVALID_PAYLOAD",
    });
    const error = await runExpectingError(serverOnly);
    expect((error as Error).message).toMatch(/^\[JOB\.INVALID_PAYLOAD\]/);
    expect(triggerSpy).not.toHaveBeenCalled();
    expect(fake.requests).toHaveLength(0);
  });

  it("fail-closed már indítás előtt: feladó vagy kulcs nélkül nincs futás és nincs elhasznált kulcs", async () => {
    const createKeySpy = vi.spyOn(idempotencyKeys, "create");
    const triggerSpy = vi.spyOn(sendEmailTask, "trigger");

    await expect(triggerSendEmail(payload, { NODE_ENV: "test" })).rejects.toMatchObject({
      code: "JOB.CONFIG_MISSING",
    });
    brandSender.current = undefined;
    await expect(triggerSendEmail(payload, ENV)).rejects.toMatchObject({
      code: "JOB.CONFIG_MISSING",
    });

    expect(createKeySpy).not.toHaveBeenCalled();
    expect(triggerSpy).not.toHaveBeenCalled();
  });
});

describe("triggerSendEmailManualRetry", () => {
  const confirmed = {
    ...payload,
    retryId: "20261202T1000",
    confirmedNotDeliveredInResend: true,
  } as const;

  it("megerősítés nélkül nem indul (EMAIL.MANUAL_RETRY_UNCONFIRMED), a Resend-kulcs lejárta után sem", async () => {
    const createKeySpy = vi.spyOn(idempotencyKeys, "create");
    const triggerSpy = vi.spyOn(sendEmailTask, "trigger");

    for (const unconfirmed of [
      { ...payload, retryId: "r1" },
      { ...payload, retryId: "r1", confirmedNotDeliveredInResend: false },
      { ...payload, retryId: "r1", confirmedNotDeliveredInResend: "true" },
    ]) {
      await expect(triggerSendEmailManualRetry(unconfirmed as never, ENV)).rejects.toMatchObject({
        code: "EMAIL.MANUAL_RETRY_UNCONFIRMED",
        retryable: false,
      });
    }
    expect(createKeySpy).not.toHaveBeenCalled();
    expect(triggerSpy).not.toHaveBeenCalled();
  });

  it("megerősítve saját Trigger-kulcsot kap rövid TTL-lel, és alapból az eredeti Resend-kulcsot használja", async () => {
    const createKeySpy = vi
      .spyOn(idempotencyKeys, "create")
      .mockResolvedValue("idem_manual" as never);
    const triggerSpy = vi
      .spyOn(sendEmailTask, "trigger")
      .mockResolvedValue({ id: "run_test_002" } as never);

    await triggerSendEmailManualRetry(confirmed, ENV);

    expect(createKeySpy).toHaveBeenCalledWith("send-email:gamer:notice:1001:manual:20261202T1000", {
      scope: "global",
    });
    expect(triggerSpy).toHaveBeenCalledWith(payload, {
      idempotencyKey: "idem_manual",
      idempotencyKeyTTL: "1h",
    });
  });

  it("freshResendKey: a futás friss Resend-kulcsot kap (confirmedRetryId)", async () => {
    vi.spyOn(idempotencyKeys, "create").mockResolvedValue("idem_manual" as never);
    const triggerSpy = vi
      .spyOn(sendEmailTask, "trigger")
      .mockResolvedValue({ id: "run_test_003" } as never);

    await triggerSendEmailManualRetry({ ...confirmed, freshResendKey: true }, ENV);

    expect(triggerSpy).toHaveBeenCalledWith(
      { ...payload, confirmedRetryId: "20261202T1000" },
      expect.objectContaining({ idempotencyKey: "idem_manual" }),
    );
  });

  it("érvénytelen retryId vagy hiányzó feladó: nem indul", async () => {
    const triggerSpy = vi.spyOn(sendEmailTask, "trigger");

    await expect(
      triggerSendEmailManualRetry({ ...confirmed, retryId: "a b" }, ENV),
    ).rejects.toMatchObject({ code: "JOB.INVALID_PAYLOAD" });
    brandSender.current = undefined;
    await expect(triggerSendEmailManualRetry(confirmed, ENV)).rejects.toMatchObject({
      code: "JOB.CONFIG_MISSING",
    });
    expect(triggerSpy).not.toHaveBeenCalled();
  });
});
