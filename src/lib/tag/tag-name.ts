function normalizeName(name: string) {
  return name.replace(/[A-Z]/g, (character) => character.toLowerCase());
}

export function hasDuplicateTagName(tags: readonly { id: string; name: string }[], name: string, excludedId?: string) {
  const normalized = normalizeName(name);
  return tags.some((tag) => tag.id !== excludedId && normalizeName(tag.name) === normalized);
}
