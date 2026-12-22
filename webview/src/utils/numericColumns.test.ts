import { Row } from "@tanstack/react-table";
import { describe, expect, it } from "vitest";
import { compareNumeric, exactAggregationFns } from "./numericColumns";

const aggregate = (name: string, values: unknown[]): unknown => {
  const rows = values.map(
    (value) => ({ getValue: () => value }) as unknown as Row<unknown[]>,
  );
  return exactAggregationFns[name]("column", rows, rows);
};

describe("numeric columns with long numbers kept as strings", () => {
  it("sorts by value", () => {
    const values = [
      "9007199254740995",
      10,
      "-9007199254740995",
      "9007199254740993",
      9,
      "-9007199254740993",
      "123456789012345678901",
    ];
    expect([...values].sort(compareNumeric)).toEqual([
      "-9007199254740995",
      "-9007199254740993",
      9,
      10,
      "9007199254740993",
      "9007199254740995",
      "123456789012345678901",
    ]);
  });

  it("includes them in totals", () => {
    expect(aggregate("sum", [1, "2.5", null])).toBe(3.5);
    expect(aggregate("median", ["3", 1, 2])).toBe(2);
  });

  it("keeps every digit of the extremes", () => {
    const values = [5, null, "9007199254740993", "9007199254740995"];
    expect(aggregate("max", values)).toBe("9007199254740995");
    expect(aggregate("min", values)).toBe(5);
  });

  it("still compares text as text", () => {
    expect(aggregate("max", ["apple", "pear", "10"])).toBe("pear");
  });
});
