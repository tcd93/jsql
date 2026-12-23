import { Row, Table } from "@tanstack/react-table";
import React, { useEffect, useMemo } from "react";
import { FaChevronLeft, FaChevronRight, FaTimes } from "react-icons/fa";
import {
  ROW_NUMBER_COLUMN_ID,
  useSmartDrillStore,
} from "../../../../store/smartDrillStore";
import { Comparison, useTabStore } from "../../../../store/tabStore";
import {
  ComparisonResult,
  getKeyCandidates,
} from "../../../../utils/comparisonUtils";
import { formatTime } from "../../../../utils/formatUtils";
import buttonStyles from "../Toolbar/ToolbarButton.module.css";
import styles from "./Comparison.module.css";
import { KeyPicker } from "./KeyPicker";

interface ComparisonBarProps {
  comparison: Comparison;
  /** Null while there is no key */
  result: ComparisonResult | null;
  table: Table<unknown[]>;
  scrollToCell: (
    rowIndex: number,
    columnId?: string,
    align?: "center",
  ) => void;
}

const count = (value: number): string => value.toLocaleString("en-US");

export const ComparisonBar: React.FC<ComparisonBarProps> = ({
  comparison: { baseTabId, tabId, keyColumns, view },
  result,
  table,
  scrollToCell,
}) => {
  const base = useTabStore((state) => state.getTab(baseTabId));
  const tab = useTabStore((state) => state.getTab(tabId));
  const updateComparison = useTabStore((state) => state.updateComparison);
  const clearComparison = useTabStore((state) => state.clearComparison);
  const anchorRowId = useSmartDrillStore((state) => state.anchorCell?.row.id);

  const columns = useMemo(
    () =>
      getKeyCandidates(base?.schema ?? [], tab?.schema ?? []).map(
        ({ name }) => name,
      ),
    [base?.schema, tab?.schema],
  );

  // Displayed rows to step through; removed rows are only in the Differences view
  const { rows } = table.getRowModel();
  const steps = useMemo(
    () =>
      view === "all" && result
        ? rows.flatMap((row, index) => {
            const kind = !row.getIsGrouped() && result.diffs.get(row.original)?.kind;
            return kind === "changed" || kind === "added" ? { row, index } : [];
          })
        : [],
    [rows, result, view],
  );
  const step = steps.findIndex(({ row }) => row.id === anchorRowId);

  /** Selects the first value that differs, so that the arrow keys continue from there */
  const goTo = (target: { row: Row<unknown[]>; index: number }): void => {
    const oldValues = result?.diffs.get(target.row.original)?.oldValues;
    const cells = target.row
      .getVisibleCells()
      .filter(({ column }) => column.id !== ROW_NUMBER_COLUMN_ID);
    const cell =
      cells.find(({ column }) =>
        oldValues?.has(Number(column.columnDef.meta?.["dataIndex"])),
      ) ?? cells[0];
    const { clearSelection, selectCell } = useSmartDrillStore.getState();
    clearSelection();
    selectCell(cell);
    scrollToCell(target.index, cell.column.id, "center");
  };
  const move = (by: 1 | -1): void => {
    const next = step === -1 && by === -1 ? steps.length - 1 : step + by;
    goTo(steps[(next + steps.length) % steps.length]);
  };

  useEffect(() => {
    if (view !== "all" || steps.length === 0) {
      return;
    }
    // The list can only scroll to rows that it has already measured
    const frame = requestAnimationFrame(() => goTo(steps[0]));
    return (): void => cancelAnimationFrame(frame);
    // Only when the view is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  if (!base || !tab) {
    return null;
  }

  const shared = new Set(columns.map((name) => name.toLowerCase()));
  const onlyIn = (schema: { name: string }[]): string =>
    schema
      .map(({ name }) => name)
      .filter((name) => !shared.has(name.toLowerCase()))
      .join(", ");
  const onlyInBase = onlyIn(base.schema);
  const onlyInTab = onlyIn(tab.schema);

  return (
    <div className={styles.bar} role="region" aria-label="Comparison">
      <span
        className={styles.baseTitle}
        title={[
          base.query,
          `${columns.length} shared columns are compared`,
          onlyInTab && `Only in this result: ${onlyInTab}`,
          onlyInBase && `Only in the older result: ${onlyInBase}`,
        ]
          .filter(Boolean)
          .join("\n\n")}
      >
        vs <strong>{base.title}</strong> {formatTime(base.timestamp)}
        {(onlyInBase || onlyInTab) && " ⓘ"}
      </span>
      <KeyPicker keyColumns={keyColumns} columns={columns} />
      {result && (
        <>
          <span
            className={`${styles.count} ${styles.changed}`}
            title={`${count(result.changedCells)} changed values`}
          >
            ~ {count(result.counts.changed)} changed
          </span>
          <span className={`${styles.count} ${styles.added}`}>
            + {count(result.counts.added)} added
          </span>
          <span className={`${styles.count} ${styles.removed}`}>
            − {count(result.counts.removed)} removed
          </span>
          {result.counts.skipped > 0 && (
            <span
              className={`${styles.count} ${styles.skipped}`}
              title="Rows of both results whose key is NULL or not unique can't be matched. Try another key, or add a column to it."
            >
              ? {count(result.counts.skipped)} not compared
            </span>
          )}
        </>
      )}
      {(base.isLoading || tab.isLoading) && (
        <span className={styles.info}>updating…</span>
      )}

      <div className={styles.right}>
        {steps.length > 0 && (
          <>
            <button
              type="button"
              className={buttonStyles.button}
              onClick={() => move(-1)}
              aria-label="Previous difference"
              title="Previous difference"
            >
              <FaChevronLeft size={10} />
            </button>
            <span className={styles.position}>
              {step === -1 ? "–" : count(step + 1)} of {count(steps.length)}
            </span>
            <button
              type="button"
              className={buttonStyles.button}
              onClick={() => move(1)}
              aria-label="Next difference"
              title="Next difference"
            >
              <FaChevronRight size={10} />
            </button>
          </>
        )}
        <div className={styles.views}>
          {(["differences", "all"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={view === option}
              onClick={() => updateComparison({ view: option })}
            >
              {option === "all" ? "All rows" : "Differences"}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={buttonStyles.button}
          onClick={clearComparison}
          aria-label="Stop comparing"
          title="Stop comparing"
        >
          <FaTimes size={11} />
        </button>
      </div>
    </div>
  );
};
