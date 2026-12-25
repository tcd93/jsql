import * as vscode from "vscode";
import { getVscodeSqlAccessToken } from "../../../auth/VscodeSqlAuthentication";
import {
  ConnectionProfile,
  ReturnPayload,
  SqlServerConnectionProfile,
  SyncQueryResult,
  StreamingCallbacks,
  SchemaField,
  StreamingDataResult,
  StreamingCompleteResult,
  StreamingMessage,
} from "../../../types";
import {
  ConnectionProfileService,
  getContext,
  getService,
  OutputService,
} from "../../index";
import { SqlServerBridgeClient } from "../bridge/SqlServerBridgeClient";
import { ConnectionService } from "../index";

export class SqlServerService extends ConnectionService {
  private readonly bridgeClient: SqlServerBridgeClient;
  private readonly streamingCallbacks = new Map<string, StreamingCallbacks>();
  // Kept in memory only; holds promises so that concurrent queries share one prompt.
  private readonly passwords = new Map<string, Promise<string | undefined>>();

  constructor() {
    super();
    this.bridgeClient = new SqlServerBridgeClient({
      extensionPath: getContext().extensionPath,
      outputLogger: getService(OutputService),
    });
    this.setupMessageHandlers();
  }

  private setupMessageHandlers(): void {
    this.bridgeClient.on("streaming", (message: StreamingMessage) => {
      this.handleStreamingMessage(message);
    });
  }

  private handleStreamingMessage(message: StreamingMessage): void {
    if (!message.queryId) {
      return;
    }

    const callbacks = this.streamingCallbacks.get(message.queryId);
    if (!callbacks) {
      return;
    }

    try {
      switch (message.event) {
        case "schema":
          if (
            message.data &&
            typeof message.data === "object" &&
            "schema" in message.data
          ) {
            callbacks.onSchema(
              (message.data as { schema: SchemaField[] }).schema,
            );
          }
          break;
        case "data":
          if (
            message.data &&
            typeof message.data === "object" &&
            "rows" in message.data
          ) {
            const data = message.data as StreamingDataResult;
            callbacks.onData(data);
          }
          break;
        case "complete":
          if (message.data && typeof message.data === "object") {
            const summary = message.data as StreamingCompleteResult;
            callbacks.onComplete(summary);
          }
          this.streamingCallbacks.delete(message.queryId);
          break;
        case "error":
          if (
            message.data &&
            typeof message.data === "object" &&
            "error" in message.data
          ) {
            const error = message.data as { error: string };
            callbacks.onError(error.error);
          }
          this.streamingCallbacks.delete(message.queryId);
          break;
        case "info":
          if (typeof message.data === "string") {
            callbacks.onInfo(message.data);
          } else if (
            message.data &&
            typeof message.data === "object" &&
            "message" in message.data
          ) {
            callbacks.onInfo(
              String((message.data as { message: unknown }).message),
            );
          }
          break;
      }
    } catch (error) {
      console.error(
        `[SqlServerService] Error handling streaming message: ${error}`,
      );
    }
  }

  public dispose(): void {
    this.bridgeClient.removeAllListeners();
    this.streamingCallbacks.clear();
    this.passwords.clear();
    this.bridgeClient.dispose();
  }

  cancelQuery(queryId: string): void {
    this.streamingCallbacks.delete(queryId);

    this.bridgeClient
      .sendRequest("cancelQuery", {
        queryId,
      })
      .catch((error) => {
        console.error(`Failed to cancel query ${queryId}:`, error);
      });
  }

  public async closeConnection(
    profile: ConnectionProfile,
    context: vscode.TextDocument,
  ): Promise<void> {
    const connectionName = this.getConnectionName(profile, context);
    const response = await this.bridgeClient.sendRequest("closeConnection", {
      connectionName,
    });
    if (!response) {
      throw new Error("No response from bridge");
    }
    if (response.$type === "closeConnection" && response.error) {
      console.error(
        `Failed to close connection ${connectionName}: ${response.error.message}`,
      );
      throw new Error(response.error.message);
    }
  }

  /**
   * MSSQL doesn't share saved passwords, so ask for one once per server and login.
   */
  private async getPassword(
    key: string,
    profile: SqlServerConnectionProfile,
  ): Promise<string> {
    let pending = this.passwords.get(key);
    if (!pending) {
      pending = Promise.resolve(
        vscode.window.showInputBox({
          title: `JSQL: Password for ${profile.username} on ${profile.host}`,
          prompt: "MSSQL doesn't share saved passwords. Kept until VS Code closes.",
          password: true,
          ignoreFocusOut: true,
        }),
      );
      this.passwords.set(key, pending);
    }
    const password = await pending;
    if (password === undefined) {
      throw new Error("A password is required for this SQL login.");
    }
    return password;
  }

  private allowsMultipleQueries(): boolean {
    return vscode.workspace
      .getConfiguration("jSql")
      .get("multipleActiveResultSets", false);
  }

  /**
   * shortcut: after the setting changes, the previous connection stays open until VS Code closes,
   * close it here if servers run out of connections
   */
  protected getConnectionName(
    ...args: Parameters<ConnectionService["getConnectionName"]>
  ): string {
    const name = super.getConnectionName(...args);
    return this.allowsMultipleQueries() ? `${name}-mars` : name;
  }

  /**
   * Servers without a certificate of their own, such as most local ones, can't be verified
   */
  private async askToTrustServer(
    profile: SqlServerConnectionProfile,
  ): Promise<boolean> {
    // Strict encryption always verifies the certificate
    if (profile.trustServerCertificate || profile.encrypt === "Strict") {
      return false;
    }
    const trust = "Trust This Server";
    const answer = await vscode.window.showWarningMessage(
      `JSQL can't verify the certificate of "${profile.host}".`,
      {
        modal: true,
        detail:
          "This is normal for a local or test server. Otherwise, someone could be pretending to be this server to get your password and data.",
      },
      trust,
    );
    if (answer !== trust) {
      return false;
    }
    profile.trustServerCertificate = true;
    await getService(ConnectionProfileService).updateSaved(profile, {
      trustServerCertificate: true,
    });
    return true;
  }

  private async sendLogin(
    method: "getTenant" | "createConnection",
    profile: SqlServerConnectionProfile,
    params?: Record<string, unknown>,
  ): Promise<ReturnPayload> {
    const send = (): Promise<ReturnPayload | null> =>
      this.bridgeClient.sendRequest(method, { ...profile, ...params });
    let response = await send();
    if (
      response?.error?.code === "UNTRUSTED_CERTIFICATE" &&
      (await this.askToTrustServer(profile))
    ) {
      response = await send();
    }
    if (!response) {
      throw new Error("No response from bridge");
    }
    if (response.error) {
      throw new Error(response.error.message);
    }
    return response;
  }

  /** The Microsoft Entra tenant that the server names during login */
  private async getTenant(
    profile: SqlServerConnectionProfile,
  ): Promise<string | undefined> {
    const response = await this.sendLogin("getTenant", profile);
    const tenantId =
      response.$type === "getTenant" ? response.tenantId : undefined;
    this.logEntra(`${profile.host} uses tenant ${tenantId ?? "unknown"}`);
    if (tenantId) {
      await getService(ConnectionProfileService).updateSaved(profile, {
        tenantId,
      });
    }
    return tenantId;
  }

  private logEntra(message: string): void {
    getService(OutputService).writeToOutput(`[Entra] ${message}`);
  }

  async createConnectionPool(
    profile: SqlServerConnectionProfile,
    context?: vscode.TextDocument,
  ): Promise<void> {
    const connectionName = this.getConnectionName(profile, context);
    const passwordKey = JSON.stringify([
      profile.host,
      profile.port,
      profile.username,
    ]);

    try {
      let accessToken: string | undefined;
      let password = profile.password;
      if (profile.authentication === "Sql Password" && !password) {
        password = await this.getPassword(passwordKey, profile);
      }
      if (profile.authentication === "Active Directory Interactive") {
        // VS Code can't find the tenant, and refuses personal accounts without it
        if (!profile.tenantId?.trim()) {
          profile.tenantId = await this.getTenant(profile);
        }
        this.logEntra(`Signing in with tenant ${profile.tenantId ?? "unknown"}`);
        const credentials = await getVscodeSqlAccessToken(
          profile,
          vscode.authentication,
        );
        accessToken = credentials.accessToken;
      }
      await this.sendLogin("createConnection", profile, {
        connectionName,
        password,
        multipleActiveResultSets: this.allowsMultipleQueries(),
        ...(accessToken ? { accessToken } : {}),
      });
    } catch (err) {
      // Ask again next time: the password may be missing or wrong.
      this.passwords.delete(passwordKey);
      console.error(
        `Error creating connection pool for ${connectionName}:`,
        err,
      );
      throw err;
    }
  }

  async executeQuery(
    queryId: string,
    query: string,
    profile: SqlServerConnectionProfile,
    context?: vscode.TextDocument,
  ): Promise<SyncQueryResult> {
    await this.createConnectionPool(profile, context);
    const connectionName = this.getConnectionName(profile, context);
    const response = await this.bridgeClient.sendRequest("executeQuery", {
      connectionName,
      query,
      queryId,
    });
    if (!response) {
      throw new Error("No response from bridge");
    }
    if (response.error) {
      throw new Error(response.error.message);
    }
    if (response.$type !== "executeQuery") {
      throw new Error("Unexpected response type from bridge");
    }
    return {
      schema: response.schema,
      data: response.data,
    };
  }

  async executeStreamingQuery(
    queryId: string,
    query: string,
    profile: SqlServerConnectionProfile,
    callbacks: StreamingCallbacks,
    context?: vscode.TextDocument,
  ): Promise<CallableFunction> {
    await this.createConnectionPool(profile, context);
    const connectionName = this.getConnectionName(profile, context);

    this.streamingCallbacks.set(queryId, callbacks);

    // `sendRequest` is blocking, we don't want to await it here
    this.bridgeClient
      .sendRequest("executeStreamingQuery", {
        connectionName,
        query,
        queryId,
      })
      .then((response) => {
        // Errors of the query itself come as a streaming message
        if (response?.error) {
          throw new Error(response.error.message);
        }
      })
      .catch((error: Error) => {
        console.error(`Failed to execute streaming query ${queryId}: ${error}`);
        // Already gone if the query was cancelled, or has reported its own end
        const pending = this.streamingCallbacks.get(queryId);
        this.streamingCallbacks.delete(queryId);
        pending?.onError(error.message);
      });

    return async () => {
      this.cancelQuery(queryId);
    };
  }
}
