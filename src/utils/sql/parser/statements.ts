/**
 * Groups SQL tokens into statements. It finds where statements begin and end, it doesn't validate
 * them, so half-typed SQL still gives a useful result.
 */

import {
  CONTINUES_AFTER,
  MODULE_KEYWORDS,
  OBJECT_KEYWORDS,
  STATEMENT_KEYWORDS,
  WEAK_STATEMENT_KEYWORDS,
} from "../constants";
import { QueryPosition } from "../types";
import { splitTokenBatches, Token, tokenize } from "./tokenizer";

/** What the statement being read has seen so far */
interface StatementState {
  /** First keyword */
  kind: string;
  /** WITH, INSERT and EXPLAIN are followed by another statement keyword that belongs to them */
  needsBody: "" | "WITH" | "INSERT" | "EXPLAIN";
  /** SET belongs to an UPDATE only once */
  needsSet: boolean;
  /** GRANT and co. list permissions such as SELECT until TO or FROM */
  listsPermissions: boolean;
}

const BODY_KEYWORDS: Record<string, string[]> = {
  "": [],
  WITH: ["SELECT", "INSERT", "UPDATE", "DELETE", "MERGE"],
  INSERT: ["SELECT", "WITH", "EXEC", "EXECUTE"],
  EXPLAIN: ["SELECT", "WITH", "INSERT", "UPDATE", "DELETE", "MERGE", "EXECUTE"],
};

class BatchParser {
  private position = 0;

  constructor(
    private readonly text: string,
    private readonly tokens: Token[],
  ) {}

  public parse(): QueryPosition[] {
    return this.parseList(false);
  }

  /** Text of a word or symbol; quoted tokens never match a keyword */
  private at(index: number): string {
    const token = this.tokens[index];
    return !token || token.type === "quoted" ? "" : token.text;
  }

  private isBlockEnd(index: number): boolean {
    return this.at(index) === "END" && this.at(index + 1) !== "CONVERSATION";
  }

  private create(
    kind: string,
    from: number,
    inner: QueryPosition[] = [],
  ): QueryPosition {
    const startPosition = this.tokens[from].start;
    const endPosition = this.tokens[this.position - 1].end;
    return {
      query: this.text.slice(startPosition, endPosition),
      startPosition,
      endPosition,
      kind,
      needs: [],
      inner,
    };
  }

  private skipSemicolon(): void {
    if (this.at(this.position) === ";") {
      this.position++;
    }
  }

  private parseList(inBlock: boolean): QueryPosition[] {
    const statements: QueryPosition[] = [];
    while (this.position < this.tokens.length) {
      if (this.isBlockEnd(this.position) && inBlock) {
        break;
      }
      if (
        this.isBlockEnd(this.position) ||
        [";", "ELSE"].includes(this.at(this.position))
      ) {
        this.position++;
        continue;
      }
      const statement = this.parseStatement();
      if (statement) {
        statements.push(statement);
      }
    }
    return groupTransactions(this.text, statements);
  }

  private parseStatement(): QueryPosition | null {
    const from = this.position;
    const keyword = this.at(from);
    const next = this.at(from + 1);

    if (keyword === "BEGIN") {
      if (["TRAN", "TRANSACTION", "DISTRIBUTED"].includes(next)) {
        return this.parseSimple("BEGIN TRANSACTION");
      }
      if (!["DIALOG", "CONVERSATION"].includes(next)) {
        return this.parseBlock();
      }
    }
    if (keyword === "IF" || keyword === "WHILE") {
      return this.parseConditional(keyword);
    }
    if (keyword === "CREATE" || keyword === "ALTER") {
      const object = next === "OR" ? from + 3 : from + 1;
      if (MODULE_KEYWORDS.has(this.at(object))) {
        return this.parseModule(this.at(object));
      }
    }

    const known =
      keyword === "(" ||
      STATEMENT_KEYWORDS.has(keyword) ||
      WEAK_STATEMENT_KEYWORDS.has(keyword) ||
      // T-SQL allows a procedure name alone as the first statement of a batch
      (from === 0 && /^[SX]P_/.test(keyword));
    const statement = this.parseSimple(keyword === "(" ? "SELECT" : keyword);
    return known ? statement : null;
  }

  private parseSimple(kind: string): QueryPosition {
    const from = this.position;
    this.position = this.findEnd(from, kind);
    this.skipSemicolon();
    return this.create(kind, from);
  }

  /** BEGIN ... END, or BEGIN TRY ... END TRY BEGIN CATCH ... END CATCH */
  private parseBlock(): QueryPosition {
    const from = this.position;
    const label = this.at(from + 1);
    const isTry = label === "TRY";
    this.position += isTry || label === "CATCH" ? 2 : 1;

    const inner = this.parseList(true);
    const closed = this.position < this.tokens.length;
    if (!closed && label === ";") {
      // PostgreSQL's BEGIN; starts a transaction and has no END
      this.position = from;
      return this.parseSimple("BEGIN TRANSACTION");
    }
    if (closed) {
      this.position++;
      if (["TRY", "CATCH"].includes(this.at(this.position))) {
        this.position++;
      }
      this.skipSemicolon();
    }
    if (
      isTry &&
      this.at(this.position) === "BEGIN" &&
      this.at(this.position + 1) === "CATCH"
    ) {
      inner.push(...this.parseBlock().inner);
    }
    return this.create("BEGIN", from, inner);
  }

  /** IF or WHILE with the statement it controls, and ELSE */
  private parseConditional(kind: string): QueryPosition {
    const from = this.position;
    const inner: QueryPosition[] = [];
    const parseBranch = (): void => {
      const atBranch =
        this.position < this.tokens.length &&
        !this.isBlockEnd(this.position) &&
        ![";", "ELSE"].includes(this.at(this.position));
      const branch = atBranch ? this.parseStatement() : null;
      if (branch) {
        inner.push(branch);
      }
      this.skipSemicolon();
    };

    this.position = this.findEnd(from, kind);
    parseBranch();
    if (kind === "IF" && this.at(this.position) === "ELSE") {
      this.position++;
      parseBranch();
    }
    return this.create(kind, from, inner);
  }

  /** CREATE PROCEDURE, FUNCTION or TRIGGER */
  private parseModule(object: string): QueryPosition {
    const from = this.position;
    const semicolon = this.tokens.findIndex(
      (token, index) => index > from && token.text === ";",
    );
    const head = this.tokens.slice(
      from,
      semicolon === -1 ? undefined : semicolon,
    );
    const isPostgres =
      head.some((token) => token.text.startsWith("$") && token.type === "quoted") ||
      (object === "TRIGGER" && head.some((token) => token.text === "EXECUTE") &&
        !head.some((token) => token.text === "AS"));
    if (isPostgres) {
      this.position = semicolon === -1 ? this.tokens.length : semicolon;
      this.skipSemicolon();
      return this.create("MODULE", from);
    }

    let depth = 0;
    let body = from;
    for (; body < this.tokens.length; body++) {
      const text = this.at(body);
      depth += text === "(" ? 1 : text === ")" ? -1 : 0;
      const previous = this.at(body - 1);
      if (
        depth <= 0 &&
        (text === "BEGIN" ||
          // Not `WITH EXECUTE AS OWNER` or `@parameter AS int`
          (text === "AS" && !/^(EXEC|EXECUTE|@.*)$/.test(previous)))
      ) {
        break;
      }
    }
    this.position = this.at(body) === "AS" ? body + 1 : body;
    const inner = this.parseList(false);
    this.position = this.tokens.length;
    return this.create("MODULE", from, inner);
  }

  /** Index of the token after the statement that starts at `from`, before any semicolon */
  private findEnd(from: number, kind: string): number {
    const state: StatementState = {
      kind,
      needsBody: "",
      needsSet: false,
      listsPermissions: ["GRANT", "REVOKE", "DENY"].includes(kind),
    };
    let depth = 0;
    let caseDepth = 0;

    for (let index = from; index < this.tokens.length; index++) {
      const text = this.at(index);
      if (text === ";") {
        // Ends the statement even inside an unclosed parenthesis, for half-typed SQL
        return index;
      }
      if (text === "(") {
        depth++;
        if (
          depth === 1 &&
          state.needsBody === "INSERT" &&
          ["SELECT", "WITH"].includes(this.at(index + 1))
        ) {
          state.needsBody = "";
        }
        continue;
      }
      if (text === ")") {
        depth = Math.max(0, depth - 1);
        continue;
      }
      if (depth > 0 || this.tokens[index].type !== "word") {
        continue;
      }

      const isName = this.at(index - 1) === "." && index > from;
      if (index > from && !isName) {
        if (text === "CASE") {
          caseDepth++;
        } else if (text === "END" && caseDepth > 0) {
          caseDepth--;
          continue;
        } else if (caseDepth === 0 && ["END", "ELSE"].includes(text)) {
          return index;
        }
        if (this.startsStatement(index, state)) {
          return index;
        }
      }
      if (!isName) {
        this.updateState(state, index, from);
      }
    }
    return this.tokens.length;
  }

  private updateState(
    state: StatementState,
    index: number,
    from: number,
  ): void {
    const text = this.at(index);
    switch (text) {
      case "WITH":
        if (index === from || this.startsCte(index)) {
          state.needsBody = "WITH";
        }
        break;
      case "EXPLAIN":
        if (index === from) {
          state.needsBody = "EXPLAIN";
        }
        break;
      case "INSERT":
        // `THEN INSERT` in a MERGE has no SELECT, `BULK INSERT` neither
        state.needsBody =
          index === from || BODY_KEYWORDS[state.needsBody].includes(text)
            ? "INSERT"
            : state.needsBody;
        break;
      case "UPDATE":
        state.needsSet = true;
        state.needsBody = "";
        break;
      case "SET":
        state.needsSet = false;
        break;
      case "SELECT":
      case "DELETE":
      case "MERGE":
      case "VALUES":
      case "EXEC":
      case "EXECUTE":
        state.needsBody = "";
        break;
      case "TO":
      case "FROM":
        state.listsPermissions = false;
        break;
    }
  }

  /** `WITH name AS (` or `WITH name (columns) AS (`, unlike hints and options */
  private startsCte(index: number): boolean {
    let next = index + 1;
    if (this.at(next) === "RECURSIVE") {
      next++;
    }
    if (["XMLNAMESPACES", "CHANGE_TRACKING_CONTEXT"].includes(this.at(next))) {
      return true;
    }
    if (!this.tokens[next] || this.tokens[next].type === "symbol") {
      return false;
    }
    next++;
    if (this.at(next) === "(") {
      let depth = 0;
      do {
        depth += this.at(next) === "(" ? 1 : this.at(next) === ")" ? -1 : 0;
        next++;
      } while (depth > 0 && next < this.tokens.length);
    }
    return (
      this.at(next) === "AS" &&
      ["(", "MATERIALIZED", "NOT"].includes(this.at(next + 1))
    );
  }

  /** Whether the keyword at `index` starts a new statement, or continues the current one */
  private startsStatement(index: number, state: StatementState): boolean {
    const text = this.at(index);
    if (!STATEMENT_KEYWORDS.has(text)) {
      return (
        ["ENABLE", "DISABLE"].includes(text) &&
        this.at(index + 1) === "TRIGGER" &&
        state.kind !== "ALTER"
      );
    }

    const previous = this.at(index - 1);
    const next = this.at(index + 1);
    const { kind } = state;
    const inSchema =
      kind === "CREATE" && this.at(this.position + 1) === "SCHEMA";

    if (
      state.listsPermissions ||
      BODY_KEYWORDS[state.needsBody].includes(text) ||
      CONTINUES_AFTER[text]?.has(previous)
    ) {
      return false;
    }
    if (previous === "AS") {
      // The body of a view or CREATE TABLE AS; otherwise an alias, or one still being typed
      return kind !== "CREATE" && kind !== "ALTER" && text === "SELECT";
    }

    switch (text) {
      case "WITH":
        return (
          this.startsCte(index) &&
          // An XML index declares its namespaces
          !(next === "XMLNAMESPACES" && ["CREATE", "ALTER"].includes(kind))
        );
      case "UPDATE":
        // The UPDATE(column) function of triggers
        return next !== "(";
      case "SELECT":
        return kind !== "RETURN" || previous !== "RETURN";
      case "SET":
        return !(
          state.needsSet ||
          next === "(" ||
          (kind === "ALTER" && this.continuesAlter(next)) ||
          // ON DELETE SET NULL
          (["DELETE", "UPDATE"].includes(previous) &&
            ["NULL", "DEFAULT"].includes(next))
        );
      case "CREATE":
        return !(inSchema && ["TABLE", "VIEW"].includes(next));
      case "GRANT":
      case "DENY":
      case "REVOKE":
        return !inSchema;
      case "ALTER":
      case "DROP":
        return kind !== "ALTER" || this.isNewDefinition(index);
      case "MERGE":
        return next !== "JOIN" && kind !== "ALTER";
      case "IF": {
        // DROP TABLE IF EXISTS t, unlike IF EXISTS (SELECT ...)
        const exists = next === "NOT" ? index + 2 : index + 1;
        return !(
          ["CREATE", "ALTER", "DROP", "TRUNCATE"].includes(kind) &&
          this.at(exists) === "EXISTS" &&
          this.at(exists + 1) !== "("
        );
      }
      case "FETCH":
        // ORDER BY ... FETCH FIRST 5 ROWS, unlike FETCH NEXT FROM cursor
        return !(
          ["FIRST", "NEXT"].includes(next) &&
          !["FROM", "INTO"].includes(this.at(index + 2)) &&
          kind !== "FETCH"
        );
      default:
        return true;
    }
  }

  /** ALTER DATABASE d SET ..., unlike a SET @variable or SET NOCOUNT ON that follows */
  private continuesAlter(next: string): boolean {
    return (
      this.at(this.position + 1) === "DATABASE" ||
      !/^(@.*|NOCOUNT|XACT_ABORT|QUOTED_IDENTIFIER|ANSI_.*|ARITHABORT|DATEFORMAT|DATEFIRST|LANGUAGE|ROWCOUNT|IDENTITY_INSERT|TRANSACTION|LOCK_TIMEOUT|STATISTICS|NOEXEC|CONCAT_NULL_YIELDS_NULL|NUMERIC_ROUNDABORT|CONTEXT_INFO)$/.test(
        next,
      )
    );
  }

  /** DROP TABLE after an ALTER TABLE, unlike its own DROP COLUMN or ALTER COLUMN */
  private isNewDefinition(index: number): boolean {
    const next = this.at(index + 1);
    switch (next) {
      case "INDEX":
        // DROP INDEX i ON t, unlike ALTER TABLE t DROP INDEX i
        return this.at(index + 3) === "ON" || this.at(index + 2) === "IF";
      case "EVENT":
        return ["SESSION", "NOTIFICATION"].includes(this.at(index + 2));
      case "CREDENTIAL":
        // ALTER LOGIN l DROP CREDENTIAL c
        return this.at(index) === "ALTER";
      default:
        return OBJECT_KEYWORDS.has(next);
    }
  }
}

const endsTransaction = (statement: QueryPosition): boolean =>
  statement.kind === "COMMIT" ||
  statement.kind === "ROLLBACK" ||
  (statement.kind !== "MODULE" && statement.inner.some(endsTransaction));

/**
 * Joins BEGIN TRANSACTION with everything up to its COMMIT or ROLLBACK, so that no part of it can
 * run on its own. One that never ends takes the rest of the list.
 */
function groupTransactions(
  text: string,
  statements: QueryPosition[],
): QueryPosition[] {
  const result: QueryPosition[] = [];
  for (let from = 0; from < statements.length; from++) {
    const first = statements[from];
    if (first.kind !== "BEGIN TRANSACTION") {
      result.push(first);
      continue;
    }

    // A COMMIT or ROLLBACK of its own decides; one inside an IF or TRY may not be the last
    let last = -1;
    for (let index = from + 1; index < statements.length; index++) {
      const { kind } = statements[index];
      if (kind === "BEGIN TRANSACTION" && last !== -1) {
        break;
      }
      if (endsTransaction(statements[index])) {
        last = index;
        if (kind === "COMMIT" || kind === "ROLLBACK") {
          break;
        }
      }
    }
    const inner = statements.slice(
      from,
      last === -1 ? statements.length : last + 1,
    );
    const endPosition = inner[inner.length - 1].endPosition;
    result.push({
      ...first,
      kind: "TRANSACTION",
      query: text.slice(first.startPosition, endPosition),
      endPosition,
      inner,
    });
    from += inner.length - 1;
  }
  return result;
}

const variablesIn = (tokens: Token[]): string[] =>
  tokens
    .filter(({ type, text }) => type === "word" && /^@[^@]/.test(text))
    .map(({ text }) => text);

/** DECLARE @x or SET @x, which only make sense together with a statement that uses the variable */
const isVariableStatement = (tokens: Token[]): boolean =>
  ["DECLARE", "SET"].includes(tokens[0].text) &&
  Boolean(tokens[1]?.text.startsWith("@"));

/** Parses SQL text into statements, including those that only set variables. */
export function parseStatements(text: string): QueryPosition[] {
  return splitTokenBatches(text, tokenize(text)).flatMap((batch) => {
    const variableStatements: {
      statement: QueryPosition;
      variables: string[];
    }[] = [];
    let next = 0;

    return new BatchParser(text, batch).parse().map((statement) => {
      while (batch[next].start < statement.startPosition) {
        next++;
      }
      const from = next;
      while (next < batch.length && batch[next].end <= statement.endPosition) {
        next++;
      }
      const tokens = batch.slice(from, next);

      const isVariable = isVariableStatement(tokens);
      const needs: QueryPosition[] = [];
      if (variableStatements.length > 0 && !isVariable) {
        // Walk back, as a needed SET can itself use earlier variables
        const needed = new Set(variablesIn(tokens));
        for (const above of variableStatements.toReversed()) {
          if (above.variables.some((name) => needed.has(name))) {
            above.variables.forEach((name) => needed.add(name));
            needs.unshift(above.statement);
          }
        }
      }
      if (isVariable) {
        variableStatements.push({ statement, variables: variablesIn(tokens) });
      }
      return {
        ...statement,
        kind: isVariable ? "VARIABLE" : statement.kind,
        needs,
      };
    });
  });
}

/**
 * The DECLARE and SET statements to send before `queries`, which run together, or "". Skips those
 * that stand between the queries, as they are already part of the text that runs.
 */
export function getPrefix(queries: QueryPosition[]): string {
  return [...new Set(queries.flatMap(({ needs }) => needs))]
    .filter(({ startPosition }) => startPosition < queries[0].startPosition)
    .toSorted((a, b) => a.startPosition - b.startPosition)
    .map(({ query }) => `${query.replace(/;$/, "")};\n`)
    .join("");
}

/** Splits SQL text into the statements that can be run on their own, with their positions. */
export function splitSqlQueries(text: string): QueryPosition[] {
  return parseStatements(text).filter(({ kind }) => kind !== "VARIABLE");
}
