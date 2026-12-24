import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { execute, pool, queryOne, tx } from "./db";

export type Role = "admin" | "user";
export type Provider = "entra" | "saml" | "local" | "dev";

export type UserRow = {
  id: number;
  azure_oid: string;
  provider: Provider;
  username: string | null;
  email: string | null;
  name: string | null;
  role: Role;
  disabled: number;
  created_at: Date;
  last_login_at: Date | null;
};

export const USER_COLUMNS = "id, azure_oid, provider, username, email, name, role, disabled, created_at, last_login_at";
export const MIN_PASSWORD_LENGTH = 12;

export async function getUser(id: number): Promise<UserRow | null> {
  return queryOne<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, [id]);
}

/** Skapar/uppdaterar en användare från en extern IdP. Rollen kommer från IdP:n och skrivs över vid varje inloggning. */
export async function upsertExternalUser(
  provider: Exclude<Provider, "local">,
  externalId: string,
  email: string | null,
  name: string | null,
  role: Role,
): Promise<UserRow> {
  await execute(
    `INSERT INTO users (azure_oid, provider, email, name, role, last_login_at) VALUES (?, ?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE email = VALUES(email), name = VALUES(name), role = VALUES(role),
       provider = VALUES(provider), last_login_at = NOW()`,
    [externalId, provider, email, name, role],
  );
  const user = await queryOne<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE azure_oid = ?`, [externalId]);
  if (!user) throw new Error("Användaren kunde inte sparas");
  return user;
}

// ---------- Lokala konton ----------

export function validatePassword(pw: string): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH) return `Lösenordet måste vara minst ${MIN_PASSWORD_LENGTH} tecken.`;
  return null;
}

export function validateUsername(u: string): string | null {
  if (!/^[a-zA-Z0-9._@-]{3,100}$/.test(u)) return "Användarnamnet får bara innehålla a–z, 0–9, . _ - @ (3–100 tecken).";
  return null;
}

export async function createLocalUser(input: {
  username: string;
  password: string;
  name: string | null;
  email: string | null;
  role: Role;
}): Promise<number> {
  const hash = await bcrypt.hash(input.password, 12);
  const res = await execute(
    `INSERT INTO users (azure_oid, provider, username, email, name, role, password_hash, password_changed_at)
     VALUES (?, 'local', ?, ?, ?, ?, ?, NOW())`,
    [`local:${input.username.toLowerCase()}`, input.username.toLowerCase(), input.email, input.name, input.role, hash],
  );
  return res.insertId;
}

export async function setLocalPassword(userId: number, password: string): Promise<void> {
  const hash = await bcrypt.hash(password, 12);
  await execute(
    "UPDATE users SET password_hash = ?, password_changed_at = NOW() WHERE id = ? AND provider = 'local'",
    [hash, userId],
  );
}

// Enkel spärr mot lösenordsgissning (per användarnamn, i minnet)
const failures = globalThis as unknown as { __loginFailures?: Map<string, { count: number; until: number }> };
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

function failureMap() {
  failures.__loginFailures ??= new Map();
  return failures.__loginFailures;
}

let dummyHash: string | undefined;

export type LocalLoginResult = { ok: true; user: UserRow } | { ok: false; reason: "invalid" | "locked" | "disabled" };

export async function verifyLocalLogin(username: string, password: string): Promise<LocalLoginResult> {
  const key = username.trim().toLowerCase();
  const map = failureMap();
  const f = map.get(key);
  if (f && f.until > Date.now()) return { ok: false, reason: "locked" };

  const row = await queryOne<UserRow & { password_hash: string | null }>(
    `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE provider = 'local' AND username = ?`,
    [key],
  );
  // Jämför alltid mot en hash så att svarstiden inte avslöjar om kontot finns
  dummyHash ??= await bcrypt.hash(randomBytes(16).toString("hex"), 12);
  const hash = row?.password_hash ?? dummyHash;
  const valid = await bcrypt.compare(password, hash);
  if (!row || !valid) {
    const count = (f?.count ?? 0) + 1;
    map.set(key, { count, until: count >= MAX_FAILURES ? Date.now() + LOCK_MS : 0 });
    return { ok: false, reason: "invalid" };
  }
  map.delete(key);
  if (row.disabled) return { ok: false, reason: "disabled" };
  await execute("UPDATE users SET last_login_at = NOW() WHERE id = ?", [row.id]);
  const { password_hash: _ph, ...user } = row;
  void _ph;
  return { ok: true, user };
}

/** Skapar ett lokalt admin-konto från BOOTSTRAP_ADMIN_USERNAME/PASSWORD om det inte redan finns. */
export async function ensureBootstrapAdmin(): Promise<void> {
  const username = process.env.BOOTSTRAP_ADMIN_USERNAME?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!username || !password) return;
  const [rows] = await pool().query("SELECT id FROM users WHERE provider = 'local' AND username = ?", [username]);
  if ((rows as unknown[]).length) return;
  const pwError = validatePassword(password);
  if (pwError) {
    console.error(`[auth] BOOTSTRAP_ADMIN_PASSWORD: ${pwError} Kontot skapades inte.`);
    return;
  }
  const hash = await bcrypt.hash(password, 12);
  await pool().query(
    `INSERT INTO users (azure_oid, provider, username, name, role, password_hash, password_changed_at)
     VALUES (?, 'local', ?, ?, 'admin', ?, NOW())`,
    [`local:${username}`, username, "Administratör", hash],
  );
  console.log(`[auth] Lokalt administratörskonto "${username}" skapat från BOOTSTRAP_ADMIN_USERNAME`);
}

// ---------- Engångsbiljetter (SAML ACS → next-auth-session) ----------

const TICKET_TTL_S = 120;

export async function createLoginTicket(userId: number): Promise<string> {
  const id = randomBytes(32).toString("hex");
  await execute("DELETE FROM login_tickets WHERE expires_at < NOW()");
  await execute("INSERT INTO login_tickets (id, user_id, expires_at) VALUES (?, ?, NOW() + INTERVAL ? SECOND)", [
    id,
    userId,
    TICKET_TTL_S,
  ]);
  return id;
}

/** Löser in en biljett (en gång). Returnerar användaren eller null. */
export async function redeemLoginTicket(ticket: string): Promise<UserRow | null> {
  if (!/^[0-9a-f]{64}$/.test(ticket)) return null;
  const userId = await tx(async (conn) => {
    const [rows] = await conn.query(
      "SELECT user_id FROM login_tickets WHERE id = ? AND expires_at >= NOW() FOR UPDATE",
      [ticket],
    );
    const found = (rows as { user_id: number }[])[0];
    await conn.query("DELETE FROM login_tickets WHERE id = ?", [ticket]);
    return found?.user_id ?? null;
  });
  return userId ? getUser(userId) : null;
}
