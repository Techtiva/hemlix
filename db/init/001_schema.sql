-- Schema för maskeringstjänsten (MariaDB 11)
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  azure_oid     VARCHAR(64)  NOT NULL,
  email         VARCHAR(255) NULL,
  name          VARCHAR(255) NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at DATETIME     NULL,
  UNIQUE KEY uq_users_oid (azure_oid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_swedish_ci;

CREATE TABLE IF NOT EXISTS user_settings (
  user_id         INT UNSIGNED PRIMARY KEY,
  categories      JSON         NOT NULL,
  min_score       DECIMAL(4,3) NOT NULL DEFAULT 0.600,
  custom_terms    JSON         NOT NULL,
  default_grounds JSON         NOT NULL,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_settings_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_swedish_ci;

CREATE TABLE IF NOT EXISTS legal_grounds (
  code  VARCHAR(32)  PRIMARY KEY,
  title VARCHAR(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_swedish_ci;

INSERT IGNORE INTO legal_grounds (code, title) VALUES
  ('OSL 21:1',  'Uppgift om hälsa eller sexualliv'),
  ('OSL 21:3',  'Uppgift om utlänning (fara för repressalier)'),
  ('OSL 21:3a', 'Skyddad identitet / skyddad folkbokföring'),
  ('OSL 25:1',  'Hälso- och sjukvårdssekretess'),
  ('OSL 26:1',  'Socialtjänstsekretess'),
  ('OSL 23:1',  'Förskola och skola – elevhälsa'),
  ('OSL 35:1',  'Brottsutredning och brottsbekämpning'),
  ('OSL 39:3',  'Personalsekretess'),
  ('OSL 31:16', 'Affärs- och driftförhållanden'),
  ('GDPR',      'Personuppgift (dataskyddsförordningen)');

CREATE TABLE IF NOT EXISTS documents (
  id              CHAR(36)     PRIMARY KEY,
  user_id         INT UNSIGNED NOT NULL,
  filename        VARCHAR(255) NOT NULL,
  mime            VARCHAR(127) NOT NULL,
  page_count      INT          NOT NULL DEFAULT 0,
  has_text_layer  TINYINT(1)   NOT NULL DEFAULT 1,
  status          ENUM('analyzing','review','redacted','failed') NOT NULL DEFAULT 'analyzing',
  analysis        LONGTEXT     NULL COMMENT 'Ord + bbox under granskning, nollställs vid maskering',
  working_pdf     LONGBLOB     NULL COMMENT 'Temporär arbetskopia, nollställs vid maskering',
  redacted_pdf    LONGBLOB     NULL,
  redacted_sha256 CHAR(64)     NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  redacted_at     DATETIME     NULL,
  expires_at      DATETIME     NULL,
  KEY ix_documents_user (user_id, created_at),
  KEY ix_documents_expires (expires_at),
  CONSTRAINT fk_documents_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_swedish_ci;

-- Maskeringsbeslut. Innehåller medvetet INTE klartext.
CREATE TABLE IF NOT EXISTS redaction_items (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  document_id  CHAR(36)     NOT NULL,
  page         INT          NOT NULL,
  x0 DOUBLE NOT NULL, y0 DOUBLE NOT NULL, x1 DOUBLE NOT NULL, y1 DOUBLE NOT NULL,
  word_ids     JSON         NULL,
  category     VARCHAR(32)  NOT NULL,
  source       ENUM('auto','manual') NOT NULL,
  score        DECIMAL(4,3) NULL,
  decision     ENUM('suggested','accepted','rejected','added') NOT NULL DEFAULT 'suggested',
  legal_ground VARCHAR(32)  NULL,
  decided_by   INT UNSIGNED NULL,
  decided_at   DATETIME     NULL,
  KEY ix_items_doc (document_id, page),
  CONSTRAINT fk_items_doc FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_swedish_ci;

-- Audit-logg: ingen FK mot documents så att loggen överlever rensning.
CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NULL,
  document_id CHAR(36)     NULL,
  action      VARCHAR(64)  NOT NULL,
  details     JSON         NULL,
  ip          VARCHAR(64)  NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_audit_doc (document_id),
  KEY ix_audit_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_swedish_ci;
