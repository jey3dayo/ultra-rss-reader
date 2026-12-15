import { describe, expect, it } from "vitest";
import { commandArgsSchemas, ReleaseHistoryDtoSchema, ReleaseNotesDtoSchema } from "@/api/schemas";
import { parseWithSchema } from "@/schemas/parse";

describe("release notes IPC contract", () => {
  it("rejects invalid pages and unstable tags before they can be used for history", () => {
    for (const page of [0, -1, 1.5, 101]) {
      expect(() => parseWithSchema(commandArgsSchemas.get_release_history, { page })).toThrow();
    }
    expect(() =>
      parseWithSchema(ReleaseHistoryDtoSchema, {
        releases: [{ version: "1.0.0-beta", body: null }],
        has_more: false,
      }),
    ).toThrow();
  });

  it.each(["0.67.57", "1.2.3+app-build.09"])("accepts the exact stable tag version %s", (version) => {
    expect(parseWithSchema(commandArgsSchemas.get_release_notes, { version })).toEqual({ version });
  });

  it.each(["latest", "../1.2.3", "1.2.3?redirect", "1.2.3-beta.1", "1.2.3+", `1.2.3+${"x".repeat(128)}`])(
    "rejects invalid tag version %s",
    (version) => {
      expect(() => parseWithSchema(commandArgsSchemas.get_release_notes, { version })).toThrow();
    },
  );

  it.each([null, "", "## Features\n- A change"])("accepts a nullable plain body of %j", (body) => {
    expect(parseWithSchema(ReleaseNotesDtoSchema, { body })).toEqual({ body });
  });

  it.each([null, {}, { body: 42 }, { body: "a note", html_url: "https://example.com" }])(
    "rejects an unexpected payload %j",
    (payload) => {
      expect(() => parseWithSchema(ReleaseNotesDtoSchema, payload)).toThrow();
    },
  );
});
