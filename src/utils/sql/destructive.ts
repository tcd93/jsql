/**
 * Finds statements that delete data in a way that is easy to run by accident. It is a safety net,
 * not a security control: it can't see inside EXEC('...') or stored procedures.
 */

import { parseStatements } from "./parser/statements";
import { Token, tokenize } from "./parser/tokenizer";
import { QueryPosition } from "./types";

/** Temporary tables and table variables */
const isTemporary = (token?: Token): boolean =>
  /^[["]?[#@]/.test(token?.text ?? "");

/** Reads `a.b.c` from `index` and returns the index of its last part */
function endOfName(tokens: Token[], index: number): number {
  while (tokens[index + 1]?.text === ".") {
    index += 2;
  }
  return index;
}

/** DROP and TRUNCATE can take several names; asks unless all are temporary */
function namesOnlyTemporary(tokens: Token[]): boolean {
  return tokens.every(
    ({ text }, index) =>
      (text !== "," && index < tokens.length - 1) ||
      isTemporary(tokens[text === "," ? index - 1 : index]),
  );
}

/** Whether an UPDATE or DELETE at `from` affects a whole, permanent table */
function changesWholeTable(tokens: Token[], from: number): boolean {
  if (
    tokens[from + 1]?.text === "STATISTICS" ||
    tokens
      .slice(from)
      .some(({ text }) => ["WHERE", "JOIN", "TOP"].includes(text))
  ) {
    return false;
  }
  const name = endOfName(
    tokens,
    tokens[from + 1]?.text === "FROM" ? from + 2 : from + 1,
  );
  // UPDATE t ... FROM #temp AS t
  const isAliasOfTemporary = tokens.some(
    (token, index) =>
      isTemporary(token) &&
      ["FROM", ","].includes(tokens[index - 1]?.text) &&
      tokens[tokens[index + 1]?.text === "AS" ? index + 2 : index + 1]?.text ===
        tokens[name]?.text,
  );
  return !isTemporary(tokens[name]) && !isAliasOfTemporary;
}

/** Leaves out anything in parentheses, such as the WHERE of a subquery */
function topLevel(tokens: Token[]): Token[] {
  let depth = 0;
  return tokens.filter(({ text, type }) => {
    if (type !== "symbol") {
      return depth === 0;
    }
    depth += text === "(" ? 1 : text === ")" ? -1 : 0;
    return depth === 0 && text !== ")" && text !== ";";
  });
}

function describe(statement: QueryPosition): string | undefined {
  const { kind, query } = statement;
  const all = tokenize(query);
  const tokens = topLevel(all);
  const summarize = (from: number, to?: Token): string => {
    const summary = query
      .slice(tokens[from].start, to?.start)
      .replace(/\s+/g, " ")
      .replace(/[\s;]+$/, "");
    return summary.length > 80 ? `${summary.slice(0, 79)}…` : summary;
  };

  switch (kind) {
    case "DROP":
    case "TRUNCATE":
      return namesOnlyTemporary(tokens) ? undefined : summarize(0);
    case "ALTER": {
      const dropsColumn = tokens.some(
        ({ text }, index) =>
          text === "COLUMN" &&
          // DROP COLUMN a | DROP COLUMN IF EXISTS a | DROP CONSTRAINT c, COLUMN a
          (tokens[index - 1].text === "DROP" ||
            (tokens[index - 1].text === "," &&
              tokens.slice(0, index).some((token) => token.text === "DROP"))),
      );
      return dropsColumn &&
        tokens[1]?.text === "TABLE" &&
        !isTemporary(tokens[endOfName(tokens, 2)])
        ? summarize(0)
        : undefined;
    }
    case "UPDATE":
    case "DELETE":
    case "WITH":
    case "EXPLAIN": {
      if (
        kind === "EXPLAIN" &&
        !all.some(({ text }) => text === "ANALYZE")
      ) {
        return;
      }
      const from = tokens.findIndex(
        ({ text }, index) =>
          ["UPDATE", "DELETE"].includes(text) &&
          // FOR UPDATE | ON CONFLICT DO UPDATE | WHEN MATCHED THEN DELETE
          !["FOR", "DO", "THEN", "ON"].includes(tokens[index - 1]?.text),
      );
      // A CTE usually holds the filter of the statement that uses it
      const filtered =
        kind === "WITH" &&
        all.some(({ text }) => ["WHERE", "TOP"].includes(text));
      if (from === -1 || filtered || !changesWholeTable(tokens, from)) {
        return;
      }
      const set = tokens.find(
        ({ text }, index) => index > from && text === "SET",
      );
      return `${summarize(from, set)} without WHERE`;
    }
  }
  return;
}

/**
 * Describes each DROP, TRUNCATE, DROP COLUMN, and DELETE or UPDATE without WHERE that running
 * `text` would execute, in blocks and transactions too. Procedure definitions only store theirs.
 */
export function findDestructiveStatements(text: string): string[] {
  const visit = (statement: QueryPosition): string[] => {
    if (statement.kind === "MODULE") {
      return [];
    }
    return statement.inner.length > 0
      ? statement.inner.flatMap(visit)
      : [describe(statement) ?? []].flat();
  };
  return parseStatements(text).flatMap(visit);
}
