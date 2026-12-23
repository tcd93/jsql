import { ColumnDef, ColumnPinningState } from "@tanstack/react-table";
import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { ROW_NUMBER_COLUMN_ID } from "../store/smartDrillStore";
import { useTabStore } from "../store/tabStore";
import { estimateColumnWidth } from "../utils/columnWidthUtils";
import { ComparisonResult } from "../utils/comparisonUtils";
import { formatCell, isNumericType } from "../utils/formatUtils";
import { compareNumeric } from "../utils/numericColumns";

// Number of leading rows sampled to estimate a column's natural content width.
const COLUMN_WIDTH_SAMPLE_SIZE = 50;

/** The columns of a result, as wide as their content, and which of them are pinned */
export const useResultColumns = (
  tabId: string,
  rows: unknown[][],
  comparisonResult: ComparisonResult | null,
): { columns: ColumnDef<unknown[]>[]; columnPinning: ColumnPinningState } => {
  const schema = useTabStore((state) => state.getTab(tabId)?.schema);
  const pinnedColumns = useTabStore(
    useShallow((state) => state.getTab(tabId)?.pinnedColumns),
  );

  const sampleRowCount = Math.min(rows.length, COLUMN_WIDTH_SAMPLE_SIZE);
  // The marks of a comparison need the space of two more digits
  const rowNumberDigits =
    String(rows.length).length + (comparisonResult ? 2 : 0);
  // Old values are shown next to the new ones, so estimate the width of both together
  const changedSamples = useMemo(() => {
    const samples = new Map<number, string[]>();
    comparisonResult?.differences
      .slice(0, COLUMN_WIDTH_SAMPLE_SIZE)
      .forEach((row) =>
        comparisonResult.diffs.get(row)?.oldValues?.forEach((old, index) => {
          const { type } = schema?.[index] ?? {};
          samples.set(index, [
            ...(samples.get(index) ?? []),
            `${formatCell(old, type) ?? "null"} → ${formatCell(row[index], type) ?? "null"}`,
          ]);
        }),
      );
    return samples;
  }, [comparisonResult, schema]);
  const changedColumns = [...changedSamples.keys()].sort().join();
  const columns = useMemo<ColumnDef<unknown[]>[]>(() => {
    if (!schema || schema.length === 0) {
      return [];
    }

    const rowNumberColumn: ColumnDef<unknown[]> = {
      id: ROW_NUMBER_COLUMN_ID,
      accessorFn: (_row: unknown[], index: number): number => index + 1,
      header: "#",
      enableSorting: false,
      enableGrouping: false,
      enableColumnFilter: false,
      enableGlobalFilter: false,
      enableResizing: false,
      // Fits the highest row number: about 8px per digit plus the padding
      size: Math.max(40, rowNumberDigits * 8 + 18),
    };

    const sampleRows = rows.slice(0, COLUMN_WIDTH_SAMPLE_SIZE);

    const dataColumns = schema.map((field, index): ColumnDef<unknown[]> => {
      // Ensure uniqueness
      const columnId = `${field.name}_${index}`;
      const sampleValues = sampleRows.map((row) => row[index]);

      return {
        id: columnId,
        accessorFn: (row: unknown[]): unknown => row[index],
        // "auto" judges by the first value, which may be a long number kept as a string
        aggregationFn:
          isNumericType(field.type) && (field.aggregationFn ?? "auto") === "auto"
            ? "sum"
            : (field.aggregationFn ?? "auto"),
        sortingFn: isNumericType(field.type)
          ? (a, b, id): number => compareNumeric(a.getValue(id), b.getValue(id))
          : "auto",
        header: field.name,
        meta: { type: field.type, dataIndex: index },
        size: Math.max(
          estimateColumnWidth(field.name, sampleValues, field.type),
          estimateColumnWidth(field.name, changedSamples.get(index) ?? []),
        ),
        minSize: 60,
        maxSize: 800,
      };
    });

    return [rowNumberColumn, ...dataColumns];
    // Recompute the content-based width estimate as rows stream in, but only
    // until we've gathered enough of a sample (further rows shouldn't reshuffle
    // widths once a user may already be resizing columns).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema, sampleRowCount, rowNumberDigits, changedColumns]);

  const pinnedColumnIds = useMemo(
    () =>
      (pinnedColumns ?? []).flatMap((columnName) => {
        const column = columns.find(
          (candidate) => candidate.header === columnName,
        );
        return column?.id ? [column.id] : [];
      }),
    [columns, pinnedColumns],
  );
  const columnPinning = useMemo(
    () => ({ left: pinnedColumnIds, right: [] }),
    [pinnedColumnIds],
  );

  return { columns, columnPinning };
};
