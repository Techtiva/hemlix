import { clientIp, logAudit } from "@/lib/audit";
import { errorResponse, HttpError, requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import { getUser, setLocalPassword, validatePassword, type Role } from "@/lib/users";

/**
 * Uppdatera en användare: inaktivera/aktivera (alla), roll och lösenord (endast lokala konton –
 * för Entra/SAML styrs rollen av IdP:n och skrivs över vid varje inloggning).
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/users/[id]">) {
  try {
    const admin = await requireAdmin();
    const id = Number((await ctx.params).id);
    const user = Number.isInteger(id) ? await getUser(id) : null;
    if (!user) throw new HttpError(404, "Användaren finns inte");

    const body = (await request.json()) as { role?: Role; disabled?: boolean; password?: string };
    const changes: Record<string, unknown> = {};

    if (body.role !== undefined && body.role !== user.role) {
      if (user.provider !== "local") throw new HttpError(400, "Rollen för Entra/SAML-konton styrs av identitetsleverantören");
      if (user.id === admin.id) throw new HttpError(400, "Du kan inte ändra din egen roll");
      if (body.role !== "admin" && body.role !== "user") throw new HttpError(400, "Ogiltig roll");
      changes.role = body.role;
    }
    if (body.disabled !== undefined && Boolean(body.disabled) !== Boolean(user.disabled)) {
      if (user.id === admin.id) throw new HttpError(400, "Du kan inte inaktivera ditt eget konto");
      changes.disabled = body.disabled ? 1 : 0;
    }
    // Spärr: det måste finnas minst en aktiv administratör kvar
    if (user.role === "admin" && (changes.role === "user" || changes.disabled === 1)) {
      const others = await queryOne<{ n: number }>(
        "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0 AND id <> ?",
        [user.id],
      );
      if (!others || Number(others.n) === 0) throw new HttpError(400, "Det måste finnas minst en aktiv administratör");
    }

    if ("role" in changes) await execute("UPDATE users SET role = ? WHERE id = ?", [changes.role, id]);
    if ("disabled" in changes) await execute("UPDATE users SET disabled = ? WHERE id = ?", [changes.disabled, id]);
    if (body.password) {
      if (user.provider !== "local") throw new HttpError(400, "Lösenord finns bara för lokala konton");
      const pwErr = validatePassword(body.password);
      if (pwErr) throw new HttpError(400, pwErr);
      await setLocalPassword(id, body.password);
      changes.password = "ändrat";
    }
    if (Object.keys(changes).length) {
      await logAudit(admin.id, null, "user_updated", { userId: id, ...changes }, clientIp(request));
    }
    return Response.json({ user: await getUser(id) });
  } catch (err) {
    return errorResponse(err);
  }
}
