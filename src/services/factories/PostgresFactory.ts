import { ConnectionProfile, DatabaseProvider } from "../../types";
import { ConnectionService } from "../connection";
import { PostgresService } from "../connection/providers/PostgresService";
import { ISchemaQueryBuilder } from "../schema";
import { PostgresSchemaQueryBuilder } from "../schema/builders/PostgresSchemaQueryBuilder";
import { AbstractDatabaseFactory } from "./AbstractDatabaseFactory";

export class PostgresFactory extends AbstractDatabaseFactory {
  private readonly connectionServiceCache = new Map<
    string,
    ConnectionService
  >();
  private readonly queryBuilder = new PostgresSchemaQueryBuilder();

  getProvider(): DatabaseProvider {
    return DatabaseProvider.PostgreSQL;
  }

  dispose(): void {
    this.connectionServiceCache.forEach(service => service.dispose());
    this.connectionServiceCache.clear();
  }

  getConnectionService(
    connectionProfile: ConnectionProfile
  ): ConnectionService {
    const cacheKey = this.getCacheKey(connectionProfile);
    let service = this.connectionServiceCache.get(cacheKey);

    if (!service) {
      service = new PostgresService();
      this.connectionServiceCache.set(cacheKey, service);
    }
    return service;
  }

  getSchemaQueryBuilder(): ISchemaQueryBuilder {
    return this.queryBuilder;
  }

  protected getCacheKey(profile: ConnectionProfile): string {
    return [
      profile.provider,
      profile.host,
      profile.port,
      profile.database ?? "",
      profile.username ?? "",
      profile.password ?? "",
      "ssl" in profile && profile.ssl,
    ].join("|");
  }
}

// Register this factory when the module is loaded
AbstractDatabaseFactory.registerFactory(
  DatabaseProvider.PostgreSQL,
  async () => new PostgresFactory()
);
