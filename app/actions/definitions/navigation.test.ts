import { resolve } from "~/actions";
import type { ActionContext } from "~/types";
import { openAIChat, rootNavigationActions } from "./navigation";

/**
 * Builds the smallest `ActionContext` the `openAIChat` action reads from –
 * only `stores.auth.team.aiChatAvailable` is exercised by its `visible`
 * predicate, so the remainder of the context is stubbed.
 *
 * @param aiChatAvailable whether the workspace reports AI chat as available.
 * @returns a context shaped like the one the command bar supplies.
 */
function fakeContext(aiChatAvailable: boolean): ActionContext {
  const team = { aiChatAvailable };

  return {
    stores: { auth: { team } },
  } as unknown as ActionContext;
}

function isVisible(context: ActionContext): boolean {
  return resolve<boolean>(openAIChat.visible, context) === true;
}

describe("openAIChat action", () => {
  it("is registered in rootNavigationActions so it surfaces in the command bar", () => {
    expect(rootNavigationActions).toContain(openAIChat);
  });

  it("is hidden when AI chat is unavailable", () => {
    expect(isVisible(fakeContext(false))).toBe(false);
  });

  it("is visible when AI chat is available", () => {
    expect(isVisible(fakeContext(true))).toBe(true);
  });

  it("is hidden when there is no current team", () => {
    const context = {
      stores: { auth: { team: undefined } },
    } as unknown as ActionContext;
    expect(isVisible(context)).toBe(false);
  });
});
