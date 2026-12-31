import { render, screen } from "@testing-library/react";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { expect, it } from "vite-plus/test";
import { SidebarFeedTagDialog } from "@/components/reader/sidebar-feed-tag-dialog";
import * as i18nResources from "@/lib/i18n-resources";

const tag = { id: "work", account_id: "acc-1", name: "Work", feed_ids: [] };

async function createEnglishLocale() {
  const locale = createInstance();
  await locale.init({
    resources: structuredClone(i18nResources.i18nResources),
    lng: "en",
    fallbackLng: "en",
    ns: [...i18nResources.i18nInitialResourceNamespaces],
    defaultNS: "common",
  });
  return locale;
}

it("renders translated delete copy when the settings namespace is not loaded yet", async () => {
  setupTauriMocks(() => undefined);
  const locale = await createEnglishLocale();
  const { wrapper: QueryWrapper } = createQueryWrapper();

  render(
    <I18nextProvider i18n={locale}>
      <SidebarFeedTagDialog action="delete" tag={tag} tags={[tag]} writable close={() => undefined} />
    </I18nextProvider>,
    { wrapper: QueryWrapper },
  );

  const dialog = await screen.findByRole("dialog", { name: "Delete feed tag" });
  expect(dialog).toHaveTextContent("Delete “Work” and remove it from its subscriptions?");
  expect(screen.queryByText(/labels\./)).toBeNull();
});

it("titles the sidebar rename dialog as renaming a feed tag", async () => {
  setupTauriMocks(() => undefined);
  const locale = await createEnglishLocale();
  const { wrapper: QueryWrapper } = createQueryWrapper();

  render(
    <I18nextProvider i18n={locale}>
      <SidebarFeedTagDialog action="rename" tag={tag} tags={[tag]} writable close={() => undefined} />
    </I18nextProvider>,
    { wrapper: QueryWrapper },
  );

  expect(await screen.findByRole("dialog", { name: "Rename feed tag" })).toBeInTheDocument();
});
