import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import type { QueryValues } from "mysql2";

import { MIGRATIONS } from "./migrations";

const globalForDb = globalThis as unknown as { __dbPool?: Pool; __dbReady?: Promise<void> };

function createPool(): Pool {
  return mysql.createPool({
    host: process.env.DATABASE_HOST ?? "localhost",
    port: Number(process.env.DATABASE_PORT ?? 3306),
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
    database: process.env.DATABASE_NAME,
    connectionLimit: Number(process.env.DATABASE_POOL_SIZE ?? 10),
    charset: "utf8mb4",
    timezone: "Z",
    dateStrings: false,
    supportBigNumbers: true,
  });
}

export function pool(): Pool {
  if (!globalForDb.__dbPool) globalForDb.__dbPool = createPool();
  return globalForDb.__dbPool;
}

type Params = QueryValues;

async function runMigrations(): Promise<void> {
  const p = pool();
  await p.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       id VARCHAR(100) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  );
  const [rows] = await p.query<RowDataPacket[]>("SELECT id FROM schema_migrations");
  const done = new Set(rows.map((r) => String(r.id)));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    for (const stmt of m.statements) await p.query(stmt);
    await p.query("INSERT INTO schema_migrations (id) VALUES (?)", [m.id]);
    console.log(`[db] migrering ${m.id} körd`);
  }
  const { ensureBootstrapAdmin } = await import("./users");
  await ensureBootstrapAdmin();
}

/** Säkerställer att schemat är migrerat innan första frågan körs (en gång per process). */
export function ensureSchema(): Promise<void> {
  if (!globalForDb.__dbReady) {
    globalForDb.__dbReady = runMigrations().catch((err) => {
      globalForDb.__dbReady = undefined; // försök igen vid nästa anrop
      throw err;
    });
  }
  return globalForDb.__dbReady;
}

export async function query<T>(sql: string, params: Params = []): Promise<T[]> {
  await ensureSchema();
  const [rows] = await pool().query<RowDataPacket[]>(sql, params);
  return rows as T[];
}

export async function queryOne<T>(sql: string, params: Params = []): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

export async function execute(sql: string, params: Params = []): Promise<ResultSetHeader> {
  await ensureSchema();
  const [res] = await pool().query<ResultSetHeader>(sql, params);
  return res;
}

export async function tx<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  await ensureSchema();
  const conn = await pool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
