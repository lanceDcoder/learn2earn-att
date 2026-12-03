# Learn2Earn Attendance & Activity Tracker

A full-stack application for the Talent Nation @Learn2Earn Port Harcourt cohort. It provides separate authenticated student and admin workspaces, a FastAPI backend, and a Neon PostgreSQL database.

## Project structure

```text
learn2earn-attendance/
├── backend/learn2earn/
│   ├── app.py                            # FastAPI routes, auth, email, frontend hosting
│   ├── database.py                       # Neon PostgreSQL connection and schema
│   └── worker.py                         # Durable attendance scheduler
├── Dockerfile                            # React build and Python runtime image
├── src/
│   ├── main.jsx                         # React entry point
│   └── styles.css                       # Responsive visual system
├── learn2earn_port_harcourt_attendance_activity_tracker.tsx
├── index.html
├── package.json
├── requirements.txt                      # Python backend dependencies
├── vite.config.js
├── .env.example
└── README.md
```

## Run locally in VS Code

Install Python 3.14 and Node.js 22 or newer. In the VS Code terminal, from this project folder:

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm ci
npm run dev
```

`npm run dev` starts the React app, Python API, and attendance worker together. The worker can also run separately with `npm run worker`.

Before starting, add the Neon connection string to `DATABASE_URL` in `.env`. Use Neon's pooled connection string and keep `.env` private. If you want to move the existing local accounts and records, run `npm run db:import-sqlite` before starting the app. The importer refuses to run when it finds existing app data in Neon. The server also creates the PostgreSQL tables on first start.

If you do not already have a `.env` file, create one with `Copy-Item .env.example .env`; keep any existing `.env` and its private connection string.

Open <http://127.0.0.1:5173>. The Vite development server serves the React app and forwards `/api` requests to FastAPI on port 4000. Attendance and accounts are stored in Neon PostgreSQL.

There are no bundled student or administrator demo accounts. To create the first administrator, set a private `ADMIN_EMAIL` and `ADMIN_PASSWORD` in your environment before starting the server. Public student registration is available from the student sign-in screen; a unique cohort account ID is assigned and shown after registration.

## Features

- Separate student and admin sign-in. The server decides the role and restricts each API route.
- Public student self-registration with an assigned unique cohort account ID, verified email, and a 12-character minimum password. Admin accounts cannot be created through student registration.
- Forgotten-password flow with generic responses, one-time hashed reset tokens, a 30-minute expiry, and invalidation of existing sessions after a reset.
- Profile page for both roles with editable display name, password changes, account details, and email verification status.
- Email verification links expire after 30 minutes, can be used once, and are required before accessing workspace APIs. Production requires working SMTP delivery; local development can use a one-time link shown in the app and server log.
- Student portal with a current-month attendance calendar, the Modigo, Talent Nation, and freeCodeCamp links, a visible location check, and the daily attendance time.
- Student API responses include only that student’s attendance. They do not include activity logs or other students’ records.
- Admin overview with registered and active student counts, attendance status, geofence distance, and recent learning-link activity.
- Admin roster, per-student attendance and learning-link history, cohort attendance/geofence settings, student account creation, CSV export, and audited attendance changes for any past date with a required reason.
- Neon PostgreSQL persistence, hashed passwords, HTTP-only session cookies, login rate limiting, request validation, and secure HTTP headers.
- Attendance is evaluated once per day after the configured time using the cohort time zone (`Africa/Lagos` by default). A recent portal session and location are required for a geofenced present mark.
- Attendance runs in a separate worker process. It uses a PostgreSQL advisory lock to prevent duplicate work across worker replicas and records missed past days as absent when it recovers. An admin can correct those records with a reason; automatic processing never overwrites an existing manual correction.

### Email verification setup

For local development, no mail service is required. Sign in to an unverified account and use **Send verification link**; the app displays a local link and the server logs it. There are no prefilled or bundled demo credentials.

For email delivery, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` in `.env`. Use credentials from your email provider and keep `.env` private. Port 465 normally uses `SMTP_SECURE=true`; port 587 normally uses `false` (STARTTLS). Newly created student accounts receive a verification message when SMTP is configured.

In local development without SMTP, registration and password recovery show a one-time link in the app and server log. Production never exposes these links. Student registration assigns and displays a unique cohort account ID; students should save it. Their email must be verified before they can use the workspace.

## Activity and location behavior

Activity capture is intentionally limited to the three learning links opened from the student portal. The app records the link title, URL, and click time; activity history is visible only from the authenticated admin workspace. It does not read unrelated browser tabs, browsing history, or desktop applications. A normal web app cannot monitor activity while closed or in the background like a desktop agent.

The student explicitly requests a browser location check. Attendance uses those browser coordinates for a distance calculation against the admin-configured boundary. Browser geolocation can be denied or spoofed, so this is a cohort convenience check, not proof of physical presence. If location permission is unavailable at the cutoff, the record is absent or outside-geofence rather than present.

## Commands

```powershell
npm run dev       # Vite + FastAPI + attendance worker
npm run build     # Build the production React assets into dist/
npm start         # Run FastAPI and serve dist/ in production mode
```

For a public deployment, create a Render Docker Web Service from the included `Dockerfile` and a Render Background Worker using the same Dockerfile. The web service uses the image's default command. Set the worker command to `python -m backend.learn2earn.worker`. Set the same Neon `DATABASE_URL` and `TIME_ZONE` on both services. On the web service, also set `NODE_ENV=production`, `APP_ORIGIN` to its public HTTPS URL, a random `SESSION_SECRET` with at least 32 characters, a private `ADMIN_EMAIL` and `ADMIN_PASSWORD` (at least 12 characters), and all SMTP settings. Keep the app's mail sender domain authorized by your email provider. Production startup checks required settings and tests the SMTP connection before opening the site. Configure all values in Render's private environment settings; do not put real credentials in this repository.

## API map

| Route | Access | Purpose |
| --- | --- | --- |
| `POST /api/auth/login` | Public, rate limited | Sign in and create an HTTP-only session |
| `POST /api/auth/register` | Public, rate limited | Create a student account and send email verification |
| `POST /api/auth/password/forgot` | Public, rate limited | Request a password reset link without exposing whether an email is registered |
| `POST /api/auth/password/reset` | Public, rate limited | Reset a password with a one-time expiring token |
| `POST /api/auth/logout` | Public | Clear the session cookie |
| `GET /api/auth/me` | Signed in | Read the current account and role |
| `GET /api/auth/verify-email?token=...` | Public, rate limited | Verify an expiring one-time email token |
| `POST /api/auth/verification/resend` | Signed in, rate limited | Send or create a verification link |
| `GET /api/profile` | Signed in | Read account profile and verification status |
| `PATCH /api/profile` | Signed in | Update profile name |
| `POST /api/profile/password` | Signed in, rate limited | Change password after checking current password |
| `GET /api/student/dashboard` | Student | Own attendance, schedule, and current location status |
| `POST /api/student/ping` | Student | Update the student’s visible portal session and optional location |
| `POST /api/student/activity` | Student | Record a click on an approved learning portal |
| `GET /api/admin/dashboard` | Admin | Cohort counts, roster status, and latest activity |
| `GET /api/admin/students/:id/activity` | Admin | A student’s activity history and attendance records |
| `POST /api/admin/students/:id/attendance/:day/mark` | Admin | Set any past attendance date to present or absent with a required note and audit record |
| `GET /api/admin/export.csv` | Admin | Download attendance records as CSV |
| `PUT /api/admin/settings` | Admin | Change attendance time and geofence settings |
| `POST /api/admin/students` | Admin | Create a student account |
| `GET /api/health` | Public | API and cohort-time-zone status |

## Before deployment

The app code is prepared for production configuration, but it is not online until you create and configure the Render services. Before sharing the public link, deploy both services, verify registration and email delivery using a non-admin test account, confirm the attendance worker is running, enable database backups and monitoring, and set a student privacy/retention policy. If the worker misses a day, it records absent for that missed date; the admin can correct the attendance with a required reason. Geolocation is a convenience check, not proof of physical presence.
