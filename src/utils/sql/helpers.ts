/**
 * Helper utilities for SQL parsing
 */

import { parseStatements } from "./parser/statements";
import { Token, tokenize } from "./parser/tokenizer";
import { QueryPosition } from "./types";

const FROM_ENDS = new Set(
  "SELECT WHERE GROUP HAVING ORDER WINDOW LIMIT OFFSET FOR OPTION UNION EXCEPT INTERSECT".split(
    " ",
  ),
);

/** Index of the parenthesis that closes the one at `index` */
function findClosing(tokens: Token[], index: number): number {
  let depth = 0;
  for (let i = index; i < tokens.length; i++) {
    depth += tokens[i].text === "(" ? 1 : tokens[i].text === ")" ? -1 : 0;
    if (depth === 0) {
      return i;
    }
  }
  return tokens.length;
}

const isName = (token?: Token): token is Token =>
  token !== undefined && token.type !== "symbol";

/** WITH a AS (...), b (x, y) AS (...) */
function findCteNames(tokens: Token[]): Set<string> {
  const names = tokens.filter((token, index) => {
    if (
      !isName(token) ||
      !["WITH", ",", "RECURSIVE"].includes(tokens[index - 1]?.text)
    ) {
      return false;
    }
    const as =
      tokens[index + 1]?.text === "("
        ? findClosing(tokens, index + 1) + 1
        : index + 1;
    return tokens[as]?.text === "AS" && tokens[as + 1]?.text === "(";
  });
  return new Set(names.map(({ text }) => text.toUpperCase()));
}

/** Names of the tables that a SELECT reads, the main one first */
function findTableNames(query: string): string[] {
  const tokens = tokenize(query);
  const cteNames = findCteNames(tokens);
  const tables = new Map<string, string>();
  const inColumnList = new Map<string, string>();
  // For each open parenthesis, and the query itself
  const levels = [{ isQuery: true, inFrom: false }];
  let isTableNext = false;
  let hasMainFrom = tokens[0]?.text === "WITH";

  for (let index = 0; index < tokens.length; index++) {
    const { text } = tokens[index];
    const level = levels[levels.length - 1];
    const next = tokens[index + 1];
    let startsTable =
      level.isQuery &&
      (text === "FROM"
        ? tokens[index - 1]?.text !== "DISTINCT" // IS DISTINCT FROM
        : text === "JOIN" || text === "APPLY" || (text === "," && level.inFrom));

    if (startsTable) {
      level.inFrom = true;
      hasMainFrom ||= levels.length === 1;
    } else if (FROM_ENDS.has(text)) {
      level.inFrom = false;
    }

    if (text === ")") {
      if (levels.length > 1) {
        levels.pop();
      }
      continue;
    }
    if (text === "(") {
      const isSubquery = ["SELECT", "WITH", "VALUES"].includes(next?.text ?? "");
      // FROM ((a JOIN b ON ...) JOIN c ON ...)
      startsTable = isTableNext && !isSubquery;
      levels.push({
        // Not the FROM of functions, such as EXTRACT(year FROM d)
        isQuery: isTableNext || isSubquery || next?.text === "(",
        inFrom: startsTable,
      });
    }
    isTableNext = startsTable && next?.text === "(";
    if (!startsTable) {
      continue;
    }

    let first = index + 1;
    while (["LATERAL", "ONLY"].includes(tokens[first]?.text)) {
      first++;
    }
    if (tokens[first]?.text === "(") {
      if (tokens[first + 1]?.text !== "VALUES") {
        continue;
      }
      // FROM (VALUES ...) AS name
      first = findClosing(tokens, first) + 1;
      first += tokens[first]?.text === "AS" ? 1 : 0;
    }
    let last = first;
    while (tokens[last + 1]?.text === ".") {
      last += 2;
    }
    const nameToken = tokens[last];
    if (
      !isName(tokens[first]) ||
      !isName(nameToken) ||
      (first === last && cteNames.has(nameToken.text.toUpperCase()))
    ) {
      continue;
    }
    const key = tokens
      .slice(first, last + 1)
      .map((token) => token.text.replace(/^[["]|[\]"]$/g, ""))
      .join("")
      .toUpperCase();
    const name = query
      .slice(nameToken.start, nameToken.end)
      .replace(/^[["]|[\]"]$/g, "");
    const target = hasMainFrom ? tables : inColumnList;
    if (!tables.has(key)) {
      target.set(key, name);
    }
  }
  return [...new Map([...tables, ...inColumnList]).values()];
}

/** The SELECT statements of a script, also those in blocks */
function findSelects(statements: QueryPosition[]): QueryPosition[] {
  return statements.flatMap((statement) =>
    statement.inner.length > 0
      ? findSelects(statement.inner)
      : ["SELECT", "WITH", "("].includes(statement.kind)
        ? statement
        : [],
  );
}

/**
 * Generates a title for a query: its main table and the number of other tables, or its first words
 */
export function generateQueryTitle(query: string): string {
  const trimmed = query.trim();
  if (!trimmed) {
    return "Empty Query";
  }

  // Skips what comes before it, such as DECLARE and IF
  const selects = findSelects(parseStatements(trimmed)).map(
    (select) => select.query,
  );
  for (const select of selects) {
    const [mainTable, ...others] = findTableNames(select);
    if (mainTable) {
      return others.length > 0 ? `${mainTable} +${others.length}` : mainTable;
    }
  }

  // Remove comments and extra whitespace
  const cleanQuery = (selects[0] ?? trimmed)
    .replace(/--.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .trim();

  // Extract the first significant part (usually the operation)
  const firstLine = cleanQuery.split("\n")[0] || cleanQuery;
  const words = firstLine.split(" ").filter((w) => w.length > 0);

  if (words.length === 0) {
    return "Query";
  }

  // Take first few words for the title
  const titleWords = words.slice(0, 4);
  let title = titleWords.join(" ");

  // Truncate if too long
  if (title.length > 30) {
    title = `${title.substring(0, 27)}...`;
  }

  return title;
}
