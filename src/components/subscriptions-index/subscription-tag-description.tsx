import { useTranslation } from "react-i18next";
import { DialogDescription } from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";

export function SubscriptionTagDescription({ accountId }: { accountId: string }) {
  const { t } = useTranslation("subscriptions");
  const { data: accounts } = useAccounts();
  const account = accounts?.find(({ id }) => id === accountId);
  return (
    <DialogDescription>{t(account?.kind === "FreshRss" ? "feed_tags.freshrss" : "feed_tags.local")}</DialogDescription>
  );
}
