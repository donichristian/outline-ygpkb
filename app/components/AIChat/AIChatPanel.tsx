import { ChatClient } from "@tanstack/ai-client";
import type { UIMessage } from "@tanstack/ai-client";
import { observer } from "mobx-react";
import { GrowIcon, InfoIcon, ShrinkIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import styled, { css } from "styled-components";
import { s } from "@shared/styles";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import Input from "~/components/Input";
import Scrollable from "~/components/Scrollable";
import Text from "~/components/Text";
import Tooltip from "~/components/Tooltip";
import useKeyDown from "~/hooks/useKeyDown";
import useMobile from "~/hooks/useMobile";
import useStores from "~/hooks/useStores";
import SidebarLayout from "~/scenes/Document/components/SidebarLayout";
import {
  clearDraft,
  createAiChatConnection,
  flushDrafts,
  readDraft,
  toAiChatError,
  writeDraft,
} from "~/utils/aiChat";
import { restorePendingPrompt, useAIChatPanel } from "./AIChatContext";
import type {
  AiChatError,
  AiChatErrorKind,
  AiChatKind,
  AiChatMessage,
  AiChatToolCallDigest,
  AiChatTurnStatus,
  AiChatWhenBusy,
} from "~/utils/aiChat";
import type { AiChatPrefill } from "./AIChatContext";
import AIChatHistory from "./AIChatHistory";

/*
 * State ownership in this panel.
 *
 * React-local (dies with the panel):
 * - `pending` – turns still streaming, before the store re-read
 * - `isStreaming`, `error`, `reasoning` – the in-flight turn only
 * - `input` – the composer's current text
 * - `queued` – messages waiting for the in-flight turn to settle; ephemeral,
 *   never persisted and discarded when the panel closes
 *
 * Store-backed (`aiChatSessions` / `aiChatMessages`, survives close/reopen):
 * - committed transcript rows, session list and selected session
 *
 * `ChatClient` is a per-turn frame source only; it never owns committed
 * history. Drafts live in `localStorage`, keyed per session
 * (`aiChat.draft.<id>`) plus a pending key (`aiChat.draft.pending`) for text
 * typed before a session exists — see `app/utils/aiChat.ts`.
 */

type Props = {
  /** Called when the user closes the panel. */
  onClose: () => void;
  /**
   * What a send does while a turn is already streaming: `queue` (default) keeps
   * it until the turn settles, `drop` ignores it, and `interrupt` abandons the
   * turn to send it immediately. The queue lives here rather than on the
   * `ChatClient` because the panel builds a fresh client per turn, so the
   * library's own queue could never survive into the next one.
   */
  whenBusy?: AiChatWhenBusy;
};

/** One tool call, in the shape the transcript renders it. */
type ToolCallView = {
  /** The tool call id, stable across streamed updates. */
  id: string;
  /** The name of the tool the model invoked. */
  name: string;
  /** The parsed call input, once the model finished streaming it. */
  input?: unknown;
  /** The tool's result, absent while the call is still running. */
  output?: unknown;
  /**
   * Whether the call is finished. A live call derives this from its output; a
   * stored digest carries no result body to inspect, so it states it directly.
   */
  complete?: boolean;
};

/** A transcript entry: the turn sent to the provider, or one read back. */
type TranscriptTurn = {
  /** The position of the turn within the session, when it has one. */
  seq?: number;
  /** Who authored the turn. */
  role: AiChatMessage["role"];
  /** The turn body. */
  content: string;
  /** The tool calls made while producing a live turn. */
  toolCalls?: ToolCallView[];

  /**
   * The stored, body-free record of the tool calls a live turn made. Only a
   * turn read back from the server carries one, and it is what keeps the
   * evidence for a reopened answer visible instead of reduced to prose.
   */
  digest?: AiChatToolCallDigest;
  /** How the turn ended, for a turn read back from the server. */
  status?: AiChatTurnStatus;
  /** Whether a stored assistant turn carried no source a tool returned. */
  citationMiss?: boolean;
};

/** The suggestions shown before the first turn, each naming a served capability. */
const StarterPrompts = [
  "Summarise this document",
  "What documents do we have about onboarding?",
  "Recommend documents to read about our roadmap",
];

/** A message waiting for the in-flight turn to settle. */
type QueuedTurn = {
  /** Identifies the item, so it can be cancelled on its own. */
  id: number;
  /** The message to send once the turn settles. */
  content: string;
};

/** How a turn ended, which decides whether the queue drains or is discarded. */
type TurnOutcome = "settled" | "superseded" | "failed";

/**
 * Projects a stored tool-call digest onto the same view the live turn renders,
 * so a reopened answer shows the evidence it was built from. A digest carries
 * no result body by design, so the card renders the call as complete and shows
 * what was read – names, titles and sizes – through its input.
 *
 * @param digest the digest read back from the server, if the turn has one.
 * @returns the tool calls to render, in call order.
 */
function digestToolCalls(
  digest: AiChatToolCallDigest | undefined
): ToolCallView[] {
  return (digest?.toolCalls ?? []).map((toolCall, index) => ({
    id: toolCall.toolCallId ?? `digest-${index}`,
    name: toolCall.toolName ?? "",
    input: toolCall,
    output: undefined,
    complete: true,
  }));
}

/**
 * The text, reasoning and tool calls carried by the client's trailing assistant
 * message. Unknown part types contribute nothing, so a part this panel does not
 * render yet cannot break the turn.
 *
 * @param messages the client's current messages.
 * @returns the joined answer text, joined reasoning text and the tool calls.
 */
function liveAssistant(messages: UIMessage[]): {
  text: string;
  reasoning: string;
  toolCalls: ToolCallView[];
} {
  let assistant: UIMessage | undefined;
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index].role === "assistant") {
      assistant = messages[index];
      break;
    }
  }

  const text: string[] = [];
  const reasoning: string[] = [];
  const toolCalls: ToolCallView[] = [];

  for (const part of assistant?.parts ?? []) {
    switch (part.type) {
      case "text":
        text.push(part.content);
        break;
      case "thinking":
        reasoning.push(part.content);
        break;
      case "tool-call":
        toolCalls.push({
          id: part.id,
          name: part.name,
          input: part.input,
          output: part.output,
        });
        break;
      default:
        break;
    }
  }

  return {
    text: text.join(""),
    reasoning: reasoning.join(""),
    toolCalls,
  };
}

/**
 * Merges the turn still held by the client over the committed rows. The store
 * stays the source of truth: a local turn is dropped the moment the equivalent
 * stored row is read back, so the same question or answer is never rendered
 * twice around the settle boundary.
 *
 * @param stored the committed rows, oldest first.
 * @param pending the local turn, when one is in flight.
 * @returns the transcript to render.
 */
function mergeTurns(
  stored: TranscriptTurn[],
  pending: TranscriptTurn[]
): TranscriptTurn[] {
  let local = pending;
  const lastStored = stored[stored.length - 1];
  const firstLocal = local[0];

  if (
    lastStored &&
    firstLocal &&
    lastStored.role === "user" &&
    firstLocal.role === "user" &&
    lastStored.content === firstLocal.content
  ) {
    local = local.slice(1);
  }

  const storedAnswer = stored[stored.length - 1];
  const localAnswer = local[local.length - 1];

  if (
    storedAnswer &&
    localAnswer &&
    storedAnswer.role === "assistant" &&
    localAnswer.role === "assistant" &&
    storedAnswer.content === localAnswer.content
  ) {
    local = local.slice(0, -1);
  }

  return [...stored, ...local];
}

/**
 * Renders the user-facing message for a failed chat request. The HTTP status
 * decides first, since a rejected request is the case a user can act on – a
 * 404 means the feature is off for the workspace, a 403 an expired session –
 * and the transport's failure kind decides the rest.
 *
 * @param error the error thrown while streaming.
 * @param t the translation function.
 * @returns the message to display to the user.
 */
function errorText(error: AiChatError, t: (key: string) => string): string {
  switch (error.status) {
    case 404:
      return t("AI chat is not enabled for this workspace");
    case 403:
      return t("Your session has expired, refresh the page to continue");
    case 429:
      return t("Too many requests. Try again shortly");
    default:
      break;
  }

  // A rejected request's `error.message` is the server's own JSON envelope
  // message, already localized server-side, so it is surfaced verbatim – it
  // names the field or rule that refused the turn, which the generic copy
  // below cannot. Every other kind's message is an English literal from the
  // transport that can never be localized, so those render from their kind.
  switch (error.kind) {
    case "http":
      return error.message;
    case "network":
      return t("A network error occurred. Try again?");
    case "stream":
      return t("The AI chat stream failed. Try again?");
    case "upstream":
      // One notice, not two: the banner region renders a single error, so an
      // upstream failure replaces the generic copy rather than stacking on it.
      return t("The AI service is temporarily unavailable. Please try again.");
    case "persistence":
      return t("The assistant's answer could not be saved to your chat history.");
    case "busy":
      return t("Another AI chat response is still in progress");
    case "truncated":
      return t("The AI chat answer stopped before it finished");
    case "malformed":
      return t("The AI chat response could not be read");
    case "refusal":
      return t("The AI chat request was declined");
    case "over_ceiling":
      return t("This turn is too long for the assistant to process");
    case "aborted":
      return t("The AI chat request was canceled");
    default:
      return t("The AI chat request failed. Try again?");
  }
}

/**
 * The failure kinds a user can resend the same prompt for. Each one left the
 * turn uncommitted or incomplete, so the same text is worth one more request.
 * Network and rejected-request failures are deliberately absent: their copy
 * sends the user to an admin, which a resend cannot replace.
 */
const RetryableErrorKinds: ReadonlySet<AiChatErrorKind> = new Set([
  "refusal",
  "busy",
  "truncated",
  "upstream",
  "persistence",
]);

/**
 * The right-sidebar AI chat panel: a streaming transcript and a composer. The
 * transcript is rendered as plain text with preserved line breaks – this is
 * intentional for the transport spike, which favours proving the stream over
 * formatting. Markdown rendering can be layered on later.
 *
 * Closing the panel (via `onClose`) clears the transcript and aborts any
 * in-flight stream; the same cleanup runs on unmount.
 */
const AIChatPanel = observer(function AIChatPanel({
  onClose,
  whenBusy = "queue",
}: Props) {
  const { t } = useTranslation();
  const isMobile = useMobile();
  const { aiChatSessions, aiChatMessages } = useStores();
  const sessionId = aiChatSessions.selectedSessionId;
  const [pending, setPending] = React.useState<TranscriptTurn[]>([]);
  const [input, setInput] = React.useState(() =>
    readDraft(sessionId ?? undefined)
  );
  // Starts at the composer so the keystrokes that follow a starter prompt land
  // in the text it seeded.
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [isStreaming, setIsStreaming] = React.useState(false);
  const [error, setError] = React.useState<AiChatError | null>(null);
  // The reasoning of the turn currently streaming. Kept only for the live turn:
  // it is never persisted (the server accumulates `content` alone), so a
  // reopened conversation shows the answer without the thinking behind it.
  const [reasoning, setReasoning] = React.useState("");
  // Messages submitted while a turn streams, held in arrival order until each
  // one is actually sent. The chat client's own queue cannot be used: a client
  // is built per turn, so its queue dies with the turn it waited for. This list
  // is ephemeral — nothing queued is ever written to the transcript or a
  // stored row, and `stopTurn` discards it.
  const [queued, setQueued] = React.useState<QueuedTurn[]>([]);
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const aiChatControls = useAIChatPanel();
  const consumePendingPrompt = aiChatControls?.consumePendingPrompt;
  // The document a prefill refers to, read by the request that sends it. The
  // composer text alone carries no id, and the request needs it top-level.
  const prefillDocumentIdRef = React.useRef<string | null>(null);
  const seedPrefill = React.useCallback(
    (prefill: AiChatPrefill | null) => {
      if (!prefill) {
        return false;
      }
      prefillDocumentIdRef.current = prefill.documentId ?? null;
      setInput(prefill.prompt);
      writeDraft(prefill.prompt, sessionId ?? undefined);
      return true;
    },
    [sessionId]
  );

  // A prefill seeds the composer once, even across a close and reopen of the
  // panel, and is spent on its first send.
  React.useEffect(() => {
    if (consumePendingPrompt) {
      seedPrefill(consumePendingPrompt());
    }
  }, [consumePendingPrompt, seedPrefill]);
  // The client for the turn currently in flight. It is recreated per turn, so
  // it never owns the committed transcript – the store does.
  const clientRef = React.useRef<ChatClient | null>(null);
  // The queue as the async drain reads it. The state above is only for
  // rendering; this ref is authoritative after every `await`.
  const queueRef = React.useRef<QueuedTurn[]>([]);
  // The last id handed to a queued item, so cancellations stay unique across
  // drains.
  const queueIdRef = React.useRef(0);
  // Identifies the current turn. Bumping it orphans every callback and the
  // `handleSubmit` continuation belonging to an aborted or superseded turn.
  const turnRef = React.useRef(0);
  const stopRequestedRef = React.useRef(false);
  const transcriptRef = React.useRef<HTMLDivElement>(null);
  const formRef = React.useRef<HTMLFormElement>(null);

  /**
   * Replaces the queue in both places it lives: the ref the drain loop reads
   * and the state the queue region renders.
   *
   * @param next the new queue, oldest first.
   */
  const replaceQueue = React.useCallback((next: QueuedTurn[]) => {
    queueRef.current = next;
    setQueued(next);
  }, []);

  /** Discards every waiting message; nothing queued is ever sent. */
  const flushQueue = React.useCallback(() => replaceQueue([]), [replaceQueue]);

  /**
   * Abandons the in-flight turn: aborts the client and discards both the
   * streaming frame source and its React callbacks. A deliberate Stop keeps the
   * partial turn visible; callers that switch conversations also clear it. The
   * waiting queue is discarded with the turn, so an abandoned turn can never
   * fire a backlog at the server.
   */
  const stopTurn = React.useCallback(() => {
    turnRef.current += 1;
    stopRequestedRef.current = true;

    const client = clientRef.current;
    clientRef.current = null;
    client?.stop();
    client?.dispose();

    flushQueue();
    setIsStreaming(false);
  }, [flushQueue]);

  // Abort any in-flight stream when the panel unmounts, and commit whatever
  // the composer has typed but not yet written. Without the flush, a draft
  // typed in the last moments before closing is lost to the debounce.
  React.useEffect(
    () => () => {
      turnRef.current += 1;
      const client = clientRef.current;
      clientRef.current = null;
      client?.dispose();
      flushDrafts();
    },
    []
  );

  // The close control advertises Esc. On mobile the vaul Drawer already closes
  // itself on Escape, so registering the shortcut there as well would dismiss
  // both layers from one keypress. Closing is not Stop: a streaming turn keeps
  // running, and only the `ai-chat-stop` button abandons it. `allowInTextInput`
  // keeps the shortcut live while the composer holds focus; a menu or dialog
  // that owns its own Escape is still skipped by `useKeyDown`.
  useKeyDown(
    "Escape",
    React.useCallback(() => {
      if (!isMobile) {
        onClose();
      }
    }, [isMobile, onClose]),
    { allowInTextInput: true }
  );

  // Load the session list once so the history dropdown has something to show
  // before the panel is opened for the first time.
  React.useEffect(() => {
    void aiChatSessions.list();
  }, [aiChatSessions]);

  // Re-read the conversation whenever a different session is selected.
  React.useEffect(() => {
    if (!sessionId) {
      return;
    }

    // Messages are re-read from the server rather than cached, so a session
    // opened here always reflects committed turns. A failure here is swallowed
    // only to keep the rejection out of the console; the rows a slow request
    // returns still land in the store stamped with this session id.
    void aiChatMessages.list({ sessionId }).then(
      () => undefined,
      () => undefined
    );
  }, [aiChatMessages, sessionId]);

  // Show the draft belonging to whichever conversation is open, both on mount
  // and whenever the selection changes, so an unsent question is never carried
  // into – or lost with – a different conversation.
  React.useEffect(() => {
    const prefilled = consumePendingPrompt ? consumePendingPrompt() : null;
    if (!seedPrefill(prefilled)) {
      setInput(readDraft(sessionId ?? undefined));
    }
  }, [sessionId, consumePendingPrompt, seedPrefill]);

  // The persisted turns of the active session, ordered by ascending `seq` so
  // the transcript reads oldest-first. Deliberately not `orderedData`, which
  // sorts by `createdAt` descending.
  //
  // Computed inline rather than memoized: `aiChatMessages.data` is an observable
  // Map whose *reference* never changes, so a `useMemo` keyed on it caches the
  // empty first render and never recomputes when the messages arrive – the
  // transcript stayed blank on reopen. As an `observer`, this read re-tracks the
  // Map and re-renders when a row is added.
  const storedTurns: TranscriptTurn[] = sessionId
    ? Array.from(aiChatMessages.data.values())
        .filter((message) => message.sessionId === sessionId)
        .sort((a, b) => a.seq - b.seq)
        .map((message) => ({
          seq: message.seq,
          role: message.role,
          content: message.content,
          status: message.status,
          digest: message.toolCallDigest,
          citationMiss: message.citationMiss,
        }))
    : [];

  const turns: TranscriptTurn[] = mergeTurns(storedTurns, pending);

  // Older pages stay behind the cursor the server returned, so the control
  // exists only when the last page said more turns are available.
  const canLoadEarlier = !!sessionId && aiChatMessages.isTruncated(sessionId);

  const handleLoadEarlier = React.useCallback(() => {
    if (!sessionId) {
      return;
    }

    // A failure is swallowed like the initial read: the rows a slow request
    // returns still land in the store, and the control stays until they do.
    void aiChatMessages.loadOlder(sessionId).then(
      () => undefined,
      () => undefined
    );
  }, [aiChatMessages, sessionId]);

  // The turn a lost-persist failure refers to: the last answer the user can
  // still read. A trailing empty assistant turn (never stored, never filled)
  // carries no answer to mark, so the marker stays with the content that was.
  const lastAnswerIndex = turns.reduce(
    (last, turn, index) => (turn.role === "assistant" && turn.content ? index : last),
    -1
  );

  // The prompt a Retry resends: the failed turn's own text, read off the
  // transcript and never the composer. A busy refusal puts that text back in
  // the composer, so whatever the user edits there afterwards must not change
  // what Retry sends.
  const retryPrompt =
    error && RetryableErrorKinds.has(error.kind)
      ? turns.reduce(
          (last, turn) => (turn.role === "user" ? turn.content : last),
          ""
        )
      : "";

  const handleNewChat = React.useCallback(() => {
    stopTurn();
    setError(null);
    aiChatSessions.setSelectedSessionId(null);
    setPending([]);
  }, [stopTurn, aiChatSessions]);

  const handleSelectSession = React.useCallback(
    (id: string) => {
      stopTurn();
      setError(null);
      aiChatSessions.setSelectedSessionId(id);
      setPending([]);
    },
    [stopTurn, aiChatSessions]
  );

  // Keep the transcript pinned to the latest message as it grows. Keyed on the
  // last turn rather than the transcript's length: loading an older page
  // prepends turns without moving the end, and scrolling to the bottom then
  // would throw the reader away from the turns they just loaded.
  const lastTurn = turns.length ? turns[turns.length - 1] : undefined;
  const lastTurnKey = `${lastTurn?.seq ?? "pending"}:${lastTurn?.content ?? ""}`;
  React.useEffect(() => {
    const el = transcriptRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [lastTurnKey]);

  const handleStop = stopTurn;

  const handleToggleFullscreen = React.useCallback(() => {
    setIsFullscreen((current) => !current);
  }, []);

  /**
   * Creates the conversation a turn is about to be stored in and selects it.
   * Called on the first send of a new conversation: a turn sent without a
   * `sessionId` is stateless and written nowhere, so the transcript would not
   * survive closing the panel.
   *
   * @returns the created session, whose `id` is the conversation to send under.
   */
  const createSession = React.useCallback(async () => {
    const session = await aiChatSessions.create({});
    aiChatSessions.setSelectedSessionId(session.id);
    return session;
  }, [aiChatSessions]);

  // Plain functions, not `useCallback`: they read `turns`, which is rebuilt
  // every render, so they could never be memoized on stable inputs anyway, and
  // no memoized consumer depends on their identity.

  /**
   * Sends one message and reports how its turn ended. `settled` means the
   * server committed the turn and the store re-read ran; `superseded` means a
   * Stop or an interrupt abandoned it; `failed` means it ended in the error
   * path, which the queue treats as a stop.
   *
   * @param content the message to send.
   * @param restoreOnBusy whether a busy refusal should put the text back in the
   *   composer. True only for the turn the user submitted: a queued item that
   *   reaches this later already owns its text, and restoring it would put the
   *   same message both in the transcript flow and back in the composer.
   * @returns the outcome, deciding whether the queue drains or is discarded.
   */
  const sendTurn = async (
    content: string,
    restoreOnBusy = false,
    documentId: string | null = null
  ): Promise<TurnOutcome> => {
    setPending([
      { role: "user", content },
      { role: "assistant", content: "" },
    ]);
    setError(null);
    setReasoning("");
    setIsStreaming(true);

    const turn = ++turnRef.current;
    stopRequestedRef.current = false;
    let client: ChatClient | undefined;
    let observedKind: AiChatKind = null;

    try {
      // A conversation is only stored once it has an id: without one the server
      // treats the turn as stateless and persists nothing, which is how a
      // transcript was lost on close. Created on the first send rather than on
      // "New chat" so a fresh conversation nobody sends in leaves no empty row.
      // The selection is read from the store rather than the render closure: a
      // queued turn drains after the render that queued it, and createSession
      // has selected the new conversation by then.
      const activeSessionId = aiChatSessions.selectedSessionId;
      const targetSessionId = activeSessionId ?? (await createSession()).id;

      if (turnRef.current !== turn || stopRequestedRef.current) {
        return "superseded";
      }

      // A per-turn headless `ChatClient` rather than `useChat`: the persisted
      // session id only exists after this turn's session is created, and the
      // client's `threadId` is fixed at construction (`updateOptions` cannot
      // change it), so `useChat`'s option-bag recreations would not address the
      // very first send. The client is a frame source only — the committed
      // history stays in the store and is merged in for rendering.
      const connection = createAiChatConnection({
        documentId: documentId ?? undefined,
        onKind: (kind) => {
          observedKind = kind;
        },
      });
      let failure: unknown;

      const chat = new ChatClient({
        connection: {
          ...connection,
          connect: async function* (messages, data, signal, runContext) {
            try {
              yield* connection.connect(messages, data, signal, runContext);
            } catch (err) {
              failure = err;
              throw err;
            }
          },
        },
        threadId: targetSessionId,
        onMessagesChange: (messages) => {
          if (clientRef.current !== chat) {
            return;
          }

          const live = liveAssistant(messages);
          setPending((current) => {
            if (current.length === 0) {
              return current;
            }
            const updated = current.slice();
            updated[updated.length - 1] = {
              role: "assistant",
              content: live.text,
              toolCalls: live.toolCalls,
            };
            return updated;
          });
          setReasoning(live.reasoning);
        },
        onLoadingChange: (loading) => {
          if (clientRef.current !== chat) {
            return;
          }
          setIsStreaming(loading);
        },
        onError: (err) => {
          failure = failure ?? err;
        },
      });

      client = chat;
      clientRef.current = chat;
      await chat.sendMessage(content);

      if (turnRef.current !== turn) {
        return "superseded";
      }

      const error = failure ?? chat.getError();

      if (error) {
        setError(toAiChatError(error, { kind: observedKind }));
        return "failed";
      }

      // Busy is a complete synthetic run, so no error is thrown for it; the
      // header is the only signal that this turn should be retried later.
      if (observedKind === "busy") {
        if (restoreOnBusy) {
          // Nothing was sent: the server refused before contacting the
          // provider, so the text is still the user's to retry. Putting it back
          // in the composer (and its draft) makes the retry-later notice
          // actionable instead of leaving an empty box. It is not queued: the
          // queue drains after a settled turn, and a refusal never settles.
          setInput(content);
          writeDraft(content, targetSessionId);
          flushDrafts();
          if (prefillDocumentIdRef.current) {
            restorePendingPrompt({
              prompt: content,
              documentId: prefillDocumentIdRef.current,
            });
          }
        }

        // Aborts and every other failure keep the text out of the composer:
        // those turns really were sent, so the server may already have stored
        // them, and echoing the text back would invite a duplicate turn.
        setError(toAiChatError(undefined, { kind: observedKind }));
        return "failed";
      }

      // A grounding refusal reaches the client the same way: a completed
      // synthetic run whose header is the only signal. Unlike busy, the server
      // has already stored both the question and the refusal row, so the text
      // is not put back in the composer — it is already in the transcript, and
      // a submit from the composer would store a second copy of that turn.
      // Retry reads the refused turn's own prompt off the transcript instead.
      if (observedKind === "refusal") {
        setError(toAiChatError(undefined, { kind: observedKind }));
        return "failed";
      }

      // The per-turn token ceiling refuses before the provider is contacted,
      // the same shape as a grounding refusal: a completed synthetic run whose
      // header is the only signal, with both rows already stored. It carries
      // its own copy, never the refusal's, and it is terminal: the spinner is
      // cleared here and no retry can shorten the turn the user already sent.
      if (observedKind === "over_ceiling") {
        setError(toAiChatError(undefined, { kind: observedKind }));
        setIsStreaming(false);
        return "failed";
      }

      // A failure before the stream began is the same shape as busy: a
      // complete synthetic run whose header is the only signal. Nothing was
      // stored and the provider's own message never reaches the client, so the
      // banner carries the fixed copy instead.
      if (observedKind === "upstream_unavailable") {
        setError(toAiChatError(undefined, { kind: observedKind }));
        return "failed";
      }

      // The stream only closes after the server has committed the turn, so a
      // successful re-read includes the assistant row and the local turn is
      // dropped in the same pass. A failed re-read committed nothing to the
      // store, so the local turn is kept: dropping it there loses the answer
      // the user just watched stream in.
      await aiChatMessages.list({ sessionId: targetSessionId }).then(
        () => {
          if (turnRef.current === turn) {
            setPending([]);
          }
        },
        () => undefined
      );

      return "settled";
    } catch (err) {
      if (turnRef.current === turn) {
        setError(toAiChatError(err, { kind: observedKind }));
      }

      return turnRef.current === turn ? "failed" : "superseded";
    } finally {
      if (client && clientRef.current === client) {
        clientRef.current = null;
        client.dispose();
      }
    }
  };

  /**
   * Sends `first`, then every queued message oldest-first, one turn at a time.
   * The queue only drains after a settled turn; a failed or superseded turn
   * stops the drain so a broken request can never fire a backlog.
   *
   * @param first the message the user just submitted.
   * @param documentId the document the submitted message references, if any.
   */
  const runTurns = async (first: string, documentId?: string | null) => {
    let next: string | undefined = first;
    let isSubmittedTurn = true;

    while (next !== undefined) {
      // Only the turn the prefill was spent on references the document; a
      // drained queue item is a plain question.
      const outcome = await sendTurn(
        next,
        isSubmittedTurn,
        isSubmittedTurn ? documentId : null
      );
      isSubmittedTurn = false;
      const following = queueRef.current[0];

      if (outcome === "failed") {
        flushQueue();
        return;
      }

      // A superseded turn already flushed the queue when it was abandoned, so
      // there is nothing left to drain.
      if (outcome === "superseded" || !following) {
        return;
      }

      replaceQueue(queueRef.current.slice(1));
      next = following.content;
    }
  };

  /**
   * Sends `content` as the next turn, taking it out of the composer and its
   * draft first and running it through the same turn loop. The composer and
   * Retry both go through here so neither can grow its own pipeline; a retry
   * hands it the failed turn's own text, never the composer buffer.
   *
   * @param content the message to send.
   */
  const sendPrompt = async (content: string) => {
    setInput("");
    // The message is leaving the composer as a turn, so it must not also come
    // back as a draft for this conversation. The prefill is spent once sent.
    clearDraft(sessionId ?? undefined);
    const documentId = prefillDocumentIdRef.current;
    prefillDocumentIdRef.current = null;
    await runTurns(content, documentId);
  };

  const handleSubmit = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const content = input.trim();
    if (!content) {
      return;
    }

    if (isStreaming) {
      if (whenBusy === "drop") {
        return;
      }

      if (whenBusy === "queue") {
        // Queuing is ephemeral: the message is kept in panel state, the
        // composer is cleared, and nothing touches the transcript or a stored
        // row until the item is actually sent.
        replaceQueue([
          ...queueRef.current,
          { id: ++queueIdRef.current, content },
        ]);
        setInput("");
        clearDraft(sessionId ?? undefined);
        return;
      }

      // interrupt: abandon the in-flight turn and anything waiting behind it,
      // so the new message is sent immediately.
      stopTurn();
    }

    await sendPrompt(content);
  };

  // One more try at the failed turn, user-initiated only: nothing here fires on
  // its own, so a refusal stays refused until the user asks again.
  const handleRetry = () => {
    if (!retryPrompt || isStreaming) {
      return;
    }

    void sendPrompt(retryPrompt);
  };

  /**
   * Removes one waiting message from the queue.
   *
   * @param id the queued item to remove.
   */
  const handleCancelQueued = React.useCallback(
    (id: number) => {
      replaceQueue(queueRef.current.filter((item) => item.id !== id));
    },
    [replaceQueue]
  );

  const handleStarterPrompt = React.useCallback(
    (prompt: string) => {
      setInput(prompt);
      writeDraft(prompt, sessionId ?? undefined);
      inputRef.current?.focus();
    },
    [sessionId]
  );

  const handleChange = React.useCallback(
    (ev: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const text = ev.target.value;
      setInput(text);
      writeDraft(text, sessionId ?? undefined);
    },
    [sessionId]
  );

  const requestSubmit = React.useCallback(() => {
    formRef.current?.requestSubmit();
  }, []);

  // A single-line prompt sends on plain Enter. Input only fires
  // onRequestSubmit on Cmd+Enter (Input.tsx handleKeyDown), and that branch
  // returns early, so Enter is handled here rather than in the shared
  // component. preventDefault stops the browser's implicit submission, which
  // would otherwise submit the form a second time.
  const handleKeyDown = React.useCallback(
    (ev: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        requestSubmit();
      }
    },
    [requestSubmit]
  );

  return (
    <SidebarLayout
      title={t("AI chat")}
      onClose={onClose}
      scrollable={false}
      fullscreen={isFullscreen}
      actions={
        <>
          <AIChatHistory
            activeSessionId={sessionId}
            onSelect={handleSelectSession}
            onNewChat={handleNewChat}
          />
          <Tooltip content={t("Toggle fullscreen")} side="bottom">
            <Button
              icon={isFullscreen ? <ShrinkIcon /> : <GrowIcon />}
              onClick={handleToggleFullscreen}
              borderOnHover
              neutral
              aria-label={t("Toggle fullscreen")}
              data-testid="ai-chat-fullscreen"
            />
          </Tooltip>
        </>
      }
    >
      <Container column>
        <Transcript ref={transcriptRef} data-testid="ai-chat-transcript">
          {canLoadEarlier && (
            <LoadEarlierRow>
              <Button
                type="button"
                neutral
                onClick={handleLoadEarlier}
                data-testid="ai-chat-load-earlier"
              >
                {t("Load earlier")}
              </Button>
            </LoadEarlierRow>
          )}
          {turns.length === 0 && (
            <>
              <EmptyText type="secondary" size="small">
                {t("Ask anything about your workspace")}
              </EmptyText>
              <StarterList data-testid="ai-chat-starters">
                {StarterPrompts.map((prompt) => (
                  <StarterButton
                    key={prompt}
                    type="button"
                    neutral
                    onClick={() => handleStarterPrompt(prompt)}
                    data-testid="ai-chat-starter"
                  >
                    {t(prompt)}
                  </StarterButton>
                ))}
              </StarterList>
            </>
          )}
          {turns.map((turn, index) => {
            const isLast = index === turns.length - 1;
            const isStreamingAssistant =
              isStreaming && isLast && turn.role === "assistant";

            // An assistant turn with no content is either still streaming –
            // waiting on its first token – or a stateless answer the server
            // never recorded. Only a streaming turn earns an empty bubble to
            // carry the spinner; the rest render nothing.
            if (
              turn.role === "assistant" &&
              !turn.content &&
              !turn.toolCalls?.length &&
              !turn.digest?.toolCalls?.length &&
              !turn.citationMiss &&
              !isStreamingAssistant
            ) {
              return null;
            }

            const marker = turnMarker(turn, t);

            const toolCalls = turn.toolCalls?.length
              ? turn.toolCalls
              : digestToolCalls(turn.digest);

            return (
              <Message
                key={turn.seq ?? `pending-${index}`}
                $role={turn.role}
                dir="auto"
                data-testid={`message-${turn.role}`}
              >
                {isStreamingAssistant && (
                  <Spinner
                    data-testid="ai-chat-spinner"
                    role="status"
                    aria-label={t("Reasoning")}
                  />
                )}
                {isStreamingAssistant && reasoning.trim() && (
                  <ReasoningDisclosure data-testid="ai-chat-reasoning">
                    <summary>{`${t("Reasoning")}…`}</summary>
                    <ReasoningBody>{reasoning}</ReasoningBody>
                  </ReasoningDisclosure>
                )}
                {toolCalls.map((toolCall) => (
                  <ToolCallCard key={toolCall.id} toolCall={toolCall} />
                ))}
                {turn.role === "assistant" ? (
                  // Assistant output is an aria-live region so a refusal – which
                  // renders inline without the error banner's visual affordance –
                  // is still announced to assistive technology.
                  <span role="status">{renderAnswer(turn.content)}</span>
                ) : (
                  turn.content
                )}
                {marker && (
                  <TurnMarker
                    data-testid={`message-status-${turn.status}`}
                    $tone={marker.tone}
                  >
                    {marker.label}
                  </TurnMarker>
                )}
                {turn.role === "assistant" && turn.citationMiss && (
                  <NoSourceNote data-testid="ai-chat-no-source">
                    {t("No sources found")}
                  </NoSourceNote>
                )}
                {turn.role === "assistant" &&
                  index === lastAnswerIndex &&
                  error?.kind === "persistence" && (
                    <NoSourceNote data-testid="ai-chat-not-saved">
                      {t("Not saved")}
                    </NoSourceNote>
                  )}
              </Message>
            );
          })}
        </Transcript>

        {queued.length > 0 && (
          <QueuedList
            role="list"
            aria-label={t("Queued messages")}
            data-testid="ai-chat-queue"
          >
            {queued.map((item) => (
              <QueueItem
                key={item.id}
                role="listitem"
                data-testid="ai-chat-queue-item"
              >
                <QueuedText dir="auto">{item.content}</QueuedText>
                <Button
                  type="button"
                  neutral
                  aria-label={`${t("Cancel queued message")}: ${item.content}`}
                  onClick={() => handleCancelQueued(item.id)}
                  data-testid="ai-chat-queue-cancel"
                >
                  {t("Cancel")}
                </Button>
              </QueueItem>
            ))}
          </QueuedList>
        )}

        <TurnDisclosure type="secondary" size="xsmall">
          <InfoIcon size={14} />
          <span>
            {t(
              "AI chat is grounded in this workspace, but answers are generated text and may be wrong or out of date — check anything important against the source documents."
            )}
          </span>
        </TurnDisclosure>

        {error && (
          <ErrorNotice data-testid="ai-chat-error" role="alert">
            <Text type="danger" size="small">
              {errorText(error, t)}
            </Text>
          </ErrorNotice>
        )}

        {retryPrompt && (
          <RetryRow hidden={isStreaming}>
            <Button
              type="button"
              neutral
              disabled={isStreaming}
              onClick={handleRetry}
              data-testid="ai-chat-retry"
            >
              {t("Retry")}
            </Button>
          </RetryRow>
        )}

        <Composer ref={formRef} onSubmit={handleSubmit}>
          <Input
            type="text"
            ref={inputRef}
            value={input}
            placeholder={t("Ask a question…")}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onRequestSubmit={requestSubmit}
            // Input's outlined box defaults to a 16px bottom margin, which
            // pushes it off-centre in the composer row.
            margin={0}
            aria-label={t("Message")}
            data-testid="ai-chat-input"
          />
          {isStreaming ? (
            <Button
              type="button"
              neutral
              onClick={handleStop}
              data-testid="ai-chat-stop"
            >
              {t("Stop")}
            </Button>
          ) : (
            <Button
              type="submit"
              disabled={!input.trim()}
              data-testid="ai-chat-send"
            >
              {t("Send")}
            </Button>
          )}
        </Composer>
      </Container>
    </SidebarLayout>
  );
});

/**
 * The marker shown against an assistant turn that did not finish cleanly. A
 * turn with no status is one still streaming, or a stateless answer the server
 * never recorded, and carries no marker. Returning a label for every
 * non-`completed` status is what keeps a short answer from being read as a
 * whole one.
 *
 * The copy is resolved here with the caller's `t` so every label stays a literal
 * argument and the extractor can find it.
 *
 * @param turn the transcript entry to describe.
 * @param t the translation function.
 * @returns the marker to render, or undefined when the turn needs none.
 */
function turnMarker(
  turn: TranscriptTurn,
  t: (key: string) => string
): { label: string; tone: "danger" | "warning" } | undefined {
  if (turn.role !== "assistant") {
    return undefined;
  }

  switch (turn.status) {
    case "truncated":
      return { label: t("Response cut short"), tone: "warning" };
    case "aborted":
      return { label: t("Stopped"), tone: "warning" };
    case "error":
      return { label: t("Failed"), tone: "danger" };
    default:
      return undefined;
  }
}

/** How much of a tool call's input or output is shown, in characters. */
const ToolValueLimit = 400;

/**
 * Formats a tool call's input or output for the transcript, truncating long
 * payloads so a large search result cannot swamp the conversation.
 *
 * @param value the call input or result.
 * @returns the text to display.
 */
function toolValue(value: unknown): string {
  const text =
    typeof value === "string"
      ? value
      : (JSON.stringify(value, null, 2) ?? String(value));

  return text.length > ToolValueLimit
    ? `${text.slice(0, ToolValueLimit)}…`
    : text;
}

/**
 * Renders one tool call inside an assistant turn: the tool's name, its input
 * and its output. A call without an output yet is still running, so it shows a
 * pending state instead of an empty result. The card is display-only – approval
 * affordances belong to the deferred interrupts slice.
 *
 * @param props the tool call to render.
 * @returns the tool call card.
 */
function ToolCallCard({ toolCall }: { toolCall: ToolCallView }) {
  const { t } = useTranslation();
  const isComplete = toolCall.complete ?? toolCall.output !== undefined;
  const hasOutput = toolCall.output !== undefined;

  return (
    <ToolCall data-testid="ai-chat-tool-call">
      <ToolCallHeader>
        <ToolCallName data-testid="ai-chat-tool-name">
          {toolCall.name}
        </ToolCallName>
        <ToolCallState>{isComplete ? t("Done") : t("Running")}</ToolCallState>
      </ToolCallHeader>
      {toolCall.input !== undefined && (
        <ToolCallField>
          <ToolCallLabel>{t("Input")}</ToolCallLabel>
          <ToolCallValue data-testid="ai-chat-tool-input">
            {toolValue(toolCall.input)}
          </ToolCallValue>
        </ToolCallField>
      )}
      {hasOutput ? (
        <ToolCallField>
          <ToolCallLabel>{t("Output")}</ToolCallLabel>
          <ToolCallValue data-testid="ai-chat-tool-output">
            {toolValue(toolCall.output)}
          </ToolCallValue>
        </ToolCallField>
      ) : isComplete ? null : (
        <ToolCallPending data-testid="ai-chat-tool-pending" role="status">
          <Spinner aria-hidden />
          {t("Waiting for result…")}
        </ToolCallPending>
      )}
    </ToolCall>
  );
}

const linkStyles = css`
  color: ${(props) => props.theme.link};
  text-decoration: underline;
  overflow-wrap: anywhere;
`;

const InternalLink = styled(Link)`
  ${linkStyles}
`;

const ExternalLink = styled.a`
  ${linkStyles}
`;

/**
 * A single link token – an absolute http(s) URL (up to whitespace or a CJK
 * character, which CJK prose places directly after a citation) or an in-app
 * document path with its optional edit or history suffix (only the characters
 * that can appear in a document route, so trailing punctuation or a following
 * word is not swallowed). The capture group keeps the match in the output of
 * `String.prototype.split`, which otherwise drops it.
 */
const UrlPattern =
  /(https?:\/\/[^\s\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef]+|\/doc\/[\w~-]+(?:\/(?:edit|history(?:\/[\w~-]+)?))?)/;

/** Markdown emphasis and code markers, dropped from rendered output. */
const MarkdownMarkers = /\*\*|__|`{1,3}|~~/g;

/**
 * Sentence punctuation that ends a URL's token but not the URL itself – ASCII
 * marks plus the CJK/fullwidth terminators that commonly follow a citation.
 */
const TrailingPunctuation = /[)\].,;:!?"'»。，、；：！？」』）】》]+$/;

/**
 * Resolves an in-app URL to a router path. A URL on this origin resolves to its
 * path so the citation navigates client-side and the panel stays mounted; any
 * other URL (a foreign host, a scheme this SPA cannot route) returns undefined
 * and is rendered as a plain anchor instead.
 *
 * @param url the absolute URL to resolve.
 * @returns the router path, or undefined when the URL is not same-origin.
 */
function internalPath(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.origin === window.location.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Renders one assistant answer as plain, end-user-friendly text. Assistant
 * replies are generated text that arrives with light Markdown – emphasis and
 * code markers, list markers, bare source URLs – but the transcript is rendered
 * as plain text with `white-space: pre-wrap`, so the markers are stripped rather
 * than shown literally and every bare URL becomes a link: same-origin to a
 * document route (keeping the panel open), otherwise a plain anchor.
 *
 * @param content the raw assistant turn body.
 * @returns the nodes to render for the turn.
 */
function renderAnswer(content: string): React.ReactNode {
  const cleaned = content.replace(MarkdownMarkers, "");

  return cleaned.split(UrlPattern).map((part, index) => {
    const isAbsolute = /^https?:\/\//.test(part);

    if (!isAbsolute && !part.startsWith("/doc/")) {
      return part;
    }

    const trailing = part.match(TrailingPunctuation)?.[0] ?? "";
    const url = part.slice(0, part.length - trailing.length);

    if (!url) {
      return part;
    }

    // A relative document path already is the router path; an absolute URL is
    // resolved only when it points back at this origin.
    const path = isAbsolute ? internalPath(url) : url;

    return (
      <React.Fragment key={index}>
        {path ? (
          <InternalLink to={path}>{url}</InternalLink>
        ) : (
          <ExternalLink href={url} target="_blank" rel="noopener noreferrer">
            {url}
          </ExternalLink>
        )}
        {trailing}
      </React.Fragment>
    );
  });
}

const ReasoningDisclosure = styled.details`
  margin-top: 6px;
  font-size: 12px;
  color: ${s("textTertiary")};

  summary {
    cursor: var(--pointer);
    font-weight: 500;
  }
`;

const ReasoningBody = styled.div`
  margin-top: 4px;
  padding: 6px 8px;
  border-radius: 6px;
  background: ${s("sidebarBackground")};
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;

const QueuedList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 12px;
  border-top: 1px solid ${s("divider")};
`;

const QueueItem = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

const QueuedText = styled.span`
  overflow: hidden;
  font-size: 12px;
  color: ${s("textTertiary")};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const ToolCall = styled.div`
  margin: 6px 0;
  padding: 6px 8px;
  border: 1px solid ${s("divider")};
  border-radius: 6px;
  background: ${s("sidebarBackground")};
  font-size: 12px;
  line-height: 1.4;
`;

const ToolCallHeader = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
`;

const ToolCallName = styled.code`
  font-family: ${(props) => props.theme.fontFamilyMono};
  font-weight: 500;
  overflow-wrap: anywhere;
`;

const ToolCallState = styled.span`
  flex-shrink: 0;
  color: ${s("textTertiary")};
`;

const ToolCallField = styled.div`
  margin-top: 4px;
`;

const ToolCallLabel = styled.span`
  display: block;
  color: ${s("textTertiary")};
  font-weight: 500;
`;

const ToolCallValue = styled.pre`
  margin: 0;
  font-family: ${(props) => props.theme.fontFamilyMono};
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;

const ToolCallPending = styled.span`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  color: ${s("textTertiary")};
`;

const Container = styled(Flex)`
  height: 100%;
  overflow: hidden;
  /* Allow the column to shrink below its content so Transcript scrolls
     internally and Composer stays pinned instead of being clipped. */
  min-height: 0;
`;

const Transcript = styled(Scrollable)`
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px 16px;
  /* A flex item defaults to min-height: auto and will not shrink below its
     content; without this the transcript grows unbounded and pushes the
     composer out of the panel. */
  min-height: 0;
`;

const EmptyText = styled(Text)`
  color: ${s("textTertiary")};
  text-align: center;
  margin-top: 24px;
`;

const LoadEarlierRow = styled.div`
  display: flex;
  justify-content: center;
`;

const StarterList = styled.div`
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  margin-top: 12px;
`;

const StarterButton = styled(Button)`
  justify-content: flex-start;
  font-weight: 400;
  text-align: left;
  white-space: normal;

  > span {
    white-space: normal;
    text-align: left;
  }
`;

const NoSourceNote = styled.span`
  display: block;
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.4;
  color: ${s("textTertiary")};
`;

const Message = styled.div<{ $role: "user" | "assistant" }>`
  /* Plain-text rendering with preserved newlines – intentional for the
     transport spike, which does not yet render Markdown. */
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 14px;
  line-height: 1.5;
  color: ${s("text")};
  padding: 8px 10px;
  border-radius: 6px;
  ${(props) =>
    props.$role === "user" &&
    `background: ${props.theme.sidebarBackground}; font-weight: 500;`}
`;

const Spinner = styled.span`
  display: inline-block;
  width: 12px;
  height: 12px;
  margin-inline-end: 8px;
  vertical-align: -2px;
  border: 2px solid ${s("divider")};
  border-top-color: ${s("textTertiary")};
  border-radius: 50%;
  animation: ai-chat-spin 0.7s linear infinite;

  @keyframes ai-chat-spin {
    to {
      transform: rotate(360deg);
    }
  }
`;

const TurnMarker = styled.span<{ $tone: "danger" | "warning" }>`
  display: block;
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.4;
  font-weight: 500;
  color: ${(props) =>
    props.$tone === "danger" ? props.theme.danger : props.theme.textTertiary};
`;

const ErrorNotice = styled.div`
  margin: 0 16px 8px;
  padding: 8px 12px;
  border-radius: 6px;
  background: ${(props) => props.theme.sidebarBackground};
  border: 1px solid ${(props) => props.theme.danger};
`;

const RetryRow = styled.div`
  display: flex;
  justify-content: flex-end;
  margin: 0 16px 8px;
  flex-shrink: 0;
`;

const TurnDisclosure = styled(Text)`
  display: flex;
  align-items: flex-start;
  gap: 6px;
  flex-shrink: 0;
  margin: 0 16px 8px;
  font-size: 12px;
  line-height: 1.4;

  svg {
    flex-shrink: 0;
    margin-top: 1px;
  }
`;

const Composer = styled.form`
  display: flex;
  flex-direction: row;
  align-items: center;
  padding: 12px 16px;
  gap: 8px;
  border-top: 1px solid ${s("divider")};
  flex-shrink: 0;

  /* Input's root Wrapper carries flex: 0, i.e. flex-basis: 0%, so in this row
     it resolves to zero width and its overflowed control paints over the
     Send/Stop button – visible but unclickable. Grow the input wrapper to fill
     the row instead, letting min-width: 0 do what min-width: initial (the
     flex-item automatic minimum) would otherwise forbid. */
  > :first-child {
    flex: 1 1 auto;
    min-width: 0;
  }

  /* The button keeps its intrinsic width and never shrinks. */
  > :last-child {
    flex: 0 0 auto;
  }
`;

export default AIChatPanel;
