from __future__ import annotations

import os
import signal
from datetime import date, datetime, timedelta, timezone
from math import atan2, cos, radians, sin, sqrt
from pathlib import Path
from threading import Event
from zoneinfo import ZoneInfo

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")

from .database import db, initialize_database, pool


TIME_ZONE = os.getenv("TIME_ZONE", "Africa/Lagos")
ZONE = ZoneInfo(TIME_ZONE)
POLL_SECONDS = 1
LOCK_NAMESPACE = 1_932_645_117
LOCK_KEY = 1
stopping = Event()


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    d_lat, d_lng = radians(lat2 - lat1), radians(lng2 - lng1)
    a = sin(d_lat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(d_lng / 2) ** 2
    return 6_371_000 * 2 * atan2(sqrt(a), sqrt(1 - a))


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def today_in_zone() -> date:
    return datetime.now(ZONE).date()


def process_attendance_cutoff() -> dict | None:
    settings = db.get("SELECT * FROM settings WHERE id = 1")
    local_now = datetime.now(ZONE)
    if not settings or local_now.strftime("%H:%M") < settings["attendance_time"]:
        return None

    day = local_now.date()
    cutoff_local = datetime.strptime(
        f"{day.isoformat()} {settings['attendance_time']}", "%Y-%m-%d %H:%M"
    ).replace(tzinfo=ZONE)
    cutoff_utc = cutoff_local.astimezone(timezone.utc)
    now = now_utc()
    marked = 0
    with pool.connection() as conn:
        with conn.transaction():
            locked = conn.execute("SELECT pg_try_advisory_xact_lock(%s, %s) AS acquired", (LOCK_NAMESPACE, LOCK_KEY)).fetchone()
            if not locked["acquired"]:
                return {"skipped": True}
            state = conn.execute("SELECT last_processed_day FROM attendance_worker_state WHERE id = 1").fetchone()
            users = conn.execute("SELECT id, last_seen_at, last_location_at, last_lat, last_lng FROM users WHERE role = 'student'").fetchall()

            missed_day = state["last_processed_day"] + timedelta(days=1)
            while missed_day < day:
                result = conn.execute("""INSERT INTO attendance (user_id, day, status, distance_m, marked_at)
                  SELECT id, %s, 'absent', NULL, %s FROM users
                  WHERE role = 'student' AND created_at < ((%s::date + 1)::timestamp AT TIME ZONE %s)
                  ON CONFLICT (user_id, day) DO NOTHING""", (missed_day, now, missed_day, TIME_ZONE))
                marked += result.rowcount
                missed_day += timedelta(days=1)

            for student in users:
                active_at = student["last_seen_at"]
                location_at = student["last_location_at"]
                last_active = bool(active_at and (now - active_at).total_seconds() <= 180)
                last_location = bool(location_at and (now - location_at).total_seconds() <= 180)
                distance = None if student["last_lat"] is None else haversine_meters(student["last_lat"], student["last_lng"], settings["latitude"], settings["longitude"])
                valid_location = not settings["geofence_enabled"] or (distance is not None and distance <= settings["radius_m"])
                location_ready = not settings["geofence_enabled"] or last_location
                status = "present" if last_active and location_ready and valid_location else "absent"
                result = conn.execute("""INSERT INTO attendance (user_id, day, status, distance_m, marked_at)
                  VALUES (%s, %s, %s, %s, %s) ON CONFLICT (user_id, day) DO NOTHING""", (student["id"], day, status, distance, cutoff_utc))
                marked += result.rowcount
            conn.execute("UPDATE attendance_worker_state SET last_processed_day = %s WHERE id = 1", (day,))
    return {"day": day.isoformat(), "marked": marked}


def run_worker() -> None:
    initialize_database()
    today = today_in_zone()
    db.run("INSERT INTO attendance_worker_state (id, last_processed_day) VALUES (1, %s::date - 1) ON CONFLICT (id) DO NOTHING", (today,))
    print(f"Learn2Earn attendance worker running ({TIME_ZONE}); polling every {POLL_SECONDS}s.")
    while not stopping.is_set():
        try:
            result = process_attendance_cutoff()
            if result and result.get("marked"):
                print(f"Attendance cutoff saved {result['marked']} records for {result['day']}.")
        except Exception as exc:
            print(f"Attendance worker pass failed; it will retry on the next poll: {exc}")
        stopping.wait(POLL_SECONDS)
    pool.close()


def stop_worker(_signum, _frame) -> None:
    stopping.set()


if __name__ == "__main__":
    signal.signal(signal.SIGINT, stop_worker)
    signal.signal(signal.SIGTERM, stop_worker)
    run_worker()
