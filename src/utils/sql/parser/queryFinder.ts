/**
 * Query finding utilities
 */

import { QueryPosition } from "../types";
import { parseStatements, splitSqlQueries } from "./statements";

const findAt = (
  statements: QueryPosition[],
  cursorPosition: number,
): QueryPosition | undefined =>
  statements.find(
    ({ startPosition, endPosition }) =>
      cursorPosition >= startPosition && cursorPosition <= endPosition,
  );

/**
 * Finds the runnable query at the given cursor position
 */
export function findQueryAtCursor(
  text: string,
  cursorPosition: number,
): QueryPosition | undefined {
  return findAt(splitSqlQueries(text), cursorPosition);
}

/**
 * Finds the single statement at the cursor, also inside a block or procedure
 */
export function findInnermostStatement(
  text: string,
  cursorPosition: number,
): QueryPosition | undefined {
  let found = findAt(parseStatements(text), cursorPosition);
  let next = found;
  while (next) {
    found = next;
    next = findAt(next.inner, cursorPosition);
  }
  return found;
}
