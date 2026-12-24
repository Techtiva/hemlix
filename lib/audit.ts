import type { PoolConnection } from "mysql2/promise";
import { execute } from "./db";

export type AuditAction =
  | "login"
  | "login_failed"
  | "auth_config_changed"
  | "branding_changed"
  | "user_created"
  | "user_updated"
  | "document_uploaded"
  | "document_analysis_failed"
  | "items_changed"
  | "document_redacted"
  | "document_downloaded"
  | "document_deleted"
  | "settings_changed";

export async function logAudit(
  userId: number | null,
  documentId: string | null,
  action: AuditAction,
  details: Record<string, unknown> = {},
  ip?: string | null,
  conn?: PoolConnection,
): Promise<void> {
  const sql = "INSERT INTO audit_log (user_id, document_id, action, details, ip) VALUES (?, ?, ?, ?, ?)";
  const params = [userId, documentId, action, JSON.stringify(details), ip ?? null];
  if (conn) await conn.query(sql, params);
  else await execute(sql, params);
}

export function clientIp(req: Request): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null;
}
