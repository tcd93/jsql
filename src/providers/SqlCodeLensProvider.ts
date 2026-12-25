import * as vscode from "vscode";
import {
  StatusBarService,
  ConnectionService,
  ConnectionProfileService,
  OutputService,
  getService,
  QueryStateManager,
} from "../services";
import { ConnectionProfile } from "../types";
import { getPrefix, QueryPosition, splitSqlQueries } from "../utils";

export type ExecuteQueryCallback = (
  queryId: string,
  queryText: string,
  document: vscode.TextDocument,
  selection?: vscode.Selection,
  connectionProfile?: ConnectionProfile,
  prefix?: string
) => Promise<unknown>;

/** Text to run, with its position in the document */
type RunTarget = Pick<QueryPosition, "query" | "startPosition" | "endPosition"> & {
  prefix: string;
};

/**
 * The command is only set in `resolveCodeLens`, when the lens becomes visible; VS Code doesn't call
 * that for a lens that already has one.
 */
class QueryCodeLens extends vscode.CodeLens {
  constructor(
    /** Lenses on a line share it, as VS Code sorts them by its start */
    range: vscode.Range,
    public readonly pendingCommand: vscode.Command,
    public readonly queryRange: vscode.Range
  ) {
    super(range);
  }
}

export class SqlCodeLensProvider implements vscode.CodeLensProvider {
  private readonly _onDidChangeCodeLenses = new vscode.EventEmitter<void>();
  public readonly onDidChangeCodeLenses = this._onDidChangeCodeLenses.event;

  private readonly statusBarService: StatusBarService;
  private readonly connectionService: ConnectionService;
  private readonly connectionProfileService: ConnectionProfileService;
  private readonly outputService: OutputService;
  private readonly queryStateManager: QueryStateManager;

  private mssqlAvailable = false;

  constructor(
    private readonly executeQuery: ExecuteQueryCallback,
    context: vscode.ExtensionContext
  ) {
    this.statusBarService = getService(StatusBarService);
    this.connectionProfileService = getService(ConnectionProfileService);
    this.connectionService = getService(ConnectionService);
    this.outputService = getService(OutputService);
    this.queryStateManager = getService(QueryStateManager);

    this.connectionProfileService
      .isMssqlExtensionAvailable()
      .then((available) => {
        this.mssqlAvailable = available;
        // The lenses may be shown already, without "Custom Connection"
        this.refresh();
      });

    // Register command for running queries from CodeLens
    context.subscriptions.push(
      vscode.commands.registerCommand(
        "jSql.executeQueryFromCodeLens",
        (
          queryText: string,
          documentUri: string,
          startPosition: number,
          endPosition: number,
          prefix: string
        ) => {
          const document = vscode.workspace.textDocuments.find(
            (doc) => doc.uri.toString() === documentUri
          );
          if (!document) {
            return;
          }
          const selection = new vscode.Selection(
            document.positionAt(startPosition),
            document.positionAt(endPosition)
          );

          this.executeQueryFromCodeLens(
            queryText,
            documentUri,
            selection,
            prefix
          );
        }
      )
    );

    // Register command for selecting connection and running query from CodeLens
    context.subscriptions.push(
      vscode.commands.registerCommand(
        "jSql.selectConnectionAndRunQuery",
        (
          queryText: string,
          documentUri: string,
          prioritizeMssqlExtension = true,
          startPosition: number,
          endPosition: number,
          prefix: string
        ) => {
          this.selectConnectionAndRunQuery(
            queryText,
            documentUri,
            prioritizeMssqlExtension,
            startPosition,
            endPosition,
            prefix
          );
        }
      )
    );

    context.subscriptions.push(
      vscode.commands.registerCommand("jSql.cancelQuery", (queryId: string) =>
        this.cancelQuery(queryId)
      )
    );
  }

  /**
   * Trigger a refresh of CodeLenses on this provider
   */
  refresh(): void {
    this._onDidChangeCodeLenses.fire();
  }

  /**
   * Execute query with the active connection
   */
  private async executeQueryFromCodeLens(
    queryText: string,
    documentUri: string,
    selection: vscode.Selection,
    prefix: string,
    connectionProfile?: ConnectionProfile
  ): Promise<void> {
    // Find the document by URI
    const document = vscode.workspace.textDocuments.find(
      (doc) => doc.uri.toString() === documentUri
    );

    if (!document) {
      this.outputService.showWarning("Document not found");
      return;
    }

    await this.executeQuery(
      crypto.randomUUID(),
      queryText,
      document,
      selection,
      connectionProfile,
      prefix
    );
  }

  /**
   * Select a connection and run the query
   */
  private async selectConnectionAndRunQuery(
    queryText: string,
    documentUri: string,
    prioritizeMssqlExtension = true,
    startPosition: number,
    endPosition: number,
    prefix: string
  ): Promise<void> {
    const document = vscode.workspace.textDocuments.find(
      (doc) => doc.uri.toString() === documentUri
    );

    if (!document) {
      this.outputService.showWarning(
        "Document not found in selectConnectionAndRunQuery, aborting."
      );
      return;
    }

    // Show connection selection popup
    const selectedProfile = await this.statusBarService.showConnectionPopup(
      prioritizeMssqlExtension
    );
    if (!selectedProfile) {
      return; // User cancelled the selection
    }

    // Test the connection before using it
    try {
      const connectionSuccessful = await this.connectionService.testConnection(
        selectedProfile,
        document
      );

      if (!connectionSuccessful) {
        throw new Error("Connection test failed - no valid response received");
      }
    } catch (error) {
      this.outputService.showError(
        `Failed to connect to ${selectedProfile.name}: ${
          error instanceof Error ? error.message : "Unknown error"
        }`
      );
      return;
    }

    const selection = new vscode.Selection(
      document.positionAt(startPosition),
      document.positionAt(endPosition)
    );

    // Execute the query with the selected connection profile
    this.executeQueryFromCodeLens(
      queryText,
      documentUri,
      selection,
      prefix,
      selectedProfile
    );
  }

  private cancelQuery(queryId: string): void {
    this.queryStateManager.cancelQuery(queryId);
  }

  async provideCodeLenses(
    document: vscode.TextDocument,
    token: vscode.CancellationToken
  ): Promise<vscode.CodeLens[]> {
    // Check if CodeLens is enabled in settings
    const codeLensEnabled = vscode.workspace
      .getConfiguration("jSql.codeLens")
      .get<boolean>("enabled", true);

    if (!codeLensEnabled || document.languageId !== "sql") {
      return [];
    }

    // Check cancellation token early
    if (token.isCancellationRequested) {
      return [];
    }

    const text = document.getText();
    if (!text.trim()) {
      return [];
    }

    // This must be fast - under 20ms even for large file - otherwise VSCode will lag
    const lines = new Map<number, QueryPosition[]>();
    for (const query of splitSqlQueries(text)) {
      const { line } = document.positionAt(query.startPosition);
      lines.set(line, [...(lines.get(line) ?? []), query]);
    }

    return [...lines.values()].flatMap((queries) =>
      this.createLineLenses(document, text, queries)
    );
  }

  /** Lenses for the queries that start on the same line */
  private createLineLenses(
    document: vscode.TextDocument,
    text: string,
    queries: QueryPosition[]
  ): vscode.CodeLens[] {
    const { startPosition } = queries[0];
    const { endPosition } = queries[queries.length - 1];
    const line: RunTarget = {
      query: text.slice(startPosition, endPosition),
      startPosition,
      endPosition,
      prefix: getPrefix(queries),
    };
    const toRange = (target: RunTarget): vscode.Range =>
      new vscode.Range(
        document.positionAt(target.startPosition),
        document.positionAt(target.endPosition)
      );
    const range = toRange(line);
    const uri = document.uri.toString();

    const createRunLens = (
      title: string,
      tooltip: string,
      target = line
    ): vscode.CodeLens =>
      new QueryCodeLens(
        range,
        {
          title,
          command: "jSql.executeQueryFromCodeLens",
          tooltip,
          arguments: [
            target.query,
            uri,
            target.startPosition,
            target.endPosition,
            target.prefix,
          ],
        },
        toRange(target)
      );
    const createConnectLens = (
      title: string,
      tooltip: string,
      prioritizeMssql: boolean
    ): vscode.CodeLens =>
      new QueryCodeLens(
        range,
        {
          title,
          command: "jSql.selectConnectionAndRunQuery",
          tooltip,
          arguments: [
            line.query,
            uri,
            prioritizeMssql,
            startPosition,
            endPosition,
            line.prefix,
          ],
        },
        range
      );

    if (queries.length > 1) {
      return [
        createRunLens("▶ Run line", "Run all queries on this line together"),
        ...queries.map((query, index) =>
          createRunLens(`▶ ${index + 1}`, query.query, {
            ...query,
            prefix: getPrefix([query]),
          })
        ),
        createConnectLens(
          "🔗 Run@DB",
          "Select a different database connection to run this line",
          true
        ),
      ];
    }

    const lenses = [
      createRunLens(
        "▶ Run (Shift+↵)",
        'Execute this query with the active connection (if MSSQL extension is installed and connected, this will "borrow" its setting)'
      ),
      createConnectLens(
        "🔗 Run@DB",
        "Select a different database connection to run this query",
        true
      ),
    ];
    if (this.mssqlAvailable) {
      lenses.push(
        createConnectLens(
          "🛠️ Custom Connection",
          "Configure and use a custom J-SQL connection for this query",
          false
        )
      );
    }
    return lenses;
  }

  resolveCodeLens(
    codeLens: QueryCodeLens,
    _: vscode.CancellationToken
  ): vscode.ProviderResult<vscode.CodeLens> {
    const { pendingCommand, queryRange } = codeLens;
    const running = [...this.queryStateManager.queryStates.values()].find(
      ({ selection, status }) =>
        status === "running" && selection?.isEqual(queryRange)
    );

    // While its query runs, change the run CodeLens to "Cancel" and don't resolve the others
    if (!running) {
      codeLens.command = pendingCommand;
    } else if (pendingCommand.command === "jSql.executeQueryFromCodeLens") {
      codeLens.command = {
        title: "✖ Cancel",
        command: "jSql.cancelQuery",
        tooltip: "Cancel this running query",
        arguments: [running.queryId],
      };
    }

    return codeLens;
  }
}
