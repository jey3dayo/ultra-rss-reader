/**
 * Mock data for browser-only development mode.
 * Separated from IPC handler logic for maintainability.
 */

import type { AccountDto, ArticleDto, FeedDto, FeedTagDto, FolderDto, TagDto } from "@/api/tauri-commands";
import { mockDataSeedsEn, relativeMockArticlePublishedAtEn } from "@/dev/mock-data-demo-en";
import { type DevMockLocale, readDevMockLocale } from "@/dev/mock-data-locale";
import {
  createMockArticle,
  type DevMockSeedState,
  type MockArticleTag,
  mockArticlePublishedAt,
  type RelativeMockArticlePublishedAtMap,
} from "@/dev/mock-data-shared";
import { relativeStoreScreenshotPublishedAt, storeScreenshotSeeds } from "@/dev/store-screenshot-fixtures";
import { relativeStoreScreenshotPublishedAtJa, storeScreenshotSeedsJa } from "@/dev/store-screenshot-fixtures-ja";
import { addLocalDays, getCurrentDate } from "@/lib/datetime";

const now = getCurrentDate();
const yesterday = addLocalDays(now, -1);

export const DEV_MOCK_NETWORK_ISOLATION_POLICY = {
  realDomainUrls: "allowed-for-text-and-recorded-navigation-only",
  remoteAssetUrls: "forbidden",
  faviconRequests: "use-runtime-mocks-or-local-rendering-only",
  externalOpen: "record-only",
  browserWebview: "state-only",
  feedDiscovery: "synthetic",
} as const;

const relativeMockArticlePublishedAtJa: RelativeMockArticlePublishedAtMap = {
  "art-1": { dayOffset: 0, hours: 9, minutes: 7 },
  "art-2": { dayOffset: 0, hours: 8, minutes: 30 },
  "art-3": { dayOffset: -1, hours: 18, minutes: 24 },
  "art-4": { dayOffset: -1, hours: 10, minutes: 0 },
  "art-5": { dayOffset: 0, hours: 16, minutes: 8 },
  "art-6": { dayOffset: 0, hours: 15, minutes: 56 },
  "art-7": { dayOffset: 0, hours: 11, minutes: 30 },
  "art-8": { dayOffset: -1, hours: 14, minutes: 0 },
  "art-27": { dayOffset: -140, hours: 10, minutes: 15 },
  "art-28": { dayOffset: -140, hours: 9, minutes: 40 },
  "art-29": { dayOffset: -140, hours: 8, minutes: 20 },
};

const mockAccountSeeds = [
  {
    id: "acc-freshrss",
    kind: "FreshRss",
    name: "FreshRSS",
    username: "user",
    server_url: "https://freshrss.example.com",
    sync_interval_secs: 3600,
    sync_on_startup: true,
    sync_on_wake: true,
    sync_enabled: true,
    keep_read_items_days: 30,
  },
  {
    id: "acc-local",
    kind: "Local",
    name: "Local",
    username: null,
    server_url: null,
    sync_interval_secs: 3600,
    sync_on_startup: true,
    sync_on_wake: false,
    sync_enabled: true,
    keep_read_items_days: 30,
  },
] satisfies readonly AccountDto[];

const mockFolderSeeds = [
  {
    id: "folder-comic",
    account_id: "acc-freshrss",
    name: "Comic",
    sort_order: 0,
  },
  {
    id: "folder-gaming",
    account_id: "acc-freshrss",
    name: "Gaming",
    sort_order: 1,
  },
  {
    id: "folder-misc",
    account_id: "acc-freshrss",
    name: "Misc",
    sort_order: 2,
  },
  {
    id: "folder-must-read",
    account_id: "acc-freshrss",
    name: "Must Read",
    sort_order: 3,
  },
  {
    id: "folder-news",
    account_id: "acc-freshrss",
    name: "News",
    sort_order: 4,
  },
  {
    id: "folder-tech",
    account_id: "acc-freshrss",
    name: "Tech",
    sort_order: 5,
  },
  {
    id: "folder-youtube",
    account_id: "acc-freshrss",
    name: "youtube",
    sort_order: 6,
  },
] satisfies readonly FolderDto[];

const mockFeedSeeds = [
  {
    id: "feed-automaton",
    account_id: "acc-freshrss",
    folder_id: "folder-misc",
    remote_id: null,
    title: "AUTOMATON",
    url: "https://automaton-media.com/feed/",
    site_url: "https://automaton-media.com",
    icon_url: null,
    unread_count: 199,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-hatima",
    account_id: "acc-freshrss",
    folder_id: "folder-misc",
    remote_id: null,
    title: "はちま起稿",
    url: "https://esuteru.com/feed/",
    site_url: "https://esuteru.com",
    icon_url: null,
    unread_count: 239,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-yumenavi",
    account_id: "acc-freshrss",
    folder_id: "folder-misc",
    remote_id: null,
    title: "ゆめ痛 -News Alert-",
    url: "https://yumenavi.info/feed/",
    site_url: "https://yumenavi.info",
    icon_url: null,
    unread_count: 152,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-publickey",
    account_id: "acc-freshrss",
    folder_id: "folder-tech",
    remote_id: null,
    title: "Publickey",
    url: "https://www.publickey1.jp/atom.xml",
    site_url: "https://www.publickey1.jp",
    icon_url: null,
    unread_count: 70,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-techno",
    account_id: "acc-freshrss",
    folder_id: "folder-tech",
    remote_id: null,
    title: "techno-edge",
    url: "https://www.techno-edge.net/rss/",
    site_url: "https://www.techno-edge.net",
    icon_url: null,
    unread_count: 1,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-nhk",
    account_id: "acc-freshrss",
    folder_id: "folder-news",
    remote_id: null,
    title: "NHKニュース",
    url: "https://www.nhk.or.jp/rss/news/cat0.xml",
    site_url: "https://www.nhk.or.jp",
    icon_url: null,
    unread_count: 187,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-hatena",
    account_id: "acc-freshrss",
    folder_id: "folder-news",
    remote_id: null,
    title: "はてブ 人気エントリー",
    url: "https://b.hatena.ne.jp/hotentry/it.rss",
    site_url: "https://b.hatena.ne.jp",
    icon_url: null,
    unread_count: 432,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-jxck",
    account_id: "acc-freshrss",
    folder_id: "folder-tech",
    remote_id: null,
    title: "blog.jxck.io",
    url: "https://blog.jxck.io/entries/feed",
    site_url: "https://blog.jxck.io",
    icon_url: null,
    unread_count: 1,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-npaka",
    account_id: "acc-freshrss",
    folder_id: "folder-tech",
    remote_id: null,
    title: "npaka",
    url: "https://note.com/npaka/rss",
    site_url: "https://note.com/npaka",
    icon_url: null,
    unread_count: 128,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-chimolog",
    account_id: "acc-freshrss",
    folder_id: "folder-tech",
    remote_id: null,
    title: "ちもろぐ",
    url: "https://chimolog.co/feed/",
    site_url: "https://chimolog.co",
    icon_url: null,
    unread_count: 1,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-zakkukukan",
    account_id: "acc-freshrss",
    folder_id: "folder-misc",
    remote_id: null,
    title: "雑貨kUkan [full]",
    url: "https://www.zakkukukan.com/feed/",
    site_url: "https://www.zakkukukan.com",
    icon_url: null,
    unread_count: 11,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-internet-watch",
    account_id: "acc-freshrss",
    folder_id: "folder-tech",
    remote_id: null,
    title: "INTERNET Watch",
    url: "https://internet.watch.impress.co.jp/data/rss/1.0/iw/feed.rdf",
    site_url: "https://internet.watch.impress.co.jp",
    icon_url: null,
    unread_count: 119,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-pc-parts",
    account_id: "acc-freshrss",
    folder_id: "folder-tech",
    remote_id: null,
    title: "PCパーツまとめ [full]",
    url: "https://blog.livedoor.jp/bluejay01-review/feed",
    site_url: "https://blog.livedoor.jp/bluejay01-review/",
    icon_url: null,
    unread_count: 187,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-v",
    account_id: "acc-freshrss",
    folder_id: "folder-tech",
    remote_id: null,
    title: "V",
    url: "https://example.com/v/feed.xml",
    site_url: "https://example.com/v",
    icon_url: null,
    unread_count: 3,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-uchiran",
    account_id: "acc-freshrss",
    folder_id: "folder-youtube",
    remote_id: null,
    title: "ウチラン",
    url: "https://www.youtube.com/feeds/videos.xml?channel_id=mock-uchiran",
    site_url: "https://www.youtube.com",
    icon_url: null,
    unread_count: 11,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
  {
    id: "feed-tanoshii",
    account_id: "acc-freshrss",
    folder_id: "folder-youtube",
    remote_id: null,
    title: "田楽",
    url: "https://www.youtube.com/feeds/videos.xml?channel_id=mock-tanoshii",
    site_url: "https://www.youtube.com",
    icon_url: null,
    unread_count: 20,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  },
] satisfies readonly FeedDto[];

const mockTagSeeds = [
  { id: "tag-important", name: "important", color: "#cf7868" },
  { id: "tag-read-later", name: "read later", color: "#6f8eb8" },
  { id: "tag-work", name: "work", color: "#5f9670" },
] satisfies readonly TagDto[];

const mockArticleTagSeeds = [
  { article_id: "art-1", tag_id: "tag-important" },
  { article_id: "art-1", tag_id: "tag-work" },
  { article_id: "art-4", tag_id: "tag-read-later" },
] satisfies readonly MockArticleTag[];

const longReaderKeyboardContent = Array.from({ length: 18 }, (_, index) => {
  const sectionNumber = index + 1;
  return `<p>長文スクロール検証セクション ${sectionNumber}。記事画面にフォーカスがある状態で上下キーを押したとき、reader のスクロール領域だけが自然に移動することを確認するための本文です。本文量を十分に確保して、ブラウザと Tauri のどちらでも scrollTop の変化を観察できます。</p>`;
}).join("");

const generatedMockArticles = [
  createMockArticle({
    id: "art-9",
    feedId: "feed-nhk",
    title: "国際宇宙ステーション補給ミッション成功 民間機で初の往復再利用",
    summary:
      "国際宇宙ステーションへの補給ミッションが28日、無事に完了しました。民間の補給機として初めて往復での機体再利用に成功し、輸送コストの大幅な低減につながると期待されています。",
    url: "https://news.web.nhk/newsweb/na/na-k10015163371000",
    author: "NHK",
    date: now,
    hours: 6,
    minutes: 26,
    contentHtml: longReaderKeyboardContent,
  }),
  createMockArticle({
    id: "art-10",
    feedId: "feed-nhk",
    title: "京都駅に新しい観光案内ラウンジ 多言語対応で乗り換え案内も",
    summary:
      "京都駅の構内に29日、観光案内ラウンジがオープンしました。4か国語に対応した案内スタッフが常駐し、周辺路線への乗り換え案内やモデルコースの提案を行います。",
    url: "https://news.web.nhk/newsweb/na/na-k10015163381000",
    author: "NHK",
    date: now,
    hours: 10,
    minutes: 1,
  }),
  createMockArticle({
    id: "art-11",
    feedId: "feed-nhk",
    title: "全国の桜 記録的な早咲き 各地で開花宣言 見頃は今週末から",
    summary:
      "28日、全国の気象台が相次いで桜の開花を発表しました。平年より1週間ほど早い開花で、各地の名所では今週末から見頃を迎える見通しです。",
    url: "https://news.web.nhk/newsweb/na/na-k10015162811000",
    author: "NHK",
    date: now,
    hours: 12,
    minutes: 43,
  }),
  createMockArticle({
    id: "art-12",
    feedId: "feed-nhk",
    title: "南米各国が新たな貿易枠組みで合意 関税引き下げへ",
    summary:
      "南米の主要国は28日、域内の貿易枠組みを見直すことで合意しました。段階的な関税の引き下げにより、農産品や工業製品の取引拡大を目指すとしています。",
    url: "https://news.web.nhk/newsweb/na/na-k10015163301000",
    author: "NHK",
    date: now,
    hours: 5,
    minutes: 49,
  }),
  createMockArticle({
    id: "art-13",
    feedId: "feed-nhk",
    title: "サッカーW杯 ブラジル戦へ森保監督「勝って歴史変える」",
    summary:
      "サッカーワールドカップ日本代表の森保一監督は決勝トーナメント1回戦のブラジル戦を前に公式会見に臨み、「勝って歴史を変えたい」と意欲を示しました。",
    url: "https://news.web.nhk/newsweb/na/na-k10015163361000",
    author: "NHK",
    date: now,
    hours: 8,
    minutes: 57,
  }),
  createMockArticle({
    id: "art-14",
    feedId: "feed-nhk",
    title: "大分 別府温泉の観光客数が過去最多 インバウンドが押し上げ",
    summary:
      "大分県別府市の温泉施設を訪れた観光客数が昨年度に過去最多となりました。海外からの旅行者が全体の3割を占め、市は受け入れ体制の拡充を進めています。",
    url: "https://news.web.nhk/newsweb/na/na-k10015163331000",
    author: "NHK",
    date: now,
    hours: 6,
    minutes: 52,
  }),
  createMockArticle({
    id: "art-15",
    feedId: "feed-nhk",
    title: "7月発表の短観予測 設備投資の回復で改善見込む声",
    summary:
      "7月1日に公表される日銀の短観について、民間の調査会社の間では、製造業の設備投資が回復していることを背景に、景況感の改善を予測する見方が多くなっています。",
    url: "https://news.web.nhk/newsweb/na/na-k10015163221000",
    author: "NHK",
    date: now,
    hours: 6,
    minutes: 53,
  }),
  createMockArticle({
    id: "art-16",
    feedId: "feed-hatena",
    title: "“積ん読”は悪くない 読書量より「本との出会い方」を見直す",
    summary: "積ん読との付き合い方を、読書習慣の研究や書店員の視点とともに整理します。",
    url: "https://b.hatena.ne.jp/hotentry/mock-1",
    author: "日本経済新聞",
    date: now,
    hours: 8,
    minutes: 18,
    thumbnail: null,
  }),
  createMockArticle({
    id: "art-17",
    feedId: "feed-hatena",
    title: "OpenAI、Microsoftと独占契約終了 Amazon経由でモデル提供 - 日本経済新聞",
    summary: "OpenAIとMicrosoftの契約見直しをめぐるニュースをまとめます。",
    url: "https://b.hatena.ne.jp/hotentry/mock-2",
    author: "日本経済新聞",
    date: now,
    hours: 7,
    minutes: 46,
    thumbnail: null,
  }),
  createMockArticle({
    id: "art-18",
    feedId: "feed-hatena",
    title: "欧州路線に持続可能燃料を本格導入、6月から対象便を順次拡大",
    summary: "欧州路線で持続可能な航空燃料の導入が進み、日本の航空会社も対象便を拡大しています。",
    url: "https://b.hatena.ne.jp/hotentry/mock-3",
    author: "日本経済新聞",
    date: now,
    hours: 7,
    minutes: 19,
    thumbnail: null,
  }),
  createMockArticle({
    id: "art-19",
    feedId: "feed-hatena",
    title: "一時期よく見かけた「カーディガンを腰に巻くスタイル」は今若い子はあまりしないのだろうか？",
    summary: "ファッションの流行変化について、SNS上の反応をまとめた記事です。",
    url: "https://b.hatena.ne.jp/hotentry/mock-4",
    author: "togetter",
    date: now,
    hours: 6,
    minutes: 45,
    thumbnail: null,
  }),
  createMockArticle({
    id: "art-20",
    feedId: "feed-hatena",
    title: "Scribe v2 リアルタイム音声認識 - 150ms 低遅延 API",
    summary: "リアルタイム音声認識 API の改善点と、低遅延化の仕組みを紹介します。",
    url: "https://b.hatena.ne.jp/hotentry/mock-5",
    author: "Developer Blog",
    date: now,
    hours: 5,
    minutes: 39,
    thumbnail: null,
  }),
  createMockArticle({
    id: "art-21",
    feedId: "feed-internet-watch",
    title: "家庭内ネットワークを見直すなら、まず確認したいルーター設定",
    summary: "家庭内ネットワークの速度と安全性を改善するための基本設定を解説します。",
    url: "https://internet.watch.impress.co.jp/mock/router",
    author: "INTERNET Watch",
    date: yesterday,
    hours: 17,
    minutes: 20,
  }),
  createMockArticle({
    id: "art-22",
    feedId: "feed-internet-watch",
    title: "パスキー対応サービスが拡大、移行時に気をつけたいポイント",
    summary: "パスキー対応が広がる中、複数端末で安全に使うための注意点をまとめます。",
    url: "https://internet.watch.impress.co.jp/mock/passkeys",
    author: "INTERNET Watch",
    date: yesterday,
    hours: 15,
    minutes: 4,
  }),
  createMockArticle({
    id: "art-23",
    feedId: "feed-pc-parts",
    title: "次世代GPUの補助電源、ケーブル取り回しで注意したいこと",
    summary: "自作PCで高性能GPUを扱う際の電源ケーブルとケース内エアフローの注意点。",
    url: "https://blog.livedoor.jp/bluejay01-review/mock-gpu",
    author: "PCパーツまとめ",
    date: yesterday,
    hours: 13,
    minutes: 40,
  }),
  createMockArticle({
    id: "art-24",
    feedId: "feed-pc-parts",
    title: "ミニPCの発熱対策、静音性と性能のバランスをどう取るか",
    summary: "コンパクトな筐体で温度を抑えるための置き場所とファン設定を紹介します。",
    url: "https://blog.livedoor.jp/bluejay01-review/mock-mini-pc",
    author: "PCパーツまとめ",
    date: yesterday,
    hours: 12,
    minutes: 25,
  }),
  createMockArticle({
    id: "art-25",
    feedId: "feed-uchiran",
    title: "今週の気になる配信まとめ、コメント欄で話題になった場面",
    summary: "配信の見どころと、視聴者コメントで盛り上がった場面を振り返ります。",
    url: "https://www.youtube.com/watch?v=mock-uchiran-1",
    author: "ウチラン",
    date: yesterday,
    hours: 11,
    minutes: 10,
    thumbnail: null,
  }),
  createMockArticle({
    id: "art-26",
    feedId: "feed-tanoshii",
    title: "週末に遊びたい協力ゲーム特集、短時間でも盛り上がるタイトル",
    summary: "週末に友人と遊びやすい協力ゲームを、プレイ時間別に紹介します。",
    url: "https://www.youtube.com/watch?v=mock-tanoshii-1",
    author: "田楽",
    date: yesterday,
    hours: 10,
    minutes: 42,
    thumbnail: null,
  }),
  createMockArticle({
    id: "art-27",
    feedId: "feed-techno",
    title: "スマートグラス市場の転換点を振り返る、春モデル以降の停滞感",
    summary: "更新が長く止まっている購読を確認しやすくするための開発用サンプル記事です。",
    url: "https://www.techno-edge.net/mock/stale-smart-glasses",
    author: "techno-edge",
    date: addLocalDays(now, -140),
    hours: 10,
    minutes: 15,
    isRead: true,
  }),
  createMockArticle({
    id: "art-28",
    feedId: "feed-jxck",
    title: "Web Platform の互換性メモ、次に見直すべき監視項目",
    summary: "未読がなく、最終更新が古い購読を表現するための開発用サンプル記事です。",
    url: "https://blog.jxck.io/entries/mock-stale-platform.html",
    author: "Jxck",
    date: addLocalDays(now, -140),
    hours: 9,
    minutes: 40,
    isRead: true,
  }),
  createMockArticle({
    id: "art-29",
    feedId: "feed-chimolog",
    title: "旧世代構成のベンチマークを整理する、春時点の検証ログ",
    summary: "90日以上未更新カードの見た目を確認するための開発用サンプル記事です。",
    url: "https://chimolog.co/mock-stale-benchmark/",
    author: "ちもろぐ",
    date: addLocalDays(now, -140),
    hours: 8,
    minutes: 20,
    isRead: true,
  }),
] satisfies readonly ArticleDto[];

const mockArticleSeeds = [
  {
    id: "art-1",
    feed_id: "feed-automaton",
    title: "SIE新作高難度3D弾幕ローグライトシューター『SAROS』開発者インタビュー。弾幕へのこだわりがすごい",
    content_sanitized:
      "<p>『SAROS』のクリエイティブディレクターのGregory Louden氏へのメディア合同インタビューが行われた。</p><p>本作は、Housemarque開発の高難度3D弾幕ローグライトシューターだ。プレイヤーは宇宙探査船SARUSのパイロットとして、謎の異星生物が待ち受ける未知の惑星を探索する。</p><p>インタビューでは、『Returnal』との違いや、弾幕ゲームとしてのこだわりについて語られた。開発チームは「弾幕を避ける」だけでなく「弾幕と触れ合う」新しい体験を目指しているという。</p>",
    summary:
      "Housemarque開発の高難度3D弾幕ローグライトシューター『SAROS』のクリエイティブディレクターへのインタビュー。弾幕ゲームとしてのこだわりを語る。",
    url: "https://automaton-media.com/articles/interviewsjp/saros-interview/",
    author: "TAKAYUKI SAWAHATA",
    published_at: mockArticlePublishedAt(now, 9, 7),
    thumbnail: null,
    is_read: false,
    is_starred: false,
  },
  {
    id: "art-2",
    feed_id: "feed-automaton",
    title: "人気海上街づくりサバイバルシム『Havendock』が期間限定で無料配布開始。Epic Gamesストアにて",
    content_sanitized:
      "<p>人気海上街づくりサバイバルシム『Havendock』がEpic Gamesストアにて無料配布中です。3月28日までの期間限定。</p>",
    summary: "人気海上街づくりサバイバルシム『Havendock』がEpic Gamesストアにて3月28日まで無料配布中。",
    url: "https://automaton-media.com/articles/newsjp/havendock-free/",
    author: "AUTOMATON編集部",
    published_at: mockArticlePublishedAt(now, 8, 30),
    thumbnail: null,
    is_read: false,
    is_starred: false,
  },
  {
    id: "art-3",
    feed_id: "feed-automaton",
    title: "大盛況オープンワールド『紅の砂漠』、やたら「木」が強いと話題に。丸太を持ったら、ボスさえ一撃",
    content_sanitized:
      "<p>オープンワールドゲーム『紅の砂漠』で、木を使った意外な攻略法が発見されました。なんと丸太を持つだけでボスを一撃で倒せるとのこと。</p>",
    summary: "『紅の砂漠』で木を使った意外な攻略法が話題に。丸太を持つだけでボスを一撃で倒せる。",
    url: "https://automaton-media.com/articles/newsjp/crimson-desert-tree/",
    author: "AUTOMATON編集部",
    published_at: mockArticlePublishedAt(yesterday, 18, 24),
    thumbnail: null,
    is_read: false,
    is_starred: false,
  },
  {
    id: "art-4",
    feed_id: "feed-publickey",
    title: "PostgreSQL 18ベータ版が登場、仮想生成カラムやJSONパス機能が追加。パフォーマンス改善も多数",
    content_sanitized:
      "<p>PostgreSQL Global Development Groupは、PostgreSQL 18の最初のベータ版をリリースしました。</p><p>仮想生成カラムやJSONパス機能など、多くの新機能が追加されています。また、パフォーマンスの改善も多数含まれています。</p>",
    summary:
      "PostgreSQL 18ベータ版がリリース。仮想生成カラムやJSONパス機能など多くの新機能とパフォーマンス改善を含む。",
    url: "https://www.publickey1.jp/blog/26/postgresql_18.html",
    author: "Publickey編集部",
    published_at: mockArticlePublishedAt(yesterday, 10, 0),
    thumbnail: null,
    is_read: false,
    is_starred: true,
  },
  {
    id: "art-5",
    feed_id: "feed-hatena",
    title: "生成AIで誰でもオシャレなパワポを作る方法 - Qiita",
    content_sanitized:
      "<p>はじめに こんにちは！AIエンジニアのヤマゾーです。突然ですが、このたび生成AIプロジェクトに関わる人に向けた技術書を出版しました。</p><p>細部まで拘って約1年かけて書いたこともあり、周りからも「図解がわかりやすい」「断片的な知識が繋がった」とかなり好評でした。</p>",
    summary: "生成AIプロジェクト向け技術書の著者が、AIを使ったプレゼン資料作成のコツを紹介。",
    url: "https://qiita.com/yamazombie/items/example",
    author: "@yamazombie",
    published_at: mockArticlePublishedAt(now, 16, 8),
    thumbnail: null,
    is_read: true,
    is_starred: false,
  },
  {
    id: "art-6",
    feed_id: "feed-hatena",
    title: "街の書店が復活の兆し、選書イベントが生む「偶然の一冊」との出会い",
    content_sanitized: "<p>独立系書店の取り組みについての考察記事です。</p>",
    summary: "独立系書店の選書イベントについて。「偶然の一冊」との出会いが集客につながっているという指摘。",
    url: "https://example.com/keiba",
    author: null,
    published_at: mockArticlePublishedAt(now, 15, 56),
    thumbnail: null,
    is_read: true,
    is_starred: false,
  },
  {
    id: "art-7",
    feed_id: "feed-nhk",
    title: "国内キャッシュレス決済比率 過去最高を更新 経済産業省が発表",
    content_sanitized:
      "<p>26日午前、経済産業省は昨年度の国内キャッシュレス決済比率が過去最高を更新したと発表しました。</p>",
    summary: "26日午前、キャッシュレス決済比率が過去最高を更新。コード決済が伸びをけん引。",
    url: "https://www3.nhk.or.jp/news/html/example.html",
    author: "NHK",
    published_at: mockArticlePublishedAt(now, 11, 30),
    thumbnail: null,
    is_read: false,
    is_starred: false,
  },
  {
    id: "art-8",
    feed_id: "feed-npaka",
    title: "Claude 4.5 Sonnet の新機能まとめ - 実践的な使い方ガイド",
    content_sanitized:
      "<p>Claude 4.5 Sonnetがリリースされました。主な新機能と実践的な使い方をまとめます。</p><p>1. 拡張されたコンテキストウィンドウ</p><p>2. 改善されたコーディング能力</p><p>3. マルチモーダル理解の向上</p>",
    summary:
      "Claude 4.5 Sonnetの新機能まとめ。コンテキストウィンドウ拡張、コーディング能力改善、マルチモーダル理解の向上。",
    url: "https://note.com/npaka/n/example",
    author: "npaka",
    published_at: mockArticlePublishedAt(yesterday, 14, 0),
    thumbnail: null,
    is_read: false,
    is_starred: true,
  },
  ...generatedMockArticles,
] satisfies readonly ArticleDto[];

export const DEV_MOCK_FIXTURE_BOUNDARIES = {
  reader: ["accounts", "folders", "feeds", "articles", "tags", "articleTags"],
  settings: ["accounts", "folders", "feeds", "tags"],
  browser: ["articles"],
  subscriptions: ["accounts", "folders", "feeds", "articles"],
} as const;

export type DevMockFixtureBoundary = keyof typeof DEV_MOCK_FIXTURE_BOUNDARIES;

export function listDevMockFixtureBoundaryKeys(boundary: DevMockFixtureBoundary): string[] {
  return [...DEV_MOCK_FIXTURE_BOUNDARIES[boundary]];
}

function cloneMockItems<T>(items: readonly T[]): T[] {
  return items.map((item) => structuredClone(item));
}

type DevMockRuntimeState = {
  accounts: AccountDto[];
  folders: FolderDto[];
  feeds: FeedDto[];
  tags: TagDto[];
  articleTags: MockArticleTag[];
  articles: ArticleDto[];
};

const mockDataSeedsJa: DevMockSeedState = {
  accounts: mockAccountSeeds,
  folders: mockFolderSeeds,
  feeds: mockFeedSeeds,
  tags: mockTagSeeds,
  articleTags: mockArticleTagSeeds,
  articles: mockArticleSeeds,
};

const activeDevMockLocale = readDevMockLocale();

const relativeMockArticlePublishedAtByLocale = {
  ja: relativeMockArticlePublishedAtJa,
  en: relativeMockArticlePublishedAtEn,
  store: relativeStoreScreenshotPublishedAt,
  "store-ja": relativeStoreScreenshotPublishedAtJa,
} satisfies Record<DevMockLocale, RelativeMockArticlePublishedAtMap>;

const mockDataSeedsByLocale = {
  ja: mockDataSeedsJa,
  en: mockDataSeedsEn,
  store: storeScreenshotSeeds,
  "store-ja": storeScreenshotSeedsJa,
} satisfies Record<DevMockLocale, DevMockSeedState>;

const relativeMockArticlePublishedAt = relativeMockArticlePublishedAtByLocale[activeDevMockLocale];

export const mockDataSeeds: DevMockSeedState = mockDataSeedsByLocale[activeDevMockLocale];

function syncUnreadCounts(feeds: FeedDto[], articles: readonly ArticleDto[]) {
  const unreadCountByFeedId = new Map<string, number>();

  for (const article of articles) {
    if (!article.is_read) {
      unreadCountByFeedId.set(article.feed_id, (unreadCountByFeedId.get(article.feed_id) ?? 0) + 1);
    }
  }

  for (const feed of feeds) {
    feed.unread_count = unreadCountByFeedId.get(feed.id) ?? 0;
  }
}

export function refreshRelativeMockArticleDates(articles: ArticleDto[]) {
  const currentDate = getCurrentDate();

  for (const article of articles) {
    const relativeDate = relativeMockArticlePublishedAt[article.id];
    if (!relativeDate) continue;

    article.published_at = mockArticlePublishedAt(
      addLocalDays(currentDate, relativeDate.dayOffset),
      relativeDate.hours,
      relativeDate.minutes,
    );
  }
}

function createMockRuntimeState(seedState: DevMockSeedState = mockDataSeeds): DevMockRuntimeState {
  const accounts = cloneMockItems(seedState.accounts);
  const folders = cloneMockItems(seedState.folders);
  const feeds = cloneMockItems(seedState.feeds);
  const tags = cloneMockItems(seedState.tags);
  const articleTags = cloneMockItems(seedState.articleTags);
  const articles = cloneMockItems(seedState.articles);

  refreshRelativeMockArticleDates(articles);
  syncUnreadCounts(feeds, articles);

  return {
    accounts,
    folders,
    feeds,
    tags,
    articleTags,
    articles,
  };
}

const mockRuntimeState = createMockRuntimeState();

export const mockAccounts: AccountDto[] = mockRuntimeState.accounts;
export const mockFolders: FolderDto[] = mockRuntimeState.folders;
export const mockFeeds: FeedDto[] = mockRuntimeState.feeds;
export const mockFeedTags: FeedTagDto[] = [];
export const mockTags: TagDto[] = mockRuntimeState.tags;
export const mockArticleTags: MockArticleTag[] = mockRuntimeState.articleTags;
export const mockArticles: ArticleDto[] = mockRuntimeState.articles;

function resetMockItems<T>(target: T[], initialItems: T[]) {
  target.splice(0, target.length, ...cloneMockItems(initialItems));
}

export function resetMockDataForDevMocks() {
  const nextRuntimeState = createMockRuntimeState();

  resetMockItems(mockAccounts, nextRuntimeState.accounts);
  resetMockItems(mockFolders, nextRuntimeState.folders);
  resetMockItems(mockFeeds, nextRuntimeState.feeds);
  mockFeedTags.length = 0;
  resetMockItems(mockTags, nextRuntimeState.tags);
  resetMockItems(mockArticleTags, nextRuntimeState.articleTags);
  resetMockItems(mockArticles, nextRuntimeState.articles);
}
