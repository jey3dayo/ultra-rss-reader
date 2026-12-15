const hasContent = (body: string): boolean => {
  let paragraph = false;
  const content = body.replace(/<!--[\s\S]*?-->/g, "").replace(/<h([1-6])(?:\s[^>]*)?>[\s\S]*?<\/h\1\s*>/gi, "");
  for (const raw of content.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (/^(?:=+|-+)$/.test(line)) {
      paragraph = false;
    } else if (!line || /^#{1,6}(?:\s|$)/.test(line) || /^([*_-])(?:[ \t]*\1){2,}$/.test(line)) {
      if (paragraph) return true;
    } else if (/^(?:[-*+]|\d+[.)])\s+\S/.test(line)) {
      return true;
    } else {
      paragraph = true;
    }
  }
  return paragraph;
};

export const requireReleaseNotes = (body: string | null | undefined, source: string): string => {
  if (!body || !hasContent(body)) {
    throw new Error(`${source} is empty or contains only headings; add release notes before publishing`);
  }
  return body;
};
