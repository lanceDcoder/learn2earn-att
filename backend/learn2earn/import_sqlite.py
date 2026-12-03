from __future__ import annotations

import os
import sqlite3
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")

from .database import initialize_database, pool


def rows_from(sqlite: sqlite3.Connection, table: str) -> list[sqlite3.Row]:
    exists = sqlite.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)).fetchone()
    return list(sqlite.execute(f"SELECT * FROM {table} ORDER BY id")) if exists else []


def import_sqlite() -> None:
    source = Path(os.getenv("SQLITE_IMPORT_PATH", "./data/learn2earn.sqlite")).resolve()
    if not source.is_file():
        raise FileNotFoundError(f"SQLite database was not found at {source}. Set SQLITE_IMPORT_PATH if it is stored elsewhere.")
    initialize_database()
    sqlite = sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)
    sqlite.row_factory = sqlite3.Row
    try:
        users = rows_from(sqlite, "users")
        attendance = rows_from(sqlite, "attendance")
        activities = rows_from(sqlite, "activity_logs")
        corrections = rows_from(sqlite, "attendance_corrections")
        settings = sqlite.execute("SELECT * FROM settings WHERE id = 1").fetchone() if sqlite.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'").fetchone() else None
        with pool.connection() as conn:
            with conn.transaction():
                counts = conn.execute("""SELECT (SELECT COUNT(*) FROM users) AS users,
                  (SELECT COUNT(*) FROM attendance) AS attendance,
                  (SELECT COUNT(*) FROM activity_logs) AS activity""").fetchone()
                if any(int(value) for value in counts.values()):
                    raise RuntimeError("The Neon database already contains Learn2Earn records. Import stopped to avoid overwriting data. Use a fresh Neon database branch for the SQLite import.")

                for row in users:
                    conn.execute("""INSERT INTO users
                      (id, email, name, student_code, role, password_hash, created_at, last_seen_at, last_lat, last_lng, last_location_at,
                       email_verified, email_verified_at, verification_token_hash, verification_expires_at)
                      VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT (id) DO NOTHING""",
                      (row["id"], row["email"].lower(), row["name"], row["student_code"], row["role"], row["password_hash"], row["created_at"],
                       row["last_seen_at"], row["last_lat"], row["last_lng"], row["last_location_at"], bool(row["email_verified"]),
                       row["email_verified_at"], row["verification_token_hash"], row["verification_expires_at"]))
                for row in attendance:
                    conn.execute("""INSERT INTO attendance
                      (id, user_id, day, status, distance_m, marked_at, mark_source, marked_by, manual_note, corrected_at)
                      VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT (id) DO NOTHING""",
                      (row["id"], row["user_id"], row["day"], row["status"], row["distance_m"], row["marked_at"], row["mark_source"] or "automatic",
                       row["marked_by"], row["manual_note"], row["corrected_at"]))
                for row in activities:
                    conn.execute("""INSERT INTO activity_logs (id, user_id, url, title, source, created_at)
                      VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (id) DO NOTHING""",
                      (row["id"], row["user_id"], row["url"], row["title"], row["source"] or "learning-link", row["created_at"]))
                if settings:
                    conn.execute("""UPDATE settings SET attendance_time = %s, geofence_enabled = %s, location_name = %s,
                      latitude = %s, longitude = %s, radius_m = %s WHERE id = 1""",
                      (settings["attendance_time"], bool(settings["geofence_enabled"]), settings["location_name"], settings["latitude"], settings["longitude"], settings["radius_m"]))
                for row in corrections:
                    conn.execute("""INSERT INTO attendance_corrections
                      (id, attendance_id, user_id, day, previous_status, new_status, admin_id, reason, created_at)
                      VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT (id) DO NOTHING""",
                      (row["id"], row["attendance_id"], row["user_id"], row["day"], row["previous_status"], row["new_status"], row["admin_id"], row["reason"], row["created_at"]))
                for table in ("users", "attendance", "activity_logs", "attendance_corrections"):
                    conn.execute(f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), GREATEST(COALESCE((SELECT MAX(id) FROM {table}), 1), 1), EXISTS (SELECT 1 FROM {table}))")
        print(f"Imported {len(users)} users, {len(attendance)} attendance records, {len(activities)} activity logs, and {len(corrections)} attendance corrections.")
    finally:
        sqlite.close()
        pool.close()


if __name__ == "__main__":
    import_sqlite()
