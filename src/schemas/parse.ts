import type { BaseIssue, BaseSchema, InferOutput, ValiError } from "valibot";
import { isValiError, parse, safeParse } from "valibot";

export type RuntimeSchema<TOutput = unknown> = BaseSchema<unknown, TOutput, BaseIssue<unknown>>;
export type SchemaOutput<TSchema extends RuntimeSchema> = InferOutput<TSchema>;
export type SchemaParseError = ValiError<RuntimeSchema>;

type NullableParseResult<TSchema extends RuntimeSchema> = SchemaOutput<TSchema> | null;

export const PARSE_JSON_WITH_SCHEMA_OR_NULL_CALLER_OWNERS = [
  {
    owner: "reading position",
    fallbackBoundary: "device-local reader position",
    callsite: "src/lib/reader/reading-position-storage.ts",
    callCount: 1,
    fallbackBehavior: "Hide the resume action when the position is invalid or unreadable.",
  },
  {
    owner: "sidebar startup folder expansion",
    fallbackBoundary: "localStorage UI cache recovery",
    callsite: "src/components/reader/hooks/sidebar/use-sidebar-startup-folder-expansion.ts",
    callCount: 3,
    fallbackBehavior: "Drops malformed or schema-invalid expansion cache and rebuilds from visible accounts.",
  },
  {
    owner: "subscription review decisions storage",
    fallbackBoundary: "localStorage persisted decisions recovery",
    callsite: "src/lib/subscriptions/subscription-review-storage.ts",
    callCount: 1,
    fallbackBehavior:
      "Drops malformed or schema-invalid persisted decisions and continues with in-memory decisions for the session.",
  },
] as const;

export function isSchemaParseError(error: unknown): error is SchemaParseError {
  return isValiError(error);
}

/**
 * Throwing schema boundary. Invalid values surface as the schema library error.
 * Use only where the callsite immediately converts the throw into Result/reject or intentionally fails a test.
 */
export function parseWithSchema<TSchema extends RuntimeSchema>(schema: TSchema, value: unknown): SchemaOutput<TSchema> {
  return parse(schema, value);
}

/**
 * Throwing JSON + schema boundary. Malformed JSON throws SyntaxError; invalid data throws a ValiError.
 */
export function parseJsonWithSchema<TSchema extends RuntimeSchema>(
  contents: string,
  schema: TSchema,
): SchemaOutput<TSchema> {
  return parseWithSchema(schema, JSON.parse(contents));
}

/**
 * Nullable JSON + schema boundary. Malformed JSON and invalid data both return null for caller-owned fallback.
 * Use for local persisted/config recovery paths where the caller owns a safe default.
 */
export function parseJsonWithSchemaOrNull<TSchema extends RuntimeSchema>(
  contents: string,
  schema: TSchema,
): NullableParseResult<TSchema> {
  try {
    const parsed = JSON.parse(contents) as unknown;
    const result = safeParse(schema, parsed);
    return result.success ? result.output : null;
  } catch {
    return null;
  }
}
