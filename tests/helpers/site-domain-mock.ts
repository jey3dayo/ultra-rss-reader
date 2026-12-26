import type { FeedDto } from "@/api/tauri-commands";
import type { ValidatedMockTauriCommandArgs } from "./tauri-types";

const approvals = new Map<string, string>();

function candidateDomain(feed: FeedDto): string | null {
  if (feed.url.includes("manga-feeds")) return null;
  try {
    const url = new URL(feed.site_url);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    const host = url.hostname.replace(/\.$/, "").toLowerCase();
    if (!host || host.includes(":") || /^\d+(\.\d+){3}$/.test(host) || !host.includes(".")) return null;
    return host;
  } catch {
    return null;
  }
}

function build(feed: FeedDto) {
  const candidate = candidateDomain(feed);
  const approvedDomain = approvals.get(feed.id);
  const published = Boolean(approvedDomain && candidate === approvedDomain);
  return {
    feed_id: feed.id,
    candidate_domain: candidate,
    published,
    public_site_domain: published ? approvedDomain : null,
    source_kind: feed.url.includes("manga-feeds") ? "transform" : published ? "publisher" : "unknown",
  };
}

export function mockSiteDomain(feeds: readonly FeedDto[], cmd: string, args: ValidatedMockTauriCommandArgs) {
  const feed = feeds.find((item) => item.id === args.feedId);
  if (!feed) throw new Error("Feed not found");
  if (cmd === "set_feed_site_domain_approval") {
    const candidate = candidateDomain(feed);
    if (args.approved) {
      if (candidate === null) throw new Error("Feed has no publishable site domain");
      if (args.candidateDomain !== candidate) {
        throw new Error("Site domain candidate changed; review the current domain before approving");
      }
      approvals.set(feed.id, candidate);
    } else {
      approvals.delete(feed.id);
    }
  }
  return build(feed);
}
