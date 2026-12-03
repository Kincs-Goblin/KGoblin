import { createServer } from "node:net";
import type { AddressInfo } from "node:net";

import { describe, expect, it } from "vitest";

import type { OutgoingEmail } from "../../domain/email/port";
import { isAppError, type JobErrorCode } from "../../domain/errors";
import { createResendClient } from "./client";
import { createFakeResend, type FakeResendFailure } from "./fake-resend";

const API_KEY = "re_test_secret_key";
const IDEMPOTENCY_KEY = "send-email:gamer:notice:1001";

const email: OutgoingEmail = {
  from: "Minta Shop <rendeles@mail.example.com>",
  to: "vasarlo@example.com",
  replyTo: "hello@example.com",
  subject: "Titkos tárgy",
  html: "<p>Titkos tartalom</p>",
  text: "Titkos tartalom",
  tags: [{ name: "brand", value: "gamer" }],
};

async function sendWithFailure(failure: FakeResendFailure) {
  const fake = createFakeResend();
  fake.failNext(failure);
  const client = createResendClient({ apiKey: API_KEY, fetchImpl: fake.fetch });
  const error = await client.send(email, { idempotencyKey: IDEMPOTENCY_KEY }).then(
    () => expect.unreachable("Hibát kellett volna dobnia"),
    (caught: unknown) => caught,
  );
  return { error, fake };
}

describe("createResendClient", () => {
  it("POST /emails a dokumentált mezőkkel, Bearer kulccsal, User-Agenttel és Idempotency-Key fejléccel", async () => {
    const fake = createFakeResend();
    const client = createResendClient({ apiKey: API_KEY, fetchImpl: fake.fetch });

    await expect(client.send(email, { idempotencyKey: IDEMPOTENCY_KEY })).resolves.toEqual({
      id: "fake_email_1",
    });

    const [request] = fake.requests;
    expect(request?.headers.get("Authorization")).toBe(`Bearer ${API_KEY}`);
    expect(request?.headers.get("User-Agent")).toMatch(/\S+/);
    expect(request?.headers.get("Idempotency-Key")).toBe(IDEMPOTENCY_KEY);
    expect(request?.body).toEqual({
      from: email.from,
      to: [email.to],
      reply_to: email.replyTo,
      subject: email.subject,
      html: email.html,
      text: email.text,
      tags: email.tags,
    });
  });

  it.each<[string, FakeResendFailure, JobErrorCode, boolean]>([
    [
      "kapcsolódási hiba (a kérés el sem ment)",
      { kind: "connect-error" },
      "RESEND.CONNECT_FAILED",
      true,
    ],
    [
      "429 rate_limit_exceeded",
      { kind: "status", status: 429, name: "rate_limit_exceeded" },
      "RESEND.RATE_LIMITED",
      true,
    ],
    [
      "409 concurrent_idempotent_requests",
      { kind: "status", status: 409, name: "concurrent_idempotent_requests" },
      "RESEND.IDEMPOTENCY_IN_PROGRESS",
      true,
    ],
    [
      "429 daily_quota_exceeded",
      { kind: "status", status: 429, name: "daily_quota_exceeded" },
      "RESEND.QUOTA_EXCEEDED",
      false,
    ],
    [
      "409 resource_locked (nem idempotencia-ütközés)",
      { kind: "status", status: 409, name: "resource_locked" },
      "RESEND.REJECTED",
      false,
    ],
    [
      "409 invalid_idempotent_request",
      { kind: "status", status: 409, name: "invalid_idempotent_request" },
      "RESEND.IDEMPOTENCY_MISMATCH",
      false,
    ],
    [
      "401 missing_api_key",
      { kind: "status", status: 401, name: "missing_api_key" },
      "RESEND.AUTH_FAILED",
      false,
    ],
    [
      "403 validation_error (nem hitelesített domain)",
      { kind: "status", status: 403, name: "validation_error" },
      "RESEND.AUTH_FAILED",
      false,
    ],
    [
      "422 invalid_parameter",
      { kind: "status", status: 422, name: "invalid_parameter" },
      "RESEND.REJECTED",
      false,
    ],
    ["időtúllépés küldés után", { kind: "timeout-after-send" }, "EMAIL.SEND_UNCERTAIN", false],
    [
      "500 application_error",
      { kind: "status", status: 500, name: "application_error" },
      "EMAIL.SEND_UNCERTAIN",
      false,
    ],
    [
      "503 service_unavailable",
      { kind: "status", status: 503, name: "service_unavailable" },
      "EMAIL.SEND_UNCERTAIN",
      false,
    ],
    [
      "408 (időtúllépés, pl. proxytól): bizonytalan, nem elutasítás",
      { kind: "status", status: 408, name: "request_timeout" },
      "EMAIL.SEND_UNCERTAIN",
      false,
    ],
    [
      "499 (kliens-megszakítás): bizonytalan",
      { kind: "status", status: 499, name: "client_closed_request" },
      "EMAIL.SEND_UNCERTAIN",
      false,
    ],
  ])("%s → %s (retryable: %s)", async (_label, failure, code, retryable) => {
    const { error } = await sendWithFailure(failure);

    expect(error).toMatchObject({ code, retryable });
  });

  it("csak biztosan el nem ment levélnél újrapróbálható: a retryable hibáknál a fake nem kézbesített", async () => {
    for (const failure of [
      { kind: "connect-error" },
      { kind: "status", status: 429, name: "rate_limit_exceeded" },
    ] satisfies FakeResendFailure[]) {
      const { error, fake } = await sendWithFailure(failure);
      expect(error).toMatchObject({ retryable: true });
      expect(fake.delivered).toHaveLength(0);
    }
  });

  it("2xx válasz azonosító nélkül: nem küld újra, bizonytalanként jelez", async () => {
    const client = createResendClient({
      apiKey: API_KEY,
      fetchImpl: async () => new Response("<html>ok</html>", { status: 200 }),
    });

    await expect(client.send(email, { idempotencyKey: IDEMPOTENCY_KEY })).rejects.toMatchObject({
      code: "EMAIL.SEND_UNCERTAIN",
      retryable: false,
    });
  });

  it("a hibaüzenet és a hibaok nem tartalmazza a kulcsot, a címzettet, a tárgyat és a Resend-üzenetet", async () => {
    const { error } = await sendWithFailure({
      kind: "status",
      status: 422,
      name: "invalid_parameter",
      message: `Invalid \`to\` field: ${email.to}`,
    });

    expect(isAppError(error)).toBe(true);
    if (!isAppError(error)) return;
    const exposed = JSON.stringify([error.message, error.internalReason, error.userMessage]);
    for (const secret of [API_KEY, email.to, email.subject, "Titkos tartalom"]) {
      expect(exposed).not.toContain(secret);
    }
    expect(error.internalReason).toContain("invalid_parameter");
  });

  it.each(["ENETUNREACH", "EHOSTUNREACH", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"])(
    "%s a kérés elküldése előtt: biztosan nem ment el, újrapróbálható",
    async (code) => {
      const client = createResendClient({
        apiKey: API_KEY,
        fetchImpl: async () => {
          throw new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
        },
      });

      await expect(client.send(email, { idempotencyKey: IDEMPOTENCY_KEY })).rejects.toMatchObject({
        code: "RESEND.CONNECT_FAILED",
        retryable: true,
      });
    },
  );

  it("valós Node fetch zárt helyi portra: kapcsolódási hibaként ismeri fel (a hibaalak védelme frissítéskor)", async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    await new Promise<void>((resolve) => server.close(() => resolve()));

    const client = createResendClient({ apiKey: API_KEY, baseUrl: `http://127.0.0.1:${port}` });
    await expect(client.send(email, { idempotencyKey: IDEMPOTENCY_KEY })).rejects.toMatchObject({
      code: "RESEND.CONNECT_FAILED",
      retryable: true,
    });
  }, 15_000);
});
