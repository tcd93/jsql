# JSQL Editor

**A better results panel for SQL in VS Code.** Run a query, then group it, total it, search it or compare it with another result, without writing more SQL or exporting to Excel.

![Running a query, grouping it, comparing two results and drilling into a value](./resources/jsql-demo.gif)

JSQL works **alongside Microsoft's MSSQL extension** and uses the connections you already have there. No MSSQL extension? Set up your own connection to **SQL Server**, **Azure SQL** or **PostgreSQL**.

## Why JSQL

### Compare two results
Did the migration change anything? Does staging match production? Run both queries, click **Compare**, and see only the rows that were changed, added or removed, with old and new values side by side. The results can come from different servers, even SQL Server and PostgreSQL.

### Answer the next question without a new query
- **Group** by dragging a column header, and expand the groups you care about
- **Total** any column: sum, average, median, count, unique count and more
- **Search** all columns at once, sort, pin, resize and reorder

### Large results stay useful
Sort, search, group and compare **all** the rows you loaded. JSQL has no row limit for these, and it doesn't cut off long values. By default, the MSSQL extension turns off sorting and filtering above 5,000 rows, and cuts values after 65,535 characters.

Tested with 500,000 rows. Results are kept in memory, so the real limit is your computer.

### Start reading before the query ends
Rows show up while the query is still running. Every result set gets its own tab, named after its table, and you can rename it.

### Follow a value with Smart Drill
Select a customer id, pick a table that has the same column, and JSQL writes the query for you. *(SQL Server)*

### Pick up where you left off
Your latest results come back after a restart, with their sorting, pins and column widths. See [Saved results](#saved-results) for what is stored.

### Take the data with you
Export what you see, sorted and filtered, to **Excel**, **CSV** or **Data Wrangler**, or copy it as a **Markdown** table. You can also copy a column as an `IN (...)` list.

### Fewer accidents
JSQL asks before it runs `DROP`, `TRUNCATE`, or an `UPDATE` or `DELETE` without a `WHERE`.

## Get started

1. Install **JSQL Editor** from the Extensions view.
2. Open a `.sql` file. If you use the MSSQL extension, connect as usual.
3. Press `Shift+Enter`, or click **▶ Run** above a query.

To run one query somewhere else, click **🔗 Run@DB** above it and choose another connection.

JSQL suggests tables and columns, but it is not a full language server. For complete IntelliSense, use it together with the MSSQL extension.

## Requirements

- VS Code 1.140.1 or later
- For SQL Server and Azure SQL: [.NET Runtime 10.0](https://dotnet.microsoft.com/download/dotnet/10.0) or later

<details>
<summary>Azure SQL sign-in</summary>

- **Active Directory Interactive** uses VS Code's Microsoft sign-in. It reuses your existing session when possible, and asks you to sign in or consent if needed.
- **Active Directory Default** uses the .NET credential chain.

Choose the one to use when a connection doesn't say with `jSql.azureSqlAuthentication`.
</details>

## Run queries at the same time

By default, a file runs one query at a time on SQL Server. Turn on `jSql.multipleActiveResultSets` to run several at once. Large results from remote servers, such as Azure, then load much slower.

## Connections without the MSSQL extension

Choose **Create new connection...** in the connection picker. For SQL Server and Azure SQL, choose how to sign in:

- **SQL login**. The password is kept in VS Code's secret storage.
- **Windows account**
- **Microsoft Entra**: your Microsoft account, with MFA if your company requires it
- **Microsoft Entra Default**: an existing sign-in, such as the one of the Azure CLI (`az login`)

For **Microsoft Entra**, JSQL asks the server which tenant it uses, so personal and guest accounts work too.

For PostgreSQL, choose **SSL** if the server is not on your own computer. Most cloud servers require it. For a connection you already have, set `"ssl": true` in the `jSql.providers` setting.

## Saved results

> **Results are saved to your disk without encryption.** If you work with sensitive data, turn this off with `jSql.saveResults.enabled`.

Closing a result tab deletes its files. **JSQL: Delete Saved Results** deletes all of the current project.

| Setting | Default | |
|---|---|---|
| `jSql.saveResults.enabled` | `true` | Turn off to never write results to disk |
| `jSql.saveResults.limit` | `10` | How many results to bring back. The oldest are deleted |
| `jSql.saveResults.location` | VS Code's storage | Full path of another folder |

## Contributing

Found a bug or missing something? [Open an issue](https://github.com/tcd93/jsql/issues) or send a pull request.

## License

[MIT](./LICENSE)
