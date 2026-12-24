import * as vscode from "vscode";
import { getService } from "..";
import { DatabaseProvider, SqlServerConnectionProfile } from "../../types";
import { parseEncryptOption } from "../../utils/encryptOption";
import { OutputService } from "../OutputService";

/**
 *  The saved profiles in the MSSQL extension are stored in the workspace configuration under "mssql.connections".
 **/
interface MssqlSavedConnectionProfile {
  readonly id: string;
  readonly user?: string;
  readonly email?: string;
  readonly tenantId?: string;
  readonly database?: string;
  readonly applicationName?: string;
  readonly applicationIntent?: "ReadWrite" | "ReadOnly";
  readonly connectTimeout?: number;
  readonly commandTimeout?: number;
  readonly encrypt?: string | boolean;
  readonly trustServerCertificate?: boolean;
  readonly profileName?: string;
  readonly server?: string;
  readonly port?: number;
  readonly authenticationType?:
    | "SqlPassword"
    | "IntegratedSecurity"
    | "AzureMFA"
    | "AzureMFAAndUser"
    | "AzureMFAAndServicePrincipal"
    | "AzureMFAAndCertificate"
    | "AzureMFAAndAccessToken"
    | "ActiveDirectoryInteractive"
    | "ActiveDirectoryDefault";
}

// Uses the public MSSQL shared-connections API (version 1).
interface MssqlSharedConnectionsApi {
  authenticationProviderId: string;
  getActiveEditorConnectionId(accessToken: string): Promise<string | undefined>;
  getConnectionString(
    accessToken: string,
    connectionId: string,
  ): Promise<string | undefined>;
  onDidChangeActiveEditorConnection: vscode.Event<void>;
}

interface MssqlExtensionApi {
  getSharedConnectionsApi(version: 1): MssqlSharedConnectionsApi;
}

interface MssqlConnectionSession {
  api: MssqlSharedConnectionsApi;
  accessToken: string;
}

export class MssqlExtensionService extends vscode.Disposable {
  private readonly mssqlApi: Promise<MssqlSharedConnectionsApi | undefined>;
  private readonly outputService: OutputService;
  private readonly activeConnectionChangedEmitter = new vscode.EventEmitter<
    SqlServerConnectionProfile | undefined
  >();
  private readonly connectionChangeSubscription: vscode.Disposable[] = [];
  private isDisposed = false;
  private accessWarningShown = false;
  private cancelPendingChoice?: () => void;

  public readonly onDidChangeActiveConnection =
    this.activeConnectionChangedEmitter.event;

  constructor() {
    super(() => this.dispose());
    this.outputService = getService(OutputService);
    this.mssqlApi = this.initialize();
  }

  public dispose(): void {
    this.isDisposed = true;
    this.connectionChangeSubscription.forEach((subscription) =>
      subscription.dispose(),
    );
    this.connectionChangeSubscription.length = 0;
    this.activeConnectionChangedEmitter.dispose();
  }

  private async initialize(): Promise<MssqlSharedConnectionsApi | undefined> {
    try {
      const mssqlExtension =
        vscode.extensions.getExtension<MssqlExtensionApi>("ms-mssql.mssql");

      if (mssqlExtension) {
        const extensionApi = mssqlExtension.isActive
          ? mssqlExtension.exports
          : await mssqlExtension.activate();
        const sharedConnectionsApi = extensionApi.getSharedConnectionsApi(1);
        if (this.isDisposed) {
          return undefined;
        }
        this.connectionChangeSubscription.push(
          sharedConnectionsApi.onDidChangeActiveEditorConnection(() =>
            this.publishActiveConnection(),
          ),
        );
        this.outputService.writeToOutput("MSSQL extension is active.", "INFO");
        return sharedConnectionsApi;
      } else {
        this.outputService.writeToOutput(
          "MSSQL extension is not installed.",
          "INFO",
        );
        return undefined;
      }
    } catch (error) {
      this.outputService.writeToOutput(
        `MSSQL extension not found or failed to initialize: ${error}`,
        "INFO",
      );
      return undefined;
    }
  }

  private async publishActiveConnection(): Promise<void> {
    // MSSQL rejects lookups without an active text editor, e.g. while its connection dialog has focus.
    if (!vscode.window.activeTextEditor) {
      return;
    }
    let profile: SqlServerConnectionProfile | undefined;
    try {
      profile = await this.getCurrentConnection();
    } catch (error) {
      this.outputService.showError(
        `JSQL cannot use the active MSSQL connection: ${error}`,
      );
    }
    // Also fires after a failure, so queries don't keep using the previous connection.
    this.activeConnectionChangedEmitter.fire(profile);
  }

  /**
   * Without consent VS Code returns no session and no error, so tell the user once per lapse.
   */
  private async warnAccessMissing(): Promise<void> {
    if (this.accessWarningShown) {
      return;
    }
    this.accessWarningShown = true;
    const message = "JSQL needs your permission to use MSSQL connections.";
    this.outputService.writeToOutput(message, "WARNING");
    const allow = "Allow Access";
    if ((await vscode.window.showWarningMessage(message, allow)) !== allow) {
      return;
    }
    try {
      if (await this.getConnectionSession(undefined, true)) {
        await this.publishActiveConnection();
      }
    } catch (error) {
      this.outputService.writeToOutput(
        `MSSQL connection access was not granted: ${error}`,
        "WARNING",
      );
    }
  }

  public async isExtensionAvailable(): Promise<boolean> {
    return (await this.mssqlApi) !== undefined;
  }

  /**
   * Use the MSSQL connection picker and return the selected active-editor profile.
   * @returns Selected connection profile or undefined if none selected or MSSQL extension not available
   */
  public async showConnectionPopup(): Promise<
    SqlServerConnectionProfile | undefined
  > {
    if (!(await this.isExtensionAvailable())) {
      return undefined;
    }
    const api = await this.mssqlApi;
    if (!api) {
      this.outputService.writeToOutput(
        "MSSQL extension API not available",
        "INFO",
      );
      return undefined;
    }

    const editor = vscode.window.activeTextEditor;
    if (editor?.document.languageId !== "sql") {
      this.outputService.writeToOutput(
        "Open a SQL editor to choose an MSSQL connection.",
        "INFO",
      );
      return undefined;
    }

    try {
      const session = await this.getConnectionSession(api, true);
      if (!session) {
        return undefined;
      }

      const profile = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: "JSQL: Waiting for an MSSQL connection",
          cancellable: true,
        },
        (_, token) => this.waitForConnection(editor.document, token),
      );
      if (!profile) {
        this.outputService.writeToOutput(
          "No MSSQL connection was selected.",
          "INFO",
        );
      }
      return profile;
    } catch (error) {
      this.outputService.showError(
        `Error obtaining connection from MSSQL extension: ${error}`,
      );
      return undefined;
    }
  }

  /**
   * Open the MSSQL picker and wait until the document is connected.
   * `mssql.connect` returns immediately and doesn't report a dismissed picker, so the wait also
   * ends when the user cancels, moves to another editor, or starts another choice.
   */
  private async waitForConnection(
    document: vscode.TextDocument,
    token: vscode.CancellationToken,
  ): Promise<SqlServerConnectionProfile | undefined> {
    this.cancelPendingChoice?.();
    const subscriptions: vscode.Disposable[] = [];
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise((resolve, reject) => {
        const cancel = (): void => resolve(undefined);
        this.cancelPendingChoice = cancel;
        timeout = setTimeout(cancel, 120_000);
        subscriptions.push(
          token.onCancellationRequested(cancel),
          vscode.window.onDidChangeActiveTextEditor((editor) => {
            if (editor && editor.document !== document) {
              cancel();
            }
          }),
          // MSSQL disconnects before it reconnects, so skip the "no connection" event.
          this.onDidChangeActiveConnection((profile) => {
            if (profile) {
              resolve(profile);
            }
          }),
        );
        vscode.commands.executeCommand("mssql.connect").then(undefined, reject);
      });
    } finally {
      clearTimeout(timeout);
      subscriptions.forEach((subscription) => subscription.dispose());
    }
  }

  /**
   * Read the saved connections from the MSSQL extension configuration and return the matching profile for the given connection ID.
   */
  private readMssqlSavedConnection(
    connectionId: string,
  ): MssqlSavedConnectionProfile | undefined {
    try {
      const savedConnections = vscode.workspace
        .getConfiguration("mssql")
        .get<MssqlSavedConnectionProfile[]>("connections", []);

      const matched = savedConnections.find((conn) => conn.id === connectionId);
      if (!matched) {
        throw new Error(
          `No saved connection found for connection ID: ${connectionId}`,
        );
      }
      console.debug(
        `[JSQL Auth] Matched saved MSSQL connection for ID: ${matched.id}, user: ${matched.user}, email: ${matched.email}, tenantId: ${matched.tenantId}`,
      );
      return matched;
    } catch (error) {
      this.outputService.writeToOutput(
        `Failed to read saved MSSQL connections: ${error}`,
        "ERROR",
      );
      return undefined;
    }
  }

  private update(
    profile: SqlServerConnectionProfile,
    extraInfo: MssqlSavedConnectionProfile,
  ): SqlServerConnectionProfile {
    return {
      ...profile,
      username: profile.username ?? extraInfo.email ?? extraInfo.user,
      tenantId: profile.tenantId ?? extraInfo.tenantId,
      database: profile.database ?? extraInfo.database,
      applicationName: profile.applicationName ?? extraInfo.applicationName,
      applicationIntent:
        profile.applicationIntent ?? extraInfo.applicationIntent,
      connectTimeout: profile.connectTimeout ?? extraInfo.connectTimeout,
      commandTimeout: profile.commandTimeout ?? extraInfo.commandTimeout,
      encrypt: profile.encrypt ?? parseEncryptOption(extraInfo.encrypt),
      trustServerCertificate:
        profile.trustServerCertificate ?? extraInfo.trustServerCertificate,
    };
  }

  /**
   * Get connection profile from current active editor mssql extension connection.
   * This also attempts to resolve the username and tenantId from the saved connections (in workspace config file)
   * if they are not present in the connection string.
   */
  private async getCurrentConnection(): Promise<
    SqlServerConnectionProfile | undefined
  > {
    const session = await this.getConnectionSession();
    if (!session) {
      void this.warnAccessMissing();
      return undefined;
    }
    this.accessWarningShown = false;

    const connectionId = await session.api.getActiveEditorConnectionId(
      session.accessToken,
    );
    if (!connectionId) {
      return undefined;
    }

    // Sample
    // Data Source=jsql-extension-test.database.windows.net;Initial Catalog=jsql;
    // Pooling=False;Connect Timeout=30;Encrypt=True;Trust Server Certificate=True;
    // Application Name=vscode-mssql;Application Intent=ReadWrite;Command Timeout=30
    const connectionString = await session.api.getConnectionString(
      session.accessToken,
      connectionId,
    );
    if (!connectionString) {
      this.outputService.writeToOutput(
        "MSSQL did not return a connection string for the active connection.",
        "WARNING",
      );
      return undefined;
    }

    const profile = this.parse(connectionString);
    const savedConnection = this.readMssqlSavedConnection(connectionId);

    if (savedConnection) {
      return this.update(profile, savedConnection);
    }

    return profile;
  }

  private async getConnectionSession(
    api?: MssqlSharedConnectionsApi,
    promptForConsent = false,
  ): Promise<MssqlConnectionSession | undefined> {
    const sharedConnectionsApi = api ?? (await this.mssqlApi);
    if (!sharedConnectionsApi) {
      return undefined;
    }

    const session = await vscode.authentication.getSession(
      sharedConnectionsApi.authenticationProviderId,
      [],
      promptForConsent ? { createIfNone: true } : { silent: true },
    );
    return session
      ? { api: sharedConnectionsApi, accessToken: session.accessToken }
      : undefined;
  }

  private splitConnectionString(connectionString: string): Map<string, string> {
    const params: Map<string, string> = new Map<string, string>();

    connectionString.split(";").forEach((param) => {
      const trimmed = param.trim();
      if (trimmed) {
        const equalIndex = trimmed.indexOf("=");
        if (equalIndex > 0) {
          const key = trimmed.substring(0, equalIndex).trim().toLowerCase();
          const value = trimmed.substring(equalIndex + 1).trim();
          // Remove quotes from value if present
          const cleanValue = value.replace(/^["']|["']$/g, "");
          params.set(key, cleanValue);
        }
      }
    });

    return params;
  }

  private parse(connectionString: string): SqlServerConnectionProfile {
    const params = this.splitConnectionString(connectionString);

    // Extract basic connection details
    const dataSource =
      params.get("data source") ??
      params.get("server") ??
      params.get("address") ??
      params.get("addr") ??
      params.get("network address") ??
      "localhost";
    const database =
      params.get("initial catalog") ??
      params.get("database") ??
      params.get("initial database");
    const username = params.get("user id") ?? params.get("uid");
    const password = params.get("password") ?? params.get("pwd");
    const tenantId = params.get("tenant id") ?? params.get("tenantid");

    const normalizedDataSource = dataSource.trim().replace(/^tcp:/i, "");
    const commaSeparator = normalizedDataSource.lastIndexOf(",");
    const colonSeparator = normalizedDataSource.lastIndexOf(":");
    const portSeparator =
      commaSeparator > 0
        ? commaSeparator
        : colonSeparator > 0 &&
            normalizedDataSource.indexOf(":") === colonSeparator &&
            !normalizedDataSource.startsWith("[")
          ? colonSeparator
          : -1;
    const explicitPort = Number.parseInt(
      normalizedDataSource.slice(portSeparator + 1),
      10,
    );
    const host =
      portSeparator > 0 && !Number.isNaN(explicitPort)
        ? normalizedDataSource.slice(0, portSeparator).trim()
        : normalizedDataSource;
    const port =
      portSeparator > 0 && !Number.isNaN(explicitPort) ? explicitPort : 1433;

    // Extract advanced connection options
    const connectTimeoutParam =
      params.get("connect timeout") ?? params.get("connection timeout");
    const connectTimeout = connectTimeoutParam
      ? parseInt(connectTimeoutParam, 10)
      : undefined;
    const commandTimeoutParam = params.get("command timeout");
    const commandTimeout = commandTimeoutParam
      ? parseInt(commandTimeoutParam, 10)
      : undefined;
    const encrypt = parseEncryptOption(params.get("encrypt"));
    const trustServerCertificate = params.has("trust server certificate")
      ? this.parseBoolean(params.get("trust server certificate"))
      : undefined;
    const pooling = params.has("pooling")
      ? this.parseBoolean(params.get("pooling"))
      : true;
    const minPoolSizeParam = params.get("min pool size");
    const minPoolSize = minPoolSizeParam
      ? parseInt(minPoolSizeParam, 10)
      : undefined;
    const maxPoolSizeParam = params.get("max pool size");
    const maxPoolSize = maxPoolSizeParam
      ? parseInt(maxPoolSizeParam, 10)
      : undefined;
    const applicationName = params.get("application name");
    const applicationIntentValue = params
      .get("application intent")
      ?.toLowerCase();
    const applicationIntent =
      applicationIntentValue === "readonly"
        ? "ReadOnly"
        : applicationIntentValue === "readwrite"
          ? "ReadWrite"
          : undefined;
    const serverSPN = params.get("serverspn") ?? params.get("server spn");

    // Parse authentication method
    const authenticationParam = params.get("authentication");
    const integratedSecurity = params.get("integrated security");
    const trustedConnection = params.get("trusted connection");

    let authentication:
      | SqlServerConnectionProfile["authentication"]
      | undefined;

    // https://learn.microsoft.com/en-us/sql/connect/jdbc/connecting-using-azure-active-directory-authentication?view=sql-server-ver17
    if (authenticationParam) {
      switch (authenticationParam.toLowerCase()) {
        case "azuremfa":
        case "azure mfa":
        case "activedirectoryinteractive":
        case "active directory interactive":
          authentication = "Active Directory Interactive";
          break;
        case "activedirectorydefault":
        case "active directory default":
          authentication = "Active Directory Default";
          break;
        case "sqlpassword":
        case "sql password":
          authentication = "Sql Password";
          break;
        default:
          throw new Error(
            `Unsupported authentication method: ${authenticationParam}`,
          );
      }
    } else if (
      this.isEnabled(integratedSecurity) ||
      this.isEnabled(trustedConnection)
    ) {
      // Check for Windows authentication indicators
      authentication = "Integrated Security";
    } else if (!password) {
      // MSSQL Azure MFA profiles can include the account name but omit the password and auth keyword.
      authentication = vscode.workspace
        .getConfiguration("jSql")
        .get<
          "Active Directory Interactive" | "Active Directory Default"
        >("azureSqlAuthentication", "Active Directory Interactive");
    } else {
      authentication = "Sql Password";
    }

    // Create a meaningful connection name
    const authSuffix =
      authentication !== "Sql Password" ? ` (${authentication})` : "";
    const profileName = `${host}${
      database ? ` (${database})` : ""
    }${authSuffix} [MSSQL]`;

    return {
      name: profileName,
      provider: DatabaseProvider.SqlServer,
      host,
      port,
      database,
      username,
      password,
      connectTimeout,
      commandTimeout,
      encrypt,
      trustServerCertificate,
      pooling,
      minPoolSize,
      maxPoolSize,
      authentication,
      tenantId,
      applicationName,
      applicationIntent,
      serverSPN,
    };
  }

  private parseBoolean(value: string | undefined): boolean {
    return value !== undefined && /^(true|yes|sspi|1)$/i.test(value);
  }

  private isEnabled(value: string | undefined): boolean {
    return this.parseBoolean(value);
  }
}
