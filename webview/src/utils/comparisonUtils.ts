import { SchemaField } from "@src/types";

export interface ColumnMapping {
  baseIndex: number;
  comparisonIndex: number;
  columnName: string;
}

export interface RowDiff {
  /** Skipped rows can't be matched, as their key is NULL or not unique */
  kind: "changed" | "added" | "removed" | "skipped";
  /** Position in its own result, from 1 */
  rowNumber: number;
  /** By column index, only for the values that changed */
  oldValues?: Map<number, unknown>;
}

export interface ComparisonResult {
  /** Rows that are not in here are the same in both results */
  diffs: Map<unknown[], RowDiff>;
  /** The changed, added and removed rows, all with the columns of the new result */
  differences: unknown[][];
  counts: Record<RowDiff["kind"], number>;
  changedCells: number;
}

/**
 * Maps unambiguous columns between two schemas by matching names
 * case-insensitively.
 */
export function mapColumns(
  baseSchema: SchemaField[],
  comparisonSchema: SchemaField[],
): ColumnMapping[] {
  const baseIndexes = uniqueColumnIndexes(baseSchema);
  const comparisonIndexes = uniqueColumnIndexes(comparisonSchema);
  const mappings: ColumnMapping[] = [];

  baseIndexes.forEach((baseIndex, normalizedName) => {
    const comparisonIndex = comparisonIndexes.get(normalizedName);
    if (comparisonIndex !== undefined) {
      mappings.push({
        baseIndex,
        comparisonIndex,
        columnName: baseSchema[baseIndex].name,
      });
    }
  });

  return mappings;
}

function uniqueColumnIndexes(schema: SchemaField[]): Map<string, number> {
  const indexes = new Map<string, number>();
  const duplicates = new Set<string>();

  schema.forEach((field, index) => {
    const name = field.name.toLowerCase();
    if (indexes.has(name)) {
      duplicates.add(name);
    } else {
      indexes.set(name, index);
    }
  });

  duplicates.forEach((name) => indexes.delete(name));
  return indexes;
}

/** Rows of both results with the same key */
interface KeyGroup {
  baseIndexes: number[];
  comparisonIndexes: number[];
  /** Rows of this group that are in `diffs` */
  diffRows: unknown[][];
}

const DIFFERENCE_ORDER = ["changed", "added", "removed"];

/**
 * Matches the rows of two results by key. While rows stream in, `update` only looks again at the
 * keys that got new rows.
 */
export class RowComparison {
  private readonly keyMappings: ColumnMapping[];
  private readonly groups = new Map<string, KeyGroup>();
  private readonly diffs: ComparisonResult["diffs"] = new Map();
  private readonly counts = { changed: 0, added: 0, removed: 0, skipped: 0 };
  private changedCells = 0;
  private baseRowCount = 0;
  private comparisonRowCount = 0;

  constructor(
    private readonly baseRows: unknown[][],
    private readonly comparisonRows: unknown[][],
    private readonly columnMappings: ColumnMapping[],
    keyColumnNames: string[],
  ) {
    const keyNames = new Set(keyColumnNames.map((name) => name.toLowerCase()));
    this.keyMappings = columnMappings.filter((mapping) =>
      keyNames.has(mapping.columnName.toLowerCase()),
    );
    this.update();
  }

  getResult(): ComparisonResult {
    const differences = [...this.diffs]
      .filter(([, { kind }]) => kind !== "skipped")
      .sort(
        ([, a], [, b]) =>
          DIFFERENCE_ORDER.indexOf(a.kind) - DIFFERENCE_ORDER.indexOf(b.kind) ||
          a.rowNumber - b.rowNumber,
      )
      .map(([row]) => row);
    return {
      diffs: this.diffs,
      differences,
      counts: { ...this.counts },
      changedCells: this.changedCells,
    };
  }

  /** @returns whether there were new rows */
  update(): boolean {
    const affected = new Set<KeyGroup>();
    const previousCount = this.baseRowCount + this.comparisonRowCount;
    for (; this.baseRowCount < this.baseRows.length; this.baseRowCount++) {
      this.addToGroup("baseIndex", this.baseRowCount, affected);
    }
    for (
      ;
      this.comparisonRowCount < this.comparisonRows.length;
      this.comparisonRowCount++
    ) {
      this.addToGroup("comparisonIndex", this.comparisonRowCount, affected);
    }
    affected.forEach((group) => this.compareGroup(group));
    return previousCount !== this.baseRowCount + this.comparisonRowCount;
  }

  private addToGroup(
    side: "baseIndex" | "comparisonIndex",
    rowIndex: number,
    affected: Set<KeyGroup>,
  ): void {
    const row = (side === "baseIndex" ? this.baseRows : this.comparisonRows)[
      rowIndex
    ];
    const values = this.keyMappings.map((mapping) => row[mapping[side]]);
    if (values.some((value) => value === null || value === undefined)) {
      this.addDiff(row, { kind: "skipped", rowNumber: rowIndex + 1 });
      return;
    }

    const key = JSON.stringify(values.map(String));
    let group = this.groups.get(key);
    if (!group) {
      group = { baseIndexes: [], comparisonIndexes: [], diffRows: [] };
      this.groups.set(key, group);
    }
    group[side === "baseIndex" ? "baseIndexes" : "comparisonIndexes"].push(
      rowIndex,
    );
    affected.add(group);
  }

  private compareGroup(group: KeyGroup): void {
    const { baseIndexes, comparisonIndexes } = group;
    group.diffRows.forEach((row) => this.removeDiff(row));
    group.diffRows = [];
    const add = (row: unknown[], diff: RowDiff): void => {
      group.diffRows.push(row);
      this.addDiff(row, diff);
    };

    if (baseIndexes.length > 1 || comparisonIndexes.length > 1) {
      baseIndexes.forEach((index) =>
        add(this.baseRows[index], { kind: "skipped", rowNumber: index + 1 }),
      );
      comparisonIndexes.forEach((index) =>
        add(this.comparisonRows[index], {
          kind: "skipped",
          rowNumber: index + 1,
        }),
      );
      return;
    }

    const [baseIndex] = baseIndexes;
    const [comparisonIndex] = comparisonIndexes;
    const baseRow = this.baseRows[baseIndex];
    const comparisonRow = this.comparisonRows[comparisonIndex];
    if (!baseRow) {
      add(comparisonRow, { kind: "added", rowNumber: comparisonIndex + 1 });
    } else if (!comparisonRow) {
      const row: unknown[] = [];
      this.columnMappings.forEach((mapping) => {
        row[mapping.comparisonIndex] = baseRow[mapping.baseIndex];
      });
      add(row, { kind: "removed", rowNumber: baseIndex + 1 });
    } else {
      const oldValues = new Map(
        this.columnMappings
          .filter(
            (mapping) =>
              !valuesEqual(
                baseRow[mapping.baseIndex],
                comparisonRow[mapping.comparisonIndex],
              ),
          )
          .map((mapping) => [
            mapping.comparisonIndex,
            baseRow[mapping.baseIndex],
          ]),
      );
      if (oldValues.size > 0) {
        add(comparisonRow, {
          kind: "changed",
          rowNumber: comparisonIndex + 1,
          oldValues,
        });
      }
    }
  }

  private addDiff(row: unknown[], diff: RowDiff): void {
    this.diffs.set(row, diff);
    this.counts[diff.kind]++;
    this.changedCells += diff.oldValues?.size ?? 0;
  }

  private removeDiff(row: unknown[]): void {
    const diff = this.diffs.get(row);
    if (diff) {
      this.diffs.delete(row);
      this.counts[diff.kind]--;
      this.changedCells -= diff.oldValues?.size ?? 0;
    }
  }
}

/** Columns that both results have, likely keys first */
export function getKeyCandidates(
  baseSchema: SchemaField[],
  comparisonSchema: SchemaField[],
): { name: string; isLikelyKey: boolean }[] {
  return mapColumns(baseSchema, comparisonSchema)
    .map(({ columnName }) => ({
      name: columnName,
      priority: keyNamePriority(columnName),
    }))
    .sort(
      (a, b) => a.priority - b.priority || a.name.localeCompare(b.name),
    )
    .map(({ name, priority }) => ({
      name,
      isLikelyKey: priority < Number.MAX_SAFE_INTEGER,
    }));
}

function keyNamePriority(name: string): number {
  const normalizedName = name.trim().toLowerCase();
  const knownNames = ["_id", "id", "_key", "key", "_pk", "pk"];
  const knownNameIndex = knownNames.indexOf(normalizedName);
  if (knownNameIndex !== -1) {
    return knownNameIndex;
  }
  if (normalizedName.endsWith("_id")) {
    return knownNames.length;
  }
  if (/_(key|pk)$/.test(normalizedName)) {
    return knownNames.length + 1;
  }
  return Number.MAX_SAFE_INTEGER;
}

function valuesEqual(value1: unknown, value2: unknown): boolean {
  if (
    (value1 === null || value1 === undefined) &&
    (value2 === null || value2 === undefined)
  ) {
    return true;
  }
  if (
    value1 === null ||
    value1 === undefined ||
    value2 === null ||
    value2 === undefined
  ) {
    return false;
  }

  return String(value1) === String(value2);
}
