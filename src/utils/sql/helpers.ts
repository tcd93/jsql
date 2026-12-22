/**
 * Helper utilities for SQL parsing
 */

/**
 * Generates a meaningful title for a query based on its content
 */
export function generateQueryTitle(query: string): string {
  const trimmed = query.trim();
  if (!trimmed) {
    return "Empty Query";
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
