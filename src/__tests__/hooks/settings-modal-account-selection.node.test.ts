import { sampleAccounts } from "@tests/helpers/fixtures";
import { expect, it } from "vitest";
import {
  getActiveSetupAccountId,
  getFirstRunOpmlAccountId,
  getHasSelectedVisibleAccount,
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
