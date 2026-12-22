import { Table } from "@tanstack/react-table";
import React, { useCallback } from "react";
import {
  ROW_NUMBER_COLUMN_ID,
  useSmartDrillStore,
} from "../../../../store/smartDrillStore";
import { formatNumber, isNumericType } from "../../../../utils/formatUtils";
import styles from "./FooterRow.module.css";

interface FooterRowProps {
  table: Table<unknown[]>;
}

export const FooterRow: React.FC<FooterRowProps> = ({ table }) => {
  const clearSelection = useSmartDrillStore((state) => state.clearSelection);

  const handleFooterCellClick = useCallback(() => {
    clearSelection();
  }, [clearSelection]);

  const headers = table.getFlatHeaders();

  const values = headers.map((header) => {
    const aggregationFn =
      header.column.id === ROW_NUMBER_COLUMN_ID
        ? undefined
        : header.column.getAggregationFn();
    if (aggregationFn) {
      return aggregationFn(
        header.column.id,
        header.getContext().table.getRowModel().flatRows,
        header.getContext().table.getRowModel().rows
      );
    }
    return "";
  });

  return (
    <tr className={styles.footerRow}>
      {headers.map((header, index) => {
        const value = values[index];
        const columnType = header.column.columnDef.meta?.["type"];
        const displayValue =
          typeof value === "number" && columnType
            ? formatNumber(value, columnType)
            : value === ""
            ? ""
            : String(value);

        return (
          <td
            key={header.id}
            className={`${styles.footerCell} ${
              isNumericType(columnType) ? styles.numeric : ""
            }`}
            style={{
              width: `calc(var(--col-${header.id}-size) * 1px)`,
            }}
            title={displayValue}
            onClick={handleFooterCellClick}
          >
            {displayValue}
          </td>
        );
      })}
    </tr>
  );
};
