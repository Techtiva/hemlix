"""Rensningsjobb: tar bort maskerade dokument efter lagringstiden och övergivna utkast.

Kör:  python -m app.cleanup          (loop, var CLEANUP_INTERVAL_HOURS timme)
      python -m app.cleanup --once   (en körning)
"""
from __future__ import annotations

import json
import logging
import os
import sys
import time

import pymysql

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("cleanup")

INTERVAL_H = float(os.environ.get("CLEANUP_INTERVAL_HOURS", "24"))
DRAFT_TTL_H = int(os.environ.get("DRAFT_TTL_HOURS", "24"))


def _connect():
    return pymysql.connect(
        host=os.environ.get("DATABASE_HOST", "mariadb"),
        port=int(os.environ.get("DATABASE_PORT", "3306")),
        user=os.environ["DATABASE_USER"],
        password=os.environ["DATABASE_PASSWORD"],
        database=os.environ["DATABASE_NAME"],
        charset="utf8mb4",
        autocommit=False,
    )


def _purge(cur, where: str, params: tuple, action: str) -> int:
    cur.execute(f"SELECT id, user_id, filename FROM documents WHERE {where}", params)
    rows = cur.fetchall()
    for doc_id, user_id, filename in rows:
        cur.execute("DELETE FROM documents WHERE id = %s", (doc_id,))
        cur.execute(
            "INSERT INTO audit_log (user_id, document_id, action, details) VALUES (%s, %s, %s, %s)",
            (user_id, doc_id, action, json.dumps({"filename": filename, "by": "cleanup"})),
        )
    return len(rows)


def run_once() -> None:
    conn = _connect()
    try:
        with conn.cursor() as cur:
            expired = _purge(cur, "expires_at IS NOT NULL AND expires_at < NOW()", (), "document_expired")
            drafts = _purge(
                cur,
                "status <> 'redacted' AND created_at < NOW() - INTERVAL %s HOUR",
                (DRAFT_TTL_H,),
                "draft_purged",
            )
        conn.commit()
        log.info("Rensning klar: %d utgångna dokument, %d övergivna utkast", expired, drafts)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def main() -> None:
    if "--once" in sys.argv:
        run_once()
        return
    while True:
        try:
            run_once()
        except Exception:  # noqa: BLE001
            log.exception("Rensning misslyckades")
        time.sleep(INTERVAL_H * 3600)


if __name__ == "__main__":
    main()
