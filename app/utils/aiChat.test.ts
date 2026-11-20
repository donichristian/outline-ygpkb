import EDITOR_VERSION from "@shared/editor/version";
import { client } from "~/utils/ApiClient";
import {
  AiChatError,
  clearDraft,
  createAiChatConnection,
  flushDrafts,
  readDraft,
  toAiChatError,
  writeDraft,
  type AiChatKind,
  type AiChatMessage,
} from "./aiChat";

/**
 * Collects every value yielded by an async iterable into an array.
 *
 * @param iterable the iterable to drain.
 * @returns the yielded values, in order.
 */
async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const values: T[] = [];
  for await (const value of iterable) {
    values.push(value);
  }
  return values;
}

describe("draft helpers", () => {
  const sessionA = "aaaaaaaa-0000-4000-8000-000000000000";
  const sessionB = "bbbbbbbb-0000-4000-8000-000000000000";

  afterEach(() => {
    clearDraft(sessionA);
    clearDraft(sessionB);
    clearDraft();
    vi.mocked(client.post).mockReset();
  });

  it("should round-trip a draft through storage", () => {
    writeDraft("half a question", sessionA);
    flushDrafts();

    expect(readDraft(sessionA)).toBe("half a question");
  });

  it("should keep the pre-create draft under its own key", () => {
    writeDraft("typed before the session existed", sessionA);
    flushDrafts();
    writeDraft("typed after a reload, no session yet");
    flushDrafts();

    expect(readDraft()).toBe("typed after a reload, no session yet");
    expect(readDraft(sessionA)).toBe("typed before the session existed");

    // The pending draft is cleared by its own key: discarding text typed before
    // a session existed must not touch a stored session's draft.
    clearDraft();
    expect(readDraft()).toBe("");
    expect(readDraft(sessionA)).toBe("typed before the session existed");
  });

  it("should clear the draft on send", () => {
    writeDraft("about to be sent", sessionA);
    flushDrafts();

    clearDraft(sessionA);

    expect(readDraft(sessionA)).toBe("");
  });

  it("should clear an emptied composer rather than store an empty draft", () => {
    writeDraft("something", sessionA);
    flushDrafts();

    writeDraft("", sessionA);

    expect(readDraft(sessionA)).toBe("");
  });

  it("should not leak one session's draft into another's key", () => {
    writeDraft("a", sessionA);
    writeDraft("b", sessionB);
    flushDrafts();

    expect(readDraft(sessionA)).toBe("a");
    expect(readDraft(sessionB)).toBe("b");

    clearDraft(sessionA);

    expect(readDraft(sessionA)).toBe("");
    expect(readDraft(sessionB)).toBe("b");
  });

  it("should degrade to no draft when storage throws on access", () => {
    const original = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new Error("storage is blocked");
      },
    });

    try {
      expect(() => writeDraft("never stored", sessionA)).not.toThrow();
      expect(() => flushDrafts()).not.toThrow();
      expect(readDraft(sessionA)).toBe("");
      expect(() => clearDraft(sessionA)).not.toThrow();
      expect(readDraft(sessionA)).toBe("");
    } finally {
      if (original) {
        Object.defineProperty(window, "localStorage", original);
      } else {
        delete (window as { localStorage?: unknown }).localStorage;
      }
    }
  });

  it("should degrade to no draft when a storage write throws", () => {
    const original = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: () => null,
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
        removeItem: () => undefined,
      },
    });

    try {
      expect(() => writeDraft("too big", sessionA)).not.toThrow();
      expect(() => flushDrafts()).not.toThrow();
      expect(readDraft(sessionA)).toBe("");
      expect(() =>
        writeDraft("still fine after the quota error", sessionA)
      ).not.toThrow();
      // Clearing must still work after a failed write, or a draft that failed to
      // save could never be discarded either.
      expect(() => clearDraft(sessionA)).not.toThrow();
    } finally {
      if (original) {
        Object.defineProperty(window, "localStorage", original);
      } else {
        delete (window as { localStorage?: unknown }).localStorage;
      }
    }
  });
});

describe("#toAiChatError", () => {
  it("keeps a rejected response as http with its status", () => {
    const rejected = new AiChatError("CSRF token invalid", "http", 403);

    expect(toAiChatError(rejected)).toBe(rejected);
    expect(toAiChatError(rejected).status).toBe(403);
  });

  it("derives refusal only from the response header", () => {
    const refusalText = new Error(
      "This assistant only answers from this workspace's knowledge base"
    );

    // Message text, an absent run, or empty content must never imply a refusal.
    expect(toAiChatError(refusalText).kind).toBe("stream");
    expect(toAiChatError(undefined, { kind: "refusal" }).kind).toBe("refusal");
  });

  it("derives busy only from the response header", () => {
    expect(toAiChatError(undefined, { kind: "busy" }).kind).toBe("busy");
    expect(
      toAiChatError(
        new Error("Another AI chat response is still in progress")
      ).kind
    ).toBe("stream");
  });

  it("maps an incomplete terminal RUN_ERROR to truncated", () => {
    const incomplete = Object.assign(new Error("The run did not finish"), {
      code: "incomplete-stream",
    });

    expect(toAiChatError(incomplete).kind).toBe("truncated");
    expect(toAiChatError(new Error("Stream ended early")).kind).toBe("stream");
  });

  it("maps a user stop to aborted", () => {
    expect(
      toAiChatError(new DOMException("The operation was aborted", "AbortError"))
        .kind
    ).toBe("aborted");
  });

  it("maps a rejected fetch to network, even when the library wrapped it", () => {
    expect(toAiChatError(new TypeError("fetch failed")).kind).toBe("network");

    const wrapped = new Error("Stream response body read failed");
    Object.assign(wrapped, { cause: new TypeError("fetch failed") });
    expect(toAiChatError(wrapped).kind).toBe("network");
  });

  it("maps any other mid-stream failure to stream", () => {
    expect(toAiChatError(new Error("provider exploded")).kind).toBe("stream");

    const rejectedUpstream = Object.assign(new Error("rate limited"), {
      code: "provider-error",
    });
    expect(toAiChatError(rejectedUpstream).kind).toBe("stream");
  });

  it("maps the upstream unavailable surface to upstream", () => {
    // The pre-stream path reports through the response header; a failure after
    // the headers are out can only report through the terminal frame's code.
    expect(toAiChatError(undefined, { kind: "upstream_unavailable" })).toEqual(
      expect.objectContaining({
        kind: "upstream",
        message:
          "The AI service is temporarily unavailable. Please try again.",
      })
    );

    const midRun = Object.assign(new Error("provider detail"), {
      code: "upstream_unavailable",
    });
    expect(toAiChatError(midRun).kind).toBe("upstream");
  });

  it("maps a lost assistant turn to persistence", () => {
    // The frame trails a finished run, so the answer is already on screen and
    // only the stored copy is missing.
    const lost = Object.assign(
      new Error("The assistant turn could not be persisted"),
      { code: "persistence-failed" }
    );
    expect(toAiChatError(lost)).toEqual(
      expect.objectContaining({
        kind: "persistence",
        message:
          "The assistant's answer could not be saved to your chat history.",
      })
    );
  });

  it("maps an unparseable frame to malformed without throwing", async () => {
    let parseFailure: unknown;
    try {
      parseFailure = JSON.parse("{not json");
    } catch (error) {
      parseFailure = error;
    }

    expect(toAiChatError(parseFailure).kind).toBe("malformed");
    await expect(
      Promise.resolve().then(() => toAiChatError(parseFailure))
    ).resolves.toMatchObject({ kind: "malformed" });
  });
});

describe("#createAiChatConnection", () => {
  const threadId = "aaaaaaaa-0000-4000-8000-000000000000";
  const runContext = { threadId, runId: "run-1" };
  const messages: AiChatMessage[] = [{ role: "user", content: "hi" }];
  const finishedFrame = `data: ${JSON.stringify({
    type: "RUN_FINISHED",
    threadId,
    runId: "run-1",
  })}\n\n`;

  /**
   * Builds a successful SSE response, optionally carrying the kind header.
   *
   * @param kind the value for the `X-AI-Chat-Kind` header.
   * @returns the stubbed response.
   */
  function sseResponse(kind?: string): Response {
    return new Response(finishedFrame, {
      status: 200,
      headers: kind ? { "X-AI-Chat-Kind": kind } : {},
    });
  }

  /** Clears the CSRF cookie so a test starts from an unauthenticated document. */
  function clearCsrfCookie(): void {
    document.cookie =
      "csrfToken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
  }

  afterEach(() => {
    clearCsrfCookie();
  });

  it("should read the CSRF token at send time, not module load", async () => {
    clearCsrfCookie();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(sseResponse());
    const connection = createAiChatConnection({ fetchClient: fetchMock });

    // The cookie is set only after the module and connection exist: the header
    // must reflect this value, proving the token is read per request.
    document.cookie = "csrfToken=rotated-token; path=/";
    await collect(
      connection.connect(messages, undefined, undefined, runContext)
    );

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(url).toBe("/api/ai.chat");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(headers.get("x-csrf-token")).toBe("rotated-token");
    expect(headers.get("x-editor-version")).toBe(EDITOR_VERSION);
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("should send no client-supplied tools or forwardedProps", async () => {
    document.cookie = "csrfToken=t; path=/";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(sseResponse());
    const connection = createAiChatConnection({ fetchClient: fetchMock });

    await collect(
      connection.connect(messages, undefined, undefined, runContext)
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body.tools).toEqual([]);
    expect(body.forwardedProps).toEqual({});
    expect(body.threadId).toBe(threadId);
  });

  it("should carry documentId as a top-level body key", async () => {
    document.cookie = "csrfToken=t; path=/";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(sseResponse());
    const connection = createAiChatConnection({
      fetchClient: fetchMock,
      documentId: "dddddddd-0000-4000-8000-000000000000",
    });

    await collect(
      connection.connect(messages, undefined, undefined, runContext)
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body.documentId).toBe("dddddddd-0000-4000-8000-000000000000");
    expect(body.forwardedProps).toEqual({});
    expect(body.threadId).toBe(threadId);
  });

  it("should omit documentId when no document is in scope", async () => {
    document.cookie = "csrfToken=t; path=/";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(sseResponse());
    const connection = createAiChatConnection({ fetchClient: fetchMock });

    await collect(
      connection.connect(messages, undefined, undefined, runContext)
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body).not.toHaveProperty("documentId");
  });

  it("should observe X-AI-Chat-Kind: refusal", async () => {
    document.cookie = "csrfToken=t; path=/";
    const kinds: AiChatKind[] = [];
    const connection = createAiChatConnection({
      fetchClient: vi
        .fn<typeof fetch>()
        .mockResolvedValue(sseResponse("refusal")),
      onKind: (kind) => kinds.push(kind),
    });

    await collect(
      connection.connect(messages, undefined, undefined, runContext)
    );

    expect(kinds).toEqual(["refusal"]);
  });

  it("should observe null when the response carries no kind header", async () => {
    document.cookie = "csrfToken=t; path=/";
    const kinds: AiChatKind[] = [];
    const connection = createAiChatConnection({
      fetchClient: vi.fn<typeof fetch>().mockResolvedValue(sseResponse()),
      onKind: (kind) => kinds.push(kind),
    });

    await collect(
      connection.connect(messages, undefined, undefined, runContext)
    );

    expect(kinds).toEqual([null]);
  });

  it("should send the AG-UI wire body and never the legacy session body", async () => {
    document.cookie = "csrfToken=t; path=/";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(sseResponse());
    const connection = createAiChatConnection({ fetchClient: fetchMock });

    await collect(
      connection.connect(messages, undefined, undefined, runContext)
    );

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(url).toBe("/api/ai.chat");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(body.threadId).toBe(threadId);
    expect(typeof body.threadId).toBe("string");
    expect(typeof body.runId).toBe("string");
    // New AG-UI body: addressed by threadId, never the legacy flat session body.
    expect(body.sessionId).toBeUndefined();
    expect(body.messages).toEqual([
      expect.objectContaining({ role: "user", content: "hi" }),
    ]);
    for (const message of body.messages as Array<Record<string, unknown>>) {
      expect(typeof message.id).toBe("string");
    }
    expect(body.tools).toEqual([]);
    expect(body.forwardedProps).toEqual({});
  });

  it("should omit the CSRF header and surface a 403 as an http error", async () => {
    clearCsrfCookie();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ message: "CSRF token invalid" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      })
    );
    const connection = createAiChatConnection({ fetchClient: fetchMock });

    await expect(
      collect(connection.connect(messages, undefined, undefined, runContext))
    ).rejects.toMatchObject({
      kind: "http",
      status: 403,
      message: "CSRF token invalid",
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new Headers(init.headers).has("x-csrf-token")).toBe(false);
  });
});
