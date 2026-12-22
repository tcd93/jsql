/**
 * SQL tokenizer: turns text into tokens with positions, without comments and whitespace.
 * Strings and quoted identifiers become one token, so keywords inside them are never seen.
 */
export interface Token {
  type: "word" | "quoted" | "symbol";
  /** Uppercase for words */
  text: string;
  start: number;
  end: number;
}

// Whitespace | line comment | [identifier] | "identifier" | E'postgres string' | 'string' |
// $tag$ | word | number | any other character
const TOKEN =
  /(\s+|--[^\r\n]*)|(\[(?:[^\]]|\]\])*(?:\]|$)|"(?:[^"]|"")*(?:"|$)|[eE]'(?:[^'\\]|\\[\s\S]|'')*(?:'|$)|[nN]?'(?:[^']|'')*(?:'|$))|(\$(?:[A-Za-z_]\w*)?\$)|([\p{L}_@#$][\p{L}\p{N}_@#$]*)|\d[\w.]*|[\s\S]/uy;

/** Block comments nest in both T-SQL and PostgreSQL. */
function skipBlockComment(text: string, start: number): number {
  const marker = /\/\*|\*\//g;
  marker.lastIndex = start + 2;
  let depth = 1;
  let match;
  while (depth > 0 && (match = marker.exec(text))) {
    depth += match[0] === "/*" ? 1 : -1;
  }
  return depth > 0 ? text.length : marker.lastIndex;
}

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let position = 0;

  while (position < text.length) {
    if (text.startsWith("/*", position)) {
      position = skipBlockComment(text, position);
      continue;
    }

    TOKEN.lastIndex = position;
    const match = TOKEN.exec(text);
    if (!match) {
      break;
    }
    const start = position;
    const [matched, skipped, quoted, dollarTag, word] = match;
    position = TOKEN.lastIndex;

    if (skipped) {
      continue;
    }
    if (dollarTag) {
      const close = text.indexOf(dollarTag, position);
      position = close === -1 ? text.length : close + dollarTag.length;
    }
    tokens.push({
      type: quoted || dollarTag ? "quoted" : word ? "word" : "symbol",
      text: word ? matched.toUpperCase() : matched,
      start,
      end: position,
    });
  }

  return tokens;
}

/**
 * Splits tokens into batches at each GO that stands alone on its line (`GO 5` included).
 */
export function splitTokenBatches(text: string, tokens: Token[]): Token[][] {
  const batches: Token[][] = [];
  let batch: Token[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.text === "GO" && token.type === "word") {
      const lineStart = text.lastIndexOf("\n", token.start - 1) + 1;
      const line = /^[^\r\n]*/.exec(text.slice(token.end))?.[0] ?? "";
      const alone =
        !text.slice(lineStart, token.start).trim() &&
        /^\s*\d*\s*;?\s*(--.*)?$/.test(line);
      if (alone) {
        batches.push(batch);
        batch = [];
        while (tokens[i + 1]?.end <= token.end + line.length) {
          i++;
        }
        continue;
      }
    }
    batch.push(token);
  }

  batches.push(batch);
  return batches.filter((entry) => entry.length > 0);
}

/** The text of each GO batch, for running a whole script. */
export function splitBatches(text: string): string[] {
  return splitTokenBatches(text, tokenize(text)).map((batch) =>
    text.slice(batch[0].start, batch[batch.length - 1].end),
  );
}
