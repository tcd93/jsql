import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  ColumnDef,
  functionalUpdate,
  getGroupedRowModel,
  getExpandedRowModel,
  Row,
  Cell,
} from "@tanstack/react-table";
import React, {
  useMemo,
  useRef,
  useCallback,
  useEffect,
  useState,
} from "react";
import { TableComponents, TableVirtuoso } from "react-virtuoso";
import { useShallow } from "zustand/react/shallow";
import { useBatchedData } from "../../../../hooks/useBatchedData";
import { useColumnAggregation } from "../../../../hooks/useColumnAggregation";
import { useTableBehavior } from "../../../../hooks/useTableBehavior";
import { useComparisonResultStore } from "../../../../store/comparisonResultStore";
import { useFooterStore } from "../../../../store/footerStore";
import { ROW_NUMBER_COLUMN_ID } from "../../../../store/smartDrillStore";
import { setDisplayedRowsSource } from "../../../../store/tabResultDataStore";
import { useTabStore } from "../../../../store/tabStore";
import { estimateColumnWidth } from "../../../../utils/columnWidthUtils";
import { formatCell, isNumericType } from "../../../../utils/formatUtils";
import {
  compareNumeric,
  exactAggregationFns,
} from "../../../../utils/numericColumns";
import DataCell from "../Cell/DataCell";
import { RowNumberCell } from "../Cell/RowNumberCell";
import { ComparisonBar } from "../Comparison/ComparisonBar";
import { FooterRow } from "./FooterRow";
import { HeaderRow } from "./HeaderRow";
import styles from "./ResultsTable.module.css";

interface ResultsTableProps {
  searchText: string;
  tabId: string;
  /** Called with the number of rows that match the search, out of how many */
  onSearched: (matches: { shown: number; total: number } | null) => void;
}

// Number of leading rows sampled to estimate a column's natural content width.
const COLUMN_WIDTH_SAMPLE_SIZE = 50;

const TableRowFunc = (
  props: {
    item: Row<unknown[]>;
  } & React.HTMLAttributes<HTMLTableRowElement>,
): React.JSX.Element => {
  const isGrouped = props.item.getIsGrouped();
  return <tr {...props} className={isGrouped ? styles.groupedRow : ""} />;
};

const MemoizedTableRow = React.memo(TableRowFunc, (prevProps, nextProps) => {
  return (
    prevProps.item.original === nextProps.item.original &&
    prevProps.item.getIsGrouped() === nextProps.item.getIsGrouped() &&
    prevProps.item.getIsExpanded() === nextProps.item.getIsExpanded() &&
    prevProps.item.getIsSelected() === nextProps.item.getIsSelected() &&
    prevProps.children === nextProps.children
  );
});

// Keep Virtuoso's component types stable so streamed updates don't remount rows.
const virtuosoComponents: TableComponents<Row<unknown[]>, unknown[]> = {
  TableRow: MemoizedTableRow,
};

const ResultsTable: React.FC<ResultsTableProps> = ({
  searchText,
  tabId,
  onSearched,
}) => {
  const schema = useTabStore((state) => state.getTab(tabId)?.schema);
  const stats = useTabStore((state) => state.getTab(tabId)?.streamStats);
  const comparison = useTabStore((state) =>
    state.comparison?.tabId === tabId ? state.comparison : null,
  );
  const groupedColumns =
    useTabStore(
      useShallow((state) =>
        state.getTab(tabId)?.groupedColumns.map((col) => col.id),
      ),
    ) ?? [];
  const pinnedColumns = useTabStore(
    useShallow((state) => state.getTab(tabId)?.pinnedColumns),
  );
  const expandedState = useTabStore(
    useShallow((state) => state.getTab(tabId)?.expandedState),
  );
  const columnOrder = useTabStore((state) => state.getTab(tabId)?.columnOrder);
  const sorting = useTabStore((state) => state.getTab(tabId)?.sorting);
  const columnSizing = useTabStore(
    (state) => state.getTab(tabId)?.columnSizing,
  );
  const comparisonResult = useComparisonResultStore((state) =>
    state.tabId === tabId ? state.result : null,
  );
  const differences =
    comparison?.view === "differences"
      ? comparisonResult?.differences
      : undefined;

  const validAffectedRows = useMemo(() => {
    return stats?.affectedRows?.filter((row) => row > 0) ?? [];
  }, [stats?.affectedRows]);

  const batchData = useBatchedData(tabId);

  // Monitor column selections for aggregation metrics
  useColumnAggregation(tabId);

  const sampleRowCount = Math.min(batchData.length, COLUMN_WIDTH_SAMPLE_SIZE);
  // The marks of a comparison need the space of two more digits
  const rowNumberDigits =
    String(batchData.length).length + (comparisonResult ? 2 : 0);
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

    const sampleRows = batchData.slice(0, COLUMN_WIDTH_SAMPLE_SIZE);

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

  const prevSchemaRef = useRef(schema);

  // Tanstack Table v8 doesn't automatically invalidate aggregation cache when column definitions change
  // (specifically aggregationFn). We force a data refresh to trigger recalculation when schema changes.
  // We use a ref to only clone data when schema changes, avoiding O(N) copy on every data update.
  const tableData = useMemo(() => {
    if (prevSchemaRef.current !== schema) {
      prevSchemaRef.current = schema;
      return [...batchData];
    }
    return batchData;
  }, [batchData, schema]);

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
    getCoreRowModel: getCoreRowModel(),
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

  // Get table behavior (scrolling) from custom hook
  const { scrollParentRef, virtuosoRef, scrollToCell } = useTableBehavior(table);
  const [customScrollParent, setCustomScrollParent] =
    useState<HTMLDivElement | null>(null);

  const setScrollContainerRef = useCallback(
    (node: HTMLDivElement | null) => {
      scrollParentRef.current = node;
      setCustomScrollParent(node);
    },
    [scrollParentRef],
  );

  const filteredRows = table.getRowModel().rows;
  const total = table.getCoreRowModel().rows.length;
  const shown = table.getFilteredRowModel().rows.length;
  const isSearching = searchText !== "";
  useEffect(() => {
    onSearched(isSearching ? { shown, total } : null);
  }, [onSearched, isSearching, shown, total]);
  const showFooter = useFooterStore(
    (state) => state.showFooter && schema && schema.length > 0,
  );

  const columnSizeVars = table.getFlatHeaders().reduce(
    (colSizes, header) => {
      colSizes[`--header-${header.id}-size`] = header.getSize();
      colSizes[`--col-${header.column.id}-size`] = header.column.getSize();
      return colSizes;
    },
    {} as Record<string, number | string>,
  );
  const pinnedColumnOffsets: Record<string, string> = {};
  const pinnedCellRules: string[] = [];
  let pinnedColumnOffset = 0;
  for (const column of table.getLeftVisibleLeafColumns()) {
    const dataIndex = column.columnDef.meta?.["dataIndex"];
    if (typeof dataIndex === "number") {
      const offsetVariable = `--pinned-column-offset-${dataIndex}`;
      pinnedColumnOffsets[offsetVariable] = `${pinnedColumnOffset}px`;
      pinnedCellRules.push(
        `.${styles.resultsTable}[data-tab-id="${tabId}"] td[data-column-index="${dataIndex}"] { --pin-position: sticky; --pin-left: var(${offsetVariable}); --pin-z-index: 1; --pin-background: var(--vscode-editorWidget-background, var(--vscode-editor-background)); --pin-shadow: 4px 0 8px rgba(0, 0, 0, 0.3); }`,
      );
    }
    pinnedColumnOffset += column.getSize();
  }

  // Let the table size itself to its columns' natural width instead of always
  // stretching to fill the container (see ResultsTable.module.css)
  const tableWidthStyle: React.CSSProperties & {
    "--table-total-size"?: string;
  } =
    table.getFlatHeaders().length > 0
      ? { "--table-total-size": `${table.getTotalSize()}px` }
      : {};

  const fixedHeaderContent = (): React.JSX.Element => (
    <HeaderRow table={table} />
  );

  const fixedFooterContent = (): React.JSX.Element | null =>
    showFooter ? <FooterRow table={table} /> : null;

  const itemContent = useCallback(
    (rowIndex: number, row: Row<unknown[]>) => {
      const diff = row.getIsGrouped()
        ? undefined
        : comparisonResult?.diffs.get(row.original);
      return (
        <>
          {row.getVisibleCells().map((cell: Cell<unknown[], unknown>) => {
            /**Don't map DataCell for row number column */
            if (cell.column.id === ROW_NUMBER_COLUMN_ID) {
              return (
                <RowNumberCell
                  key={cell.id}
                  cell={cell}
                  rowNumber={(differences && diff?.rowNumber) ?? rowIndex + 1}
                  kind={diff?.kind}
                />
              );
            }
            return (
              <DataCell
                key={cell.id}
                cell={cell}
                diff={diff}
              />
            );
          })}
        </>
      );
    },
    // Invalidate Virtuoso's cached cell content when table configuration changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      comparisonResult,
      differences,
      columns,
      columnOrder,
      pinnedColumnIds,
      groupedColumns,
      expandedState,
    ],
  );

  return (
    <>
      {comparison && (
        <ComparisonBar
          comparison={comparison}
          result={comparisonResult}
          table={table}
          scrollToCell={scrollToCell}
        />
      )}
      {pinnedCellRules.length > 0 && (
        <style>{pinnedCellRules.join("\n")}</style>
      )}
      <div
        ref={setScrollContainerRef}
        className={`${styles.resultsTable}`}
        data-tab-id={tabId}
        style={{
          ...columnSizeVars,
          ...pinnedColumnOffsets,
          ...tableWidthStyle,
        }}
        tabIndex={0}
        role="grid"
        aria-label="Data table with copyable cells"
      >
        {customScrollParent && (
          <>
            <TableVirtuoso
              ref={virtuosoRef}
              data={filteredRows}
              overscan={300}
              components={virtuosoComponents}
              fixedHeaderContent={fixedHeaderContent}
              fixedFooterContent={fixedFooterContent}
              customScrollParent={customScrollParent}
              itemContent={itemContent}
            />
          </>
        )}
        {schema &&
          schema.length > 0 &&
          stats?.complete &&
          searchText.trim() &&
          filteredRows.length === 0 && (
            <div className={styles.emptyState}>No rows match your search.</div>
          )}
        {differences?.length === 0 && !isSearching && (
          <div className={styles.emptyState}>
            {comparisonResult?.counts.skipped
              ? "No differences in the rows that could be matched."
              : "Both results are the same."}
          </div>
        )}
        {(!schema || schema.length === 0) && stats?.complete && (
          <div className={styles.emptyState}>
            <p>
              Query completed with {stats.rows} rows ({stats.batches} batch
              {stats.batches !== 1 ? "es" : ""})
            </p>
            {validAffectedRows.length > 0 && (
              <p>Affected {validAffectedRows.join(", ")} rows</p>
            )}
          </div>
        )}
        {(!schema || schema.length === 0) && !stats?.complete && (
          <div className={styles.emptyState}>No data to display</div>
        )}
      </div>
    </>
  );
};

export default ResultsTable;
