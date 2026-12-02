/**
 * Tesztre szánt, memóriában futó Resend `POST /emails` (élő Resend nélkül). Az `Idempotency-Key` viselkedése a
 * dokumentáció szerinti: ugyanaz a kulcs és tartalom → az eredeti azonosító újraküldés nélkül; ugyanaz a kulcs
 * eltérő tartalommal → 409 `invalid_idempotent_request`. A hibák előre beállíthatók (`failNext`).
 */
export type FakeResendFailure =
  /** A kérés el sem indul (biztosan nem ment el). */
  | { kind: "connect-error" }
  /** A Resend feldolgozza és kiküldi, de a kliens időtúllépést kap (bizonytalan). */
  | { kind: "timeout-after-send" }
  | { kind: "status"; status: number; name: string; message?: string };

export type FakeResendRequest = {
  headers: Headers;
  body: Record<string, unknown>;
};

export type FakeResend = {
  fetch: typeof fetch;
  /** Ténylegesen „kiküldött” levelek. */
  delivered: { id: string; request: FakeResendRequest }[];
  /** Minden kérés, amely elérte a szervert (a kapcsolódási hiba nem). */
  requests: FakeResendRequest[];
  failNext(failure: FakeResendFailure): void;
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function createFakeResend(): FakeResend {
  const delivered: FakeResend["delivered"] = [];
  const requests: FakeResendRequest[] = [];
  const failures: FakeResendFailure[] = [];
  const sentByKey = new Map<string, { bodyText: string; id: string }>();

  const fetchImpl: typeof fetch = async (_input, init) => {
    const failure = failures.shift();
    if (failure?.kind === "connect-error") {
      throw new TypeError("fetch failed", {
        cause: Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:443"), {
          code: "ECONNREFUSED",
        }),
      });
    }

    const bodyText = typeof init?.body === "string" ? init.body : "";
    const request: FakeResendRequest = {
      headers: new Headers(init?.headers),
      body: JSON.parse(bodyText) as Record<string, unknown>,
    };
    requests.push(request);

    if (failure?.kind === "status") {
      return jsonResponse(failure.status, {
        statusCode: failure.status,
        name: failure.name,
        message: failure.message ?? failure.name,
      });
    }

    const key = request.headers.get("Idempotency-Key");
    const previous = key ? sentByKey.get(key) : undefined;
    if (previous && previous.bodyText !== bodyText) {
      return jsonResponse(409, {
        statusCode: 409,
        name: "invalid_idempotent_request",
        message: "Same idempotency key used with a different request payload.",
      });
    }

    let id = previous?.id;
    if (!id) {
      id = `fake_email_${delivered.length + 1}`;
      delivered.push({ id, request });
      if (key) sentByKey.set(key, { bodyText, id });
    }

    if (failure?.kind === "timeout-after-send") {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    }
    return jsonResponse(200, { id });
  };

  return {
    fetch: fetchImpl,
    delivered,
    requests,
    failNext(failure) {
      failures.push(failure);
    },
  };
}
