import { Table } from "@tanstack/react-table";
import React from "react";
import styles from "./ResultsTable.module.css";

/** Column widths and pinned columns as CSS, so that resizing doesn't redraw the cells */
export const getTableLayout = (
  table: Table<unknown[]>,
  tabId: string,
): { style: React.CSSProperties; pinnedCellCss: string } => {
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

  return {
    style: { ...columnSizeVars, ...pinnedColumnOffsets, ...tableWidthStyle },
    pinnedCellCss: pinnedCellRules.join("\n"),
  };
};
