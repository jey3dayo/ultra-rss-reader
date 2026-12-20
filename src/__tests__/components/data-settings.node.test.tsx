import { render } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DataSettings } from "@/components/settings/data-settings";

const mocks = vi.hoisted(() => ({
  dataSettingsView: vi.fn<(props: Record<string, unknown>) => null>(() => null),
  useDataSettingsController: vi.fn((_params: unknown) => ({
    databaseSizeStatus: "ready",
    databaseSizeValue: "1.0 KB",
    vacuuming: false,
    backingUp: false,
    openingLogDir: false,
    handleVacuum: vi.fn(),
    handleBackupDatabase: vi.fn(),
    handleOpenLogDir: vi.fn(),
  })),
  showToast: vi.fn(),
  setSettingsLoading: vi.fn(),
  useRegisterSettingsDirtyState: vi.fn(),
  translationCalls: [] as { key: string; options: unknown }[],
  queryClient: {
    invalidateQueries: vi.fn((..._args: unknown[]) => Promise.resolve()),
  },
}));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => mocks.queryClient,
}));

vi.mock("@/api/tauri-commands", () => ({
  getCredentialStorage: () => new Promise(() => undefined),
  setCredentialStorage: vi.fn(),
}));

vi.mock("@/components/settings/data-settings-view", () => ({
  DataSettingsView: (props: Record<string, unknown>) => mocks.dataSettingsView(props),
}));

vi.mock("@/components/settings/hooks/use-data-settings-controller", () => ({
  useDataSettingsController: (params: unknown) => mocks.useDataSettingsController(params),
}));

vi.mock("@/components/settings/hooks/use-settings-dirty-state-registry", () => ({
  useRegisterSettingsDirtyState: (entry: unknown) => mocks.useRegisterSettingsDirtyState(entry),
}));

vi.mock("@/stores/ui-store", () => ({
  useUiStore: (
    selector: (state: {
      showToast: typeof mocks.showToast;
      setSettingsLoading: typeof mocks.setSettingsLoading;
    }) => unknown,
  ) => selector({ showToast: mocks.showToast, setSettingsLoading: mocks.setSettingsLoading }),
}));

vi.mock("react-i18next", () => ({
  initReactI18next: {
    type: "3rdParty",
    init: () => undefined,
  },
  useTranslation: () => ({
    t: (key: string, options?: unknown) => {
      mocks.translationCalls.push({ key, options });
      return key === "data.safety_checklist" ? ["safety"] : key;
    },
  }),
}));

setupBrowserTestDom();

describe("DataSettings", () => {
  beforeEach(() => {
    mocks.dataSettingsView.mockClear();
    mocks.useDataSettingsController.mockClear();
    mocks.showToast.mockClear();
    mocks.setSettingsLoading.mockClear();
    mocks.useRegisterSettingsDirtyState.mockClear();
    mocks.translationCalls.length = 0;
  });

  it("passes the localized data safety checklist without extra policy copy", () => {
    render(<DataSettings onOpenSync={vi.fn()} />);

    expect(mocks.dataSettingsView).toHaveBeenCalledWith(
      expect.objectContaining({
        safetyChecklist: ["safety"],
      }),
    );
    expect(mocks.translationCalls).toContainEqual({
      key: "data.safety_checklist",
      options: {
        returnObjects: true,
      },
    });
  });

  it("passes the controller's per-operation failures to the view", () => {
    const actionFailures = {
      vacuum: "vacuum failed",
      backup: null,
      openLogDir: null,
    };
    const controller = {
      databaseSizeStatus: "ready",
      databaseSizeValue: "1.0 KB",
      vacuuming: false,
      backingUp: false,
      openingLogDir: false,
      actionFailures,
      handleVacuum: vi.fn(),
      handleBackupDatabase: vi.fn(),
      handleOpenLogDir: vi.fn(),
    };
    mocks.useDataSettingsController.mockReturnValueOnce(controller);

    render(<DataSettings onOpenSync={vi.fn()} />);

    expect(mocks.dataSettingsView).toHaveBeenCalledWith(expect.objectContaining({ actionFailures }));
  });

  it("registers pending data actions as settings dirty-state blockers", () => {
    mocks.useDataSettingsController.mockReturnValueOnce({
      databaseSizeStatus: "ready",
      databaseSizeValue: "1.0 KB",
      vacuuming: true,
      backingUp: false,
      openingLogDir: false,
      handleVacuum: vi.fn(),
      handleBackupDatabase: vi.fn(),
      handleOpenLogDir: vi.fn(),
    });

    render(<DataSettings onOpenSync={vi.fn()} />);

    expect(mocks.useRegisterSettingsDirtyState).toHaveBeenCalledWith({
      owner: "data",
      dirty: false,
      pending: true,
      blockingReason: "data-action-pending",
    });
  });

  it("wires settings-wide loading into the data settings controller", () => {
    render(<DataSettings onOpenSync={vi.fn()} />);

    expect(mocks.useDataSettingsController).toHaveBeenCalledWith(
      expect.objectContaining({
        setSettingsLoading: mocks.setSettingsLoading,
      }),
    );
  });

  it("keeps action row labels stable while passing pending labels to actions", () => {
    mocks.useDataSettingsController.mockReturnValueOnce({
      databaseSizeStatus: "ready",
      databaseSizeValue: "1.0 KB",
      vacuuming: true,
      backingUp: false,
      openingLogDir: true,
      handleVacuum: vi.fn(),
      handleBackupDatabase: vi.fn(),
      handleOpenLogDir: vi.fn(),
    });

    render(<DataSettings onOpenSync={vi.fn()} />);

    expect(mocks.dataSettingsView).toHaveBeenCalledWith(
      expect.objectContaining({
        vacuumLabel: "data.vacuum",
        vacuumActionLabel: "data.vacuuming",
        openLogDirLabel: "data.open_log_dir",
        openLogDirActionLabel: "data.opening_log_dir",
        settingsProfileHeading: "data.settings_profile",
        settingsProfileMovedNotice: "data.settings_profile_moved",
        openSyncLabel: "data.open_sync",
      }),
    );
  });

  it("passes the guarded sync navigation callback to the moved settings profile notice", () => {
    const onOpenSync = vi.fn();
    render(<DataSettings onOpenSync={onOpenSync} />);

    const props = mocks.dataSettingsView.mock.calls.at(-1)?.[0];
    if (!props) {
      throw new Error("expected DataSettingsView props");
    }
    expect(props.onOpenSync).toEqual(expect.any(Function));
    const viewOnOpenSync = props.onOpenSync;
    if (typeof viewOnOpenSync !== "function") {
      throw new Error("expected onOpenSync handler");
    }
    viewOnOpenSync();

    expect(onOpenSync).toHaveBeenCalledTimes(1);
  });
});
