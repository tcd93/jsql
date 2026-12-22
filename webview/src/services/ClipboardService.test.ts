import {
  createTable,
  getCoreRowModel,
  getSortedRowModel,
  type Cell,
  type Table,
} from "@tanstack/react-table";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSmartDrillStore } from "../store/smartDrillStore";
import { copySelectedCells } from "./ClipboardService";

const writeText = vi.fn();

const createResults = (rows: unknown[][]): Table<unknown[]> =>
  createTable<unknown[]>({
    data: rows,
    columns: rows[0].map((_, index) => ({
      id: `c${index}`,
      accessorFn: (row: unknown[]): unknown => row[index],
    })),
    state: {
      sorting: [{ id: "c0", desc: true }],
      columnPinning: { left: [], right: [] },
      columnOrder: [],
      grouping: [],
      columnVisibility: {},
    },
    onStateChange: vi.fn(),
    renderFallbackValue: null,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

const select = (cells: Cell<unknown[], unknown>[]): void =>
  useSmartDrillStore.setState({
    selectedCells: new Map(cells.map((cell) => [cell.id, cell])),
  });

const allCells = (rows: unknown[][]): Cell<unknown[], unknown>[] =>
  createResults(rows)
    .getCoreRowModel()
    .rows.flatMap((row) => row.getAllCells());

describe("copySelectedCells", () => {
  beforeEach(() => {
    writeText.mockClear();
    vi.stubGlobal("navigator", { clipboard: { writeText } });
  });

  it("copies a grid in the displayed order, with blanks for gaps and NULL", async () => {
    const cells = allCells([
      [1, "O'Brien", null],
      [2, "two\nlines", true],
    ]);
    select([cells[2], cells[1], cells[4], cells[5]]);
    await copySelectedCells();
    expect(writeText).toHaveBeenLastCalledWith(`"two\nlines"\ttrue\nO'Brien\t`);

    select([cells[0], cells[4]]);
    await copySelectedCells();
    expect(writeText).toHaveBeenLastCalledWith(`\t"two\nlines"\n1\t`);
  });

  it("copies a single cell as it is", async () => {
    select([allCells([['"a"\tb']])[0]]);
    await copySelectedCells();
    expect(writeText).toHaveBeenLastCalledWith('"a"\tb');
  });

  it("copies an IN list with escaped quotes, without NULL and duplicates", async () => {
    select(allCells([["O'Brien"], [null], ["Đà Nẵng"], [5], [5]]));
    await copySelectedCells("in-list");
    expect(writeText).toHaveBeenLastCalledWith(
      "IN ('O''Brien', N'Đà Nẵng', '5')",
    );
  });
});
