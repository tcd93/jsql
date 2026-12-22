import { Cell } from "@tanstack/react-table";
import React from "react";
import styles from "./RowNumberCell.module.css";

const RowNumberCellFunc = ({
  cell,
  rowIndex,
}: {
  cell: Cell<unknown[], unknown>;
  rowIndex: number;
}): React.JSX.Element => (
  <td
    className={`${styles.virtualCell} ${styles.rowNumber}`}
    style={{ width: `calc(var(--col-${cell.column.id}-size) * 1px)` }}
  >
    {rowIndex + 1}
  </td>
);

export const RowNumberCell = React.memo(
  RowNumberCellFunc,
  (prevProps, nextProps) => {
    // Only re-render if the row index has changed
    return prevProps.rowIndex === nextProps.rowIndex;
  },
);
