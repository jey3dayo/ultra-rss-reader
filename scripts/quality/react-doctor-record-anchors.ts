const warningClassification249 = "docs/react-doctor-warning-classification-249.md";
const warningClassification300 = "docs/react-doctor-warning-classification-300.md";

export const reactDoctorRecordAnchors: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  [warningClassification249]: {
    "use-callback-factory-deps": "### B. `useCallback(factory(t, key), [])`（3 件）— accepted-risk",
    "effect-without-deps": "### C. 依存が本当に無い 1 件 — accepted-risk",
    "default-param-function-literal": "### D. default parameter の関数リテラル 1 件 — accepted-risk",
    "adjust-state-verdict": "### 判定",
    "use-article-list-sources-false-positive": "#### `use-article-list-sources.ts:311` は false-positive",
    "use-sidebar-feed-drag-state-reason": "#### `use-sidebar-feed-drag-state` の理由（初稿の書き直し）",
  },
  [warningClassification300]: {
    "drag-state-pass-live-state": "#### `no-pass-live-state-to-parent` `use-sidebar-feed-drag-state.ts:120`",
    "screen-snapshot-derived-state": "#### `no-derived-state` `use-screen-snapshot.ts:30`",
    "credentials-editor-secrets": "#### `no-secrets-in-client-code` `account-detail-credentials-editor-state.ts:38`",
    "external-store-convergence-effect": "### accepted-risk: 外部 store への収束型補正 effect（8 件）",
    "preference-repair-persist": "### accepted-risk: preference 修復 persist（2 件）",
    "parent-state-write": "### accepted-risk: 親 state への本物の書き込み（1 件）",
    "derived-data-repair": "### accepted-risk: 派生データの整合修復（1 件）",
    "key-remedy-forbidden-reset": "### accepted-risk: `key` remedy が禁止されている reset（1 件）",
  },
};
