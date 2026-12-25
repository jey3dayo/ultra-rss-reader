import { createRef, type RefObject } from "react";
import { describe, expect, it, vi } from "vitest";
import { useSidebarAccountSectionProps } from "@/components/reader/hooks/sidebar/use-sidebar-account-section-props";
import { useSidebarContentSectionsProps } from "@/components/reader/hooks/sidebar/use-sidebar-content-sections-props";
import { useSidebarSmartViewsProps } from "@/components/reader/hooks/sidebar/use-sidebar-smart-views-props";
import type { SidebarSelection } from "@/components/reader/sidebar-feed-tree.types";
import i18n from "@/lib/i18n";
import type { SmartViewItemViewModel } from "@/lib/sidebar/sidebar-smart-views";

const t = i18n.getFixedT("en", "sidebar");

describe("sidebar section props builders", () => {
  it("maps account switcher labels, refs, and handlers", () => {
    const containerRef = createRef<HTMLDivElement>();
    const triggerRef = createRef<HTMLButtonElement>();
    const itemRefs: RefObject<Array<HTMLButtonElement | null>> = { current: [] };
    const onToggle = vi.fn();
    const onSelectAccount = vi.fn();
    const onClose = vi.fn();

    const props = useSidebarAccountSectionProps({
      t,
      selectedAccountName: "Work",
      lastSyncedLabel: "Synced now",
      accounts: [],
      accountStatusLabels: { account_1: "Syncing" },
      selectedAccountId: "account_1",
      isAccountListOpen: true,
      accountMenuId: "account-menu",
      accountDropdownRef: containerRef,
      accountTriggerRef: triggerRef,
      accountItemRefs: itemRefs,
      toggleAccountList: onToggle,
      handleSelectAccount: onSelectAccount,
      closeAccountList: onClose,
      handleOpenAccountSettings: vi.fn(),
    });

    expect(props).toMatchObject({
      containerRef,
      title: "Work",
      lastSyncedLabel: "Synced now",
      accounts: [],
      accountStatusLabels: { account_1: "Syncing" },
      selectedAccountId: "account_1",
      isExpanded: true,
      menuId: "account-menu",
      menuLabel: t("accounts"),
      triggerRef,
      itemRefs,
      onToggle,
      onSelectAccount,
      onClose,
      renderContextMenu: expect.any(Function),
    });
  });

  it("falls back to the app name when no account is selected", () => {
    const props = useSidebarAccountSectionProps({
      t,
      lastSyncedLabel: "",
      accounts: [],
      accountStatusLabels: undefined,
      selectedAccountId: null,
      isAccountListOpen: false,
      accountMenuId: "account-menu",
      accountDropdownRef: createRef<HTMLDivElement>(),
      accountTriggerRef: createRef<HTMLButtonElement>(),
      accountItemRefs: { current: [] },
      toggleAccountList: vi.fn(),
      handleSelectAccount: vi.fn(),
      closeAccountList: vi.fn(),
      handleOpenAccountSettings: vi.fn(),
    });

    expect(props.title).toBe(t("app_name"));
  });

  it("maps smart views label and selection handler", () => {
    const onSelectSmartView = vi.fn();
    const views: SmartViewItemViewModel[] = [
      { kind: "unread", label: "Unread", count: 2, showCount: true, isSelected: true },
      { kind: "recent", label: "Recent", count: 0, showCount: false, isSelected: false },
    ];

    const props = useSidebarSmartViewsProps({
      t,
      selectedAccountId: null,
      visibleSmartViews: views,
      selectSmartView: onSelectSmartView,
      sidebarDensity: "compact",
    });

    expect(props).toEqual({
      title: t("smart_views"),
      views,
      onSelectSmartView,
      sidebarDensity: "compact",
    });
  });

  it("maps content section labels and delegates handlers", () => {
    const viewportRef = createRef<HTMLDivElement>();
    const renderSubscriptionsSectionContextMenu = vi.fn();
    const renderTagSectionContextMenu = vi.fn();
    const renderTagContextMenu = vi.fn();
    const onToggleFeedsSection = vi.fn();
    const onOpenSubscriptionsIndex = vi.fn();
    const onOpenSettings = vi.fn();
    const onAddFeedDialogOpenChange = vi.fn();
    const onToggleTagsSection = vi.fn();
    const onSelectTag = vi.fn();
    const onFocusAccountList = vi.fn();
    const feedTreeProps = {
      isOpen: true,
      folders: [],
      unfolderedFeeds: [],
      onToggleFolder: vi.fn(),
      onSelectFeed: vi.fn(),
      displayFavicons: true,
    };
    const selection: SidebarSelection = { type: "all" };

    const props = useSidebarContentSectionsProps({
      t,
      isFeedsSectionOpen: true,
      toggleFeedsSection: onToggleFeedsSection,
      renderSubscriptionsSectionContextMenu,
      feedViewportRef: viewportRef,
      openSubscriptionsIndex: onOpenSubscriptionsIndex,
      hasFetchErrors: false,
      handleOpenSettings: onOpenSettings,
      selectedAccountId: "account_1",
      isAddFeedDialogOpen: false,
      handleAddFeedDialogOpenChange: onAddFeedDialogOpenChange,
      showSidebarTags: true,
      isTagsSectionOpen: false,
      toggleTagsSection: onToggleTagsSection,
      feedTreeProps,
      tags: [],
      tagArticleCounts: {},
      isTagArticleCountsError: false,
      isTagArticleCountsFetching: false,
      selection,
      selectTag: onSelectTag,
      renderTagSectionContextMenu,
      renderTagContextMenu,
      sidebarDensity: "compact",
      isFeedTreeLoading: false,
      showFeedTreeSkeleton: false,
      onFocusAccountList,
    });

    expect(props).toEqual({
      subscriptions: {
        label: t("subscriptions"),
        isOpen: true,
        onToggle: onToggleFeedsSection,
        renderContextMenu: renderSubscriptionsSectionContextMenu,
      },
      viewportRef,
      navigation: {
        subscriptionsIndexLabel: t("subscriptions_index"),
        subscriptionsIndexShortLabel: t("subscriptions_index_short"),
        formatSubscriptionsIndexFetchErrors: null,
        settingsLabel: t("settings"),
        themeToggleLabel: t("theme_toggle"),
        onOpenSubscriptionsIndex,
        onOpenSettings,
      },
      addFeedDialog: {
        accountId: "account_1",
        isOpen: false,
        onOpenChange: onAddFeedDialogOpenChange,
      },
      feedTree: {
        props: feedTreeProps,
        noFolderLabel: t("no_folder"),
        pressPlusToAddFeedLabel: t("press_plus_to_add_feed"),
        isLoading: false,
        showSkeleton: false,
      },
      tagSection: {
        isVisible: true,
        label: t("tags"),
        emptyLabel: t("no_tags"),
        isOpen: false,
        onToggle: onToggleTagsSection,
        tags: [],
        tagArticleCounts: {},
        isTagArticleCountsError: false,
        isTagArticleCountsFetching: false,
        selection,
        onSelectTag,
        renderSectionContextMenu: renderTagSectionContextMenu,
        renderContextMenu: renderTagContextMenu,
      },
      sidebarDensity: "compact",
      onFocusAccountList,
    });
  });
});
