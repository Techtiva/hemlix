/**
 * Schemamigreringar som körs automatiskt av appen (idempotent, i ordning).
 * db/init/001_schema.sql skapar grundschemat vid en ny databasvolym; allt därefter läggs här.
 */
export const MIGRATIONS: { id: string; statements: string[] }[] = [
  {
    id: "002_rbac_and_auth_config",
    statements: [
      `ALTER TABLE users MODIFY azure_oid VARCHAR(255) NOT NULL`,
      `ALTER TABLE users
         ADD COLUMN IF NOT EXISTS provider VARCHAR(16) NOT NULL DEFAULT 'entra' AFTER azure_oid,
         ADD COLUMN IF NOT EXISTS role ENUM('admin','user') NOT NULL DEFAULT 'user' AFTER name,
         ADD COLUMN IF NOT EXISTS username VARCHAR(100) NULL AFTER provider,
         ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255) NULL,
         ADD COLUMN IF NOT EXISTS password_changed_at DATETIME NULL,
         ADD COLUMN IF NOT EXISTS disabled TINYINT(1) NOT NULL DEFAULT 0`,
      `ALTER TABLE users ADD UNIQUE INDEX IF NOT EXISTS uq_users_username (username)`,
      `UPDATE users SET provider = 'dev' WHERE azure_oid LIKE 'dev:%'`,
      `CREATE TABLE IF NOT EXISTS app_settings (
         name       VARCHAR(64) PRIMARY KEY,
         value      LONGTEXT     NOT NULL,
         updated_by INT UNSIGNED NULL,
         updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_swedish_ci`,
      `CREATE TABLE IF NOT EXISTS login_tickets (
         id         CHAR(64)     PRIMARY KEY,
         user_id    INT UNSIGNED NOT NULL,
         expires_at DATETIME     NOT NULL,
         CONSTRAINT fk_tickets_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_swedish_ci`,
    ],
  },
  {
    id: "003_exclude_terms",
    statements: [
      `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS exclude_terms JSON NULL AFTER custom_terms`,
    ],
  },
  {
    id: "004_branding_assets",
    statements: [
      `CREATE TABLE IF NOT EXISTS branding_assets (
         kind       VARCHAR(16)  PRIMARY KEY,
         mime       VARCHAR(64)  NOT NULL,
         data       MEDIUMBLOB   NOT NULL,
         updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_swedish_ci`,
    ],
  },
  {
    id: "005_drop_branding_profile",
    // Den grafiska profilen styrs numera i theme.tsx; endast logga/favicon finns kvar i databasen.
    statements: [`DELETE FROM app_settings WHERE name = 'branding'`],
  },
  {
    id: "006_sensitive_terms",
    // NULL = standardlistan (lib/sensitiveTerms.ts), så att förbättringar av den når alla som inte ändrat sin lista.
    statements: [`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS sensitive_terms JSON NULL AFTER exclude_terms`],
  },
  {
    id: "007_category_diarienummer",
    // Ny kategori: slå på den även för den som redan sparat sina kategorier.
    statements: [
      `UPDATE user_settings SET categories = JSON_ARRAY_APPEND(categories, '$', 'DIARIENUMMER')
       WHERE JSON_VALID(categories) AND JSON_CONTAINS(categories, '"DIARIENUMMER"') = 0`,
    ],
  },
];
