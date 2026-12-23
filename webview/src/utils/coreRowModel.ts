import {
  createRow,
  Row,
  RowData,
  RowModel,
  Table,
} from "@tanstack/react-table";

/**
 * Like TanStack's `getCoreRowModel`, but keeps the rows that did not change. Creating all of them
 * again for each batch takes most of the time while a large result streams in.
 */
export const getReusingCoreRowModel = <TData extends RowData>(): ((
  table: Table<TData>,
) => () => RowModel<TData>) => {
  return (table) => {
    let data: TData[] | undefined;
    let model: RowModel<TData> = { rows: [], flatRows: [], rowsById: {} };

    return () => {
      if (data !== table.options.data) {
        data = table.options.data;
        const previous = model.rows;
        const rowsById: Record<string, Row<TData>> = {};
        const rows = data.map((original, index) => {
          const row =
            previous[index]?.original === original
              ? previous[index]
              : createRow(table, String(index), original, index, 0);
          rowsById[row.id] = row;
          return row;
        });
        model = { rows, flatRows: rows, rowsById };
      }
      return model;
    };
  };
};
