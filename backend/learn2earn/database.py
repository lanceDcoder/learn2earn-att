from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool


DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL is required. Add your Neon PostgreSQL connection string to .env.")

pool = ConnectionPool(
    conninfo=DATABASE_URL,
    min_size=1,
    max_size=max(1, int(os.getenv("DB_POOL_MAX", "10"))),
    kwargs={"row_factory": dict_row, "connect_timeout": 10},
    open=True,
)


@dataclass
class RunResult:
    changes: int
    row: dict[str, Any] | None = None

    @property
    def last_insert_rowid(self) -> int | None:
        return self.row.get("id") if self.row else None


class Database:
    def get(self, sql: str, params: tuple[Any, ...] = ()) -> dict[str, Any] | None:
        with pool.connection() as conn:
            return conn.execute(sql, params).fetchone()

    def all(self, sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        with pool.connection() as conn:
            return list(conn.execute(sql, params).fetchall())

    def run(self, sql: str, params: tuple[Any, ...] = ()) -> RunResult:
        with pool.connection() as conn:
            cursor = conn.execute(sql, params)
            row = cursor.fetchone() if cursor.description else None
            return RunResult(cursor.rowcount, row)

    def transaction(self):
        return pool.connection()

    def close(self) -> None:
        pool.close()


db = Database()


SCHEMA = [
    """CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      student_code TEXT UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'student')),
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ,
      last_lat DOUBLE PRECISION,
      last_lng DOUBLE PRECISION,
      last_location_at TIMESTAMPTZ,
      email_verified BOOLEAN NOT NULL DEFAULT FALSE,
      email_verified_at TIMESTAMPTZ,
      verification_token_hash TEXT,
      verification_expires_at TIMESTAMPTZ,
      password_reset_token_hash TEXT,
      password_reset_expires_at TIMESTAMPTZ,
      session_version INTEGER NOT NULL DEFAULT 0
    )""",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_token_hash TEXT",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_expires_at TIMESTAMPTZ",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email))",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_verification_token ON users (verification_token_hash) WHERE verification_token_hash IS NOT NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_password_reset_token ON users (password_reset_token_hash) WHERE password_reset_token_hash IS NOT NULL",
    """CREATE TABLE IF NOT EXISTS attendance (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day DATE NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('present', 'geofence_failed', 'absent')),
      distance_m DOUBLE PRECISION,
      marked_at TIMESTAMPTZ NOT NULL,
      mark_source TEXT NOT NULL DEFAULT 'automatic',
      marked_by BIGINT REFERENCES users(id),
      manual_note TEXT,
      corrected_at TIMESTAMPTZ,
      UNIQUE(user_id, day)
    )""",
    "CREATE INDEX IF NOT EXISTS idx_attendance_day ON attendance(day)",
    """CREATE TABLE IF NOT EXISTS activity_logs (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      title TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'learning-link',
      created_at TIMESTAMPTZ NOT NULL
    )""",
    "CREATE INDEX IF NOT EXISTS idx_activity_user_date ON activity_logs(user_id, created_at DESC)",
    """CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      attendance_time TEXT NOT NULL DEFAULT '15:00',
      geofence_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      location_name TEXT NOT NULL DEFAULT 'Port Harcourt Cohort HQ',
      latitude DOUBLE PRECISION NOT NULL DEFAULT 4.8156,
      longitude DOUBLE PRECISION NOT NULL DEFAULT 7.0498,
      radius_m INTEGER NOT NULL DEFAULT 500
    )""",
    "INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING",
    """CREATE TABLE IF NOT EXISTS attendance_corrections (
      id BIGSERIAL PRIMARY KEY,
      attendance_id BIGINT NOT NULL REFERENCES attendance(id) ON DELETE CASCADE,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day DATE NOT NULL,
      previous_status TEXT,
      new_status TEXT NOT NULL CHECK (new_status IN ('present', 'absent')),
      admin_id BIGINT NOT NULL REFERENCES users(id),
      reason TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL
    )""",
    "CREATE INDEX IF NOT EXISTS idx_attendance_corrections_user_day ON attendance_corrections(user_id, day, created_at DESC)",
    """CREATE TABLE IF NOT EXISTS attendance_worker_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      last_processed_day DATE NOT NULL
    )""",
]


def initialize_database() -> None:
    with pool.connection() as conn:
        with conn.transaction():
            for statement in SCHEMA:
                conn.execute(statement)
            conn.execute("SELECT 1")
