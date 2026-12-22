/**
 * SQL utilities - Main entry point
 * 
 * This module provides SQL parsing, context detection, and utility functions.
 */

// Re-export types
export type {
  QueryPosition,
  ColumnInfo,
  TableInfo,
  SQLContext,
  SQLNamespace,
} from "./types";

export { generateQueryTitle } from "./helpers";
export {
  quoteSqlServerIdentifier,
  quoteSqlServerQualifiedIdentifier,
  quoteSqlServerColumnCompletion,
} from "./identifiers";

export { splitBatches } from "./parser/tokenizer";
export { getPrefix, splitSqlQueries } from "./parser/statements";
export { findQueryAtCursor } from "./parser/queryFinder";
export { findDestructiveStatements } from "./destructive";

export {
  flattenSchema,
  detectSqlContextAction,
} from "./context/contextDetector";
