# JSQL Editor

A VS Code extension for Adhoc SQL query with advanced result visualization and analysis features. 

![editor](./resources/jsql-demo.gif)

Designed to **work in conjuntion Microsoft's MSSQL extension** (re-use existing connections) - think of it as a re-skin. Additionally, you can configure your own connections independently (supports SQL Server and PostgreSQL) without using _mssql_, but this extension does not come with its own language server.

## Features

### Data Streaming, Multi-Tab Results and Tab Comparison
Execute multiple queries simultaneously and view results in separate tabs with ability to cross-compare. For example, compare SQL Server data with PostgreSQL data.

### Enhanced UI
Modern interface that improves upon the standard MSSQL extension:
- Clean, responsive result tables. One tab per dataset
- Column grouping, global filtering, resizing and sorting
- Export capabilities: Excel, CSV, Markdown, Data Wrangler

### Saved Results
Results come back, with their sorting, pins and column widths, after VS Code restarts. **This writes the rows of your queries to disk, unencrypted.** Closing a result tab deletes its files, and `JSQL: Delete Saved Results` deletes all of the current project.

| Setting | Default | |
|---|---|---|
| `jSql.saveResults.enabled` | `true` | Turn off to never write results to disk |
| `jSql.saveResults.limit` | `10` | How many results to bring back, the oldest are deleted |
| `jSql.saveResults.location` | VS Code's storage | Full path of another folder |

### Smart Drill
Auto generate queries based on selected data points to explore related information quickly.

## Requirements
- VS Code 1.99.1 or higher
- For SQL Server: .NET Runtime 10.0 or higher
- Azure SQL Active Directory Interactive authentication requests SQL-resource tokens from VS Code's Microsoft sign-in, reusing an existing session when possible and prompting for sign-in or consent if needed. Active Directory Default uses the .NET credential chain.

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT License
