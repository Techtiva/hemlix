import { errorResponse, requireAdmin } from "@/lib/auth";
import { query } from "@/lib/db";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const url = new URL(request.url);
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") ?? 200)));
    const action = url.searchParams.get("action");
    const rows = await query(
      `SELECT a.id, a.created_at, a.action, a.document_id, a.details, a.ip,
              u.name AS user_name, u.username, u.email, u.provider
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
       ${action ? "WHERE a.action = ?" : ""}
       ORDER BY a.id DESC LIMIT ${limit}`,
      action ? [action] : [],
    );
    return Response.json({ entries: rows });
  } catch (err) {
    return errorResponse(err);
  }
}
