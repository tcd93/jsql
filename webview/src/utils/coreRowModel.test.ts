import {
  ColumnDef,
  createTable,
  getCoreRowModel,
  getExpandedRowModel,
  getFilteredRowModel,
  getGroupedRowModel,
  getSortedRowModel,
  Row,
  Table,
  TableState,
} from "@tanstack/react-table";
import { describe, expect, it } from "vitest";
import { getReusingCoreRowModel } from "./coreRowModel";

type Data = unknown[];

const columns: ColumnDef<Data>[] = [
  { id: "id", accessorFn: (row) => row[0], aggregationFn: "sum" },
  { id: "city", accessorFn: (row) => row[1] },
];
const createRows = (from: number, to: number): Data[] =>
  Array.from({ length: to - from }, (_, i) => [
    ((from + i) * 7) % 100,
    ["Hue", "Hanoi", "Saigon"][(from + i) % 3],
  ]);

const createTestTable = (
  coreRowModel: ReturnType<typeof getCoreRowModel<Data>>,
): { table: Table<Data>; show: (data: Data[], state?: Partial<TableState>) => Row<Data>[] } => {
  const table = createTable<Data>({
    data: [],
    columns,
    state: {},
    onStateChange: () => undefined,
    renderFallbackValue: null,
    getCoreRowModel: coreRowModel,
    getFilteredRowModel: getFilteredRowModel(),
    getGroupedRowModel: getGroupedRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    getColumnCanGlobalFilter: () => true,
  });
  return {
    table,
    show: (data, state): Row<Data>[] => {
      table.setOptions((options) => ({
        ...options,
        data,
        state: { ...table.initialState, ...state },
      }));
      return table.getRowModel().rows;
    },
  };
};

describe("getReusingCoreRowModel", () => {
  it("creates rows only for new data", () => {
    const { show } = createTestTable(getReusingCoreRowModel());
    const data = createRows(0, 3);
    const before = [...show(data)];
    const after = show([...data, ...createRows(3, 5)]);

    expect(after).toHaveLength(5);
    before.forEach((row, index) => expect(after[index]).toBe(row));
  });

  it("does not keep rows whose data is now somewhere else", () => {
    const { table, show } = createTestTable(getReusingCoreRowModel());
    const data = createRows(0, 5);
    show(data);
    const rows = show([data[3], data[1]]);

    expect(rows.map((row) => [row.id, row.index, row.original])).toEqual([
      ["0", 0, data[3]],
      ["1", 1, data[1]],
    ]);
    expect(rows[0].getValue("id")).toBe(data[3][0]);
    expect(Object.keys(table.getCoreRowModel().rowsById)).toEqual(["0", "1"]);
  });

  it("shows the same as TanStack while rows arrive and the grid changes", () => {
    const reusing = createTestTable(getReusingCoreRowModel());
    const original = createTestTable(getCoreRowModel());
    const sorting = [{ id: "id", desc: true }];
    const grouping = ["city"];
    const steps: Partial<TableState>[] = [
      {},
      { sorting },
      { sorting, grouping },
      { sorting, grouping, expanded: true },
      { grouping, expanded: { "city:Hue": true }, globalFilter: "1" },
      { globalFilter: "hue" },
      { globalFilter: "hue", sorting },
      {},
      { grouping, expanded: true },
      {},
    ];
    const describeRow = (row: Row<Data>): unknown => ({
      id: row.id,
      index: row.index,
      depth: row.depth,
      parentId: row.parentId,
      original: row.original,
      values: ["id", "city"].map((id) => row.getValue(id)),
      isGrouped: row.getIsGrouped(),
      leaves: row.getLeafRows().map((leaf) => leaf.id),
    });

    let data: Data[] = [];
    steps.forEach((state, step) => {
      data = [...data, ...createRows(step * 20, step * 20 + 20)];
      const rows = reusing.show(data, state);
      expect(rows.map(describeRow)).toEqual(
        original.show(data, state).map(describeRow),
      );
      expect(rows.length).toBeGreaterThan(0);
    });
  });
});
