export type StorybookAccessibilityBaselineEntry = {
  storyId: string;
  ruleId: string;
  nodeCount: number;
  reason: string;
};

export type StorybookAccessibilityRuleDrift = {
  storyId: string;
  ruleId: string;
  expected: number;
  actual: number;
};

export const storybookAccessibilityBaseline: readonly StorybookAccessibilityBaselineEntry[] = [
  {
    storyId: "reader-sidebar-feedtreeview--folder-reorder-insertion-line",
    ruleId: "color-contrast",
    nodeCount: 1,
    reason:
      "ドラッグ中のフォルダ区画に掛ける opacity-55 が原因で、ドラッグ中だけの一時状態。ドラッグ元を示す手がかり自体の再設計が要るため、許容として記録する。",
  },
];

export function getUnknownAccessibilityBaselineStoryIds(
  storyIds: readonly string[],
  baseline: readonly StorybookAccessibilityBaselineEntry[] = storybookAccessibilityBaseline,
): string[] {
  const knownStoryIds = new Set(storyIds);
  return [...new Set(baseline.map((entry) => entry.storyId))].filter((storyId) => !knownStoryIds.has(storyId));
}

export function compareStorybookAccessibilityViolations(
  storyId: string,
  violations: readonly { id: string; nodes: readonly unknown[] }[],
  baseline: readonly StorybookAccessibilityBaselineEntry[] = storybookAccessibilityBaseline,
): {
  unexpected: StorybookAccessibilityRuleDrift[];
  stale: StorybookAccessibilityRuleDrift[];
} {
  const expectedByRule = new Map(
    baseline.filter((entry) => entry.storyId === storyId).map((entry) => [entry.ruleId, entry.nodeCount]),
  );
  const actualByRule = new Map<string, number>();
  for (const violation of violations) {
    actualByRule.set(violation.id, (actualByRule.get(violation.id) ?? 0) + violation.nodes.length);
  }

  const drift: StorybookAccessibilityRuleDrift[] = [...new Set([...expectedByRule.keys(), ...actualByRule.keys()])]
    .sort()
    .flatMap((ruleId) => {
      const actual = actualByRule.get(ruleId) ?? 0;
      const expected = expectedByRule.get(ruleId) ?? 0;
      return expected === actual ? [] : [{ storyId, ruleId, expected, actual }];
    });
  return {
    unexpected: drift.filter((entry) => entry.actual > entry.expected),
    stale: drift.filter((entry) => entry.actual < entry.expected),
  };
}
