import { Cell } from "@tanstack/react-table";
import { useSmartDrillStore } from "../store/smartDrillStore";

const toText = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value);

/** Quoted the way Excel does, if the value would otherwise break the grid */
const toGridText = (value: unknown): string => {
  const text = toText(value);
  return /^"|[\t\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** Tab-separated rows in the displayed order, with blanks where nothing is selected */
const toGrid = (cells: Cell<unknown[], unknown>[]): string => {
  const table = cells[0].getContext().table;
  const selected = new Map<string, Map<string, unknown>>();
  const columnIds = new Set<string>();
  for (const cell of cells) {
    const values = selected.get(cell.row.id) ?? new Map<string, unknown>();
    selected.set(cell.row.id, values.set(cell.column.id, cell.getValue()));
    columnIds.add(cell.column.id);
  }
  const columns = table
    .getLeafHeaders()
    .map((header) => header.column.id)
    .filter((id) => columnIds.has(id));

  return table
    .getRowModel()
    .rows.flatMap((row) => selected.get(row.id) ?? [])
    .map((values) => columns.map((id) => toGridText(values.get(id))).join("\t"))
    .join("\n");
};

/** IN ('a', 'b') with each value once; NULL never matches in an IN list, so it is left out */
const toInList = (cells: Cell<unknown[], unknown>[]): string => {
  const values = cells
    .map((cell) => cell.getValue())
    .filter((value) => value !== null && value !== undefined)
    .map(String);
  const literals = [...new Set(values)].map(
    (value) =>
      // SQL Server replaces characters like "Đ" by "?" without the N
      `${/[^\s -~]/.test(value) ? "N" : ""}'${value.replaceAll("'", "''")}'`,
  );
  return `IN (${literals.join(", ")})`;
};

export const copySelectedCells = async (
  format: "grid" | "in-list" = "grid",
): Promise<void> => {
  const cells = Array.from(
    useSmartDrillStore.getState().selectedCells.values(),
  );
  if (cells.length === 0) {
    console.warn("No cells selected to copy");
    return;
  }

  const text =
    format === "in-list"
      ? toInList(cells)
      : cells.length === 1
        ? toText(cells[0].getValue())
        : toGrid(cells);
  try {
    await navigator.clipboard.writeText(text);
  } catch (error) {
    console.error("Failed to copy to clipboard:", error);
  }
};
