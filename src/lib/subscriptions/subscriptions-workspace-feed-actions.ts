type SubscriptionsWorkspaceFeedActions = {
  accountId: string;
  isBlocked: () => boolean;
  exit: () => boolean;
};

let currentActions: SubscriptionsWorkspaceFeedActions | null = null;

export function registerSubscriptionsWorkspaceFeedActions(actions: SubscriptionsWorkspaceFeedActions) {
  currentActions = actions;
  return () => {
    if (currentActions === actions) currentActions = null;
  };
}

export function lookupSubscriptionsWorkspaceFeedActions(accountId: string) {
  return currentActions?.accountId === accountId ? currentActions : null;
}
