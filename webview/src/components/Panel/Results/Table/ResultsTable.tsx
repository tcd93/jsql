import { Cell, Row } from "@tanstack/react-table";
import React, { useCallback, useEffect, useState } from "react";
import { TableComponents, TableVirtuoso } from "react-virtuoso";
import { useColumnAggregation } from "../../../../hooks/useColumnAggregation";
import { useResultColumns } from "../../../../hooks/useResultColumns";
import { useResultsTable } from "../../../../hooks/useResultsTable";
import { useTableBehavior } from "../../../../hooks/useTableBehavior";
import { useTabRows } from "../../../../hooks/useTabRows";
import { useComparisonResultStore } from "../../../../store/comparisonResultStore";
import { useFooterStore } from "../../../../store/footerStore";
import { ROW_NUMBER_COLUMN_ID } from "../../../../store/smartDrillStore";
import { useTabStore } from "../../../../store/tabStore";
import DataCell from "../Cell/DataCell";
import { RowNumberCell } from "../Cell/RowNumberCell";
import { ComparisonBar } from "../Comparison/ComparisonBar";
import { EmptyState } from "./EmptyState";
import { FooterRow } from "./FooterRow";
import { HeaderRow } from "./HeaderRow";
import styles from "./ResultsTable.module.css";
import { getTableLayout } from "./tableLayout";

interface ResultsTableProps {
  searchText: string;
  tabId: string;
  /** Called with the number of rows that match the search, out of how many */
  onSearched: (matches: { shown: number; total: number } | null) => void;
}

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
  const hasColumns = useTabStore(
    (state) => (state.getTab(tabId)?.schema.length ?? 0) > 0,
  );
  const comparison = useTabStore((state) =>
    state.comparison?.tabId === tabId ? state.comparison : null,
  );
  const comparisonResult = useComparisonResultStore((state) =>
    state.tabId === tabId ? state.result : null,
  );
  const differences =
    comparison?.view === "differences"
      ? comparisonResult?.differences
      : undefined;

  const rows = useTabRows(tabId);
  const { columns, columnPinning } = useResultColumns(
    tabId,
    rows,
    comparisonResult,
  );
  const table = useResultsTable(tabId, {
    rows,
    differences,
    columns,
    columnPinning,
    searchText,
  });
  const { columnOrder, grouping, expanded } = table.getState();
  const { style, pinnedCellCss } = getTableLayout(table, tabId);

  // Monitor column selections for aggregation metrics
  useColumnAggregation(tabId);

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
    (state) => state.showFooter && hasColumns,
  );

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
      columnPinning,
      grouping,
      expanded,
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
      {pinnedCellCss && <style>{pinnedCellCss}</style>}
      <div
        ref={setScrollContainerRef}
        className={`${styles.resultsTable}`}
        data-tab-id={tabId}
        style={style}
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
        <EmptyState
          tabId={tabId}
          searchText={searchText}
          rowCount={filteredRows.length}
          comparisonResult={differences ? comparisonResult : null}
        />
      </div>
    </>
  );
};

export default ResultsTable;
