from __future__ import annotations

import csv
import hashlib
import html
import io
import os
import re
import secrets
import smtplib
import ssl
import threading
import time
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path
from typing import Any
from urllib.parse import quote
from zoneinfo import ZoneInfo

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(PROJECT_ROOT / ".env")

import bcrypt
import jwt
from email_validator import EmailNotValidError, validate_email
from fastapi import Body, Depends, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from starlette.exceptions import HTTPException as StarletteHTTPException

from .database import db, initialize_database, pool


TIME_ZONE = os.getenv("TIME_ZONE", "Africa/Lagos")
ZONE = ZoneInfo(TIME_ZONE)
IS_PRODUCTION = os.getenv("NODE_ENV") == "production"
APP_ORIGIN = os.getenv("APP_ORIGIN", "http://127.0.0.1:5173").rstrip("/")
SESSION_SECRET = os.getenv("SESSION_SECRET", "")
COOKIE_NAME = "learn2earn_session"
PUBLIC_DIR = PROJECT_ROOT / "dist"


class ApiError(Exception):
    def __init__(self, status_code: int, message: str, headers: dict[str, str] | None = None):
        self.status_code = status_code
        self.message = message
        self.headers = headers or {}


def validate_environment() -> None:
    if not IS_PRODUCTION:
        return
    required = ["DATABASE_URL", "APP_ORIGIN", "SESSION_SECRET", "ADMIN_EMAIL", "ADMIN_PASSWORD", "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"]
    missing = [key for key in required if not os.getenv(key, "").strip()]
    if missing:
        raise RuntimeError(f"Production setup is incomplete. Configure: {', '.join(missing)}.")
    if len(SESSION_SECRET) < 32 or re.search(r"replace|change.?me|placeholder", SESSION_SECRET, re.I):
        raise RuntimeError("SESSION_SECRET must be a unique random value of at least 32 characters.")
    if len(os.environ["ADMIN_PASSWORD"]) < 12:
        raise RuntimeError("ADMIN_PASSWORD must be at least 12 characters.")
    if not APP_ORIGIN.startswith("https://"):
        raise RuntimeError("APP_ORIGIN must use HTTPS in production.")


if not IS_PRODUCTION and not SESSION_SECRET:
    SESSION_SECRET = secrets.token_urlsafe(48)
validate_environment()


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def now_iso() -> str:
    return now_utc().isoformat(timespec="milliseconds").replace("+00:00", "Z")


def today_in_cohort_zone() -> str:
    return datetime.now(ZONE).date().isoformat()


def current_time_in_cohort_zone() -> str:
    return datetime.now(ZONE).strftime("%H:%M")


def as_iso(value: Any) -> Any:
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return value


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    from math import atan2, cos, radians, sin, sqrt

    d_lat, d_lng = radians(lat2 - lat1), radians(lng2 - lng1)
    a = sin(d_lat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(d_lng / 2) ** 2
    return 6_371_000 * 2 * atan2(sqrt(a), sqrt(1 - a))


def public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": int(user["id"]),
        "email": user["email"],
        "name": user["name"],
        "role": user["role"],
        "studentCode": user.get("student_code"),
        "emailVerified": bool(user.get("email_verified")),
        "createdAt": as_iso(user.get("created_at")),
    }


def settings_for_client(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "attendanceTime": row["attendance_time"],
        "geofenceEnabled": bool(row["geofence_enabled"]),
        "locationName": row["location_name"],
        "latitude": row["latitude"],
        "longitude": row["longitude"],
        "radiusMeters": row["radius_m"],
    }


def password_hash(password: str) -> str:
    # bcrypt uses at most the first 72 UTF-8 bytes; retain the prior JS bcrypt behavior.
    return bcrypt.hashpw(password.encode("utf-8")[:72], bcrypt.gensalt(rounds=12)).decode("ascii")


def password_matches(password: str, encoded: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8")[:72], encoded.encode("ascii"))
    except (ValueError, TypeError):
        return False


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def jwt_for(user: dict[str, Any]) -> str:
    return jwt.encode(
        {"sub": str(user["id"]), "role": user["role"], "ver": int(user.get("session_version") or 0), "exp": now_utc() + timedelta(hours=8)},
        SESSION_SECRET,
        algorithm="HS256",
    )


def api_error(status_code: int, message: str, headers: dict[str, str] | None = None) -> None:
    raise ApiError(status_code, message, headers)


def parse_payload(model: type[BaseModel], data: dict[str, Any], message: str):
    try:
        return model.model_validate(data)
    except ValidationError:
        api_error(400, message)


class InputModel(BaseModel):
    model_config = ConfigDict(extra="ignore")

    @field_validator("*", mode="before", check_fields=False)
    @classmethod
    def trim_non_secret_strings(cls, value: Any, info):
        if isinstance(value, str) and info.field_name not in {"password", "currentPassword", "newPassword", "temporaryPassword", "token"}:
            return value.strip()
        return value


class LoginInput(InputModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=200)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value: str) -> str:
        try:
            return validate_email(value, check_deliverability=False).normalized
        except EmailNotValidError as exc:
            raise ValueError("Invalid email") from exc


class RegisterInput(LoginInput):
    name: str = Field(min_length=2, max_length=100)
    password: str = Field(min_length=12, max_length=200)


class ForgotInput(InputModel):
    email: str = Field(min_length=3, max_length=254)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value: str) -> str:
        try:
            return validate_email(value, check_deliverability=False).normalized
        except EmailNotValidError as exc:
            raise ValueError("Invalid email") from exc


class ResetInput(InputModel):
    token: str = Field(min_length=20, max_length=128)
    password: str = Field(min_length=12, max_length=200)


class ProfileInput(InputModel):
    name: str = Field(min_length=2, max_length=100)


class PasswordInput(InputModel):
    currentPassword: str = Field(min_length=1, max_length=200)
    newPassword: str = Field(min_length=12, max_length=200)


class PointInput(InputModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class ActivityInput(InputModel):
    url: str = Field(min_length=1, max_length=1000)
    title: str = Field(min_length=1, max_length=180)


class AttendanceMarkInput(InputModel):
    status: str = Field(pattern=r"^(present|absent)$")
    reason: str = Field(default="", max_length=300)


class SettingsInput(InputModel):
    attendanceTime: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    geofenceEnabled: bool
    locationName: str = Field(min_length=2, max_length=100)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    radiusMeters: int = Field(ge=25, le=10000)


class AdminStudentInput(InputModel):
    name: str = Field(min_length=2, max_length=100)
    email: str = Field(min_length=3, max_length=254)
    studentCode: str = Field(min_length=4, max_length=30, pattern=r"^[A-Za-z0-9-]+$")
    temporaryPassword: str = Field(min_length=12, max_length=100)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value: str) -> str:
        try:
            return validate_email(value, check_deliverability=False).normalized
        except EmailNotValidError as exc:
            raise ValueError("Invalid email") from exc


class RateLimiter:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._hits: dict[tuple[str, str], list[float]] = {}

    def check(self, request: Request, bucket: str, limit: int) -> None:
        now = time.monotonic()
        key = (request.client.host if request.client else "unknown", bucket)
        with self._lock:
            hits = [value for value in self._hits.get(key, []) if now - value < 900]
            if len(hits) >= limit:
                self._hits[key] = hits
                api_error(429, "Too many requests. Please try again later.", {"Retry-After": str(max(1, int(900 - (now - hits[0]))))})
            hits.append(now)
            self._hits[key] = hits


limiter = RateLimiter()


def send_email(to_address: str, subject: str, text: str, html_body: str) -> None:
    required = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"]
    configured = [key for key in required if os.getenv(key)]
    if not configured:
        raise RuntimeError("Email delivery is not configured.")
    if len(configured) != len(required):
        raise RuntimeError("Email delivery is not fully configured. Set SMTP_HOST, SMTP_USER, SMTP_PASS, and SMTP_FROM.")
    port = int(os.getenv("SMTP_PORT", "587"))
    secure = os.getenv("SMTP_SECURE", "true" if port == 465 else "false").lower() == "true"
    message = EmailMessage()
    message["From"] = os.environ["SMTP_FROM"]
    message["To"] = to_address
    message["Subject"] = subject
    message.set_content(text)
    message.add_alternative(html_body, subtype="html")
    context = ssl.create_default_context()
    if secure:
        with smtplib.SMTP_SSL(os.environ["SMTP_HOST"], port, timeout=15, context=context) as client:
            client.login(os.environ["SMTP_USER"], os.environ["SMTP_PASS"])
            client.send_message(message)
    else:
        with smtplib.SMTP(os.environ["SMTP_HOST"], port, timeout=15) as client:
            client.ehlo()
            client.starttls(context=context)
            client.ehlo()
            client.login(os.environ["SMTP_USER"], os.environ["SMTP_PASS"])
            client.send_message(message)


def verify_email_transport() -> None:
    required = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"]
    if any(not os.getenv(key, "").strip() for key in required):
        raise RuntimeError("Production requires SMTP_HOST, SMTP_USER, SMTP_PASS, and SMTP_FROM.")
    port = int(os.getenv("SMTP_PORT", "587"))
    secure = os.getenv("SMTP_SECURE", "true" if port == 465 else "false").lower() == "true"
    context = ssl.create_default_context()
    if secure:
        with smtplib.SMTP_SSL(os.environ["SMTP_HOST"], port, timeout=15, context=context) as client:
            client.login(os.environ["SMTP_USER"], os.environ["SMTP_PASS"])
    else:
        with smtplib.SMTP(os.environ["SMTP_HOST"], port, timeout=15) as client:
            client.ehlo()
            client.starttls(context=context)
            client.ehlo()
            client.login(os.environ["SMTP_USER"], os.environ["SMTP_PASS"])


def verification_url(token: str) -> str:
    return f"{APP_ORIGIN}/api/auth/verify-email?token={quote(token)}"


def create_and_send_verification(user: dict[str, Any]) -> dict[str, Any]:
    token = secrets.token_urlsafe(32)
    expires = now_utc() + timedelta(minutes=30)
    db.run("UPDATE users SET verification_token_hash = %s, verification_expires_at = %s WHERE id = %s", (token_hash(token), expires, user["id"]))
    url = verification_url(token)
    try:
        if not any(os.getenv(key) for key in ("SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM")):
            if IS_PRODUCTION:
                raise RuntimeError("Email delivery is not configured. Contact your administrator.")
            print(f"[email verification] {user['email']}: {url}")
            return {"developmentLink": url}
        send_email(
            user["email"],
            "Verify your Learn2Earn email",
            f"Hello {user['name']},\n\nVerify your email within 30 minutes: {url}\n\nIf you did not expect this message, you can ignore it.",
            f"<p>Hello {html.escape(user['name'])},</p><p>Confirm your email address to access your Learn2Earn cohort workspace.</p><p><a href=\"{html.escape(url, quote=True)}\">Verify email address</a></p><p>This link expires in 30 minutes. If you did not expect this message, you can ignore it.</p>",
        )
        return {"sent": True}
    except Exception:
        db.run("UPDATE users SET verification_token_hash = NULL, verification_expires_at = NULL WHERE id = %s", (user["id"],))
        raise


def seed_admin() -> None:
    email = os.getenv("ADMIN_EMAIL", "").strip().lower()
    password = os.getenv("ADMIN_PASSWORD", "")
    if not email or not password or db.get("SELECT id FROM users WHERE LOWER(email) = LOWER(%s)", (email,)):
        return
    db.run("INSERT INTO users (email, name, role, password_hash) VALUES (%s, %s, %s, %s)", (email, "Port Harcourt Admin", "admin", password_hash(password)))


def require_auth(request: Request, response: Response) -> dict[str, Any]:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        api_error(401, "Sign in to continue.")
    try:
        claims = jwt.decode(token, SESSION_SECRET, algorithms=["HS256"])
        user_id = int(claims.get("sub", ""))
    except (jwt.PyJWTError, TypeError, ValueError):
        response.delete_cookie(COOKIE_NAME, path="/", httponly=True, samesite="strict", secure=IS_PRODUCTION)
        api_error(401, "Session expired. Sign in again.")
    user = db.get("SELECT id, email, name, student_code, role, email_verified, created_at, session_version FROM users WHERE id = %s", (user_id,))
    if not user or user["role"] != claims.get("role") or int(claims.get("ver", 0)) != int(user.get("session_version") or 0):
        api_error(401, "Session expired. Sign in again.")
    allowed_unverified = {"/api/auth/me", "/api/auth/verification/resend", "/api/profile"}
    if not user["email_verified"] and request.url.path not in allowed_unverified:
        api_error(403, "Verify your email address to continue.")
    return user


def require_admin(user: dict[str, Any] = Depends(require_auth)) -> dict[str, Any]:
    if user.get("role") != "admin":
        api_error(403, "Admin access required.")
    return user


def require_student(user: dict[str, Any] = Depends(require_auth)) -> dict[str, Any]:
    if user.get("role") != "student":
        api_error(403, "Student access required.")
    return user


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_database()
    seed_admin()
    if IS_PRODUCTION:
        verify_email_transport()
    yield
    pool.close()


app = FastAPI(title="Learn2Earn Attendance API", docs_url=None, redoc_url=None, lifespan=lifespan)


@app.exception_handler(ApiError)
async def api_error_handler(_: Request, exc: ApiError):
    return JSONResponse({"error": exc.message}, status_code=exc.status_code, headers=exc.headers)


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(_: Request, exc: StarletteHTTPException):
    message = exc.detail if isinstance(exc.detail, str) else "Request failed."
    return JSONResponse({"error": message}, status_code=exc.status_code, headers=exc.headers)


@app.exception_handler(RequestValidationError)
async def request_validation_handler(_: Request, __: RequestValidationError):
    return JSONResponse({"error": "Invalid request body."}, status_code=400)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    origin = request.headers.get("origin")
    if origin and origin != APP_ORIGIN:
        return JSONResponse({"error": "Origin not allowed."}, status_code=403)
    if int(request.headers.get("content-length", "0") or 0) > 32 * 1024:
        return JSONResponse({"error": "Request body is too large."}, status_code=413)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "0"
    if IS_PRODUCTION:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


@app.get("/api/health")
def health():
    try:
        db.get("SELECT 1 AS database_ready")
    except Exception:
        return JSONResponse(
            {"status": "unavailable", "database": "disconnected"},
            status_code=503,
        )
    return {
        "status": "ok",
        "database": "connected",
        "timeZone": TIME_ZONE,
        "date": today_in_cohort_zone(),
    }


@app.post("/api/auth/login")
def login(request: Request, response: Response, body: dict[str, Any] = Body(default_factory=dict)):
    limiter.check(request, "login", 10)
    parsed = parse_payload(LoginInput, body, "Enter a valid email and password.")
    user = db.get("SELECT * FROM users WHERE LOWER(email) = LOWER(%s)", (parsed.email,))
    if not user or not password_matches(parsed.password, user["password_hash"]):
        api_error(401, "Email or password is incorrect.")
    response.set_cookie(COOKIE_NAME, jwt_for(user), httponly=True, secure=IS_PRODUCTION, samesite="strict", max_age=8 * 60 * 60, path="/")
    return {"user": public_user(user)}


@app.post("/api/auth/register")
def register(request: Request, body: dict[str, Any] = Body(default_factory=dict)):
    limiter.check(request, "register", 5)
    parsed = parse_payload(RegisterInput, body, "Enter your name, a valid email, and a password with at least 12 characters.")
    duplicate_message = "If these details are available, your student account is ready. Check your email for a verification link."
    message = "Your student account is ready. Save your cohort account ID and check your email for a verification link."
    for _ in range(5):
        student_code = f"L2E-PH-{secrets.token_hex(3).upper()}"
        try:
            result = db.run(
                "INSERT INTO users (email, name, student_code, role, password_hash) VALUES (%s, %s, %s, %s, %s) RETURNING id",
                (parsed.email.lower(), parsed.name, student_code, "student", password_hash(parsed.password)),
            )
            break
        except Exception as exc:
            if getattr(exc, "sqlstate", None) != "23505":
                raise
            if db.get("SELECT id FROM users WHERE LOWER(email) = LOWER(%s)", (parsed.email,)):
                return JSONResponse({"message": duplicate_message}, status_code=202)
    else:
        api_error(503, "We could not assign a cohort account ID right now. Please try again.")
    user = db.get("SELECT id, email, name FROM users WHERE id = %s", (result.last_insert_rowid,))
    try:
        verification = create_and_send_verification(user)
        result = {"message": message, "studentCode": student_code}
        if verification.get("developmentLink"):
            result["developmentLink"] = verification["developmentLink"]
        return JSONResponse(result, status_code=202)
    except Exception:
        print("Student registration verification email could not be sent.")
        return JSONResponse({"message": "Your account was created, but we could not send the verification email. Save your cohort account ID and request another link after signing in.", "studentCode": student_code}, status_code=202)


@app.post("/api/auth/password/forgot")
def forgot_password(request: Request, body: dict[str, Any] = Body(default_factory=dict)):
    limiter.check(request, "forgot-password", 5)
    parsed = parse_payload(ForgotInput, body, "Enter a valid email address.")
    generic = "If an account matches that email, password reset instructions will be sent."
    user = db.get("SELECT id, email, name FROM users WHERE LOWER(email) = LOWER(%s)", (parsed.email,))
    if not user:
        return {"message": generic}
    token = secrets.token_urlsafe(32)
    expires = now_utc() + timedelta(minutes=30)
    db.run("UPDATE users SET password_reset_token_hash = %s, password_reset_expires_at = %s WHERE id = %s", (token_hash(token), expires, user["id"]))
    url = f"{APP_ORIGIN}/#reset={quote(token)}"
    try:
        if not any(os.getenv(key) for key in ("SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM")):
            if IS_PRODUCTION:
                raise RuntimeError("Password reset email delivery is not configured.")
            print(f"[password reset] {user['email']}: {url}")
            return {"message": generic, "developmentLink": url}
        send_email(user["email"], "Reset your Learn2Earn password", f"Hello {user['name']},\n\nUse this link within 30 minutes to choose a new password: {url}\n\nIf you did not request this, you can ignore this message.", f"<p>Hello {html.escape(user['name'])},</p><p>Use the link below within 30 minutes to choose a new password.</p><p><a href=\"{html.escape(url, quote=True)}\">Reset your password</a></p><p>If you did not request this, you can ignore this message.</p>")
        return {"message": generic}
    except Exception:
        db.run("UPDATE users SET password_reset_token_hash = NULL, password_reset_expires_at = NULL WHERE id = %s", (user["id"],))
        print("Password reset email could not be sent.")
        return {"message": generic}


@app.post("/api/auth/password/reset")
def reset_password(request: Request, body: dict[str, Any] = Body(default_factory=dict)):
    limiter.check(request, "reset-password", 10)
    parsed = parse_payload(ResetInput, body, "Choose a password with at least 12 characters.")
    digest = token_hash(parsed.token)
    user = db.get("SELECT id FROM users WHERE password_reset_token_hash = %s AND password_reset_expires_at > %s", (digest, now_utc()))
    if not user:
        api_error(400, "This password reset link is invalid or expired. Request a new one.")
    result = db.run("""UPDATE users SET password_hash = %s, password_reset_token_hash = NULL,
      password_reset_expires_at = NULL, session_version = session_version + 1
      WHERE id = %s AND password_reset_token_hash = %s AND password_reset_expires_at > %s""", (password_hash(parsed.password), user["id"], digest, now_utc()))
    if not result.changes:
        api_error(400, "This password reset link is invalid or expired. Request a new one.")
    return {"message": "Your password has been reset. You can now sign in with your new password."}


@app.post("/api/auth/logout", status_code=204)
def logout(response: Response):
    response.delete_cookie(COOKIE_NAME, path="/", httponly=True, samesite="strict", secure=IS_PRODUCTION)


@app.get("/api/auth/me")
def current_account(user: dict[str, Any] = Depends(require_auth)):
    return {"user": public_user(user)}


@app.get("/api/auth/verify-email")
def verify_email(request: Request, token: str = ""):
    limiter.check(request, "verify-email", 20)
    if not token or len(token) > 128:
        return HTMLResponse("This verification link is invalid or expired. Request a new link from your profile.", status_code=400)
    user = db.get("SELECT id FROM users WHERE verification_token_hash = %s AND verification_expires_at > %s", (token_hash(token), now_utc()))
    if not user:
        return HTMLResponse("This verification link is invalid or expired. Request a new link from your profile.", status_code=400)
    db.run("UPDATE users SET email_verified = TRUE, email_verified_at = %s, verification_token_hash = NULL, verification_expires_at = NULL WHERE id = %s", (now_utc(), user["id"]))
    page = f"""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email verified | Learn2Earn</title><body style="font:16px system-ui,sans-serif;background:#f5f8fa;color:#18334a;display:grid;min-height:100vh;place-items:center;margin:0"><main style="background:white;padding:40px;border-radius:20px;max-width:440px;box-shadow:0 10px 35px #14365312"><h1>Email verified</h1><p>Your Learn2Earn account is ready. Return to the app and refresh your profile.</p><a style="color:#005dc3" href="{html.escape(APP_ORIGIN, quote=True)}">Open Learn2Earn</a></main></body></html>"""
    return HTMLResponse(page)


@app.post("/api/auth/verification/resend")
def resend_verification(request: Request, user: dict[str, Any] = Depends(require_auth)):
    limiter.check(request, "resend-verification", 5)
    if user["email_verified"]:
        return {"message": "Your email is already verified."}
    try:
        result = create_and_send_verification(user)
        return {"message": "Verification email sent." if result.get("sent") else "Local verification link created.", **result}
    except Exception as exc:
        api_error(503, str(exc) or "Could not send a verification email. Try again later.")


@app.get("/api/profile")
def get_profile(user: dict[str, Any] = Depends(require_auth)):
    return {"user": public_user(user)}


@app.patch("/api/profile")
def update_profile(body: dict[str, Any] = Body(default_factory=dict), user: dict[str, Any] = Depends(require_auth)):
    parsed = parse_payload(ProfileInput, body, "Enter a name between 2 and 100 characters.")
    db.run("UPDATE users SET name = %s WHERE id = %s", (parsed.name, user["id"]))
    updated = db.get("SELECT id, email, name, student_code, role, email_verified, created_at FROM users WHERE id = %s", (user["id"],))
    return {"user": public_user(updated)}


@app.post("/api/profile/password")
def change_password(request: Request, body: dict[str, Any] = Body(default_factory=dict), user: dict[str, Any] = Depends(require_auth)):
    limiter.check(request, "change-password", 5)
    parsed = parse_payload(PasswordInput, body, "The new password must be at least 12 characters.")
    row = db.get("SELECT password_hash FROM users WHERE id = %s", (user["id"],))
    if not password_matches(parsed.currentPassword, row["password_hash"]):
        api_error(400, "Current password is incorrect.")
    if password_matches(parsed.newPassword, row["password_hash"]):
        api_error(400, "Choose a different new password.")
    db.run("UPDATE users SET password_hash = %s WHERE id = %s", (password_hash(parsed.newPassword), user["id"]))
    return {"message": "Password updated successfully."}


@app.get("/api/student/dashboard")
def student_dashboard(user: dict[str, Any] = Depends(require_student)):
    attendance = db.all("SELECT day, status, distance_m, marked_at FROM attendance WHERE user_id = %s ORDER BY day DESC", (user["id"],))
    row = db.get("SELECT last_seen_at, last_location_at, last_lat, last_lng FROM users WHERE id = %s", (user["id"],))
    settings = db.get("SELECT * FROM settings WHERE id = 1")
    distance = None if row["last_lat"] is None else haversine_meters(row["last_lat"], row["last_lng"], settings["latitude"], settings["longitude"])
    return {
        "user": public_user(user),
        "attendance": attendance,
        "today": today_in_cohort_zone(),
        "timeZone": TIME_ZONE,
        "settings": settings_for_client(settings),
        "connection": {
            "lastSeenAt": as_iso(row["last_seen_at"]),
            "lastLocationAt": as_iso(row["last_location_at"]),
            "distanceMeters": None if distance is None else round(distance),
            "locationValid": None if distance is None else (not settings["geofence_enabled"] or distance <= settings["radius_m"]),
        },
    }


@app.post("/api/student/ping")
def student_ping(body: dict[str, Any] = Body(default_factory=dict), user: dict[str, Any] = Depends(require_student)):
    point = None
    if body.get("latitude") is not None or body.get("longitude") is not None:
        point = parse_payload(PointInput, body, "Invalid location coordinates.")
    now = now_utc()
    if point:
        db.run("UPDATE users SET last_seen_at = %s, last_lat = %s, last_lng = %s, last_location_at = %s WHERE id = %s", (now, point.latitude, point.longitude, now, user["id"]))
    else:
        db.run("UPDATE users SET last_seen_at = %s WHERE id = %s", (now, user["id"]))
    settings = db.get("SELECT * FROM settings WHERE id = 1")
    distance = None if point is None else haversine_meters(point.latitude, point.longitude, settings["latitude"], settings["longitude"])
    return {"receivedAt": now, "distanceMeters": None if distance is None else round(distance), "locationValid": None if distance is None else (not settings["geofence_enabled"] or distance <= settings["radius_m"])}


@app.post("/api/student/activity", status_code=201)
def student_activity(body: dict[str, Any] = Body(default_factory=dict), user: dict[str, Any] = Depends(require_student)):
    parsed = parse_payload(ActivityInput, body, "Activity details are invalid.")
    from urllib.parse import urlsplit

    parsed_url = urlsplit(parsed.url)
    allowed_hosts = {"modigo.online", "trials.learn2earn.ng", "www.freecodecamp.org", "freecodecamp.org"}
    if parsed_url.scheme != "https" or parsed_url.hostname not in allowed_hosts:
        api_error(400, "Only the listed learning portals can be recorded.")
    db.run("INSERT INTO activity_logs (user_id, url, title, source, created_at) VALUES (%s, %s, %s, %s, %s)", (user["id"], parsed.url, parsed.title, "learning-link", now_utc()))
    return {"recorded": True}


@app.get("/api/admin/dashboard")
def admin_dashboard(user: dict[str, Any] = Depends(require_admin)):
    day = today_in_cohort_zone()
    settings = db.get("SELECT * FROM settings WHERE id = 1")
    rows = db.all("""SELECT u.id, u.email, u.name, u.student_code, u.last_seen_at, u.last_location_at, u.last_lat, u.last_lng,
      a.status AS attendance_status, a.distance_m AS attendance_distance,
      (SELECT COUNT(*) FROM activity_logs al WHERE al.user_id = u.id AND (al.created_at AT TIME ZONE %s)::date = %s::date) AS activities_today
      FROM users u LEFT JOIN attendance a ON a.user_id = u.id AND a.day = %s
      WHERE u.role = 'student' ORDER BY LOWER(u.name)""", (TIME_ZONE, day, day))
    students = []
    for row in rows:
        distance = None if row["last_lat"] is None else haversine_meters(row["last_lat"], row["last_lng"], settings["latitude"], settings["longitude"])
        last_seen = row["last_seen_at"]
        active = bool(last_seen and (now_utc() - last_seen).total_seconds() < 120)
        students.append({
            "id": int(row["id"]), "email": row["email"], "name": row["name"], "studentCode": row["student_code"],
            "isActive": active, "lastSeenAt": as_iso(last_seen), "lastLocationAt": as_iso(row["last_location_at"]),
            "attendanceStatus": row["attendance_status"], "attendanceDistance": row["attendance_distance"],
            "distanceMeters": None if distance is None else round(distance),
            "locationValid": None if distance is None else (not settings["geofence_enabled"] or distance <= settings["radius_m"]),
            "activitiesToday": int(row["activities_today"]),
        })
    activity = db.all("""SELECT al.id, al.url, al.title, al.created_at, u.name, u.student_code
      FROM activity_logs al JOIN users u ON u.id = al.user_id ORDER BY al.created_at DESC LIMIT 8""")
    recent_activity = [{**item, "id": int(item["id"]), "created_at": as_iso(item["created_at"])} for item in activity]
    return {
        "today": day, "timeZone": TIME_ZONE, "settings": settings_for_client(settings),
        "summary": {
            "totalStudents": len(students), "activeStudents": sum(student["isActive"] for student in students),
            "presentToday": sum(student["attendanceStatus"] == "present" for student in students),
            "needsAttention": sum(student["attendanceStatus"] in ("geofence_failed", "absent") for student in students),
        },
        "students": students, "recentActivity": recent_activity,
    }


@app.get("/api/admin/students/{student_id}/activity")
def admin_student_activity(student_id: int, user: dict[str, Any] = Depends(require_admin)):
    student = db.get("SELECT id, name, email, student_code, role, email_verified, created_at FROM users WHERE id = %s AND role = 'student'", (student_id,))
    if not student:
        api_error(404, "Student not found.")
    activity = db.all("SELECT url, title, source, created_at FROM activity_logs WHERE user_id = %s ORDER BY created_at DESC", (student_id,))
    attendance = db.all("""SELECT a.day, a.status, a.distance_m, a.marked_at, a.mark_source, a.manual_note, a.corrected_at, u.name AS marked_by_name
      FROM attendance a LEFT JOIN users u ON u.id = a.marked_by WHERE a.user_id = %s ORDER BY a.day DESC""", (student_id,))
    corrections = db.all("""SELECT c.id, c.day, c.previous_status, c.new_status, c.reason, c.created_at, admin.name AS admin_name
      FROM attendance_corrections c JOIN users admin ON admin.id = c.admin_id
      WHERE c.user_id = %s ORDER BY c.created_at DESC, c.id DESC""", (student_id,))
    return {"student": public_user(student), "activity": activity, "attendance": attendance, "corrections": corrections, "today": today_in_cohort_zone()}


@app.post("/api/admin/students/{student_id}/attendance/{day}/mark")
def admin_mark_attendance(student_id: int, day: str, body: dict[str, Any] = Body(default_factory=dict), user: dict[str, Any] = Depends(require_admin)):
    try:
        parsed_day = date.fromisoformat(day)
    except ValueError:
        api_error(400, "Student or attendance date is invalid.")
    if parsed_day.isoformat() != day:
        api_error(400, "Student or attendance date is invalid.")
    if day > today_in_cohort_zone():
        api_error(400, "Choose a valid attendance date that is not in the future.")
    parsed = parse_payload(AttendanceMarkInput, body, "Choose present or absent.")
    if not db.get("SELECT id FROM users WHERE id = %s AND role = 'student'", (student_id,)):
        api_error(404, "Student not found.")
    marked_at = now_utc()
    with pool.connection() as conn:
        with conn.transaction():
            existing = conn.execute("SELECT id, status FROM attendance WHERE user_id = %s AND day = %s", (student_id, parsed_day)).fetchone()
            if existing:
                conn.execute("UPDATE attendance SET status = %s, mark_source = 'admin', marked_by = %s, manual_note = %s, corrected_at = %s WHERE id = %s", (parsed.status, user["id"], parsed.reason, marked_at, existing["id"]))
            else:
                conn.execute("""INSERT INTO attendance (user_id, day, status, distance_m, marked_at, mark_source, marked_by, manual_note, corrected_at)
                  VALUES (%s, %s, %s, NULL, %s, 'admin', %s, %s, %s)""", (student_id, parsed_day, parsed.status, marked_at, user["id"], parsed.reason, marked_at))
            attendance_row = conn.execute("SELECT id, status FROM attendance WHERE user_id = %s AND day = %s", (student_id, parsed_day)).fetchone()
            conn.execute("""INSERT INTO attendance_corrections
              (attendance_id, user_id, day, previous_status, new_status, admin_id, reason, created_at)
              VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""", (attendance_row["id"], student_id, parsed_day, existing["status"] if existing else None, parsed.status, user["id"], parsed.reason, marked_at))
    result = db.get("SELECT day, status, distance_m, marked_at, mark_source, manual_note, corrected_at FROM attendance WHERE user_id = %s AND day = %s", (student_id, parsed_day))
    return {"attendance": result}


@app.get("/api/admin/export.csv")
def export_attendance(day: str | None = None, user: dict[str, Any] = Depends(require_admin)):
    requested_day = day or today_in_cohort_zone()
    try:
        export_date = date.fromisoformat(requested_day)
    except ValueError:
        api_error(400, "Choose a valid attendance date.")
    if export_date.isoformat() != requested_day or requested_day > today_in_cohort_zone():
        api_error(400, "Choose a valid attendance date that is not in the future.")
    rows = db.all("""SELECT u.student_code, u.name, u.email, a.status, a.distance_m, a.marked_at,
      a.mark_source, a.manual_note, a.corrected_at, marker.name AS marked_by_name
      FROM users u LEFT JOIN attendance a ON a.user_id = u.id AND a.day = %s
      LEFT JOIN users marker ON marker.id = a.marked_by
      WHERE u.role = 'student' ORDER BY LOWER(u.name)""", (export_date,))
    fields = ["Account ID", "Name", "Email", "Date", "Attendance", "Distance (m)", "Marked At", "Mark Source", "Correction Note", "Marked By", "Corrected At"]
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer, lineterminator="\r\n", quoting=csv.QUOTE_ALL)
    writer.writerow(fields)
    for row in rows:
        writer.writerow([row["student_code"], row["name"], row["email"], requested_day, row["status"] or "No record", "" if row["distance_m"] is None else round(row["distance_m"]), as_iso(row["marked_at"]), row["mark_source"] or "", row["manual_note"] or "", row["marked_by_name"] or "", as_iso(row["corrected_at"])])
    content = "\ufeff" + buffer.getvalue()
    return StreamingResponse(iter([content]), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="learn2earn-attendance-{requested_day}.csv"'})


@app.put("/api/admin/settings")
def update_settings(body: dict[str, Any] = Body(default_factory=dict), user: dict[str, Any] = Depends(require_admin)):
    parsed = parse_payload(SettingsInput, body, "Check the time, location, and radius values.")
    db.run("""UPDATE settings SET attendance_time = %s, geofence_enabled = %s, location_name = %s,
      latitude = %s, longitude = %s, radius_m = %s WHERE id = 1""", (parsed.attendanceTime, parsed.geofenceEnabled, parsed.locationName, parsed.latitude, parsed.longitude, parsed.radiusMeters))
    return {"settings": settings_for_client(db.get("SELECT * FROM settings WHERE id = 1"))}


@app.post("/api/admin/students", status_code=201)
def admin_create_student(body: dict[str, Any] = Body(default_factory=dict), user: dict[str, Any] = Depends(require_admin)):
    parsed = parse_payload(AdminStudentInput, body, "Enter a name, valid email, student ID, and password with at least 12 characters.")
    try:
        result = db.run("INSERT INTO users (email, name, student_code, role, password_hash) VALUES (%s, %s, %s, %s, %s) RETURNING id", (parsed.email.lower(), parsed.name, parsed.studentCode, "student", password_hash(parsed.temporaryPassword)))
    except Exception as exc:
        if getattr(exc, "sqlstate", None) == "23505":
            api_error(409, "That email or student ID is already registered.")
        raise
    student = db.get("SELECT id, email, name, student_code, role, email_verified, created_at FROM users WHERE id = %s", (result.last_insert_rowid,))
    try:
        verification = create_and_send_verification(student)
        return {"student": public_user(student), "verification": verification}
    except Exception:
        return {"student": public_user(student), "verification": {"sent": False, "message": "Account created. Email could not be sent; the student can request a verification link after signing in."}}


@app.get("/{path:path}", include_in_schema=False)
def frontend_fallback(path: str):
    if path.startswith("api/") or not IS_PRODUCTION or not (PUBLIC_DIR / "index.html").is_file():
        api_error(404, "Not found.")
    candidate = (PUBLIC_DIR / path).resolve()
    if PUBLIC_DIR.resolve() not in candidate.parents and candidate != PUBLIC_DIR.resolve():
        api_error(404, "Not found.")
    if candidate.is_file():
        return FileResponse(candidate)
    return FileResponse(PUBLIC_DIR / "index.html")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("backend.learn2earn.app:app", host=os.getenv("HOST", "0.0.0.0"), port=int(os.getenv("PORT", "4000")), reload=not IS_PRODUCTION)
