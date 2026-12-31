import { sampleAccounts } from "@tests/helpers/fixtures";
import { expect, it } from "vite-plus/test";
import {
  getActiveSetupAccountId,
  getFirstRunOpmlAccountId,
  getHasSelectedVisibleAccount,
  getIsSetupLocked,
  getResolvedSettingsAccountId,
  getSelectedVisibleAccount,
  getSettingsAccountsViewTransition,
  getSetupVisibleAccount,
  getVisibleAccounts,
} from "@/components/settings/settings-modal-account-selection";

it("waits for the created Local account before handing off the first-run OPML action", () => {
  const local = { ...sampleAccounts[0], id: "new-local", kind: "Local" };
  const other = { ...sampleAccounts[1], kind: "FreshRss" };
  const settings = {
    settingsOpen: true,
    settingsCategory: "accounts",
    settingsAccountId: local.id,
    settingsAddAccount: false,
    settingsFirstRunIntent: { phase: "focus-opml", accountId: local.id },
  } as const;
  const firstRunOpmlAccountId = getFirstRunOpmlAccountId(settings);
  const activeSetupAccountId = getActiveSetupAccountId(null) ?? firstRunOpmlAccountId;
  const liveAccounts = [other, local];
  const selectFrom = (snapshot: typeof liveAccounts) => {
    const visibleAccounts = getVisibleAccounts(liveAccounts, snapshot, []);
    const setupVisibleAccount = getSetupVisibleAccount(activeSetupAccountId, visibleAccounts);
    const hasSelectedVisibleAccount = getHasSelectedVisibleAccount(settings.settingsAccountId, visibleAccounts);
    const context = { ...settings, activeSetupAccountId, visibleAccounts, hasSelectedVisibleAccount };
    const resolvedSettingsAccountId = getResolvedSettingsAccountId({
      ...context,
      firstRunOpmlAccountId,
      setupVisibleAccount,
      savedAccountId: other.id,
    });
    return {
      transition: getSettingsAccountsViewTransition({ ...context, resolvedSettingsAccountId }),
      account: getSelectedVisibleAccount(setupVisibleAccount, resolvedSettingsAccountId, visibleAccounts),
    };
  };

  expect(selectFrom([other])).toEqual({ transition: null, account: undefined });
  expect(selectFrom(liveAccounts)).toEqual({ transition: null, account: local });
  expect(getFirstRunOpmlAccountId({ ...settings, settingsAccountId: other.id })).toBeNull();
});

it("hides explicit deletions and accounts missing from the live list in an open snapshot", () => {
  const [deleted, remaining] = sampleAccounts;
  const missing = { ...deleted, id: "missing" };
  expect(getVisibleAccounts([deleted, remaining], [deleted, missing, remaining], [deleted.id])).toEqual([remaining]);
});

it.each([
  { visibleAccounts: [sampleAccounts[1]], expected: { accountId: sampleAccounts[1].id, addAccount: false } },
  { visibleAccounts: [], expected: { accountId: null, addAccount: true } },
])("switches a missing selection to $expected", ({ visibleAccounts, expected }) => {
  const settingsAccountId = sampleAccounts[0].id;
  const context = {
    settingsCategory: "accounts",
    settingsAddAccount: false,
    settingsAccountId,
    activeSetupAccountId: null,
    visibleAccounts,
    hasSelectedVisibleAccount: getHasSelectedVisibleAccount(settingsAccountId, visibleAccounts),
  } satisfies Omit<Parameters<typeof getSettingsAccountsViewTransition>[0], "resolvedSettingsAccountId">;
  const resolvedSettingsAccountId = getResolvedSettingsAccountId({
    ...context,
    setupVisibleAccount: undefined,
    firstRunOpmlAccountId: null,
    savedAccountId: settingsAccountId,
  });
  expect(getSettingsAccountsViewTransition({ ...context, resolvedSettingsAccountId })).toEqual(expected);
});

it("locks verification only while adding an account", () => {
  const context = {
    accountSetupSession: { attemptId: 1, owner: "add-account", state: "verifying" },
    settingsCategory: "accounts",
    settingsAddAccount: true,
    selectedVisibleAccount: undefined,
    settingsAccountId: null,
  } satisfies Parameters<typeof getIsSetupLocked>[0];
  expect(getIsSetupLocked(context)).toBe(true);
  expect(getIsSetupLocked({ ...context, settingsAddAccount: false })).toBe(false);
});

it.each<"syncing" | "failed">(["syncing", "failed"])("locks only the account being set up while %s", (state) => {
  const [target, other] = sampleAccounts;
  const context = {
    accountSetupSession: { attemptId: 1, owner: "account-detail", state, accountId: target.id },
    settingsCategory: "accounts",
    settingsAddAccount: false,
    selectedVisibleAccount: other,
    settingsAccountId: other.id,
  } satisfies Parameters<typeof getIsSetupLocked>[0];
  expect(getIsSetupLocked(context)).toBe(false);
  expect(getIsSetupLocked({ ...context, selectedVisibleAccount: target })).toBe(true);
  expect(getIsSetupLocked({ ...context, settingsAccountId: target.id })).toBe(true);
});
