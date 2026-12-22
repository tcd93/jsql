import { aggregationFns, AggregationFn, Row } from "@tanstack/react-table";

// Numbers that JavaScript can't hold exactly arrive as strings, which the built-in functions
// skip or compare as text.

const toNumber = (value: unknown): unknown => {
  const number =
    typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isNaN(number) ? value : number;
};

/** Compares by value, and by the remaining digits when both round to the same number. */
export const compareNumeric = (a: unknown, b: unknown): number => {
  const left = Number(a);
  const right = Number(b);
  if (left !== right) {
    return left < right ? -1 : 1;
  }
  return (
    String(a).localeCompare(String(b), "en", { numeric: true }) *
    (left < 0 ? -1 : 1)
  );
};

const withNumbers =
  (aggregate: AggregationFn<unknown[]>): AggregationFn<unknown[]> =>
  (columnId, leafRows, childRows) => {
    const convert = (rows: Row<unknown[]>[]): Row<unknown[]>[] =>
      rows.map(
        (row) =>
          ({
            getValue: (id: string) => toNumber(row.getValue(id)),
          }) as Row<unknown[]>,
      );
    return aggregate(columnId, convert(leafRows), convert(childRows));
  };

const extreme =
  (
    fallback: AggregationFn<unknown[]>,
    direction: 1 | -1,
  ): AggregationFn<unknown[]> =>
  (columnId, leafRows, childRows) => {
    const values = childRows
      .map((row) => row.getValue(columnId))
      .filter((value) => value !== null && value !== undefined);
    if (!values.every((value) => typeof toNumber(value) === "number")) {
      return fallback(columnId, leafRows, childRows);
    }
    return values.length === 0
      ? undefined
      : values.reduce((best, value) =>
          compareNumeric(value, best) * direction > 0 ? value : best,
        );
  };

/** Replaces the built-in functions of the same name. */
export const exactAggregationFns: Record<string, AggregationFn<unknown[]>> = {
  sum: withNumbers(aggregationFns.sum),
  median: withNumbers(aggregationFns.median),
  min: extreme(aggregationFns.min, -1),
  max: extreme(aggregationFns.max, 1),
};
