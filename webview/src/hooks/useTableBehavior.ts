import { Table } from "@tanstack/react-table";
import { useCallback, useEffect, useRef } from "react";
import { TableVirtuosoHandle } from "react-virtuoso";
import { copySelectedCells } from "../services/ClipboardService";
import { useSmartDrillStore } from "../store/smartDrillStore";

interface UseTableBehaviorReturn {
  // Scroll-related
  scrollParentRef: React.RefObject<HTMLDivElement | null>;
  virtuosoRef: React.RefObject<TableVirtuosoHandle | null>;
  scrollToCell: (
    rowIndex: number,
    columnId?: string,
    align?: "center"
  ) => void;
}

export const useTableBehavior = (
  table: Table<unknown[]>
): UseTableBehaviorReturn => {
  // Scroll-related state
  const scrollParentRef = useRef<HTMLDivElement>(null);
  const virtuosoRef = useRef<TableVirtuosoHandle>(null);

  /**
   * Returns the currently active cell for scrolling purposes.
   * If multiple cells are selected, it returns the lower-right corner cell.
   * If no cells are selected, it returns the anchor cell if available.
   */
  const getActiveCell = useCallback((): {
    rowIndex: number;
    columnId: string;
  } | null => {
    const { selectedCells, anchorCell } = useSmartDrillStore.getState();
    const cells =
      selectedCells.size > 0
        ? Array.from(selectedCells.values())
        : anchorCell
          ? [anchorCell]
          : [];
    if (cells.length === 0) {
      return null;
    }

    // Row ids are positions in the unsorted data, so look up where the rows are displayed
    const rowIds = new Set(cells.map((cell) => cell.row.id));
    const rowIndex = table
      .getRowModel()
      .rows.findLastIndex((row) => rowIds.has(row.id));

    const columnOrder = table.getLeafHeaders().map((header) => header.id);
    const columnIds = new Set(cells.map((cell) => cell.column.id));
    const columnId = columnOrder.findLast((id) => columnIds.has(id));

    return rowIndex === -1 || !columnId ? null : { rowIndex, columnId };
  }, [table]);

  // Function to scroll the focused cell into view
  const scrollToCell = useCallback(
    (rowIndex: number, columnId?: string, align?: "center") => {
      // Handle vertical scrolling
      if (virtuosoRef.current) {
        virtuosoRef.current.scrollIntoView({
          index: rowIndex,
          align,
        });
      }

      // Handle horizontal scrolling
      const scrollElement = scrollParentRef.current;
      const column = columnId ? table.getColumn(columnId) : undefined;
      if (column && scrollElement) {
        const currentScrollLeft = scrollElement.scrollLeft;
        const viewportRight = currentScrollLeft + scrollElement.clientWidth;
        const columnLeft = column.getStart();
        const columnRight = columnLeft + column.getSize();

        let newScrollLeft = currentScrollLeft;
        if (columnLeft < currentScrollLeft) {
          newScrollLeft = columnLeft;
        } else if (columnRight > viewportRight) {
          newScrollLeft = columnRight - scrollElement.clientWidth;
        }

        if (newScrollLeft !== currentScrollLeft) {
          scrollElement.scrollTo({
            left: Math.max(0, newScrollLeft),
            behavior: "auto",
          });
        }
      }
    },
    [scrollParentRef, table]
  );

  // Keyboard navigation handling
  // Get navigation functionality from the store
  const navigateCell = useSmartDrillStore((state) => state.navigateCell);
  const selectRectangleWithDirection = useSmartDrillStore(
    (state) => state.selectRectangleWithDirection
  );

  // Handle keyboard shortcuts and navigation
  const handleKeyDown = useCallback(
    async (event: KeyboardEvent): Promise<void> => {
      if (event.key === "Escape") {
        const scrollElement = scrollParentRef.current;
        if (scrollElement && scrollElement === document.activeElement) {
          scrollElement.blur();
        }
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key === "c") {
        // Only intercept Ctrl+C if there are selected cells in smart drill store
        // Otherwise, allow default browser copy behavior (for footer cells, text selection, etc.)
        const selectedCells = useSmartDrillStore.getState().selectedCells;
        if (selectedCells.size > 0) {
          event.preventDefault();
          // needs `stopPropagation` here, maybe ctrl+c is handled differently in vscode
          event.stopPropagation();
          await copySelectedCells();
          return;
        }
        // If no selected cells, allow default copy behavior to work
        return;
      }

      // Handle arrow key navigation
      if (
        ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)
      ) {
        if (
          event.target instanceof Element &&
          event.target.closest(
            "button, [role='button'], input, select, textarea, [contenteditable='true']"
          )
        ) {
          return;
        }

        event.preventDefault();

        let direction: "up" | "down" | "left" | "right";
        switch (event.key) {
          case "ArrowUp":
            direction = "up";
            break;
          case "ArrowDown":
            direction = "down";
            break;
          case "ArrowLeft":
            direction = "left";
            break;
          case "ArrowRight":
            direction = "right";
            break;
          default:
            return;
        }

        // If shift is held, select rectangle, otherwise navigate normally
        if (event.shiftKey) {
          selectRectangleWithDirection(direction, table);
        } else {
          navigateCell(direction, table);
        }
        const activeCell = getActiveCell();
        if (activeCell) {
          scrollToCell(activeCell.rowIndex, activeCell.columnId);
        }
      }
    },
    [
      getActiveCell,
      navigateCell,
      scrollToCell,
      selectRectangleWithDirection,
      table,
    ]
  );

  useEffect(() => {
    const ref = scrollParentRef.current;
    if (ref) {
      ref.addEventListener("keydown", handleKeyDown);
    }

    return (): void => {
      if (ref) {
        ref.removeEventListener("keydown", handleKeyDown);
      }
    };
  }, [handleKeyDown]);

  return {
    // Scroll-related
    scrollParentRef,
    virtuosoRef,
    scrollToCell,
  };
};
