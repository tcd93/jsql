import { SchemaField } from "./schema";

/** What is stored about a result tab, next to its rows */
export interface SavedTab {
  id: string;
  title: string;
  query: string;
  queryId: string;
  timestamp: number;
  schema: SchemaField[];
  rowCount: number;
  streamStats: {
    rows: number;
    batches?: number;
    complete: boolean;
    durationMs?: number;
    affectedRows?: number[];
  };
  groupedColumns: { id: string; header: string }[];
  expandedState: true | Record<string, boolean>;
  pinnedColumns: string[];
  columnOrder: string[];
  columnSizing: Record<string, number>;
  sorting: { id: string; desc: boolean }[];
}
