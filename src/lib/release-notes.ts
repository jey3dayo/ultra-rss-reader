const RELEASE_NOTE_HEADINGS = {
  features: "Features",
  fixes: "Bug Fixes",
  documentation: "Documentation",
  other: "Maintenance",
} as const;

type SectionKind = keyof typeof RELEASE_NOTE_HEADINGS;
type SectionHeading = { kind: SectionKind } | { kind: "custom"; text: string };
type ReleaseNoteItem = { line: number; text: string };
type ReleaseNoteBlock = { line: number } & (
  | { kind: "list"; items: ReleaseNoteItem[] }
  | { kind: "text"; text: string }
);
type ReleaseNoteSection = { line: number; heading: SectionHeading; blocks: ReleaseNoteBlock[] };

function parseHeading(text: string): SectionHeading {
  const label = text.replace(/^[^\p{L}\p{N}]+/u, "");
  switch (label) {
    case RELEASE_NOTE_HEADINGS.features:
      return { kind: "features" };
    case RELEASE_NOTE_HEADINGS.fixes:
      return { kind: "fixes" };
    case RELEASE_NOTE_HEADINGS.documentation:
      return { kind: "documentation" };
    case RELEASE_NOTE_HEADINGS.other:
      return { kind: "other" };
    default:
      return { kind: "custom", text };
  }
}

export function parseReleaseNotes(body: string): ReleaseNoteSection[] {
  const sections: ReleaseNoteSection[] = [];
  let section: ReleaseNoteSection = { line: -1, heading: { kind: "other" }, blocks: [] };

  for (const [line, rawLine] of body.split("\n").entries()) {
    const text = rawLine.trim();
    if (text.length === 0) continue;

    const heading = /^#{1,6}\s+(.+)$/.exec(text)?.[1];
    if (heading !== undefined) {
      if (section.blocks.length > 0) sections.push(section);
      section = { line, heading: parseHeading(heading), blocks: [] };
      continue;
    }

    const item = /^[-*+]\s+(.+)$/.exec(text)?.[1];
    if (item === undefined) {
      section.blocks.push({ line, kind: "text", text });
      continue;
    }

    const previous = section.blocks.at(-1);
    if (previous?.kind === "list") previous.items.push({ line, text: item });
    else section.blocks.push({ line, kind: "list", items: [{ line, text: item }] });
  }

  if (section.blocks.length > 0) sections.push(section);
  return sections;
}
const TRACKER_URL = String.raw`https://github\.com/jey3dayo/ultra-rss-reader/(?:pull|issues)/[1-9]\d*(?:#[\w-]+)?`;
const TRACKER_NUMBER = String.raw`(?:PR\s+|Issue\s+)?#[1-9]\d*`;
const TRACKER_NUMBER_LINK = String.raw`\[${TRACKER_NUMBER}\]\(${TRACKER_URL}\)`;
const TRACKER_RANGE = String.raw`${TRACKER_NUMBER}\s*[-–—〜～~]\s*${TRACKER_NUMBER}`;
const TRACKER_REFERENCE = `(?:${TRACKER_NUMBER_LINK}|${TRACKER_RANGE}|${TRACKER_NUMBER}|<${TRACKER_URL}>|${TRACKER_URL})`;
const TRACKER_LIST = String.raw`\s*${TRACKER_REFERENCE}(?:\s*[,，、]\s*${TRACKER_REFERENCE})*\s*`;
const TRACKER_SUFFIX = new RegExp(
  String.raw`(?:\s*（${TRACKER_LIST}）|(?:^|\s+|(?<=[。.!?]))\(${TRACKER_LIST}\)|(?:^|\s+)${TRACKER_NUMBER_LINK})\s*$`,
  "i",
);
const TRACKER_LINK = new RegExp(String.raw`\[([^\]\n]+)\]\(${TRACKER_URL}\)`, "gi");

export function isMicrosoftStoreBuild(): boolean {
  return typeof __URR_MICROSOFT_STORE_BUILD__ !== "undefined" && __URR_MICROSOFT_STORE_BUILD__;
}

function stripTrackerLinksOutsideCode(text: string): string {
  let result = "";
  let end = 0;
  for (const code of text.matchAll(/(`+).*?\1/g)) {
    result += text.slice(end, code.index).replace(TRACKER_LINK, "$1") + code[0];
    end = code.index + code[0].length;
  }
  return result + text.slice(end).replace(TRACKER_LINK, "$1");
}

export function formatStoreReleaseNotes(body: string): string {
  let fence: string | undefined;
  return body
    .split("\n")
    .map((line) => {
      const marker = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (marker?.[1]?.startsWith(fence) && marker[2]?.trim() === "") fence = undefined;
        return line;
      }
      if (marker?.[1]) {
        fence = marker[1];
        return line;
      }
      let text = line;
      while (TRACKER_SUFFIX.test(text)) text = text.replace(TRACKER_SUFFIX, "");
      if (text !== line && /^\s*[-*+]?\s*$/.test(text)) return "";
      return stripTrackerLinksOutsideCode(text);
    })
    .join("\n");
}
