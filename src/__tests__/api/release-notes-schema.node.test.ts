import { describe, expect, it } from "vite-plus/test";
import { commandArgsSchemas, downloadUpdateArgs, ReleaseHistoryDtoSchema, ReleaseNotesDtoSchema } from "@/api/schemas";
import { parseWithSchema } from "@/schemas/parse";

describe("release notes IPC contract", () => {
  it("accepts five releases per page and rejects a sixth", () => {
    const releases = Array.from({ length: 5 }, (_, index) => ({ version: `1.0.${5 - index}`, body: null }));
    const page = { releases, has_more: true };
    expect(parseWithSchema(ReleaseHistoryDtoSchema, page)).toEqual(page);
    releases.push({ version: "1.0.0", body: null });
    expect(() => parseWithSchema(ReleaseHistoryDtoSchema, page)).toThrow();
  });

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

describe("downloadUpdateArgs", () => {
  it("accepts one to twenty decimal digits and supported languages", () => {
    for (const args of [
      { candidateId: "1", review: false, language: "en" },
      { candidateId: "9".repeat(20), review: true, language: "ja" },
    ]) {
      expect(parseWithSchema(downloadUpdateArgs, args)).toEqual(args);
    }
  });

  it("rejects malformed candidate IDs and unsupported languages", () => {
    const args = { candidateId: "1", review: false, language: "en" };
    for (const candidateId of ["", "1a", "9".repeat(21)]) {
      expect(() => parseWithSchema(downloadUpdateArgs, { ...args, candidateId })).toThrow();
    }
    expect(() => parseWithSchema(downloadUpdateArgs, { ...args, language: "fr" })).toThrow();
  });
});
