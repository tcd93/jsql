import * as vscode from "vscode";
import {
  PostgreSqlConnectionProfile,
  SqlServerConnectionProfile,
} from "../../types";
import { ConnectionProfileService, getService } from "../index";

/**
 * Servers without a certificate of their own, such as most local ones, can't be verified
 */
export async function askToTrustServer(
  profile: SqlServerConnectionProfile | PostgreSqlConnectionProfile,
): Promise<boolean> {
  // Strict encryption always verifies the certificate
  if (
    profile.trustServerCertificate ||
    ("encrypt" in profile && profile.encrypt === "Strict")
  ) {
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
