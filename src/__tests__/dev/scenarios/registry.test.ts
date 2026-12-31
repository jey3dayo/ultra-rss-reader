import { describe, expect, it, vi } from "vite-plus/test";
import {
  createDevScenarioRegistryDiagnostics,
  createDevScenarioRegistryIndex,
  DEV_SCENARIO_ACTION_ROUTES,
  DEV_SCENARIO_SETTINGS_ROUTES,
  formatDevScenarioRegistryDiagnosticsReport,
  getDevScenario,
  getDevScenarioRegistryDiagnostics,
  listDevScenarios,
} from "@/dev/scenarios/registry";
import type { DevScenarioContext } from "@/dev/scenarios/types";
import { DEV_SCENARIO_ID, DEV_SCENARIO_IDS } from "@/dev/scenarios/types";
import { isAppAction } from "@/lib/app-actions";

function createScenarioContext(): DevScenarioContext {
  return {
    ui: {
      selectedAccountId: "acc-freshrss",
      showToast: vi.fn(),
      selectAccount: vi.fn(),
      selectFeed: vi.fn(),
      selectFolder: vi.fn(),
      selectSmartView: vi.fn(),
      selectTag: vi.fn(),
      selectAll: vi.fn(),
      selectArticle: vi.fn(),
      openBrowser: vi.fn(),
      setViewMode: vi.fn(),
      openSettings: vi.fn(),
      openSettingsAccount: vi.fn(),
      openSubscriptionsIndex: vi.fn(),
      openAddFeedDialog: vi.fn(),
      openCommandPalette: vi.fn(),
      openShortcutsHelp: vi.fn(),
      closeCommandPalette: vi.fn(),
      toggleCommandPalette: vi.fn(),
    },
    queryClient: {
      setQueryData: vi.fn(),
      getQueryData: vi.fn(),
    },
    actions: {
      executeAction: vi.fn(),
      listAccounts: vi.fn().mockReturnValue([]),
      listFeeds: vi.fn().mockReturnValue([]),
      listArticles: vi.fn().mockReturnValue([]),
      listTags: vi.fn().mockReturnValue([]),
      getTagArticleCounts: vi.fn().mockReturnValue({}),
      listArticlesByTag: vi.fn().mockReturnValue([]),
    },
  };
}

describe("dev scenario registry", () => {
  it("lists the registered scenario ids", () => {
    expect(listDevScenarios().map((scenario) => scenario.id)).toEqual(DEV_SCENARIO_IDS);
  });

  it("keeps scenario ids and titles unique", () => {
    const registryIndex = createDevScenarioRegistryIndex(listDevScenarios());

    expect(registryIndex.duplicateIds).toEqual([]);
    expect(registryIndex.duplicateTitles).toEqual([]);
  });

  it("keeps keywords unique within each scenario", () => {
    expect(createDevScenarioRegistryIndex(listDevScenarios()).duplicateKeywordsByScenarioId).toEqual([]);
  });

  it("exposes registry diagnostics for report output and CI contracts", () => {
    const diagnostics = getDevScenarioRegistryDiagnostics();

    expect(diagnostics).toEqual({
      scenarioCount: DEV_SCENARIO_IDS.length,
      registeredIds: DEV_SCENARIO_IDS,
      duplicateIds: [],
      duplicateTitles: [],
      duplicateKeywordsByScenarioId: [],
      ok: true,
    });
    expect(formatDevScenarioRegistryDiagnosticsReport(diagnostics)).toBe(
      [
        "Dev scenario registry diagnostics",
        "status: ok",
        `scenarioCount: ${DEV_SCENARIO_IDS.length}`,
        `registeredIds: ${DEV_SCENARIO_IDS.join(", ")}`,
        "duplicateIds: none",
        "duplicateTitles: none",
        "duplicateKeywords: none",
      ].join("\n"),
    );
  });

  it("reports duplicate registry diagnostics without hiding actionable entries", () => {
    const [baseScenario] = listDevScenarios();
    const registryIndex = createDevScenarioRegistryIndex([
      baseScenario,
      {
        ...baseScenario,
        keywords: ["duplicate", "duplicate", "zebra", "zebra"],
      },
    ]);

    expect(createDevScenarioRegistryDiagnostics(registryIndex)).toEqual({
      scenarioCount: 2,
      registeredIds: [baseScenario.id],
      duplicateIds: [baseScenario.id],
      duplicateTitles: [baseScenario.title],
      duplicateKeywordsByScenarioId: [
        {
          id: baseScenario.id,
          duplicates: ["duplicate", "zebra"],
        },
      ],
      ok: false,
    });
  });

  it("builds a stable scenario id index for registry lookups and diagnostics", () => {
    const scenarios = listDevScenarios();
    const registryIndex = createDevScenarioRegistryIndex(scenarios);

    expect([...registryIndex.ids]).toEqual(DEV_SCENARIO_IDS);
    expect(registryIndex.scenarios.map((scenario) => scenario.id)).toEqual(DEV_SCENARIO_IDS);
    expect(registryIndex.scenarioById.get(DEV_SCENARIO_ID.openCommandPalette)).toMatchObject({
      id: DEV_SCENARIO_ID.openCommandPalette,
      title: "Open command palette",
    });
  });

  it("keeps action-backed scenario routes aligned with the app action schema", async () => {
    for (const [scenarioId, actionId] of Object.entries(DEV_SCENARIO_ACTION_ROUTES)) {
      const context = createScenarioContext();

      expect(isAppAction(actionId), `${scenarioId} must dispatch a registered AppAction`).toBe(true);

      await getDevScenario(scenarioId)?.run(context);

      expect(context.actions.executeAction).toHaveBeenCalledWith(actionId);
      expect(context.ui.openSettings).not.toHaveBeenCalled();
    }
  });

  it("keeps settings scenario routes aligned with UI settings categories", async () => {
    for (const [scenarioId, settingsCategory] of Object.entries(DEV_SCENARIO_SETTINGS_ROUTES)) {
      const context = createScenarioContext();

      await getDevScenario(scenarioId)?.run(context);

      expect(context.ui.openSettings).toHaveBeenCalledWith(settingsCategory);
      expect(context.actions.executeAction).not.toHaveBeenCalled();
    }
  });

  it("keeps browser geometry scenario browser-backed and separate from command palette actions", async () => {
    const context = createScenarioContext();

    await getDevScenario(DEV_SCENARIO_ID.openWebPreviewGeometryCheck)?.run(context);

    expect(context.ui.openBrowser).toHaveBeenCalledTimes(1);
    expect(context.ui.openBrowser).toHaveBeenCalledWith(expect.stringContaining("dev-web-preview-geometry"));
    expect(context.actions.executeAction).not.toHaveBeenCalled();
  });

  it("returns null for an unknown id", () => {
    expect(getDevScenario("unknown-scenario")).toBeNull();
  });
});
