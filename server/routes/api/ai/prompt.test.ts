// @vitest-isolate true
import { afterEach, describe, expect, it, vi } from "vitest";
import { TeamPreference } from "@shared/types";
import env from "@server/env";
import { buildDocument, buildUser } from "@server/test/factories";
import { getTestServer } from "@server/test/support";
import {
  ASSISTANT_SYSTEM_PROMPT,
  TOOL_USAGE_PROMPT,
} from "./prompt";

vi.mock("./tanstack", () => ({
  loadTanstack: () => import("@tanstack/ai"),
}));

// The real adapter package is compiled on first import. Starting that work
// inside the first request would charge the cost against the test's 5s budget,
// so the factory kicks it off while the file is collected instead.
vi.mock("./adapter", () => {
  const adapter = import("@tanstack/ai-openai/compatible");

  return {
    createAiChatAdapter: () =>
      adapter.then((mod) =>
        mod.openaiCompatibleText("test-model", {
          api: "chat-completions" as const,
          baseURL: "http://localhost:20127/v1",
          apiKey: "test-key",
        })
      ),
  };
});

const server = getTestServer();

/**
 * Builds a fetch `Response` that streams the supplied SSE frames.
 *
 * @param chunks the raw SSE frame strings to stream.
 * @returns a resolved Response with a readable stream body.
 */
function streamingResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

/**
 * Enables the AI chat workspace preference and configures the provider env vars
 * for the duration of a test.
 *
 * @param team the team to enable the feature for.
 */
async function configureAiChat(team: {
  setPreference: (p: TeamPreference, v: boolean) => void;
  save: () => Promise<unknown>;
}) {
  team.setPreference(TeamPreference.AIChat, true);
  await team.save();
  env.AI_CHAT_BASE_URL = "http://localhost:20127/v1";
  env.AI_CHAT_MODEL = "test-model";
}

/**
 * Seeds a document the user can read, so the grounding gate does not refuse the
 * turn before it reaches the provider.
 *
 * @param user the document's creator, and therefore a reader.
 * @param text the document body.
 * @returns the seeded document.
 */
function seedReadableDocument(
  user: Awaited<ReturnType<typeof buildUser>>,
  text: string
) {
  return buildDocument({
    teamId: user.teamId,
    userId: user.id,
    title: "Payments deployment",
    text,
  });
}

/**
 * Posts a chat turn through the real route and returns the body handed to the
 * provider by the route's own gate.
 *
 * @param user the requesting user.
 * @returns the parsed upstream request body.
 */
async function postChat(user: Awaited<ReturnType<typeof buildUser>>) {
  const fetchMock = vi.fn().mockResolvedValue(
    streamingResponse([
      'data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\n',
    ])
  );
  vi.stubGlobal("fetch", fetchMock);

  const res = await server.post("/api/ai.chat", user, {
    body: {
      messages: [
        { role: "user", content: "What is the payments deployment runbook?" },
      ],
    },
  });

  expect(res.status).toEqual(200);
  expect(await res.text()).toContain('"type":"RUN_FINISHED"');

  const init = fetchMock.mock.calls[0][1] as { body: string };
  return JSON.parse(init.body) as {
    messages: Array<{ role: string; content: string }>;
  };
}

const originalSystemPrompt = env.AI_CHAT_SYSTEM_PROMPT;
const originalBaseUrl = env.AI_CHAT_BASE_URL;
const originalModel = env.AI_CHAT_MODEL;

afterEach(() => {
  env.AI_CHAT_SYSTEM_PROMPT = originalSystemPrompt;
  env.AI_CHAT_BASE_URL = originalBaseUrl;
  env.AI_CHAT_MODEL = originalModel;
  vi.unstubAllGlobals();
});

describe("the instruction-layer gate on the real route", () => {
  it("includes the assistant and tool-usage blocks with no env override", async () => {
    expect(env.AI_CHAT_SYSTEM_PROMPT).toBe(true);

    const user = await buildUser();
    await configureAiChat(user.team);
    await seedReadableDocument(
      user,
      "The deployment runbook covers the payments service"
    );

    const body = await postChat(user);

    expect(body.messages[0]).toEqual({
      role: "system",
      content: `${ASSISTANT_SYSTEM_PROMPT}\n${TOOL_USAGE_PROMPT}`,
    });
    expect(body.messages.slice(1)).toEqual([
      { role: "user", content: "What is the payments deployment runbook?" },
    ]);
  });

  it("sends today's pointer-only output when AI_CHAT_SYSTEM_PROMPT is false", async () => {
    const user = await buildUser();
    await configureAiChat(user.team);
    await seedReadableDocument(
      user,
      "The deployment runbook covers the payments service"
    );
    env.AI_CHAT_SYSTEM_PROMPT = false;

    const body = await postChat(user);

    expect(body.messages).toEqual([
      { role: "user", content: "What is the payments deployment runbook?" },
    ]);
    expect(body.messages.filter((message) => message.role === "system")).toEqual(
      []
    );
  });
});
