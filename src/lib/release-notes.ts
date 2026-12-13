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
