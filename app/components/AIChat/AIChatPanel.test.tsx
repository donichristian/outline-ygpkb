import "~/stores";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MobXProviderContext } from "mobx-react";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "styled-components";
import { buildLightTheme } from "@shared/styles/theme";
import type { UIMessage } from "@tanstack/ai-client";
import RootStore from "~/stores/RootStore";
import {
  AiChatError,
  clearDraft,
  flushDrafts,
  readDraft,
} from "~/utils/aiChat";
import type { AiChatKind } from "~/utils/aiChat";
import AIChatPanel from "./AIChatPanel";
import { client } from "~/utils/ApiClient";
import type * as AiChatModule from "~/utils/aiChat";

// The panel reads the session and message stores, so it needs a root store in
// context. Seeding it with no sessions leaves the panel on an empty, unselected
// conversation, which is the state these transcript/composer tests exercise.
const rootStore = new RootStore();

// The panel composes SidebarLayout, which reaches into stores, the Aside
// container and framer-motion. None of that is under test here – the panel's
// transcript, composer and abort behaviour are – so it is stubbed to a plain
// form/container passthrough. `actions` is forwarded so the header's
// AIChatHistory dropdown stays drivable.
vi.mock("~/scenes/Document/components/SidebarLayout", () => ({
  default: ({
    children,
    actions,
    fullscreen,
  }: {
    children?: React.ReactNode;
    actions?: React.ReactNode;
    fullscreen?: boolean;
  }) => (
    <div data-testid="sidebar-layout" data-fullscreen={String(!!fullscreen)}>
      <div data-testid="sidebar-header">{actions}</div>
      {children}
    </div>
  ),
}));

// Button renders through ActionButton, which needs the action context and MobX
// store providers this focused test does not set up.
vi.mock("~/components/Button", () => ({
  default: ({ children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...rest}>{children}</button>
  ),
}));

// The header's AIChatHistory composes NudeButton (through ActionButton) and
// Tooltip (portal + delay timer). Mocking them at the root keeps the
// dropdown drivable with plain DOM clicks.
vi.mock("~/components/ActionButton", () => ({
  default: ({ children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...rest}>{children}</button>
  ),
}));

vi.mock("~/components/Tooltip", () => ({
  default: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

// jsdom's matchMedia has no listener methods, and useMobile subscribes with
// addEventListener, so a stub that reports no match is installed.
const matchMediaStub = (query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
});
window.matchMedia = matchMediaStub as unknown as typeof window.matchMedia;

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom does not implement ResizeObserver, which Scrollable observes.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver =
  ResizeObserverStub;

// The panel consumes the connection factory through a per-turn ChatClient; each
// test installs its own AG-UI frame source so the incremental, abort and error
// paths can be driven deterministically.
const createAiChatConnection = vi.hoisted(() => vi.fn());
vi.mock("~/utils/aiChat", async (importOriginal) => {
  const actual = await importOriginal<typeof AiChatModule>();
  return { ...actual, createAiChatConnection };
});

const theme = buildLightTheme({});

/**
 * Lets the client's subscription loop, send loop and post-settle re-read run to
 * quiescence inside `act`, including the macrotask the connection wrapper uses
 * to wait for its subscriber.
 */
async function flush() {
  await act(async () => {
    for (let turn = 0; turn < 10; turn++) {
      await Promise.resolve();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/**
 * Flushes until `predicate` holds, for a chain of turns (a queue drain) whose
 * exact number of async hops is not worth pinning.
 *
 * @param predicate the observable state to wait for.
 * @param attempts the maximum number of flushes before giving up.
 */
async function flushUntil(predicate: () => boolean, attempts = 20) {
  for (let attempt = 0; attempt < attempts && !predicate(); attempt++) {
    await flush();
  }
}

// The default ApiClient mock answers every path with a benign auth envelope.
// The two AI endpoints the panel reads need a proper shape instead, so the
// helper answers them; the shared afterEach restores the default afterwards.
type SessionSeed = {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
};

type FakeChunk = { type: string; [key: string]: unknown };

/** The arguments the panel handed the connection for one turn. */
type FakeRun = {
  messages: UIMessage[];
  data?: Record<string, unknown>;
  signal?: AbortSignal;
  threadId?: string;
};

/** Rows the fake server committed, keyed by session id. */
const committed = new Map<string, Record<string, unknown>[]>();

/**
 * Records the turn a fake stream completed, so the panel's post-settle re-read
 * returns the rows a real server writes before closing the stream.
 *
 * @param threadId the session the turn belongs to.
 * @param question the user's turn.
 * @param answer the assistant's reply.
 */
function commitTurn(
  threadId: string | undefined,
  question: string,
  answer: string
) {
  if (!threadId) {
    return;
  }

  const rows = committed.get(threadId) ?? [];
  const seq = rows.length + 1;
  const createdAt = "2024-01-02T00:00:00.000Z";

  rows.push(
    {
      id: `q-${threadId}-${seq}`,
      seq,
      role: "user",
      content: question,
      status: "completed",
      createdAt,
    },
    {
      id: `a-${threadId}-${seq + 1}`,
      seq: seq + 1,
      role: "assistant",
      content: answer,
      status: "completed",
      createdAt,
    }
  );
  committed.set(threadId, rows);
}

/**
 * Builds one AG-UI frame.
 *
 * @param type the frame type.
 * @param fields every other field on the frame.
 * @returns the frame.
 */
function chunk(type: string, fields: Record<string, unknown> = {}): FakeChunk {
  return { type, timestamp: Date.now(), ...fields };
}

/** One tool call replayed by a fake turn. */
type FakeToolCall = {
  /** The id AG-UI routes every tool frame by. */
  id: string;
  /** The tool's name. */
  name: string;
  /** The parsed input, streamed as the arguments delta and repeated on END. */
  input: unknown;
  /** The tool's result. Omitted, the call stays pending. */
  output?: unknown;
  /** Await the given promise after END, before the result is emitted. */
  gateBeforeResult?: Promise<void>;
};

/** What one fake turn replays. */
type StreamScript = {
  /** Incremental assistant text, one frame per entry. */
  deltas: string[];
  /** Reasoning emitted before the answer, as one frame. */
  reasoning?: string;
  /** A tool call emitted before the answer text. */
  toolCall?: FakeToolCall;
  /** A `MESSAGES_SNAPSHOT` carrying these messages, emitted first. */
  snapshot?: Record<string, unknown>[];
  /** Skip the text envelope, leaving only the snapshot as the transcript. */
  skipText?: boolean;
  /** Await the given promise after yielding the delta at `index`. */
  gateAfter?: { index: number; promise: Promise<void> };
  /** Await the given promise after the reasoning, before the answer starts. */
  gateBeforeText?: Promise<void>;
  /** Await the given promise after the answer, before the run finishes. */
  gateBeforeFinish?: Promise<void>;
  /** The question to record alongside the answer when the stream completes. */
  question?: string;
  /** Thrown before any frame, the way a rejected request fails. */
  error?: Error;
  /** The `X-AI-Chat-Kind` the response carries, as the server sends it. */
  kind?: AiChatKind;
  /** A trailing `RUN_ERROR`, emitted after the run finished. */
  runError?: { message: string; code: string };
};

/**
 * Installs a fake connection that replays an AG-UI stream. The returned array
 * collects each run's arguments for assertions.
 *
 * @param source the frames to replay, or a function producing them per run.
 * @returns the runs the panel started.
 */
function fakeConnection(
  source: StreamScript | ((run: FakeRun) => StreamScript)
) {
  const runs: FakeRun[] = [];
  let sequence = 0;

  createAiChatConnection.mockImplementation(((
    options?: { onKind?: (kind: AiChatKind) => void }
  ) => ({
    connect: (
      messages: UIMessage[],
      data: Record<string, unknown> | undefined,
      signal: AbortSignal | undefined,
      context?: { threadId?: string }
    ) => {
      const run: FakeRun = {
        messages,
        data,
        signal,
        threadId: context?.threadId,
      };
      runs.push(run);

      const script = typeof source === "function" ? source(run) : source;
      const id = ++sequence;
      const messageId = `m-${id}`;

      return (async function* () {
        if (script.error) {
          throw script.error;
        }

        // The real connection observes the header before any frame, so the
        // panel's mapping sees the kind even for an otherwise clean run.
        options?.onKind?.(script.kind ?? null);

        const threadId = run.threadId ?? "thread";
        yield chunk("RUN_STARTED", { threadId, runId: `run-${id}` });

        if (script.snapshot) {
          yield chunk("MESSAGES_SNAPSHOT", { messages: script.snapshot });
        }

        // `undefined` skips the frames entirely; an empty string still replays
        // the part, which is the case a disclosure must not render for.
        if (script.reasoning !== undefined) {
          yield chunk("REASONING_MESSAGE_START", {
            messageId: `r-${id}`,
            role: "reasoning",
          });
          yield chunk("REASONING_MESSAGE_CONTENT", {
            messageId: `r-${id}`,
            delta: script.reasoning,
          });
          yield chunk("REASONING_MESSAGE_END", { messageId: `r-${id}` });
        }

        if (script.gateBeforeText) {
          await script.gateBeforeText;
        }

        if (!script.skipText) {
          yield chunk("TEXT_MESSAGE_START", { messageId, role: "assistant" });

          if (script.toolCall) {
            const { id: toolCallId, name, input, output } = script.toolCall;
            yield chunk("TOOL_CALL_START", { toolCallId, toolCallName: name });
            yield chunk("TOOL_CALL_ARGS", {
              toolCallId,
              delta: JSON.stringify(input),
            });
            yield chunk("TOOL_CALL_END", { toolCallId, input });

            if (script.toolCall.gateBeforeResult) {
              await script.toolCall.gateBeforeResult;
            }

            if (output !== undefined) {
              yield chunk("TOOL_CALL_RESULT", {
                toolCallId,
                content: JSON.stringify(output),
              });
            }
          }
        }

        if (script.gateBeforeFinish) {
          await script.gateBeforeFinish;
        }

        if (!script.skipText) {
          for (let index = 0; index < script.deltas.length; index++) {
            yield chunk("TEXT_MESSAGE_CONTENT", {
              messageId,
              delta: script.deltas[index],
            });

            if (script.gateAfter?.index === index) {
              await script.gateAfter.promise;
            }

            if (signal?.aborted) {
              return;
            }
          }

          if (script.question !== undefined) {
            commitTurn(run.threadId, script.question, script.deltas.join(""));
          }

          yield chunk("TEXT_MESSAGE_END", { messageId });
        }

        yield chunk("RUN_FINISHED", { threadId, runId: `run-${id}` });

        if (script.runError) {
          yield chunk("RUN_ERROR", script.runError);
        }
      })() as unknown as AsyncIterable<never>;
    },
  })) as never);

  return runs;
}

/**
 * The text a client message carries, as the panel renders it.
 *
 * @param message the message to read.
 * @returns the joined text parts.
 */
function messageText(message: UIMessage | undefined): string {
  return (message?.parts ?? [])
    .flatMap((part) => (part.type === "text" ? [part.content] : []))
    .join("");
}

// The panel's mount effect re-reads the session list through
// aiChatSessions.list(), which replaces the local set with the server's
// answer. Without this the call wipes out every session added directly to
// the store, so the mock must agree with what was seeded.
function mockEndpoints(sessions: SessionSeed[]) {
  const post = vi.mocked(client.post);
  post.mockImplementation((async (
    path: string,
    params?: { sessionId?: string }
  ) => {
    if (path === "/ai.sessions.list") {
      return { data: { sessions } };
    }
    if (path === "/ai.messages.list") {
      return {
        data: {
          messages: committed.get(params?.sessionId ?? "") ?? [],
          truncated: false,
        },
      };
    }
    return defaultPost(path);
  }) as never);
}

/**
 * The default ApiClient answer. The panel creates a conversation on the first
 * send of a new chat, so `/ai.sessions.create` must return a session with an id;
 * every other path gets a benign auth envelope.
 *
 * @param path the requested RPC path.
 * @returns the mocked response envelope.
 */
function defaultPost(path: string) {
  if (path === "/ai.sessions.create") {
    return {
      data: {
        id: "session-new",
        title: null,
        createdAt: "2024-01-01T00:00:00.000Z",
        updatedAt: "2024-01-01T00:00:00.000Z",
      },
    };
  }
  return { data: { user: {}, team: {}, groups: [], groupUsers: [] } };
}

function seedMessage(
  store: RootStore,
  sessionId: string,
  message: Record<string, unknown>
) {
  store.aiChatMessages.add({
    sessionId,
    status: "completed",
    createdAt: "2024-01-02T00:00:00.000Z",
    updatedAt: "2024-01-02T00:00:00.000Z",
    ...message,
  } as never);
}

/**
 * Renders the panel into a fresh container and returns helpers for driving and
 * inspecting it. The container and React root are torn down by `cleanup`.
 */
function renderPanel(
  rootStore: RootStore,
  props: Partial<React.ComponentProps<typeof AIChatPanel>> = {}
) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  const onClose = vi.fn();

  act(() => {
    root.render(
      <MobXProviderContext.Provider value={{ rootStore }}>
        <ThemeProvider theme={theme}>
          <MemoryRouter>
            <AIChatPanel onClose={onClose} {...props} />
          </MemoryRouter>
        </ThemeProvider>
      </MobXProviderContext.Provider>
    );
  });

  const cleanup = () => {
    act(() => root.unmount());
    container.remove();
  };

  const query = (testid: string) =>
    document.querySelector(`[data-testid="${testid}"]`);

  const click = async (el: Element | null) => {
    await act(async () => {
      el?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
  };

  const typeMessage = (text: string) => {
    const input = query("ai-chat-input") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    act(() => {
      setter?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  const pressEnter = async () => {
    const input = query("ai-chat-input") as HTMLInputElement;
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
  };

  const submit = async () => {
    const form = query("ai-chat-input")?.closest("form");
    await act(async () => {
      form?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
    });
  };

  const transcripts = () =>
    Array.from(
      document.querySelectorAll(
        '[data-testid="message-user"], [data-testid="message-assistant"]'
      )
    ).map((el) => el.textContent);

  const inputValue = () => (query("ai-chat-input") as HTMLInputElement).value;

  const queueItems = () =>
    Array.from(
      document.querySelectorAll('[data-testid="ai-chat-queue-item"]')
    ).map((el) => el.querySelector("span")?.textContent ?? "");

  const cancelButtons = () =>
    Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        '[data-testid="ai-chat-queue-cancel"]'
      )
    );

  return {
    query,
    click,
    typeMessage,
    pressEnter,
    submit,
    transcripts,
    inputValue,
    queueItems,
    cancelButtons,
    onClose,
    cleanup,
  };
}

describe("AIChatPanel", () => {
  // Installed before every test, not just restored after: the panel creates a
  // conversation on its first send, and the automocked `client.post` resolves
  // `undefined` until an implementation is set. `invariant` is stripped in this
  // build, so an undefined envelope is added to the store as a session with no
  // dates, which blows up the history list.
  beforeEach(() => {
    committed.clear();
    createAiChatConnection.mockReset();
    // The module-level store outlives each test; a selection or transcript left
    // behind would change which conversation the next send addresses.
    rootStore.clear();
    rootStore.aiChatSessions.setSelectedSessionId(null);
    vi.mocked(client.post).mockImplementation((async (
      path: string,
      params?: { sessionId?: string }
    ) => {
      if (path === "/ai.messages.list") {
        return {
          data: {
            messages: committed.get(params?.sessionId ?? "") ?? [],
            truncated: false,
          },
        };
      }
      return defaultPost(path);
    }) as never);
  });

  afterEach(() => {
    createAiChatConnection.mockReset();
    document.body.innerHTML = "";
    // Every test installs its own connection; no global fetch stub survives.
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
    // Drafts live in module-level state and `localStorage`, which survive both
    // the DOM reset above and a panel's unmount – the very behaviour under
    // test. `clearDraft` drops the queued write and the stored key together,
    // so the next test does not inherit a stale composer.
    clearDraft();
    // The session/message seeding helpers point the global ApiClient mock at
    // the AI endpoints, so restore its default implementation.
    vi.mocked(client.post).mockImplementation(((path: string) =>
      Promise.resolve(defaultPost(path))) as never);
  });

  it("sends the message when Enter is pressed in the prompt", async () => {
    const runs = fakeConnection({ deltas: ["ok"], question: "hi" });

    const { query, typeMessage, pressEnter, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await pressEnter();

    expect(runs).toHaveLength(1);
    expect(runs[0].messages).toHaveLength(1);
    expect(runs[0].messages[0].role).toBe("user");
    expect(messageText(runs[0].messages[0])).toBe("hi");
    expect(query("message-user")?.textContent).toBe("hi");
    cleanup();
  });

  it("appends assistant text incrementally as deltas arrive", async () => {
    // The stream is released between assertions, so the intermediate
    // transcript state is observable.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    fakeConnection({
      deltas: ["Hel", "lo"],
      gateAfter: { index: 0, promise: gate },
      question: "hi",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    // The first delta is applied before the second is released.
    expect(query("message-assistant")?.textContent).toContain("Hel");
    expect(query("message-assistant")?.textContent).not.toContain("Hello");

    release();
    await flush();

    expect(query("message-assistant")?.textContent).toContain("Hello");
    cleanup();
  });

  it("keeps the streamed turn when the history re-read fails", async () => {
    fakeConnection({ deltas: ["The answer"], question: "hi" });

    // Every message read fails, including the post-settle one. The row the
    // server committed before closing the stream therefore never reaches the
    // store.
    const post = vi.mocked(client.post);
    post.mockImplementation((async (path: string) => {
      if (path === "/ai.messages.list") {
        throw new Error("read failed");
      }
      if (path === "/ai.sessions.list") {
        return { data: { sessions: [] } };
      }
      return defaultPost(path);
    }) as never);

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();
    await flush();

    expect(rootStore.aiChatMessages.orderedData).toHaveLength(0);
    // The store never got the row, so the local turn must stay on screen –
    // dropping it here is the transcript losing the answer it just streamed.
    expect(query("message-assistant")?.textContent).toContain("The answer");
    cleanup();
  });

  it("clears the local turn once the history re-read succeeds", async () => {
    fakeConnection({ deltas: ["The answer"], question: "hi" });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();
    await flush();

    // The re-read landed the committed rows, so the local turn is redundant.
    expect(rootStore.aiChatMessages.orderedData).toHaveLength(2);
    expect(
      document.querySelectorAll('[data-testid="message-assistant"]')
    ).toHaveLength(1);
    expect(query("message-assistant")?.textContent).toContain("The answer");
    cleanup();
  });

  it("renders assistant markdown as plain text with a clickable source link", async () => {
    fakeConnection({
      deltas: [
        "See **POS Akademik 01** at http://localhost:3050/doc/pos-akademik-01-Olc4Zkpd4D",
      ],
      question: "hi",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const bubble = query("message-assistant");
    // Emphasis markers are stripped, not shown literally.
    expect(bubble?.textContent).toContain("POS Akademik 01 at");
    expect(bubble?.textContent).not.toContain("**");
    // The bare source URL is rendered as a link.
    const link = bubble?.querySelector("a");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toContain(
      "/doc/pos-akademik-01-Olc4Zkpd4D"
    );
    cleanup();
  });

  it("renders a relative document citation as an internal router link", async () => {
    fakeConnection({
      deltas: [
        "See **POS Akademik 01** at /doc/pos-akademik-01-Olc4Zkpd4D",
      ],
      question: "hi",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const link = query("message-assistant")?.querySelector("a");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe(
      "/doc/pos-akademik-01-Olc4Zkpd4D"
    );
    // A router link keeps the panel mounted: it never opens a new tab.
    expect(link?.getAttribute("target")).toBeNull();
    cleanup();
  });

  it("ends a relative citation before CJK punctuation so following text is not swallowed", async () => {
    fakeConnection({
      deltas: [
        "来源: [关于雅加达分校学费缴纳期限的通知](/doc/guan-yu-ya-jia-da-fen-xiao-xue-fei-jiao-na-qi-xian-de-tong-zhi-WerioAPLQx)。另见 [伪造外部引用]()",
      ],
      question: "hi",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const bubble = query("message-assistant");
    const link = bubble?.querySelector("a");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe(
      "/doc/guan-yu-ya-jia-da-fen-xiao-xue-fei-jiao-na-qi-xian-de-tong-zhi-WerioAPLQx"
    );
    // The CJK terminator and the text after it stay outside the anchor.
    expect(bubble?.textContent).toContain(")。另见");
    cleanup();
  });

  it("opens an absolute external citation in a new tab", async () => {
    fakeConnection({
      deltas: ["Read https://example.com/source"],
      question: "hi",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const link = query("message-assistant")?.querySelector("a");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe("https://example.com/source");
    expect(link?.getAttribute("target")).toBe("_blank");
    cleanup();
  });

  it("keeps a tilde in a document slug and ends at the trailing punctuation", async () => {
    fakeConnection({
      deltas: ["See /doc/pos~2024-Olc4Zkpd4D."],
      question: "hi",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const link = query("message-assistant")?.querySelector("a");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe("/doc/pos~2024-Olc4Zkpd4D");
    expect(link?.textContent).toBe("/doc/pos~2024-Olc4Zkpd4D");
    expect(query("message-assistant")?.textContent).toContain(
      "/doc/pos~2024-Olc4Zkpd4D."
    );
    cleanup();
  });

  it("links a document edit suffix as part of the same citation", async () => {
    fakeConnection({
      deltas: ["Edit at /doc/pos-akademik-01-Olc4Zkpd4D/edit"],
      question: "hi",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const link = query("message-assistant")?.querySelector("a");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe(
      "/doc/pos-akademik-01-Olc4Zkpd4D/edit"
    );
    cleanup();
  });

  it("links a document history suffix with its revision id", async () => {
    fakeConnection({
      deltas: ["History at /doc/pos-akademik-01-Olc4Zkpd4D/history/rev-abc123"],
      question: "hi",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const link = query("message-assistant")?.querySelector("a");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe(
      "/doc/pos-akademik-01-Olc4Zkpd4D/history/rev-abc123"
    );
    cleanup();
  });

  it("ends an absolute URL before CJK text that follows with no whitespace", async () => {
    fakeConnection({
      deltas: ["Read https://example.com/source。另见"],
      question: "hi",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const bubble = query("message-assistant");
    const link = bubble?.querySelector("a");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe("https://example.com/source");
    expect(link?.textContent).toBe("https://example.com/source");
    expect(bubble?.textContent).toContain("。另见");
    cleanup();
  });

  it("leaves a non-document internal path as plain text", async () => {
    fakeConnection({
      deltas: ["Open /settings/profile to change it"],
      question: "hi",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const bubble = query("message-assistant");
    expect(bubble?.textContent).toContain("/settings/profile");
    expect(bubble?.querySelector("a")).toBeNull();
    cleanup();
  });

  it("shows model reasoning in a collapsed disclosure, never as the answer", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    fakeConnection({
      reasoning: "Let me search the KB",
      deltas: ["The answer"],
      gateBeforeText: gate,
      question: "hi",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const disclosure = query("ai-chat-reasoning");
    expect(disclosure).not.toBeNull();
    // Collapsed while it streams: the thinking is available, not in the way.
    expect((disclosure as HTMLDetailsElement).open).toBe(false);
    expect(disclosure?.textContent).toContain("Reasoning");
    expect(disclosure?.textContent).toContain("Let me search the KB");

    // The answer span excludes the reasoning: it is a disclosure, not the reply.
    const answerSpan = () =>
      query("message-assistant")?.querySelector('span[role="status"]')
        ?.textContent;
    expect(answerSpan() ?? "").not.toContain("Let me search the KB");

    // The live turn is render-only: nothing was written to the store while it
    // streams.
    expect(rootStore.aiChatMessages.orderedData).toHaveLength(0);

    release();
    await flushUntil(
      () =>
        (answerSpan() ?? "").includes("The answer") &&
        query("ai-chat-reasoning") === null &&
        rootStore.aiChatMessages.orderedData.length > 0
    );

    expect(answerSpan()).toContain("The answer");
    // The disclosure is live-only: it is gone once the turn completes.
    expect(query("ai-chat-reasoning")).toBeNull();

    // Thinking never lands in a stored row: the settled assistant row carries
    // the answer alone, and the transcript read back from it still excludes the
    // reasoning.
    const assistantRows = rootStore.aiChatMessages.orderedData.filter(
      (row) => row.role === "assistant"
    );
    expect(assistantRows).toHaveLength(1);
    expect(assistantRows[0].content).toBe("The answer");
    expect(assistantRows[0].content).not.toContain("Let me search the KB");
    expect(
      Array.from(
        document.querySelectorAll('[data-testid="message-assistant"]')
      )
        .map((el) => el.textContent)
        .join("")
    ).not.toContain("Let me search the KB");
    cleanup();
  });

  it.each([
    ["empty", ""],
    ["whitespace-only", "   "],
  ])(
    "renders no reasoning disclosure for %s thinking",
    async (_label, reasoning) => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });

      fakeConnection({
        reasoning,
        deltas: ["The answer"],
        gateBeforeText: gate,
        question: "hi",
      });

      const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
      typeMessage("hi");
      await submit();

      // The turn is in flight, but there is no thinking text to disclose, so
      // no empty disclosure is rendered.
      expect(query("message-assistant")).not.toBeNull();
      expect(query("ai-chat-reasoning")).toBeNull();

      release();
      await flush();

      expect(query("ai-chat-reasoning")).toBeNull();
      cleanup();
    }
  );

  it("renders a completed tool call with its name, input, and output", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    fakeConnection({
      deltas: ["Found the refund policy"],
      toolCall: {
        id: "call-1",
        name: "search_workspace",
        input: { query: "refund policy" },
        output: {
          total: 1,
          results: [
            {
              documentId: "doc-1",
              title: "Refund policy",
              url: "http://localhost:3050/doc/refund-policy-abc1234567",
            },
          ],
        },
      },
      gateBeforeFinish: gate,
      question: "what is our refund policy?",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("what is our refund policy?");
    await submit();

    // While the stream is held open the tool call and the answer are both
    // visible. The card shows the tool name, its input and its output.
    expect(query("ai-chat-tool-call")).not.toBeNull();
    expect(query("ai-chat-tool-name")?.textContent).toBe("search_workspace");
    expect(query("ai-chat-tool-input")?.textContent).toContain("refund policy");
    expect(query("ai-chat-tool-output")?.textContent).toContain("Refund policy");
    expect(query("ai-chat-tool-pending")).toBeNull();

    release();
    await flush();
    cleanup();
  });

  it("renders a pending tool call with a running state and no output", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    fakeConnection({
      deltas: ["Here is the answer"],
      toolCall: {
        id: "call-2",
        name: "search_workspace",
        input: { query: "pricing" },
        gateBeforeResult: gate,
      },
      question: "what are the prices?",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("what are the prices?");
    await submit();

    // The tool call ran but the result has not arrived yet.
    expect(query("ai-chat-tool-call")).not.toBeNull();
    expect(query("ai-chat-tool-name")?.textContent).toBe("search_workspace");
    expect(query("ai-chat-tool-input")?.textContent).toContain("pricing");
    expect(query("ai-chat-tool-output")).toBeNull();
    expect(query("ai-chat-tool-pending")?.textContent).toContain(
      "Waiting for result"
    );

    release();
    await flush();
    cleanup();
  });

  it("ignores an unknown part type without crashing", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    fakeConnection({
      deltas: [],
      skipText: true,
      snapshot: [
        {
          id: "snap-1",
          role: "assistant",
          parts: [
            { type: "mystery-part", content: "SHOULD-NOT-RENDER" },
            { type: "text", content: "Known answer" },
          ],
        },
      ],
      gateBeforeFinish: gate,
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("ignored");
    await submit();

    // The unknown part is silently dropped; only the text part renders.
    expect(query("message-assistant")?.textContent).toContain("Known answer");
    expect(document.body.textContent).not.toContain("SHOULD-NOT-RENDER");

    release();
    await flush();
    cleanup();
  });

  it("toggles the panel into fullscreen and back", async () => {
    const { query, click, cleanup } = renderPanel(rootStore);
    const layout = () =>
      query("sidebar-layout")?.getAttribute("data-fullscreen");

    expect(layout()).toBe("false");

    await click(query("ai-chat-fullscreen"));
    expect(layout()).toBe("true");

    await click(query("ai-chat-fullscreen"));
    expect(layout()).toBe("false");
    cleanup();
  });

  it("shows a loading spinner while the response streams, then clears it", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    fakeConnection({
      deltas: ["", "done"],
      gateAfter: { index: 0, promise: gate },
      question: "hi",
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    // Before the first token arrives the assistant bubble is empty, so the
    // spinner is the only thing the panel can show for that turn.
    expect(query("ai-chat-spinner")).not.toBeNull();

    await act(async () => {
      release();
      await Promise.resolve();
    });

    expect(query("ai-chat-spinner")).toBeNull();
    expect(query("message-assistant")?.textContent).toContain("done");
    cleanup();
  });

  it("aborts the in-flight stream when Stop is pressed and shows no error", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const runs = fakeConnection((run) => {
      // Release the blocked frame as soon as the client aborts, so the fake
      // connection settles the way a cancelled request does.
      run.signal?.addEventListener("abort", () => release());
      return {
        deltas: ["Hel", "lo"],
        gateAfter: { index: 0, promise: gate },
      };
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    expect(runs[0].signal?.aborted).toBe(false);
    expect(query("message-assistant")?.textContent).toContain("Hel");

    const stop = query("ai-chat-stop") as HTMLButtonElement;
    expect(stop).not.toBeNull();
    await act(async () => {
      stop.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });

    expect(runs[0].signal?.aborted).toBe(true);
    expect(query("ai-chat-error")).toBeNull();
    expect(query("ai-chat-spinner")).toBeNull();
    // The partial answer stays visible; the turn is simply over.
    expect(query("message-assistant")?.textContent).toContain("Hel");
    cleanup();
  });

  it("closes the panel when Escape is pressed", async () => {
    const { onClose, cleanup } = renderPanel(rootStore);

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        })
      );
      await Promise.resolve();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it("closes the panel on Escape without stopping the streaming turn", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const runs = fakeConnection((run) => {
      run.signal?.addEventListener("abort", () => release());
      return {
        deltas: ["Hel", "lo"],
        gateAfter: { index: 0, promise: gate },
      };
    });

    const { query, typeMessage, submit, onClose, cleanup } =
      renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    expect(query("ai-chat-stop")).not.toBeNull();
    expect(runs[0].signal?.aborted).toBe(false);

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        })
      );
      await Promise.resolve();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    // Closing is not Stop: the turn keeps streaming and only the stop button
    // abandons it.
    expect(runs[0].signal?.aborted).toBe(false);
    expect(query("ai-chat-stop")).not.toBeNull();
    expect(query("ai-chat-spinner")).not.toBeNull();

    await act(async () => {
      release();
      await Promise.resolve();
    });
    cleanup();
  });

  it("leaves the panel open on Escape at a mobile viewport, so only the Drawer closes", async () => {
    const desktopMatchMedia = window.matchMedia;
    // Only the mobile breakpoint matches, which is what `useMobile` asks for.
    window.matchMedia = ((query: string) => ({
      matches: query.startsWith("(max-width:"),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;

    try {
      const { onClose, cleanup } = renderPanel(rootStore);

      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            bubbles: true,
            cancelable: true,
          })
        );
        await Promise.resolve();
      });

      // The vaul Drawer handles Escape itself on mobile; the panel must not
      // also close, or one keypress would dismiss both layers.
      expect(onClose).not.toHaveBeenCalled();
      cleanup();
    } finally {
      window.matchMedia = desktopMatchMedia;
    }
  });

  it("queues a mid-stream send and sends it once the turn settles", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const runs = fakeConnection((run) => ({
      deltas: ["The answer"],
      gateBeforeText: gate,
      question: messageText(run.messages[run.messages.length - 1]),
    }));

    const {
      query,
      inputValue,
      typeMessage,
      submit,
      transcripts,
      queueItems,
      cleanup,
    } = renderPanel(rootStore);

    typeMessage("hi");
    await submit();

    typeMessage("follow-up");
    await submit();

    // Queued, not sent: the composer empties, the transcript is untouched, and
    // nothing is persisted while the first turn still owns the session.
    expect(queueItems()).toEqual(["follow-up"]);
    expect(inputValue()).toBe("");
    expect(transcripts().join("")).not.toContain("follow-up");
    expect(rootStore.aiChatMessages.orderedData).toHaveLength(0);
    expect(runs).toHaveLength(1);

    release();
    await flushUntil(
      () => rootStore.aiChatMessages.orderedData.length === 4
    );

    expect(runs).toHaveLength(2);
    expect(
      messageText(runs[1].messages[runs[1].messages.length - 1])
    ).toBe("follow-up");
    expect(query("ai-chat-queue")).toBeNull();
    // Every stored row belongs to a turn that was actually sent.
    expect(rootStore.aiChatMessages.orderedData).toHaveLength(4);
    expect(transcripts().join("")).toContain("follow-up");
    cleanup();
  });

  it('ignores a mid-stream send when whenBusy is "drop"', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const runs = fakeConnection({
      deltas: ["The answer"],
      gateBeforeText: gate,
      question: "hi",
    });

    const { query, inputValue, typeMessage, submit, cleanup } = renderPanel(
      rootStore,
      { whenBusy: "drop" }
    );

    typeMessage("hi");
    await submit();

    typeMessage("dropped");
    await submit();

    expect(query("ai-chat-queue")).toBeNull();
    // Dropped, not cleared: the text stays in the composer so the user can
    // send it once the turn is over.
    expect(inputValue()).toBe("dropped");
    expect(runs).toHaveLength(1);

    release();
    await flush();

    expect(runs).toHaveLength(1);
    expect(rootStore.aiChatMessages.orderedData).toHaveLength(2);
    cleanup();
  });

  it('aborts the in-flight turn and sends at once when whenBusy is "interrupt"', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const runs = fakeConnection((run) => {
      // The abandoned frame source still has to settle, the way the real
      // connection does once its signal aborts.
      run.signal?.addEventListener("abort", () => release());
      return {
        deltas: ["The answer"],
        gateBeforeText: gate,
        question: messageText(run.messages[run.messages.length - 1]),
      };
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore, {
      whenBusy: "interrupt",
    });

    typeMessage("hi");
    await submit();
    expect(runs).toHaveLength(1);

    typeMessage("urgent");
    await submit();

    expect(runs[0].signal?.aborted).toBe(true);
    expect(runs).toHaveLength(2);
    expect(query("ai-chat-queue")).toBeNull();

    await flushUntil(
      () => rootStore.aiChatMessages.orderedData.length === 2
    );

    // The interrupted turn wrote no row; the interrupting one did.
    const stored = rootStore.aiChatMessages.orderedData;
    expect(stored.map((row) => row.content).sort()).toEqual(
      ["The answer", "urgent"].sort()
    );
    expect(messageText(runs[1].messages[runs[1].messages.length - 1])).toBe(
      "urgent"
    );
    cleanup();
  });

  it("cancels one queued message before it drains", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const runs = fakeConnection((run) => ({
      deltas: ["ok"],
      gateBeforeText: gate,
      question: messageText(run.messages[run.messages.length - 1]),
    }));

    const {
      query,
      click,
      typeMessage,
      submit,
      queueItems,
      cancelButtons,
      cleanup,
    } = renderPanel(rootStore);

    typeMessage("hi");
    await submit();

    typeMessage("first");
    await submit();
    typeMessage("second");
    await submit();

    expect(queueItems()).toEqual(["first", "second"]);

    await click(cancelButtons()[0]);

    expect(queueItems()).toEqual(["second"]);
    expect(query("ai-chat-queue")?.textContent).not.toContain("first");

    release();
    await flushUntil(() => runs.length === 2);

    // The cancelled item never reaches the connection.
    expect(
      messageText(runs[1].messages[runs[1].messages.length - 1])
    ).toBe("second");
    cleanup();
  });

  it("discards queued messages when the in-flight turn is stopped", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const runs = fakeConnection((run) => {
      run.signal?.addEventListener("abort", () => release());
      return {
        deltas: ["Hel", "lo"],
        gateAfter: { index: 0, promise: gate },
      };
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);

    typeMessage("hi");
    await submit();
    typeMessage("later");
    await submit();

    expect(query("ai-chat-queue")).not.toBeNull();

    const stop = query("ai-chat-stop") as HTMLButtonElement;
    await act(async () => {
      stop.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });

    expect(query("ai-chat-queue")).toBeNull();
    expect(runs).toHaveLength(1);

    release();
    await flush();

    // Nothing drained and nothing was persisted: the abandoned turn took the
    // queue with it.
    expect(runs).toHaveLength(1);
    expect(rootStore.aiChatMessages.orderedData).toHaveLength(0);
    cleanup();
  });

  it("renders a visible error notice when the stream throws AiChatError", async () => {
    fakeConnection({
      deltas: [],
      error: new AiChatError("Too many requests", "http", 429),
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const notice = query("ai-chat-error");
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain("Too many requests");
    // The banner announces itself to assistive technology as it appears.
    expect(notice?.getAttribute("role")).toBe("alert");
    cleanup();
  });

  it("shows the upstream notice instead of a mid-run provider error", async () => {
    const providerDetail = "provider quota exceeded for org-123";
    fakeConnection({
      deltas: [],
      error: Object.assign(new Error(providerDetail), {
        code: "upstream_unavailable",
      }),
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const notice = query("ai-chat-error");
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain(
      "The AI service is temporarily unavailable. Please try again."
    );
    // The provider's own message is logged server-side only; the panel must
    // never render it back to the user.
    expect(document.body.textContent).not.toContain(providerDetail);
    cleanup();
  });

  it("shows the upstream notice for a pre-stream failure the header flags", async () => {
    fakeConnection({ deltas: [], kind: "upstream_unavailable" });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    expect(query("ai-chat-error")?.textContent).toContain(
      "The AI service is temporarily unavailable. Please try again."
    );
    cleanup();
  });

  it("shows the workspace-disabled message for a 404", async () => {
    fakeConnection({
      deltas: [],
      error: new AiChatError("Resource not found", "http", 404),
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    expect(query("ai-chat-error")?.textContent).toContain(
      "AI chat is not enabled for this workspace"
    );
    cleanup();
  });

  it("renders a grounding refusal inline and offers a retry, not a failure badge", async () => {
    const refusal =
      "This assistant only answers from this workspace’s knowledge base";
    fakeConnection({ deltas: [refusal], question: "hi", kind: "refusal" });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    expect(query("message-user")?.textContent).toBe("hi");
    expect(query("message-assistant")?.textContent).toContain(refusal);
    // The header flags the run as a refusal even though it completed cleanly,
    // so the banner offers one more try instead of a silent dead end.
    expect(query("ai-chat-error")?.textContent).toContain(
      "The AI chat request was declined"
    );
    expect(query("ai-chat-retry")?.textContent).toBe("Retry");
    // A refusal is still an ordinary assistant turn: no failure badge.
    expect(query("message-status-error")).toBeNull();
    expect(query("message-status-completed")).toBeNull();
    cleanup();
  });

  it("retries a refused turn's own prompt without refilling the composer", async () => {
    const refusal =
      "This assistant only answers from this workspace’s knowledge base";
    let attempt = 0;
    const runs = fakeConnection(() => {
      attempt += 1;

      return attempt === 1
        ? { deltas: [refusal], question: "hi", kind: "refusal" }
        : { deltas: ["grounded answer"], question: "hi" };
    });

    const { query, click, inputValue, typeMessage, submit, cleanup } =
      renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    const retry = query("ai-chat-retry") as HTMLButtonElement | null;
    expect(query("ai-chat-error")).not.toBeNull();
    expect(retry?.disabled).toBe(false);
    // A refusal is persisted before the frames, so the question already lives
    // in the transcript. Refilling the composer would show it twice and a
    // submit from there would store a second copy of the same turn.
    expect(inputValue()).toBe("");

    await click(retry);
    await flush();

    expect(runs).toHaveLength(2);
    // The retry resent the refused turn's own prompt, not the composer.
    expect(messageText(runs[1].messages[0])).toBe("hi");
    expect(query("ai-chat-error")).toBeNull();
    expect(query("ai-chat-retry")).toBeNull();
    cleanup();
  });

  it("shows a retry-later notice for a busy response header and restores the text", async () => {
    const runs = fakeConnection({ deltas: [], kind: "busy" });

    const {
      query,
      inputValue,
      typeMessage,
      submit,
      queueItems,
      cleanup,
    } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();
    await flush();

    expect(query("ai-chat-error")?.textContent).toContain(
      "Another AI chat response is still in progress"
    );

    // Nothing was sent, so the question is still the user's: it comes back to
    // the composer and its draft, ready to retry, without being queued.
    expect(inputValue()).toBe("hi");
    expect(readDraft("session-new")).toBe("hi");
    expect(queueItems()).toEqual([]);
    expect(query("ai-chat-queue")).toBeNull();

    // The refused turn reached the wire but wrote nothing.
    expect(runs).toHaveLength(1);
    expect(rootStore.aiChatMessages.orderedData).toHaveLength(0);
    cleanup();
  });

  it("shows the ceiling notice for an over_ceiling response header, with no retry", async () => {
    fakeConnection({ deltas: [], question: "hi", kind: "over_ceiling" });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();
    await flush();

    const notice = query("ai-chat-error");
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain(
      "This turn is too long for the assistant to process"
    );
    // The ceiling has its own copy: it is neither the grounding refusal nor
    // the generic failure, and the run it names is over.
    expect(notice?.textContent).not.toContain(
      "The AI chat request was declined"
    );
    expect(notice?.textContent).not.toContain(
      "Another AI chat response is still in progress"
    );
    expect(notice?.textContent).not.toContain(
      "The AI chat request failed. Try again?"
    );
    // Terminal: no retry affordance, and the spinner is gone.
    expect(query("ai-chat-retry")).toBeNull();
    expect(query("ai-chat-spinner")).toBeNull();
    cleanup();
  });

  it("shows the upstream unavailable notice in place of the generic one", async () => {
    const runs = fakeConnection({ deltas: [], kind: "upstream_unavailable" });

    const { typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();
    await flush();

    const notices = document.querySelectorAll('[data-testid="ai-chat-error"]');
    expect(notices).toHaveLength(1);
    expect(notices[0].textContent).toContain(
      "The AI service is temporarily unavailable. Please try again."
    );
    // The upstream copy replaces the generic stream failure; it never stacks.
    expect(notices[0].textContent).not.toContain("The AI chat stream failed");

    expect(runs).toHaveLength(1);
    expect(rootStore.aiChatMessages.orderedData).toHaveLength(0);
    cleanup();
  });

  it("does not restore a queued message alongside a refused submitted turn", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const runs = fakeConnection({
      deltas: [],
      kind: "busy",
      gateBeforeFinish: gate,
    });

    const {
      inputValue,
      typeMessage,
      submit,
      queueItems,
      cleanup,
    } = renderPanel(rootStore);

    typeMessage("hi");
    await submit();

    // A message arriving while the refused turn is still open.
    typeMessage("later");
    await submit();
    expect(queueItems()).toEqual(["later"]);

    release();
    await flushUntil(() => inputValue() === "hi");

    // Only the turn the user submitted comes back. The queued item is
    // discarded with the failed drain, never copied into the composer as well.
    expect(inputValue()).toBe("hi");
    expect(queueItems()).toEqual([]);
    expect(runs).toHaveLength(1);
    cleanup();
  });

  it("shows the session-expired message for a 403", async () => {
    fakeConnection({
      deltas: [],
      error: new AiChatError("CSRF token invalid", "http", 403),
    });

    const { query, typeMessage, submit, cleanup } = renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    expect(query("ai-chat-error")?.textContent).toContain(
      "Your session has expired, refresh the page to continue"
    );
    cleanup();
  });

  it("surfaces a lost assistant turn and marks it not saved", async () => {
    // The answer streamed and the run finished, then the server reported that
    // the turn could not be stored. Nothing was written, so a re-read would
    // return no rows: the transcript must keep what the user already read.
    fakeConnection({
      deltas: ["An answer the server failed to store"],
      question: "hi",
      runError: {
        message: "The assistant turn could not be persisted",
        code: "persistence-failed",
      },
    });

    const { query, transcripts, typeMessage, submit, cleanup } =
      renderPanel(rootStore);
    typeMessage("hi");
    await submit();

    expect(transcripts().join("")).toContain(
      "An answer the server failed to store"
    );
    expect(query("ai-chat-error")?.textContent).toContain(
      "The assistant's answer could not be saved to your chat history."
    );
    expect(query("ai-chat-not-saved")?.textContent).toBe("Not saved");
    expect(query("ai-chat-no-source")).toBeNull();
    cleanup();
  });

  it("restores an unsent draft after the panel is unmounted and remounted", async () => {
    mockEndpoints([]);
    const rootStore = new RootStore();

    let panel = renderPanel(rootStore);
    panel.typeMessage("half-typed question");
    // The draft writer debounces; commit what the keystrokes queued rather
    // than sleeping past the debounce window.
    flushDrafts();
    panel.cleanup();

    panel = renderPanel(rootStore);
    expect(panel.inputValue()).toBe("half-typed question");
    panel.cleanup();
  });

  it("restores the active conversation when the panel is closed and reopened", async () => {
    mockEndpoints([
      {
        id: "session-a",
        title: "Alpha conversation",
        createdAt: "2024-01-01T00:00:00.000Z",
        updatedAt: "2024-01-02T00:00:00.000Z",
      },
    ]);
    const rootStore = new RootStore();
    rootStore.aiChatSessions.add({
      id: "session-a",
      title: "Alpha conversation",
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-02T00:00:00.000Z",
    } as never);
    // Inserted newest-first on purpose: the transcript must render in seq
    // order, not in store-insertion order.
    seedMessage(rootStore, "session-a", {
      id: "m-a2",
      seq: 2,
      role: "assistant",
      content: "answer one",
    });
    seedMessage(rootStore, "session-a", {
      id: "m-a1",
      seq: 1,
      role: "user",
      content: "question one",
    });

    // First open: the panel starts on a new conversation, so the session is
    // picked explicitly.
    let panel = renderPanel(rootStore);
    await panel.click(panel.query("ai-chat-history-trigger"));
    await panel.click(panel.query("ai-chat-session-session-a"));
    expect(panel.transcripts()).toEqual(["question one", "answer one"]);
    panel.cleanup();

    // Reopen. No dropdown interaction of any kind – closing the panel is an
    // unmount, and the user must come back to the conversation they were
    // reading without re-picking it from the list.
    panel = renderPanel(rootStore);
    expect(panel.transcripts()).toEqual(["question one", "answer one"]);
    panel.cleanup();

    // A second close/reopen cycle must converge on the same transcript, not
    // accumulate duplicates of the messages.
    panel = renderPanel(rootStore);
    expect(panel.transcripts()).toEqual(["question one", "answer one"]);
    panel.cleanup();
  });

  it("leaves the panel on an empty conversation after an explicit New chat", async () => {
    mockEndpoints([
      {
        id: "session-a",
        title: "Alpha conversation",
        createdAt: "2024-01-01T00:00:00.000Z",
        updatedAt: "2024-01-02T00:00:00.000Z",
      },
    ]);
    const rootStore = new RootStore();
    rootStore.aiChatSessions.add({
      id: "session-a",
      title: "Alpha conversation",
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-02T00:00:00.000Z",
    } as never);
    seedMessage(rootStore, "session-a", {
      id: "m-a1",
      seq: 1,
      role: "user",
      content: "question one",
    });

    const panel = renderPanel(rootStore);
    await panel.click(panel.query("ai-chat-history-trigger"));
    await panel.click(panel.query("ai-chat-session-session-a"));
    expect(panel.transcripts()).toEqual(["question one"]);

    await panel.click(panel.query("ai-chat-history-trigger"));
    await panel.click(panel.query("ai-chat-new"));
    expect(panel.transcripts()).toEqual([]);

    panel.cleanup();
  });

  it("restores both turns of a stored conversation from the messages endpoint", async () => {
    const post = vi.mocked(client.post);
    post.mockImplementation((async (path: string) => {
      if (path === "/ai.sessions.list") {
        return {
          data: {
            sessions: [
              {
                id: "session-a",
                title: "Alpha conversation",
                createdAt: "2024-01-01T00:00:00.000Z",
                updatedAt: "2024-01-02T00:00:00.000Z",
              },
            ],
          },
        };
      }
      if (path === "/ai.messages.list") {
        return {
          data: {
            messages: [
              {
                id: "m2",
                seq: 2,
                role: "assistant",
                content: "answer one",
                status: "completed",
                runId: "run-1",
                createdAt: "2024-01-02T00:00:00.000Z",
              },
              {
                id: "m1",
                seq: 1,
                role: "user",
                content: "question one",
                status: "completed",
                runId: "run-1",
                createdAt: "2024-01-01T00:00:00.000Z",
              },
            ],
            truncated: false,
          },
        };
      }
      return defaultPost(path);
    }) as never);

    const rootStore = new RootStore();
    rootStore.aiChatSessions.add({
      id: "session-a",
      title: "Alpha conversation",
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-02T00:00:00.000Z",
    } as never);
    rootStore.aiChatSessions.setSelectedSessionId("session-a");

    const panel = renderPanel(rootStore);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Read back through `ai.messages.list`, the path a reopen actually takes:
    // the assistant turn must render alongside the question.
    expect(vi.mocked(client.post)).toHaveBeenCalledWith("/ai.messages.list", {
      sessionId: "session-a",
    });
    expect(panel.transcripts()).toEqual(["question one", "answer one"]);
    panel.cleanup();
  });

  it("loads an older page only when the last page was truncated", async () => {
    const post = vi.mocked(client.post);
    const storedMessage = (id: string, seq: number, content: string) => ({
      id,
      seq,
      role: seq % 2 === 1 ? "user" : "assistant",
      content,
      status: "completed",
      runId: "run-1",
      createdAt: "2024-01-01T00:00:00.000Z",
    });
    post.mockImplementation((async (
      path: string,
      body?: { beforeSeq?: number }
    ) => {
      if (path === "/ai.sessions.list") {
        return {
          data: {
            sessions: [
              {
                id: "session-a",
                title: "Long conversation",
                createdAt: "2024-01-01T00:00:00.000Z",
                updatedAt: "2024-01-02T00:00:00.000Z",
              },
            ],
          },
        };
      }
      if (path === "/ai.messages.list") {
        if (body?.beforeSeq === 3) {
          return {
            data: {
              messages: [
                storedMessage("m2", 2, "answer one"),
                storedMessage("m1", 1, "question one"),
              ],
              truncated: false,
            },
          };
        }
        return {
          data: {
            messages: [
              storedMessage("m4", 4, "answer two"),
              storedMessage("m3", 3, "question two"),
            ],
            truncated: true,
            cursor: 3,
          },
        };
      }
      return defaultPost(path);
    }) as never);

    const rootStore = new RootStore();
    rootStore.aiChatSessions.add({
      id: "session-a",
      title: "Long conversation",
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-02T00:00:00.000Z",
    } as never);
    rootStore.aiChatSessions.setSelectedSessionId("session-a");

    const panel = renderPanel(rootStore);
    await flush();

    expect(panel.query("ai-chat-load-earlier")).not.toBeNull();
    expect(panel.transcripts()).toEqual(["question two", "answer two"]);

    await panel.click(panel.query("ai-chat-load-earlier"));
    await flush();

    expect(post).toHaveBeenCalledWith("/ai.messages.list", {
      sessionId: "session-a",
      beforeSeq: 3,
    });
    expect(panel.transcripts()).toEqual([
      "question one",
      "answer one",
      "question two",
      "answer two",
    ]);

    // The older page closed the cursor, so the control goes away.
    expect(panel.query("ai-chat-load-earlier")).toBeNull();
    panel.cleanup();
  });

  it("renders the stored tool-call digest of a reopened answer", async () => {
    const post = vi.mocked(client.post);
    post.mockImplementation((async (path: string) => {
      if (path === "/ai.sessions.list") {
        return {
          data: {
            sessions: [
              {
                id: "session-a",
                title: "Digest conversation",
                createdAt: "2024-01-01T00:00:00.000Z",
                updatedAt: "2024-01-02T00:00:00.000Z",
              },
            ],
          },
        };
      }
      if (path === "/ai.messages.list") {
        return {
          data: {
            messages: [
              {
                id: "m2",
                seq: 2,
                role: "assistant",
                content: "Refunds are processed within five days.",
                status: "completed",
                runId: "run-1",
                citationMiss: false,
                toolCallDigest: {
                  toolCalls: [
                    {
                      toolCallId: "call-1",
                      toolName: "search_workspace",
                      arguments: { query: "refund policy" },
                      documentIds: ["doc-1"],
                      titles: ["Refund policy"],
                      links: ["/doc/refund-policy"],
                      characterCount: 420,
                      truncated: false,
                    },
                  ],
                },
                createdAt: "2024-01-02T00:00:00.000Z",
              },
              {
                id: "m1",
                seq: 1,
                role: "user",
                content: "what is our refund policy?",
                status: "completed",
                runId: "run-1",
                createdAt: "2024-01-01T00:00:00.000Z",
              },
            ],
            truncated: false,
          },
        };
      }
      return defaultPost(path);
    }) as never);

    const rootStore = new RootStore();
    rootStore.aiChatSessions.add({
      id: "session-a",
      title: "Digest conversation",
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-02T00:00:00.000Z",
    } as never);
    rootStore.aiChatSessions.setSelectedSessionId("session-a");

    const panel = renderPanel(rootStore);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(panel.transcripts().join("|")).toContain(
      "Refunds are processed within five days."
    );
    expect(panel.query("ai-chat-tool-call")).not.toBeNull();
    expect(panel.query("ai-chat-tool-name")?.textContent).toBe(
      "search_workspace"
    );
    expect(panel.query("ai-chat-tool-input")?.textContent).toContain(
      "Refund policy"
    );
    // A stored call is finished: it must not show the live spinner, and it has
    // no result body to show as output.
    expect(panel.query("ai-chat-tool-pending")).toBeNull();
    expect(panel.query("ai-chat-tool-output")).toBeNull();
    panel.cleanup();
  });

  it("shows each session's own transcript when switching between sessions", async () => {
    mockEndpoints([
      {
        id: "session-a",
        title: "Alpha conversation",
        createdAt: "2024-01-01T00:00:00.000Z",
        updatedAt: "2024-01-02T00:00:00.000Z",
      },
      {
        id: "session-b",
        title: "Beta conversation",
        createdAt: "2024-01-03T00:00:00.000Z",
        updatedAt: "2024-01-04T00:00:00.000Z",
      },
    ]);
    const rootStore = new RootStore();
    rootStore.aiChatSessions.add({
      id: "session-a",
      title: "Alpha conversation",
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-02T00:00:00.000Z",
    } as never);
    rootStore.aiChatSessions.add({
      id: "session-b",
      title: "Beta conversation",
      createdAt: "2024-01-03T00:00:00.000Z",
      updatedAt: "2024-01-04T00:00:00.000Z",
    } as never);
    seedMessage(rootStore, "session-a", {
      id: "m-a",
      seq: 1,
      role: "user",
      content: "Alpha question",
    });
    seedMessage(rootStore, "session-b", {
      id: "m-b",
      seq: 1,
      role: "user",
      content: "Beta question",
    });
    seedMessage(rootStore, "session-b", {
      id: "m-b2",
      seq: 2,
      role: "assistant",
      content: "Beta answer",
    });

    const panel = renderPanel(rootStore);
    await panel.click(panel.query("ai-chat-history-trigger"));
    await panel.click(panel.query("ai-chat-session-session-b"));

    // Exactly the messages of session B, nothing from A.
    expect(panel.transcripts()).toEqual(["Beta question", "Beta answer"]);

    await panel.click(panel.query("ai-chat-history-trigger"));
    await panel.click(panel.query("ai-chat-session-session-a"));

    // Switching back shows exactly the messages of session A.
    expect(panel.transcripts()).toEqual(["Alpha question"]);

    panel.cleanup();
  });

  it("creates a session before the first send and addresses it by thread id", async () => {
    const runs = fakeConnection({
      deltas: ["ok"],
      question: "what is our refund policy?",
    });

    const panel = renderPanel(new RootStore());
    panel.typeMessage("what is our refund policy?");
    await panel.submit();

    // A conversation is created before the turn is sent, so the server has a
    // session to write both rows into – without one the turn is stateless and
    // the transcript dies with the panel.
    expect(vi.mocked(client.post)).toHaveBeenCalledWith(
      "/ai.sessions.create",
      {}
    );
    expect(runs).toHaveLength(1);
    // The created session is the AG-UI thread id, and the wire carries only the
    // question – the server rebuilds the window from committed rows.
    expect(runs[0].threadId).toBe("session-new");
    expect(runs[0].messages).toHaveLength(1);
    expect(runs[0].messages[0].role).toBe("user");
    expect(messageText(runs[0].messages[0])).toBe(
      "what is our refund policy?"
    );
    panel.cleanup();
  });

  it("addresses a stored conversation by its thread id without owning its history", async () => {
    const session = {
      id: "session-a",
      title: "Alpha conversation",
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-02T00:00:00.000Z",
    };
    mockEndpoints([session]);
    const rootStore = new RootStore();
    rootStore.aiChatSessions.add(session as never);
    seedMessage(rootStore, "session-a", {
      id: "m-a1",
      seq: 1,
      role: "user",
      content: "question one",
    });
    seedMessage(rootStore, "session-a", {
      id: "m-a2",
      seq: 2,
      role: "assistant",
      content: "answer one",
    });

    const runs = fakeConnection({
      deltas: ["ok"],
      question: "and the deadline?",
    });

    const panel = renderPanel(rootStore);
    await panel.click(panel.query("ai-chat-history-trigger"));
    await panel.click(panel.query("ai-chat-session-session-a"));
    panel.typeMessage("and the deadline?");
    await panel.submit();

    expect(runs).toHaveLength(1);
    expect(runs[0].threadId).toBe("session-a");
    // The client is a frame source only: it sends the new turn, never the
    // committed transcript it does not own.
    expect(runs[0].messages).toHaveLength(1);
    expect(messageText(runs[0].messages[0])).toBe("and the deadline?");
    panel.cleanup();
  });

  it("surfaces the server's message when it rejects the request", async () => {
    fakeConnection({
      deltas: [],
      error: new AiChatError(
        "messages: Too small: expected array to have >=1 items",
        "http",
        400
      ),
    });

    const panel = renderPanel(new RootStore());
    panel.typeMessage("hi");
    await panel.submit();

    const notice = panel.query("ai-chat-error")?.textContent ?? "";
    expect(notice).toContain(
      "messages: Too small: expected array to have >=1 items"
    );
    expect(notice).not.toContain("The AI chat request failed. Try again?");
    panel.cleanup();
  });

  it("keeps the transcript pinned to the latest turn", async () => {
    fakeConnection({ deltas: ["ok"], question: "hi" });

    const panel = renderPanel(rootStore);
    const transcript = panel.query("ai-chat-transcript") as HTMLElement;
    Object.defineProperty(transcript, "scrollHeight", {
      configurable: true,
      value: 480,
    });

    panel.typeMessage("hi");
    await panel.submit();

    expect(transcript.scrollTop).toBe(480);
    panel.cleanup();
  });

  it("aborts the in-flight stream when the panel unmounts", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const runs = fakeConnection((run) => {
      run.signal?.addEventListener("abort", () => release());
      return {
        deltas: ["Hel", "lo"],
        gateAfter: { index: 0, promise: gate },
      };
    });

    const panel = renderPanel(rootStore);
    panel.typeMessage("hi");
    await panel.submit();

    expect(runs[0].signal?.aborted).toBe(false);

    panel.cleanup();

    expect(runs[0].signal?.aborted).toBe(true);
  });

  it("clears the pending turn and aborts when New chat is chosen mid-stream", async () => {
    const session = {
      id: "session-a",
      title: "Alpha conversation",
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-02T00:00:00.000Z",
    };
    mockEndpoints([session]);
    const rootStore = new RootStore();
    rootStore.aiChatSessions.add(session as never);
    rootStore.aiChatSessions.setSelectedSessionId("session-a");

    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const runs = fakeConnection((run) => {
      run.signal?.addEventListener("abort", () => release());
      return {
        deltas: ["partial", " answer"],
        gateAfter: { index: 0, promise: gate },
      };
    });

    const panel = renderPanel(rootStore);
    panel.typeMessage("hi");
    await panel.submit();

    expect(panel.transcripts()).toEqual(["hi", "partial"]);

    await panel.click(panel.query("ai-chat-history-trigger"));
    await panel.click(panel.query("ai-chat-new"));

    expect(panel.transcripts()).toEqual([]);
    expect(runs[0].signal?.aborted).toBe(true);
    panel.cleanup();
  });

  it("clears the pending turn and aborts when another session is selected mid-stream", async () => {
    const sessionA = {
      id: "session-a",
      title: "Alpha conversation",
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-02T00:00:00.000Z",
    };
    const sessionB = {
      id: "session-b",
      title: "Beta conversation",
      createdAt: "2024-01-03T00:00:00.000Z",
      updatedAt: "2024-01-04T00:00:00.000Z",
    };
    mockEndpoints([sessionA, sessionB]);
    const rootStore = new RootStore();
    rootStore.aiChatSessions.add(sessionA as never);
    rootStore.aiChatSessions.add(sessionB as never);
    rootStore.aiChatSessions.setSelectedSessionId("session-a");
    seedMessage(rootStore, "session-b", {
      id: "m-b1",
      seq: 1,
      role: "user",
      content: "Beta question",
    });

    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const runs = fakeConnection((run) => {
      run.signal?.addEventListener("abort", () => release());
      return {
        deltas: ["partial", " answer"],
        gateAfter: { index: 0, promise: gate },
      };
    });

    const panel = renderPanel(rootStore);
    panel.typeMessage("hi");
    await panel.submit();

    expect(panel.transcripts()).toEqual(["hi", "partial"]);

    await panel.click(panel.query("ai-chat-history-trigger"));
    await panel.click(panel.query("ai-chat-session-session-b"));

    expect(panel.transcripts()).toEqual(["Beta question"]);
    expect(runs[0].signal?.aborted).toBe(true);
    panel.cleanup();
  });

  it("seeds the composer from a starter prompt until the first turn", async () => {
    const runs = fakeConnection((run) => ({
      deltas: ["ok"],
      question: messageText(run.messages[run.messages.length - 1]),
    }));
    const { query, click, pressEnter, inputValue, cleanup } =
      renderPanel(rootStore);

    const starters = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        '[data-testid="ai-chat-starter"]'
      )
    );
    expect(starters.length).toBeGreaterThan(0);

    await click(starters[0]);
    expect(inputValue()).toBe(starters[0].textContent);

    await pressEnter();
    await flush();

    expect(runs).toHaveLength(1);
    expect(messageText(runs[0].messages[0])).toBe(starters[0].textContent);
    expect(query("ai-chat-starters")).toBeNull();
    cleanup();
  });

  it("marks a stored assistant turn that found no sources", async () => {
    mockEndpoints([
      {
        id: "session-a",
        title: "Alpha conversation",
        createdAt: "2024-01-01T00:00:00.000Z",
        updatedAt: "2024-01-02T00:00:00.000Z",
      },
    ]);
    const store = new RootStore();
    store.aiChatSessions.add({
      id: "session-a",
      title: "Alpha conversation",
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-02T00:00:00.000Z",
    } as never);
    seedMessage(store, "session-a", {
      id: "m-a2",
      seq: 2,
      role: "assistant",
      content: "answer one",
      citationMiss: true,
    });
    seedMessage(store, "session-a", {
      id: "m-a1",
      seq: 1,
      role: "user",
      content: "question one",
    });

    fakeConnection({ deltas: [], skipText: true });
    const panel = renderPanel(store);
    await panel.click(panel.query("ai-chat-history-trigger"));
    await panel.click(panel.query("ai-chat-session-session-a"));

    expect(panel.transcripts()).toEqual([
      "question one",
      "answer oneNo sources found",
    ]);
    expect(panel.query("ai-chat-no-source")?.textContent).toBe(
      "No sources found"
    );
    expect(panel.query("ai-chat-starters")).toBeNull();
    panel.cleanup();
  });

  it("retries the failed turn's own prompt, never the composer buffer", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let attempt = 0;
    const runs = fakeConnection(() => {
      attempt += 1;

      return attempt === 1
        ? { deltas: [], kind: "busy" }
        : {
            deltas: ["second answer"],
            question: "first question",
            gateBeforeFinish: gate,
          };
    });

    const panel = renderPanel(rootStore);
    panel.typeMessage("first question");
    await panel.submit();
    await flush();

    // The busy refusal put the prompt back in the composer, so the user can
    // edit it before reaching for Retry; the buffer and the failed turn then
    // hold different text.
    expect(panel.inputValue()).toBe("first question");
    panel.typeMessage("something else entirely");

    const retry = panel.query("ai-chat-retry") as HTMLButtonElement | null;
    expect(panel.query("ai-chat-error")).not.toBeNull();
    expect(retry).not.toBeNull();
    expect(retry?.disabled).toBe(false);

    await panel.click(retry);
    await flush();

    // In flight: the banner cleared with the new turn, so the control is gone
    // rather than offering a second concurrent send.
    expect(panel.query("ai-chat-error")).toBeNull();
    expect(panel.query("ai-chat-retry")).toBeNull();
    expect(panel.query("ai-chat-stop")).not.toBeNull();

    // The retry resent the failed turn's text, not the edited buffer.
    expect(runs).toHaveLength(2);
    expect(messageText(runs[1].messages[0])).toBe("first question");

    release();
    await flushUntil(() => panel.query("ai-chat-stop") === null);

    // Success clears the banner and, with it, the retry control.
    expect(panel.query("ai-chat-error")).toBeNull();
    expect(panel.query("ai-chat-retry")).toBeNull();
    panel.cleanup();
  });

  it("offers retry beneath the banner for an upstream failure", async () => {
    fakeConnection({ deltas: [], kind: "upstream_unavailable" });

    const panel = renderPanel(rootStore);
    panel.typeMessage("hi");
    await panel.submit();
    await flush();

    expect(panel.query("ai-chat-error")).not.toBeNull();
    const retry = panel.query("ai-chat-retry");
    expect(retry?.textContent).toBe("Retry");
    panel.cleanup();
  });

  it("offers no retry for a rejected request", async () => {
    fakeConnection({
      deltas: [],
      error: new AiChatError("Forbidden", "http", 403),
    });

    const panel = renderPanel(rootStore);
    panel.typeMessage("hi");
    await panel.submit();
    await flush();

    expect(panel.query("ai-chat-error")?.textContent).toContain(
      "Your session has expired"
    );
    expect(panel.query("ai-chat-retry")).toBeNull();
    panel.cleanup();
  });

  it("offers no retry for a network failure", async () => {
    fakeConnection({
      deltas: [],
      error: new AiChatError("offline", "network"),
    });

    const panel = renderPanel(rootStore);
    panel.typeMessage("hi");
    await panel.submit();
    await flush();

    expect(panel.query("ai-chat-error")?.textContent).toContain(
      "A network error occurred"
    );
    expect(panel.query("ai-chat-retry")).toBeNull();
    panel.cleanup();
  });
});
