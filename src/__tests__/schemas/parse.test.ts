import { integer, minValue, number, object, pipe, string, ValiError } from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { isSchemaParseError, parseJsonWithSchema, parseJsonWithSchemaOrNull, parseWithSchema } from "@/schemas/parse";

const userSchema = object({
  id: string(),
  unreadCount: pipe(number(), integer(), minValue(0)),
});

describe("schema parse helpers", () => {
  it("returns parsed data when the value matches the schema", () => {
    expect(parseWithSchema(userSchema, { id: "acc-1", unreadCount: 12 })).toEqual({
      id: "acc-1",
      unreadCount: 12,
    });
  });

  it("throws a ValiError when the value does not match the schema", () => {
    expect(() => parseWithSchema(userSchema, { id: "acc-1", unreadCount: -1 })).toThrow(ValiError);
  });

  it("keeps malformed JSON as a throwing parse helper failure", () => {
    expect(() => parseJsonWithSchema("not-json", userSchema)).toThrow(SyntaxError);
  });

  it("keeps schema failures as throwing parse helper failures", () => {
    expect(() => parseJsonWithSchema('{"id":"acc-2","unreadCount":-1}', userSchema)).toThrow(ValiError);
  });

  it("keeps throwing JSON parse helper error categories distinguishable by callers", () => {
    let malformedJsonError: unknown;
    let schemaInvalidError: unknown;

    try {
      parseJsonWithSchema("not-json", userSchema);
    } catch (error) {
      malformedJsonError = error;
    }

    try {
      parseJsonWithSchema('{"id":"acc-2","unreadCount":-1}', userSchema);
    } catch (error) {
      schemaInvalidError = error;
    }

    expect(malformedJsonError).toBeInstanceOf(SyntaxError);
    expect(schemaInvalidError).toBeInstanceOf(ValiError);
  });

  it("does not classify syntax errors as schema parse errors", () => {
    expect(isSchemaParseError(new SyntaxError())).toBe(false);
  });

  it("parses JSON contents through the provided schema", () => {
    expect(parseJsonWithSchema('{"id":"acc-2","unreadCount":0}', userSchema)).toEqual({
      id: "acc-2",
      unreadCount: 0,
    });
  });

  it("returns null when nullable JSON parsing sees malformed JSON", () => {
    expect(parseJsonWithSchemaOrNull("not-json", userSchema)).toBeNull();
  });

  it("returns null when nullable JSON parsing sees a schema failure", () => {
    expect(parseJsonWithSchemaOrNull('{"id":"acc-2","unreadCount":-1}', userSchema)).toBeNull();
  });
});
