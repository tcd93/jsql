import { SchemaField } from "@src/types";
import { describe, expect, it } from "vitest";
import {
  ComparisonResult,
  getKeyCandidates,
  mapColumns,
  RowComparison,
} from "./comparisonUtils";

const schema = (names: string[]): SchemaField[] =>
  names.map((name) => ({ name, type: "nvarchar" }));

const compare = (
  baseRows: unknown[][],
  comparisonRows: unknown[][],
  columns: string[] | [string[], string[]],
  keys = ["id"],
): ComparisonResult => {
  const [base, comparison] = Array.isArray(columns[0])
    ? (columns as [string[], string[]])
    : [columns as string[], columns as string[]];
  return new RowComparison(
    baseRows,
    comparisonRows,
    mapColumns(schema(base), schema(comparison)),
    keys,
  ).getResult();
};

describe("RowComparison", () => {
  it("matches rows by key when row and column order differ", () => {
    const comparisonRows = [
      ["Bobby", 2],
      ["Alice", 1],
    ];
    const result = compare(
      [
        [1, "Alice"],
        [2, "Bob"],
      ],
      comparisonRows,
      [
        ["id", "name"],
        ["name", "id"],
      ],
    );

    expect(result.differences).toEqual([["Bobby", 2]]);
    expect(result.diffs.get(comparisonRows[0])).toEqual({
      kind: "changed",
      rowNumber: 1,
      oldValues: new Map([[0, "Bob"]]),
    });
    expect(result.changedCells).toBe(1);
  });

  it("lists changed, added and removed rows, with the columns of the new result", () => {
    const result = compare(
      [
        [1, "Alice", "x"],
        [2, "Bob", "x"],
        [4, "Dave", "x"],
      ],
      [
        [true, "Carol", 3],
        [true, "Alicia", 1],
        [true, "Dave", 4],
      ],
      [
        ["id", "name", "old"],
        ["new", "name", "id"],
      ],
    );

    expect(result.counts).toEqual({
      changed: 1,
      added: 1,
      removed: 1,
      skipped: 0,
    });
    expect(result.differences).toEqual([
      [true, "Alicia", 1],
      [true, "Carol", 3],
      [undefined, "Bob", 2],
    ]);
    expect(result.diffs.get(result.differences[2])).toEqual({
      kind: "removed",
      rowNumber: 2,
    });
  });

  it.each([
    ["new", [[2, "Bob"]], [[2, "Bob"], [2, "Robert"]]],
    ["older", [[2, "Bob"], [2, "Robert"]], [[2, "Bob"]]],
  ])(
    "skips rows of both results when a key is not unique in the %s one",
    (_, baseRows, comparisonRows) => {
      const result = compare(baseRows, comparisonRows, ["id", "name"]);

      expect(result.counts.skipped).toBe(3);
      expect(result.differences).toEqual([]);
      expect([...baseRows, ...comparisonRows].map((row) => result.diffs.get(row)?.kind)).toEqual(
        ["skipped", "skipped", "skipped"],
      );
    },
  );

  it("supports composite keys and skips rows with a NULL key", () => {
    const rows = (): unknown[][] => [
      [1, 7, "same"],
      [1, 8, "same"],
      [1, null, "no key"],
    ];
    const result = compare(
      rows(),
      rows(),
      ["tenantId", "itemId", "value"],
      ["tenantId", "itemId"],
    );

    expect(result.counts).toEqual({
      changed: 0,
      added: 0,
      removed: 0,
      skipped: 2,
    });
  });

  it("updates only newly streamed rows and matches a full comparison", () => {
    const columns = ["id", "value"];
    const baseRows: unknown[][] = [
      [1, "base"],
      [2, "base only"],
    ];
    const comparisonRows: unknown[][] = [[1, "new"]];
    const comparison = new RowComparison(
      baseRows,
      comparisonRows,
      mapColumns(schema(columns), schema(columns)),
      ["id"],
    );
    expect(comparison.getResult().counts).toMatchObject({
      changed: 1,
      removed: 1,
    });

    comparisonRows.push([1, "duplicate"], [2, "now matched"]);
    expect(comparison.update()).toBe(true);
    const expected = compare(baseRows, comparisonRows, columns);
    expect(comparison.getResult()).toEqual(expected);
    expect(expected.counts).toEqual({
      changed: 1,
      added: 0,
      removed: 0,
      skipped: 3,
    });
    expect(expected.changedCells).toBe(1);

    baseRows.push([null, "no key"]);
    expect(comparison.update()).toBe(true);
    expect(comparison.getResult().counts.skipped).toBe(4);
    expect(comparison.update()).toBe(false);
  });
});

describe("getKeyCandidates", () => {
  it("puts likely keys first, and leaves out names that are not shared or not unique", () => {
    expect(
      getKeyCandidates(
        schema(["name", "order_id", "ID", "value", "value", "old"]),
        schema(["value", "id", "name", "order_id"]),
      ),
    ).toEqual([
      { name: "ID", isLikelyKey: true },
      { name: "order_id", isLikelyKey: true },
      { name: "name", isLikelyKey: false },
    ]);
  });
});
