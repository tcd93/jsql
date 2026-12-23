/**
 * Helper utilities for SQL parsing
 */

import { tokenize } from "./parser/tokenizer";

/** The first table a SELECT reads from */
function findTableName(query: string): string | undefined {
  const tokens = tokenize(query);
  const start = tokens[0]?.text;
  if (start !== "SELECT" && start !== "WITH") {
    return;
  }

  let depth = 0;
  for (const [index, { text }] of tokens.entries()) {
    depth += text === "(" ? 1 : text === ")" ? -1 : 0;
    // A subquery in the column list comes before the main FROM; a CTE has the real table
    if (text !== "FROM" || (depth > 0 && start === "SELECT")) {
      continue;
    }
    let name = index + 1;
    while (tokens[name]?.text === "(") {
      name++;
    }
    if (tokens[name]?.text === "SELECT") {
      return findTableName(query.slice(tokens[name].start));
    }
    while (tokens[name + 1]?.text === ".") {
      name += 2;
    }
    const token = tokens[name];
    return token && token.type !== "symbol"
      ? query.slice(token.start, token.end).replace(/^[["]|[\]"]$/g, "")
      : undefined;
  }
  return;
}

/**
 * Generates a meaningful title for a query based on its content
 */
export function generateQueryTitle(query: string): string {
  const trimmed = query.trim();
  if (!trimmed) {
    return "Empty Query";
  }

  const tableName = findTableName(trimmed);
  if (tableName) {
    return tableName;
  }

  // Remove comments and extra whitespace
  const cleanQuery = trimmed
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
