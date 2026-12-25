import * as vscode from "vscode";
import { BaseEditorProvider } from "../providers/editors";
import {
  ConnectionProfile,
  DatabaseProvider,
  ConnectionStatus,
  SqlServerConnectionProfile,
} from "../types";
import { parseEncryptOption } from "../utils/encryptOption";
import { ConnectionService } from "./connection";
import { MssqlExtensionService } from "./extensions";
import { MessageService } from "./MessageService";
import { OutputService } from "./OutputService";
import { getContext, getService } from ".";

type SavedConnection = Record<string, unknown>;

export class ConnectionProfileService extends vscode.Disposable {
  private readonly connectionMap: Map<
    vscode.TextDocument,
    ConnectionProfile & {
      connectionStatus: ConnectionStatus;
    }
  > = new Map();

  private readonly mssqlExtensionService: MssqlExtensionService;
  private readonly messageService: MessageService;
  private readonly connectionService: ConnectionService;
  private readonly disposables: vscode.Disposable[] = [];

  public constructor() {
    super(() => this.dispose());
    this.mssqlExtensionService = getService(MssqlExtensionService);
    this.messageService = getService(MessageService);
    this.connectionService = getService(ConnectionService);

    this.disposables.push(
      this.mssqlExtensionService.onDidChangeActiveConnection((connection) => {
        const focusedContext =
          getService(BaseEditorProvider)?.getFocusedContext();

        if (!focusedContext) {
          return;
        }

        void this.setActiveConnection(
          focusedContext,
          connection,
          connection?.name.trim() ? "Connected" : "Disconnected",
        ).catch((error) => {
          console.error("Failed to switch the active connection:", error);
        });
      }),
    );
  }

  public dispose(): void {
    this.disposables.forEach((disposable) => disposable.dispose());
    this.disposables.length = 0;
    this.connectionMap.clear();
  }

  /**
   * Load our own extension's connection profiles from VS Code settings
   */
  public async loadProfiles(): Promise<ConnectionProfile[]> {
    try {
      const providers = this.getConfig().get("providers", {});
      const connections: ConnectionProfile[] = [];

      if (
        !providers ||
        typeof providers !== "object" ||
        Object.keys(providers).length === 0
      ) {
        console.warn("No connection providers found in settings");
        return [];
      }

      for (const [providerName, providerConfig] of Object.entries(providers)) {
        if (providerConfig && Array.isArray(providerConfig)) {
          for (const connection of providerConfig) {
            const profile = {
              name: connection.name ?? `${providerName} Connection`,
              provider: providerName as DatabaseProvider,
              host: connection.host,
              port: connection.port,
              database: connection.database,
              username: connection.username,
              authentication: connection.authentication,
              tenantId: connection.tenantId,
              serverSPN: connection.serverSPN,
              encrypt: parseEncryptOption(connection.encrypt),
              trustServerCertificate: connection.trustServerCertificate,
              ssl: connection.ssl,
            } as ConnectionProfile;
            profile.password = await getContext().secrets.get(
              this.getPasswordKey(profile),
            );
            connections.push(profile);
          }
        }
      }

      return connections;
    } catch (error) {
      console.error("Error loading connections:", error);
      return [];
    }
  }

  public async savePassword(
    connection: Pick<ConnectionProfile, "host" | "port" | "username"> & {
      provider: string;
    },
    password: string,
  ): Promise<void> {
    await getContext().secrets.store(this.getPasswordKey(connection), password);
  }

  /** Do this when the server refused it, so that JSQL asks for it again */
  public async forgetPassword(profile: ConnectionProfile): Promise<void> {
    await getContext().secrets.delete(this.getPasswordKey(profile));
  }

  /** Remember in the settings what was found out while connecting. Does nothing for a connection of MSSQL */
  public async updateSaved(
    profile: ConnectionProfile,
    changes: Pick<
      SqlServerConnectionProfile,
      "trustServerCertificate" | "tenantId"
    >,
  ): Promise<void> {
    const config = this.getConfig();
    const saved = config.inspect<Record<string, unknown>>("providers");
    const scopes = [
      [vscode.ConfigurationTarget.Global, saved?.globalValue],
      [vscode.ConfigurationTarget.Workspace, saved?.workspaceValue],
      [vscode.ConfigurationTarget.WorkspaceFolder, saved?.workspaceFolderValue],
    ] as const;

    for (const [target, value] of scopes) {
      // A copy, because settings can't be changed in place
      const providers = JSON.parse(JSON.stringify(value ?? {})) as Record<
        string,
        SavedConnection[] | undefined
      >;
      const connection = providers[profile.provider]?.find(
        ({ name, host }) => name === profile.name && host === profile.host,
      );
      if (connection) {
        Object.assign(connection, changes);
        try {
          await config.update("providers", providers, target);
        } catch (error) {
          getService(OutputService).showError(
            `JSQL could not update your saved connections: ${error}`,
          );
        }
      }
    }
  }

  private getConfig(): vscode.WorkspaceConfiguration {
    return vscode.workspace.getConfiguration(
      "jSql",
      vscode.workspace.workspaceFolders?.[0]?.uri,
    );
  }

  private getPasswordKey(
    connection: Parameters<typeof this.savePassword>[0],
  ): string {
    const { provider, host, port, username } = connection;
    return `jSql.password:${JSON.stringify([provider, host, port, username])}`;
  }

  public async setActiveConnection(
    context: vscode.TextDocument,
    connection: ConnectionProfile | undefined,
    connectionStatus: ConnectionStatus,
  ): Promise<void> {
    const currentConnection = this.connectionMap.get(context);
    if (!currentConnection) {
      return;
    }
    const isDisconnected =
      !connection?.name.trim() ||
      connection?.provider === DatabaseProvider.None;
    const disconnectedConnection: ConnectionProfile = {
      name: "",
      provider: DatabaseProvider.None,
      host: "",
      port: 0,
    };
    const nextConnection =
      !isDisconnected && connection ? connection : disconnectedConnection;
    const connectionChanged = currentConnection.name !== nextConnection.name;
    if (
      connectionChanged &&
      currentConnection.provider !== DatabaseProvider.None
    ) {
      try {
        await this.connectionService.closeConnection(
          currentConnection,
          context,
        );
      } catch (error) {
        console.error("Failed to close the previous connection:", error);
      }
    }

    this.connectionMap.set(context, {
      ...nextConnection,
      connectionStatus: isDisconnected ? "Disconnected" : connectionStatus,
    });

    // Fire connection changed event when the active connection changes.
    // We separated MSSQL's autocomplete responsibilities from schema fetching
    // so always emit the event when the connection actually changes.
    if (connectionChanged) {
      this.messageService.invoke({
        type: "ext.connectionChanged",
        payload: {
          profile: isDisconnected ? undefined : nextConnection,
          status: isDisconnected ? "Disconnected" : connectionStatus,
        },
      });
    }
  }

  public async getActiveConnection(
    context: vscode.TextDocument,
  ): Promise<ConnectionProfile | undefined> {
    return this.connectionMap.get(context);
  }

  public getConnectionStatus(
    context: vscode.TextDocument,
  ): ConnectionStatus | undefined {
    return this.connectionMap.get(context)?.connectionStatus;
  }

  public registerContext(context: vscode.TextDocument): void {
    if (!this.connectionMap.has(context)) {
      // Initialize with no connection profile but with default status
      this.connectionMap.set(context, {
        name: "",
        provider: DatabaseProvider.None,
        host: "",
        port: 0,
        connectionStatus: "Disconnected",
      });
    }
  }

  public removeContext(context: vscode.TextDocument): void {
    this.connectionMap.delete(context);
  }

  public isMssqlExtensionAvailable(): Promise<boolean> {
    return this.mssqlExtensionService.isExtensionAvailable();
  }
}
