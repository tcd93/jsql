import { Cell } from "@tanstack/react-table";
import React from "react";
import { RowDiff } from "../../../../utils/comparisonUtils";
import styles from "./RowNumberCell.module.css";

const MARKS = { changed: "~", added: "+", removed: "−", skipped: "?" };

const RowNumberCellFunc = ({
  cell,
  rowNumber,
  kind,
}: {
  cell: Cell<unknown[], unknown>;
  rowNumber: number;
  kind?: RowDiff["kind"];
}): React.JSX.Element => (
  <td
    className={`${styles.virtualCell} ${styles.rowNumber}`}
    style={{ width: `calc(var(--col-${cell.column.id}-size) * 1px)` }}
    title={kind}
  >
    {kind && MARKS[kind]} {kind !== "removed" && rowNumber}
  </td>
);

export const RowNumberCell = React.memo(
  RowNumberCellFunc,
  (prevProps, nextProps) =>
    prevProps.rowNumber === nextProps.rowNumber &&
    prevProps.kind === nextProps.kind,
);
