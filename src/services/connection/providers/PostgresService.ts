import {
  Connection,
  Pool,
  PoolClient,
  PoolConfig,
  QueryResult,
  types,
} from "pg";
import QueryStream from "pg-query-stream";
import * as vscode from "vscode";
import {
  SyncQueryResult,
  StreamingCallbacks,
  PostgreSqlConnectionProfile,
} from "../../../types";
import { ConnectionProfileService, getService } from "../../index";
import { askToTrustServer } from "../askToTrustServer";
import { ConnectionService } from "../index";

// Parts of the driver that its types leave out
interface CancelKey {
  processID: number;
  secretKey: number;
}
interface CancelConnection extends NodeJS.EventEmitter {
  connect(port: number | undefined, host: string | undefined): void;
  requestSsl(): void;
  cancel(processID: number, secretKey: number): void;
}

interface PostgresColumnMetadata {
  name: string;
  dataTypeID: number;
  dataTypeSize: number;
  dataTypeModifier: number;
  format: string;
}

// The certificate is self-signed, from an unknown issuer, expired or for another host
const UNTRUSTED_CERTIFICATE_CODES = new Set([
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "CERT_HAS_EXPIRED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

// bool, int2, int4, oid, float4, float8 and timestamptz
const PARSED_TYPE_IDS = new Set([16, 21, 23, 26, 700, 701, 1184]);

/**
 * Keep PostgreSQL's own text for all other types. The driver would turn json and arrays into
 * objects, dates into local midnight, and drop the microseconds of timestamps.
 */
export const resultTypes = {
  getTypeParser: (
    id: number,
    format?: "text" | "binary"
  ): ((value: string) => unknown) =>
    PARSED_TYPE_IDS.has(id)
      ? types.getTypeParser(id, format)
      : (value: string): string => value,
};

export class PostgresService extends ConnectionService {
  private readonly pools: Map<string, Pool> = new Map();

  dispose(): void {
    this.pools.forEach((pool) => pool.end());
    this.pools.clear();
  }

  async closeConnection(
    profile: PostgreSqlConnectionProfile,
    context: vscode.TextDocument
  ): Promise<void> {
    const connectionName = this.getConnectionName(profile, context);
    const pool = this.pools.get(connectionName);
    if (pool) {
      await pool.end();
      this.pools.delete(connectionName);
    }
  }

  async createConnectionPool(
    profile: PostgreSqlConnectionProfile,
    context?: vscode.TextDocument
  ): Promise<void> {
    const connectionName = this.getConnectionName(profile, context);
    if (this.pools.has(connectionName)) {
      return;
    }

    try {
      const pool = new Pool(this.getConnectionConfig(profile));
      // The server closed a connection. A running query reports that itself, and the pool opens a
      // new one when needed. The pool only passes on the errors of the ones that aren't in use
      const onLost = (error: Error): void =>
        console.warn(`Lost a connection of ${connectionName}:`, error);
      pool.on("error", onLost);
      pool.on("connect", (client) => client.on("error", onLost));

      // Test the connection
      const client = await pool.connect();
      client.release();

      this.pools.set(connectionName, pool);

      // Override the end method to clean up cache
      const originalEnd = pool.end.bind(pool);
      pool.end = (async (): Promise<void> => {
        console.debug(
          `------------ Removing cache for connection: ${connectionName} ------------`
        );
        this.pools.delete(connectionName);
        return originalEnd();
      });
    } catch (err) {
      console.error(
        `Error creating connection pool for ${connectionName}:`,
        err
      );
      const { code, message } = err as { code?: string; message: string };
      if (
        UNTRUSTED_CERTIFICATE_CODES.has(code ?? "") &&
        (await askToTrustServer(profile))
      ) {
        return this.createConnectionPool(profile, context);
      }
      const isPasswordMissing = message.startsWith("SASL: ") &&
        message.includes("client password must be");
      // 28P01: the password is wrong
      if (isPasswordMissing || code === "28P01") {
        await getService(ConnectionProfileService).forgetPassword(profile);
      }
      throw isPasswordMissing
        ? new Error(`${profile.host} requires a password. Choose the connection again to enter it.`)
        : err;
    }
  }

  private getConnectionConfig(profile: PostgreSqlConnectionProfile): PoolConfig {
    return {
      host: profile.host,
      port: profile.port,
      database: profile.database,
      user: profile.username,
      password: profile.password,
      ssl: profile.ssl && {
        rejectUnauthorized: !profile.trustServerCertificate,
      },
      connectionTimeoutMillis: 60_000,
      min: 1,
      idleTimeoutMillis: 60_000,
      application_name: "jsql-extension",
      keepAlive: true,
    };
  }

  async executeQuery(
    queryId: string,
    query: string,
    profile: PostgreSqlConnectionProfile
  ): Promise<SyncQueryResult> {
    const connectionName = this.getConnectionName(profile);
    await this.createConnectionPool(profile);
    const pool = this.pools.get(connectionName);
    if (!pool) {
      throw new Error(`No pool found for connection: ${connectionName}`);
    }

    const result: QueryResult = await pool.query(query);

    return {
      schema: this.extractPostgresSchema(result),
      data: {
        rows: result.rows.map((row) => Object.values(row)),
        totalRowsSoFar: result.rowCount ?? 0,
      },
    };
  }

  async executeStreamingQuery(
    queryId: string,
    query: string,
    profile: PostgreSqlConnectionProfile,
    callbacks: StreamingCallbacks,
    context?: vscode.TextDocument
  ): Promise<CallableFunction> {
    const connectionName = this.getConnectionName(profile, context);
    await this.createConnectionPool(profile, context);
    const pool = this.pools.get(connectionName);
    if (!pool) {
      console.error(`No pool found for connection: ${connectionName}`);
      throw new Error(`No pool found for connection: ${connectionName}`);
    }

    let client: PoolClient;
    try {
      client = await pool.connect();
    } catch (err) {
      callbacks.onError(this.formatPostgresError(err));
      return () => {
        // no-op
      };
    }

    const stream = client.query(
      new QueryStream(query, [], {
        rowMode: "array",
        types: resultTypes,
        batchSize: 1000,
        highWaterMark: 1000,
      })
    );
    let totalRowsSoFar = 0;
    let schemaEmitted = false;
    let rows: unknown[][] = [];
    let isDone = false;

    const emitSchema = (): void => {
      if (!schemaEmitted && stream._result?.fields) {
        schemaEmitted = true;
        callbacks.onSchema(
          this.extractPostgresSchemaFromFields(stream._result.fields)
        );
      }
    };
    const flush = (): void => {
      if (isDone || rows.length === 0) {
        return;
      }
      callbacks.onData({ rows, batchNumber: 0, totalRowsSoFar });
      rows = [];
    };
    /** @returns false if the query already ended, as its connection can only be released once */
    const finish = (release = (): void => client.release()): boolean => {
      if (isDone) {
        return false;
      }
      isDone = true;
      client.off("error", onError);
      release();
      return true;
    };

    stream.on("data", (row: unknown[]) => {
      emitSchema();
      totalRowsSoFar++;
      // Rows that arrive together go out as one message
      if (rows.push(row) === 1) {
        setImmediate(flush);
      }
    });
    stream.on("end", () => {
      emitSchema();
      flush();
      if (finish()) {
        callbacks.onComplete({
          totalRows: totalRowsSoFar,
          totalBatches: 1,
          affectedRows: stream._result?.rowCount
            ? [stream._result.rowCount]
            : undefined,
        });
      }
    });
    const onError = (err: Error): void => {
      flush();
      if (finish()) {
        console.error(err);
        callbacks.onError(this.formatPostgresError(err));
      }
    };
    stream.on("error", onError);
    // The stream doesn't report a lost connection
    client.on("error", onError);

    return () => {
      finish(() => this.cancelOnServer(client, profile));
    };
  }

  /**
   * Closing the connection alone doesn't stop the query on the server. This sends PostgreSQL's own
   * cancel message, as pg_cancel_backend doesn't work behind a pooler, which hides the real process
   */
  private cancelOnServer(
    client: PoolClient,
    profile: PostgreSqlConnectionProfile
  ): void {
    const { processID, secretKey } = client as unknown as CancelKey;
    const { ssl, host, port } = this.getConnectionConfig(profile);
    const connection = new Connection({ ssl }) as unknown as CancelConnection;
    connection.on("error", (error) =>
      console.error("Failed to cancel the query:", error)
    );
    const send = (): void => connection.cancel(processID, secretKey);
    connection.on("connect", ssl ? (): void => connection.requestSsl() : send);
    connection.on("sslconnect", send);
    // The server closes it once it has the message. Before that, a pooler still needs the client
    connection.on("end", () => client.release(true));
    connection.connect(port, host);
  }

  private extractPostgresSchema(
    result: QueryResult
  ): { name: string; type: string }[] {
    if (!result.fields || result.fields.length === 0) {
      return [];
    }

    return this.extractPostgresSchemaFromFields(result.fields);
  }

  private extractPostgresSchemaFromFields(
    fields: PostgresColumnMetadata[]
  ): { name: string; type: string }[] {
    return fields.map((field, index) => ({
      name: field.name || `column_${index}`,
      type: this.mapPostgresTypeId(field.dataTypeID),
    }));
  }

  /**
   * Maps PostgreSQL type OIDs to human-readable type names
   * See: https://github.com/postgres/postgres/blob/master/src/include/catalog/pg_type.dat
   */
  private mapPostgresTypeId(typeId: number): string {
    const typeMap: Record<number, string> = {
      16: "bool",
      17: "bytea",
      18: "char",
      19: "name",
      20: "int8",
      21: "int2",
      22: "int2vector",
      23: "int4",
      24: "regproc",
      25: "text",
      26: "oid",
      27: "tid",
      28: "xid",
      29: "cid",
      114: "json",
      142: "xml",
      194: "pg_node_tree",
      600: "point",
      601: "lseg",
      602: "path",
      603: "box",
      604: "polygon",
      628: "line",
      700: "float4",
      701: "float8",
      702: "abstime",
      703: "reltime",
      704: "tinterval",
      705: "unknown",
      790: "money",
      829: "macaddr",
      869: "inet",
      650: "cidr",
      1000: "_bool",
      1001: "_bytea",
      1002: "_char",
      1003: "_name",
      1005: "_int2",
      1006: "_int2vector",
      1007: "_int4",
      1008: "_regproc",
      1009: "_text",
      1028: "_oid",
      1010: "_tid",
      1011: "_xid",
      1012: "_cid",
      1013: "_oidvector",
      1014: "_bpchar",
      1015: "_varchar",
      1016: "_int8",
      1017: "_point",
      1018: "_lseg",
      1019: "_path",
      1020: "_box",
      1021: "_float4",
      1022: "_float8",
      1023: "_abstime",
      1024: "_reltime",
      1025: "_tinterval",
      1027: "_polygon",
      1033: "aclitem",
      1034: "_aclitem",
      1040: "_macaddr",
      1041: "_inet",
      1042: "bpchar",
      1043: "varchar",
      1082: "date",
      1083: "time",
      1114: "timestamp",
      1115: "_timestamp",
      1182: "_date",
      1183: "_time",
      1184: "timestamptz",
      1185: "_timestamptz",
      1186: "interval",
      1187: "_interval",
      1231: "_numeric",
      1266: "timetz",
      1270: "_timetz",
      1560: "bit",
      1561: "_bit",
      1562: "varbit",
      1563: "_varbit",
      1700: "numeric",
      2950: "uuid",
      3802: "jsonb",
    };

    return typeMap[typeId] ?? `unknown(${typeId})`;
  }

  private formatPostgresError(error: unknown): string {
    if (error instanceof Error) {
      // Handle pg specific errors
      if ("code" in error && typeof error.code === "string") {
        return `PostgreSQL Error ${error.code}: ${error.message}`;
      }
      return error.message;
    }

    if (typeof error === "string") {
      return error;
    }

    if (error && typeof error === "object") {
      // Try to extract meaningful information from error object
      const errorObj = error as Record<string, unknown>;

      if (errorObj.message && typeof errorObj.message === "string") {
        return errorObj.message;
      }

      if (errorObj.code && typeof errorObj.code === "string") {
        return `PostgreSQL Error ${errorObj.code}`;
      }

      // Fallback: stringify the object but limit length
      const errorString = JSON.stringify(errorObj);
      return errorString.length > 200
        ? `${errorString.substring(0, 200)}...`
        : errorString;
    }

    return "Unknown PostgreSQL error";
  }
}
