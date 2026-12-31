import { describe, expect, it } from "vite-plus/test";
import { buildTagOrderAfterDrop, buildTagOrderAfterMove } from "@/lib/tag/tag-order";

const ids = ["alpha", "bravo", "charlie"];

describe("tag order helpers", () => {
  it("moves a tag one visible position up or down and reports its position", () => {
    expect(buildTagOrderAfterMove(ids, "bravo", "up")).toEqual({
      orderedIds: ["bravo", "alpha", "charlie"],
      position: 1,
    });
    expect(buildTagOrderAfterMove(ids, "bravo", "down")).toEqual({
      orderedIds: ["alpha", "charlie", "bravo"],
      position: 3,
    });
    expect(buildTagOrderAfterMove(ids, "alpha", "down")).toEqual({
      orderedIds: ["bravo", "alpha", "charlie"],
      position: 2,
    });
    expect(buildTagOrderAfterMove(ids, "alpha", "up")).toBeNull();
    expect(buildTagOrderAfterMove(ids, "charlie", "down")).toBeNull();
    expect(buildTagOrderAfterMove(ids, "missing", "up")).toBeNull();
    expect(buildTagOrderAfterMove(ids, "missing", "down")).toBeNull();
  });

  it("appends a tag dropped beyond the end and reports its actual position", () => {
    expect(buildTagOrderAfterDrop(ids, "bravo", 4)).toEqual({
      orderedIds: ["alpha", "charlie", "bravo"],
      position: 3,
    });
  });

  it("maps a drop insertion slot to the moved order and ignores no-op slots", () => {
    expect(buildTagOrderAfterDrop(ids, "alpha", 3)).toEqual({
      orderedIds: ["bravo", "charlie", "alpha"],
      position: 3,
    });
    expect(buildTagOrderAfterDrop(ids, "charlie", 0)).toEqual({
      orderedIds: ["charlie", "alpha", "bravo"],
      position: 1,
    });
    expect(buildTagOrderAfterDrop(ids, "bravo", 0)).toEqual({
      orderedIds: ["bravo", "alpha", "charlie"],
      position: 1,
    });
    expect(buildTagOrderAfterDrop(ids, "bravo", 1)).toBeNull();
    expect(buildTagOrderAfterDrop(ids, "bravo", 2)).toBeNull();
    expect(buildTagOrderAfterDrop(ids, "alpha", 0)).toBeNull();
    expect(buildTagOrderAfterDrop(ids, "charlie", 3)).toBeNull();
    expect(buildTagOrderAfterDrop(ids, "missing", 1)).toBeNull();
  });
});
