import { Cell, flexRender } from "@tanstack/react-table";
import React, { JSX, useCallback, useMemo } from "react";
import { useGlobalContextMenuStore } from "../../../../store/globalContextMenuStore";
import { useSmartDrillStore } from "../../../../store/smartDrillStore";
import { useTabStore } from "../../../../store/tabStore";
import { RowDiff } from "../../../../utils/comparisonUtils";
import { formatCell, isNumericType } from "../../../../utils/formatUtils";
import { CellContextMenu } from "./CellContextMenu";
import styles from "./DataCell.module.css";

const DataCellFunc = ({
  cell,
  diff,
}: {
  cell: Cell<unknown[], unknown>;
  diff?: RowDiff;
}): JSX.Element => {
  const { column } = cell;
  const { table } = cell.getContext();
  const isExpanded = useTabStore((state) => {
    const activeTabId = state.activeTabId;
    const expandedState = activeTabId
      ? state.getTab(activeTabId)?.expandedState
      : undefined;
    return (
      expandedState === true ||
      (typeof expandedState === "object" &&
        expandedState[cell.row.id] === true)
    );
  });

  const setContextMenu = useGlobalContextMenuStore(
    (state) => state.setContextMenu,
  );
  const isCellContextMenuOpen = useGlobalContextMenuStore((state) =>
    state.isCellContextMenuOpen(cell.id, table),
  );

  // Only subscribe to whether this specific cell is selected/anchor
  const cellRowId = cell.row.id;
  const cellColumnId = column.id;

  const isSelected = useSmartDrillStore((state) =>
    state.selectedCells.has(cell.id),
  );

  const isAnchor = useSmartDrillStore(
    (state) =>
      state.anchorCell?.row.id === cellRowId &&
      state.anchorCell.column.id === cellColumnId,
  );

  const selectCell = useSmartDrillStore((state) => state.selectCell);
  const toggleCellSelection = useSmartDrillStore(
    (state) => state.toggleCellSelection,
  );
  const selectRectangle = useSmartDrillStore((state) => state.selectRectangle);

  const dataColumnIndex = cell.column.columnDef.meta?.["dataIndex"];
  const isChanged =
    typeof dataColumnIndex === "number" &&
    diff?.oldValues?.has(dataColumnIndex) === true;
  const oldValue = isChanged ? diff.oldValues?.get(dataColumnIndex) : undefined;

  const handleCellPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (
        event.button !== 0 ||
        (event.target instanceof Element && event.target.closest("button"))
      ) {
        return;
      }

      const anchorCell = useSmartDrillStore.getState().anchorCell;
      if (event.shiftKey && anchorCell) {
        selectRectangle(anchorCell, cell);
      } else if (event.ctrlKey || event.metaKey) {
        toggleCellSelection(cell);
      } else {
        selectCell(cell);
      }
    },
    [selectRectangle, cell, toggleCellSelection, selectCell],
  );

  const handleContextMenu = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      // event.stopPropagation();

      // Check selection status lazily when actually needed
      const currentState = useSmartDrillStore.getState();
      const isCellSelected = currentState.selectedCells.has(cell.id);

      // If this cell is not selected, select it first
      if (!isCellSelected) {
        selectCell(cell);
      }

      setContextMenu({
        type: "cell",
        x: event.clientX,
        y: event.clientY,
        cellId: cell.id,
        table,
      });
    },
    [selectCell, cell, setContextMenu, table],
  );

  const isGrouped = cell.getIsGrouped();
  const isColumnGrouped = column.getIsGrouped();
  const isRowGrouped = cell.row.getIsGrouped();
  const isPlaceholder = cell.getIsPlaceholder();
  const row = cell.row;

  const type = cell.column.columnDef.meta?.["type"];
  const value = cell.getValue();
  const formattedValue = useMemo(() => formatCell(value, type), [value, type]);

  const renderContent = (): React.ReactNode => {
    if (isPlaceholder || (isColumnGrouped && !isGrouped)) {
      return null;
    }
    if (isRowGrouped) {
      return flexRender(
        cell.column.columnDef.aggregatedCell,
        cell.getContext(),
      );
    }
    if (value === undefined && diff?.kind === "removed") {
      // The older result doesn't have this column
      return null;
    }
    const content = formattedValue ?? (
      <span className={styles.nullValue}>null</span>
    );
    return isChanged ? (
      <>
        <s className={styles.oldValue}>{formatCell(oldValue, type) ?? "null"}</s>
        {" → "}
        {content}
      </>
    ) : (
      content
    );
  };

  return (
    <>
      <td
        className={`${styles.virtualCell} ${
          isSelected ? styles.selectedCell : ""
        } ${isAnchor ? styles.anchorCell : ""} ${
          isChanged ? styles.changedCell : ""
        } ${
          diff && diff.kind !== "changed" ? styles[`${diff.kind}Cell`] : ""
        } ${styles.pinned} ${isGrouped ? styles.groupedCell : ""} ${
          isNumericType(type) ? styles.numeric : ""
        }`}
        data-column-index={
          typeof dataColumnIndex === "number" ? dataColumnIndex : undefined
        }
        title={
          diff?.kind === "skipped"
            ? "Not compared: the key of this row is NULL or not unique"
            : `${isChanged ? `Was: ${oldValue ?? "NULL"}\nNow: ` : ""}${value ?? (isChanged ? "NULL" : "")}`
        }
        style={{
          width: `calc(var(--col-${column.id}-size) * 1px)`,
        }}
        onPointerDown={handleCellPointerDown}
        onContextMenu={handleContextMenu}
      >
        {isGrouped ? (
          <div className={styles.groupContainer}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                row.toggleExpanded();
              }}
              className={styles.expandButton}
            >
              {isExpanded ? "▼" : "▶"}
            </button>
            {renderContent()}
            <span className={styles.groupCount}>({row.subRows.length})</span>
          </div>
        ) : (
          renderContent()
        )}
      </td>
      {isCellContextMenuOpen && (
        <CellContextMenu
          x={useGlobalContextMenuStore.getState().contextMenu?.x ?? 0}
          y={useGlobalContextMenuStore.getState().contextMenu?.y ?? 0}
        />
      )}
    </>
  );
};

const DataCell = React.memo(DataCellFunc, (prevProps, nextProps) => {
  return (
    prevProps.cell.id === nextProps.cell.id &&
    prevProps.cell.getValue() === nextProps.cell.getValue() &&
    prevProps.cell.row.original === nextProps.cell.row.original &&
    prevProps.diff === nextProps.diff
  );
});

export default DataCell;
