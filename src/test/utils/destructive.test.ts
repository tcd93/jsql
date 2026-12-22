import { describe, expect, it } from "vitest";
import { findDestructiveStatements } from "../../utils";

describe("findDestructiveStatements", () => {
  it.each([
    ["DROP TABLE orders;", "DROP TABLE orders"],
    ["drop database if exists x", "drop database if exists x"],
    ["DROP TABLE #t, dbo.orders", "DROP TABLE #t, dbo.orders"],
    ["TRUNCATE TABLE logs", "TRUNCATE TABLE logs"],
    ["ALTER TABLE a DROP COLUMN b", "ALTER TABLE a DROP COLUMN b"],
    [
      "ALTER TABLE a DROP CONSTRAINT c, COLUMN b",
      "ALTER TABLE a DROP CONSTRAINT c, COLUMN b",
    ],
    ["DELETE FROM orders", "DELETE FROM orders without WHERE"],
    ["DELETE orders", "DELETE orders without WHERE"],
    ["UPDATE dbo.t SET a = 1", "UPDATE dbo.t without WHERE"],
    [
      "UPDATE t SET a = (SELECT 1 FROM b WHERE c = 1)",
      "UPDATE t without WHERE",
    ],
    ["WITH c AS (SELECT 1 a) DELETE FROM t", "DELETE FROM t without WHERE"],
    ["EXPLAIN ANALYZE DELETE FROM t", "DELETE FROM t without WHERE"],
    ["IF 1 = 1 DROP TABLE a", "DROP TABLE a"],
    ["BEGIN TRAN; DELETE FROM a; ROLLBACK", "DELETE FROM a without WHERE"],
    [
      "BEGIN TRY SELECT 1 END TRY BEGIN CATCH TRUNCATE TABLE a END CATCH",
      "TRUNCATE TABLE a",
    ],
    ["DECLARE @a int = 1; DROP TABLE a", "DROP TABLE a"],
  ])("asks for %s", (sql, expected) => {
    expect(findDestructiveStatements(sql)).toEqual([expected]);
  });

  it.each([
    "SELECT 'DROP TABLE a' AS [DROP TABLE b] -- DROP TABLE c",
    "DROP TABLE IF EXISTS #a, tempdb..#b",
    "DROP INDEX i ON #t",
    "TRUNCATE TABLE #t",
    "DELETE FROM @t",
    "DELETE FROM t WHERE a = 1",
    "DELETE TOP (10) FROM t",
    "DELETE t FROM t JOIN s ON t.a = s.a",
    "UPDATE x SET a = 1 FROM #t AS x",
    "UPDATE STATISTICS t",
    "WITH c AS (SELECT * FROM t WHERE a = 1) DELETE FROM c",
    "ALTER TABLE a DROP CONSTRAINT c",
    "ALTER TABLE a ALTER COLUMN b int",
    "SELECT * FROM t FOR UPDATE",
    "INSERT INTO t VALUES (1) ON CONFLICT (a) DO UPDATE SET a = 1",
    "MERGE t USING s ON t.a = s.a WHEN MATCHED THEN DELETE;",
    "GRANT DELETE ON t TO u",
    "CREATE PROC p AS DROP TABLE a; DELETE FROM b",
    "CREATE TRIGGER x ON t AFTER DELETE AS DELETE FROM b",
  ])("does not ask for %s", (sql) => {
    expect(findDestructiveStatements(sql)).toEqual([]);
  });

  it("lists each statement of a script", () => {
    expect(
      findDestructiveStatements("DROP TABLE a\nSELECT 1\nDELETE FROM b")
    ).toEqual(["DROP TABLE a", "DELETE FROM b without WHERE"]);
  });
});
