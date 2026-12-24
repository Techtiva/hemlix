import type { NextAuthOptions, User } from "next-auth";
import { getServerSession } from "next-auth";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import AzureADProvider from "next-auth/providers/azure-ad";
import CredentialsProvider from "next-auth/providers/credentials";
import { timingSafeEqual } from "node:crypto";
import { logAudit } from "./audit";
import { getAuthConfig, isUsable } from "./authConfig";
import { queryOne } from "./db";
import {
  getUser,
  redeemLoginTicket,
  upsertExternalUser,
  verifyLocalLogin,
  type Role,
  type UserRow,
} from "./users";

/**
 * Dev-inloggning: ett standardkonto utan IdP, för lokal utveckling och test.
 * Aktiveras ENDAST med DEV_LOGIN_ENABLED=true. Får aldrig slås på i produktion.
 */
export const devLoginEnabled = process.env.DEV_LOGIN_ENABLED === "true";

if (devLoginEnabled) {
  console.warn("⚠️  DEV_LOGIN_ENABLED=true – dev-inloggning utan IdP är aktiv. Använd inte i produktion!");
}

type AppUser = User & { role: Role; uid: number };

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Mappar IdP-roller till appens roll. null = användaren saknar roll (och nekas om roll krävs). */
export function resolveRole(values: string[], adminValue: string, userValue: string, requireRole: boolean): Role | null {
  const norm = values.map((v) => v.toLowerCase());
  if (norm.includes(adminValue.toLowerCase())) return "admin";
  if (norm.includes(userValue.toLowerCase())) return "user";
  return requireRole ? null : "user";
}

function toAppUser(u: UserRow): AppUser {
  return { id: String(u.id), uid: u.id, role: u.role, name: u.name, email: u.email };
}

/** Delade inställningar (används även av getServerSession, som inte behöver providers). */
export const authOptions: NextAuthOptions = {
  providers: [],
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider !== "azure-ad") return true; // övriga validerades i authorize()
      const cfg = await getAuthConfig();
      const claims = (profile ?? {}) as { roles?: string[]; oid?: string };
      const role = resolveRole(claims.roles ?? [], cfg.entra.adminRole, cfg.entra.userRole, cfg.entra.requireRole);
      if (!role) return "/login?error=NoRole";
      const oid = claims.oid ?? user.id;
      const existing = await queryOne<{ disabled: number }>("SELECT disabled FROM users WHERE azure_oid = ?", [oid]);
      if (existing?.disabled) return "/login?error=AccountDisabled";
      return true;
    },
    async jwt({ token, account, profile, user }) {
      if (!account) return token;
      if (account.provider === "azure-ad") {
        const cfg = await getAuthConfig();
        const p = (profile ?? {}) as {
          oid?: string;
          email?: string;
          preferred_username?: string;
          name?: string;
          roles?: string[];
        };
        const role = resolveRole(p.roles ?? [], cfg.entra.adminRole, cfg.entra.userRole, false) ?? "user";
        const row = await upsertExternalUser(
          "entra",
          p.oid ?? token.sub!,
          p.email ?? p.preferred_username ?? null,
          p.name ?? null,
          role,
        );
        token.uid = row.id;
        token.role = row.role;
        await logAudit(row.id, null, "login", { provider: "entra", role: row.role });
      } else if (user) {
        const u = user as AppUser;
        token.uid = u.uid;
        token.role = u.role;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.uid) {
        session.user.id = token.uid;
        session.user.role = token.role ?? "user";
      }
      return session;
    },
  },
};

/** Bygger next-auth-options med de providers som är aktiverade i adminkonfigurationen. */
export async function buildAuthOptions(): Promise<NextAuthOptions> {
  const cfg = await getAuthConfig();
  const providers: NextAuthOptions["providers"] = [];

  if (isUsable(cfg, "entra")) {
    providers.push(
      AzureADProvider({
        clientId: cfg.entra.clientId,
        clientSecret: cfg.entra.clientSecret,
        tenantId: cfg.entra.tenantId,
        authorization: { params: { scope: "openid profile email" } },
        // Läs profilen (inkl. app-roller i "roles") direkt ur id-token, utan Graph-anrop
        idToken: true,
        profile(p) {
          return { id: p.oid ?? p.sub, name: p.name, email: p.email ?? p.preferred_username ?? null, image: null };
        },
      }),
    );
  }

  if (isUsable(cfg, "local")) {
    providers.push(
      CredentialsProvider({
        id: "local",
        name: "Användarnamn och lösenord",
        credentials: { username: { type: "text" }, password: { type: "password" } },
        async authorize(credentials) {
          const username = credentials?.username?.trim() ?? "";
          const res = await verifyLocalLogin(username, credentials?.password ?? "");
          if (!res.ok) {
            await logAudit(null, null, "login_failed", { provider: "local", username, reason: res.reason });
            if (res.reason === "locked") throw new Error("AccountLocked");
            if (res.reason === "disabled") throw new Error("AccountDisabled");
            return null;
          }
          await logAudit(res.user.id, null, "login", { provider: "local", role: res.user.role });
          return toAppUser(res.user);
        },
      }),
    );
  }

  if (isUsable(cfg, "saml")) {
    providers.push(
      CredentialsProvider({
        id: "saml",
        name: "SAML",
        credentials: { ticket: { type: "text" } },
        async authorize(credentials) {
          const user = await redeemLoginTicket(credentials?.ticket ?? "");
          if (!user) return null;
          if (user.disabled) throw new Error("AccountDisabled");
          return toAppUser(user);
        },
      }),
    );
  }

  if (devLoginEnabled) {
    providers.push(
      CredentialsProvider({
        id: "dev-login",
        name: "Dev-inloggning",
        credentials: { username: { type: "text" }, password: { type: "password" } },
        async authorize(credentials) {
          const expectedUser = process.env.DEV_LOGIN_USER || "dev";
          const expectedPass = process.env.DEV_LOGIN_PASSWORD || "dev";
          const u = credentials?.username?.trim() ?? "";
          if (!safeEqual(u, expectedUser) || !safeEqual(credentials?.password ?? "", expectedPass)) return null;
          const role: Role = process.env.DEV_LOGIN_ROLE === "user" ? "user" : "admin";
          const row = await upsertExternalUser("dev", `dev:${u}`, `${u}@dev.local`, `Utvecklare (${u})`, role);
          if (row.disabled) throw new Error("AccountDisabled");
          await logAudit(row.id, null, "login", { provider: "dev-login", role });
          return toAppUser(row);
        },
      }),
    );
  }

  return { ...authOptions, providers };
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Inloggad användare, kontrollerad mot databasen (inaktiverade konton och aktuell roll). */
export async function requireUser(): Promise<UserRow> {
  await connection(); // alltid vid request – aldrig förrenderat vid build (cacheComponents)
  const session = await getServerSession(authOptions);
  const id = session?.user?.id;
  if (!id) throw new HttpError(401, "Inte inloggad");
  const user = await getUser(id);
  if (!user || user.disabled) throw new HttpError(401, "Kontot är inaktiverat");
  return user;
}

export async function requireUserId(): Promise<number> {
  return (await requireUser()).id;
}

export async function requireAdmin(): Promise<UserRow> {
  const user = await requireUser();
  if (user.role !== "admin") throw new HttpError(403, "Kräver administratörsbehörighet");
  return user;
}

export function errorResponse(err: unknown): Response {
  unstable_rethrow(err); // låt Next interna signaler (t.ex. från connection() vid build) passera
  if (err instanceof HttpError) return Response.json({ error: err.message }, { status: err.status });
  console.error(err);
  return Response.json({ error: "Internt fel" }, { status: 500 });
}
