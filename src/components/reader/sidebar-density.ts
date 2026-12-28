import type { SidebarDensityPreference } from "@/schemas/preference-values";

export type SidebarDensity = SidebarDensityPreference;

export type SidebarDensityTokens = {
  navButton: string;
  navButtonPaddingX: string;
  navButtonContentGap: string;
  leadingControl: string;
  treeRailOffset: string;
  folderChildRail: string;
  treeRootPadding: string;
  treeGap: string;
  childGap: string;
  unfolderedGap: string;
  tagListGap: string;
  treeInset: string;
  sectionLabelInset: string;
};

const densityMap: Record<SidebarDensity, SidebarDensityTokens> = {
  compact: {
    navButton: "min-h-8 py-0.5",
    navButtonPaddingX: "px-1.5",
    navButtonContentGap: "gap-1.5",
    leadingControl: "size-8",
    treeRailOffset: "-0.5rem",
    folderChildRail: "ml-3 pl-3.5",
    treeRootPadding: "pl-3 pr-3",
    treeGap: "space-y-0",
    childGap: "space-y-0",
    unfolderedGap: "space-y-0.5",
    tagListGap: "space-y-0",
    treeInset: "ml-2 pl-3",
    sectionLabelInset: "ml-2 px-2",
  },
  normal: {
    navButton: "min-h-9 py-0.5",
    navButtonPaddingX: "px-1.5",
    navButtonContentGap: "gap-1.5",
    leadingControl: "size-9",
    treeRailOffset: "-0.5rem",
    folderChildRail: "ml-3 pl-3.5",
    treeRootPadding: "pl-3 pr-3",
    treeGap: "space-y-0",
    childGap: "space-y-0",
    unfolderedGap: "space-y-1",
    tagListGap: "space-y-0.5",
    treeInset: "ml-2 pl-3",
    sectionLabelInset: "ml-2 px-2",
  },
  spacious: {
    navButton: "min-h-11 py-1.5",
    navButtonPaddingX: "pl-2 pr-1.5",
    navButtonContentGap: "gap-2",
    leadingControl: "size-11",
    treeRailOffset: "-0.75rem",
    folderChildRail: "ml-3 pl-6",
    treeRootPadding: "pl-4 pr-3",
    treeGap: "space-y-1",
    childGap: "space-y-1",
    unfolderedGap: "space-y-2",
    tagListGap: "space-y-1",
    treeInset: "ml-2 pl-3",
    sectionLabelInset: "ml-2 px-3",
  },
};

export function getSidebarDensityTokens(density: SidebarDensity): SidebarDensityTokens {
  return densityMap[density];
}
