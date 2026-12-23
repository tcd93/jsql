import {
  ColumnDef,
  ColumnPinningState,
  functionalUpdate,
  getExpandedRowModel,
  getFilteredRowModel,
  getGroupedRowModel,
  getSortedRowModel,
  Table,
  useReactTable,
} from "@tanstack/react-table";
import { useEffect, useMemo, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { setDisplayedRowsSource } from "../store/tabResultDataStore";
import { useTabStore } from "../store/tabStore";
import { getReusingCoreRowModel } from "../utils/coreRowModel";
import { exactAggregationFns } from "../utils/numericColumns";

interface UseResultsTableOptions {
  rows: unknown[][];
  /** Shown instead of all rows, when set */
  differences: unknown[][] | undefined;
  columns: ColumnDef<unknown[]>[];
  columnPinning: ColumnPinningState;
  searchText: string;
}

/** Sorts, groups and searches the rows, and keeps the grid settings in the store of its tab */
export const useResultsTable = (
  tabId: string,
  { rows, differences, columns, columnPinning, searchText }: UseResultsTableOptions,
): Table<unknown[]> => {
  const schema = useTabStore((state) => state.getTab(tabId)?.schema);
  const groupedColumns =
    useTabStore(
      useShallow((state) =>
        state.getTab(tabId)?.groupedColumns.map((col) => col.id),
      ),
    ) ?? [];
  const expandedState = useTabStore(
    useShallow((state) => state.getTab(tabId)?.expandedState),
  );
  const columnOrder = useTabStore((state) => state.getTab(tabId)?.columnOrder);
  const sorting = useTabStore((state) => state.getTab(tabId)?.sorting);
  const columnSizing = useTabStore(
    (state) => state.getTab(tabId)?.columnSizing,
  );
  const prevSchemaRef = useRef(schema);

  // Tanstack Table v8 doesn't automatically invalidate aggregation cache when column definitions change
  // (specifically aggregationFn). We force a data refresh to trigger recalculation when schema changes.
  // We use a ref to only clone data when schema changes, avoiding O(N) copy on every data update.
  const tableData = useMemo(() => {
    if (prevSchemaRef.current !== schema) {
      prevSchemaRef.current = schema;
      return [...rows];
    }
    return rows;
  }, [rows, schema]);

  // TanStack Table uses interior mutability; React Compiler marks this API as incompatible.
  // Keep the warning scoped to this call so other react-hooks checks still run.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: differences ?? tableData,
    columns,
    state: {
      globalFilter: searchText,
      columnOrder: columnOrder ?? [],
      columnPinning,
      expanded: expandedState ?? {},
      grouping: groupedColumns,
      sorting: sorting ?? [],
      columnSizing: columnSizing ?? {},
    },
    onSortingChange: (updaterOrValue) => {
      useTabStore.getState().updateTab(tabId, {
        sorting: functionalUpdate(updaterOrValue, table.getState().sorting),
      });
    },
    onColumnSizingChange: (updaterOrValue) => {
      useTabStore.getState().updateTab(tabId, {
        columnSizing: functionalUpdate(
          updaterOrValue,
          table.getState().columnSizing,
        ),
      });
    },
    onColumnOrderChange: (updaterOrValue) => {
      const newOrder =
        typeof updaterOrValue === "function"
          ? updaterOrValue(columnOrder ?? [])
          : updaterOrValue;
      useTabStore.getState().updateTab(tabId, { columnOrder: newOrder });
    },
    onExpandedChange: (updaterOrValue) => {
      const expandedState =
        typeof updaterOrValue === "function"
          ? updaterOrValue(table.getState().expanded)
          : updaterOrValue;
      useTabStore.getState().updateTab(tabId, {
        expandedState,
      });
    },
    aggregationFns: exactAggregationFns,
    enableColumnResizing: true,
    enableColumnPinning: true,
    getCoreRowModel: getReusingCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    columnResizeMode: "onChange",
    getGroupedRowModel: getGroupedRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    autoResetExpanded: false,
    // By default, only columns with text or a number in the first row are searched
    getColumnCanGlobalFilter: () => true,
  });

  useEffect(() => {
    setDisplayedRowsSource(tabId, () =>
      table
        .getSortedRowModel()
        .rows.flatMap((row) =>
          row.getIsGrouped()
            ? row.getLeafRows().filter((leaf) => !leaf.getIsGrouped())
            : row,
        )
        .map((row) => row.original),
    );
  }, [table, tabId]);

  return table;
};
