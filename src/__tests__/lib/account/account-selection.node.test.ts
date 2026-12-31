import { describe, expect, it } from "vite-plus/test";
import { getPreferredAccountId, resolveReaderAccounts } from "@/lib/account/account-selection";

const accounts = [{ id: "acc-disabled", disabled: true }, { id: "acc-1" }, { id: "acc-2" }];

describe("account selection", () => {
  it("falls back to the first selectable account when the saved account is disabled or deleted", () => {
    expect(getPreferredAccountId(accounts, "acc-disabled")).toBe("acc-1");
    expect(getPreferredAccountId(accounts, "acc-deleted")).toBe("acc-1");
  });

  it("treats enabled false accounts as unselectable without affecting existing account shapes", () => {
    expect(
      getPreferredAccountId(
        [
          { id: "acc-disabled", enabled: false },
          { id: "acc-active", enabled: true },
        ],
        "acc-disabled",
      ),
    ).toBe("acc-active");
  });

  it("returns null when every account is disabled", () => {
    expect(
      getPreferredAccountId(
        [
          { id: "a", disabled: true },
          { id: "b", enabled: false },
        ],
        "b",
      ),
    ).toBeNull();
  });
});

describe("resolveReaderAccounts", () => {
  it("waits for a successful idle query before treating an empty list as first run", () => {
    expect(resolveReaderAccounts({ isSuccess: true, fetchStatus: "fetching", data: [] })).toEqual({
      accounts: undefined,
      isFirstRun: false,
    });
    expect(resolveReaderAccounts({ isSuccess: false, fetchStatus: "idle", data: [] })).toEqual({
      accounts: undefined,
      isFirstRun: false,
    });
    expect(resolveReaderAccounts({ isSuccess: true, fetchStatus: "idle", data: [] })).toEqual({
      accounts: [],
      isFirstRun: true,
    });
    expect(resolveReaderAccounts({ isSuccess: true, fetchStatus: "idle", data: accounts })).toEqual({
      accounts,
      isFirstRun: false,
    });
  });
});
