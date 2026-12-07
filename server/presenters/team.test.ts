import { Plan, TeamPreference } from "@shared/types";
import { PlanHelper } from "@shared/utils/PlanHelper";
import env from "@server/env";
import { Team } from "@server/models";
import presentTeam from "./team";

const originalBaseUrl = env.AI_CHAT_BASE_URL;
const originalModel = env.AI_CHAT_MODEL;

afterEach(() => {
  env.AI_CHAT_BASE_URL = originalBaseUrl;
  env.AI_CHAT_MODEL = originalModel;
});

it("presents a team", () => {
  const team = presentTeam(
    Team.build({
      id: "123",
      name: "Test Team",
    })
  );
  expect(team.id).toEqual("123");
  expect(team.name).toEqual("Test Team");
});

it("omits unrecognized preferences", () => {
  const team = Team.build({ id: "123", name: "Test Team" });
  team.preferences = JSON.parse(
    '{"publicBranding":true,"unknownPreference":true}'
  );

  const data = presentTeam(team);
  expect(data.preferences).toEqual({
    [TeamPreference.PublicBranding]: true,
  });
});

it("presents null preferences", () => {
  const team = Team.build({ id: "123", name: "Test Team" });
  team.preferences = null;

  expect(presentTeam(team).preferences).toBeNull();
});

it("presents the plan and its entitlements", () => {
  const team = presentTeam(Team.build({ id: "123", name: "Test Team" }));

  expect(team.plan).toEqual(Plan.Community);
  expect(team.entitlements).toEqual(PlanHelper.getFeatures(Plan.Community));
});

it("presents AI chat as available when the preference and provider are set", () => {
  env.AI_CHAT_BASE_URL = "http://localhost:20127/v1";
  env.AI_CHAT_MODEL = "test-model";
  const team = Team.build({ id: "123", name: "Test Team" });
  team.preferences = { [TeamPreference.AIChat]: true };

  expect(presentTeam(team).aiChatAvailable).toBe(true);
});

it("presents AI chat as unavailable when the provider is not configured", () => {
  env.AI_CHAT_BASE_URL = undefined;
  env.AI_CHAT_MODEL = undefined;
  const team = Team.build({ id: "123", name: "Test Team" });
  team.preferences = { [TeamPreference.AIChat]: true };

  expect(presentTeam(team).aiChatAvailable).toBe(false);
});
