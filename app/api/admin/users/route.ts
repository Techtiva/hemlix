import { clientIp, logAudit } from "@/lib/audit";
import { errorResponse, HttpError, requireAdmin } from "@/lib/auth";
import { query } from "@/lib/db";
import { createLocalUser, USER_COLUMNS, validatePassword, validateUsername, type Role, type UserRow } from "@/lib/users";

export async function GET() {
  try {
    await requireAdmin();
    const users = await query<UserRow>(`SELECT ${USER_COLUMNS} FROM users ORDER BY name, username LIMIT 2000`);
    return Response.json({ users: users.map(({ azure_oid: _x, ...u }) => (void _x, u)) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = (await request.json()) as { username?: string; password?: string; name?: string; email?: string; role?: Role };
    const username = (body.username ?? "").trim().toLowerCase();
    const password = body.password ?? "";
    const err = validateUsername(username) ?? validatePassword(password);
    if (err) throw new HttpError(400, err);
    const role: Role = body.role === "admin" ? "admin" : "user";
    const exists = await query("SELECT id FROM users WHERE username = ?", [username]);
    if (exists.length) throw new HttpError(409, "Användarnamnet är upptaget");
    const id = await createLocalUser({
      username, password, role,
      name: body.name?.trim().slice(0, 255) || null,
      email: body.email?.trim().slice(0, 255) || null,
    });
    await logAudit(admin.id, null, "user_created", { userId: id, username, role }, clientIp(request));
    return Response.json({ id }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
