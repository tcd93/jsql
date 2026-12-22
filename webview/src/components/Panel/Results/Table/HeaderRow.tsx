import { Table } from "@tanstack/react-table";
import { ROW_NUMBER_COLUMN_ID } from "../../../../store/smartDrillStore";
import { HeaderCell } from "../Cell/HeaderCell";
import styles from "../Cell/HeaderCell.module.css";

export const HeaderRow = ({
  table,
}: {
  table: Table<unknown[]>;
  tableRef?: React.RefObject<HTMLDivElement | null>;
}): React.JSX.Element => (
  <>
    {table.getHeaderGroups().map((headerGroup) => (
      <tr key={headerGroup.id}>
        {headerGroup.headers.map((header) =>
          header.column.id === ROW_NUMBER_COLUMN_ID ? (
            <th
              key={header.id}
              className={styles.rowNumberHeader}
              style={{ width: `calc(var(--header-${header.id}-size) * 1px)` }}
              aria-label="Row number"
            >
              #
            </th>
          ) : (
            <HeaderCell header={header} key={header.id} />
          ),
        )}
      </tr>
    ))}
  </>
);
