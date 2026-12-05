import type * as v from "valibot";
import type { GuardedLooseObjectSchema, GuardedObjectSchema, GuardedStrictObjectSchema } from "@/schemas/validation";

export function unwrapObjectSchema<TEntries extends v.ObjectEntries>(
  schema: GuardedObjectSchema<TEntries>,
): v.ObjectSchema<TEntries, undefined> {
  return schema.pipe[1];
}

export function unwrapStrictObjectSchema<TEntries extends v.ObjectEntries>(
  schema: GuardedStrictObjectSchema<TEntries>,
): v.StrictObjectSchema<TEntries, undefined> {
  return schema.pipe[1];
}

type ObjectSchemaWithEntries<TEntries extends v.ObjectEntries> =
  | GuardedObjectSchema<TEntries>
  | GuardedStrictObjectSchema<TEntries>
  | GuardedLooseObjectSchema<TEntries>
  | v.ObjectSchema<TEntries, undefined>
  | v.StrictObjectSchema<TEntries, undefined>
  | v.LooseObjectSchema<TEntries, undefined>;

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasObjectEntries<TEntries extends v.ObjectEntries>(value: unknown): value is { readonly entries: TEntries } {
  return isObjectRecord(value) && "entries" in value && isObjectRecord(value.entries);
}

function hasSchemaPipe(value: unknown): value is { readonly pipe: readonly unknown[] } {
  return isObjectRecord(value) && "pipe" in value && Array.isArray(value.pipe);
}

function findObjectEntries<TEntries extends v.ObjectEntries>(value: unknown): TEntries | undefined {
  if (hasObjectEntries<TEntries>(value)) {
    return value.entries;
  }

  if (hasSchemaPipe(value)) {
    for (const item of value.pipe) {
      const entries = findObjectEntries<TEntries>(item);
      if (entries !== undefined) {
        return entries;
      }
    }
  }

  return undefined;
}

export function objectEntries<TEntries extends v.ObjectEntries>(schema: ObjectSchemaWithEntries<TEntries>): TEntries;
export function objectEntries(schema: unknown): v.ObjectEntries;
export function objectEntries<TEntries extends v.ObjectEntries>(schema: unknown): TEntries | v.ObjectEntries {
  const entries = findObjectEntries<TEntries>(schema);
  if (entries === undefined) {
    throw new Error("Expected an object schema with entries");
  }

  return entries;
}
