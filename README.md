# Happy Birthday — Memory Scrapbook

An interactive birthday celebration scrapbook where invited friends and family share Polaroid photographs and written birthday wishes on a shared celebration wall.

## Features

- **Celebration Memory Wall (`/`)**: Warm editorial Polaroid gallery over display typography, with subtle cursor-reactive ambient confetti and a dedicated motion toggle (`prefers-reduced-motion` aware).
- **Mobile-First Scrolling Layout**: Full-viewport hero memory wall (`100svh`) that displays 2 Polaroid columns down to `350px` viewports and scrolls naturally into the upload section below.
- **Image Optimization & Safety**: Uploaded JPEG, PNG, and WebP photos are EXIF-oriented, resized (`<=1600px` photo, `<=600px` thumbnail), stripped of metadata via Pillow on a worker thread, and saved with UUID filenames.
- **3-Tier Invite & Token Management**:
  - **Organizer (`/bd-admin`)**: Sign in to mint single-use host invite links (`/host?token=...`), create 6-digit guest codes, and revoke either pending or active sessions immediately.
  - **Birthday Host (`/host`)**: Opens via a single-use magic link from the organizer (`?token=...` auto-claimed and removed from the URL) to generate, copy, share, or cancel 6-digit guest codes.
  - **Guests (`/`)**: Enter a single-use 6-digit invite code (with mobile `one-time-code` autofill support) to unlock Polaroid uploads.
- **Single-Service Deployment**: FastAPI serves the built React app (`frontend/dist`), API routes (`/api/*`), and resized images (`/uploads/*`) from one server process.

## Tech Stack

- **Backend**: Python 3.15+, FastAPI, SQLAlchemy 2, SQLite (WAL mode), Pillow, Uvicorn
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, HeroUI v3, Motion, Lucide React

## Prerequisites

- Python `>=3.15` and [`uv`](https://docs.astral.sh/uv/)
- Node.js & npm

## Setup

1. Install Python and frontend dependencies:

   ```bash
   uv sync --dev
   npm --prefix frontend install
   ```

2. Create a local environment file from [`.env.example`](.env.example):

   ```bash
   cp .env.example .env
   ```

   Set your own `BIRTHDAY_SECRET_KEY`, `BIRTHDAY_ADMIN_USERNAME`, `BIRTHDAY_ADMIN_PASSWORD`, and celebration details (`BIRTHDAY_DEFAULT_TITLE`, `BIRTHDAY_DEFAULT_HONOREE`, `BIRTHDAY_DEFAULT_DATE`).

## Running the App

### Option 1: Single-Service Mode (Recommended)

Build the React bundle once and let FastAPI serve both the frontend and API on one port:

```bash
npm --prefix frontend run build
.venv/bin/uvicorn birthday_webpage.app:app --host 0.0.0.0 --port 8001
```

Then open `http://127.0.0.1:8001/`.

### Option 2: Local Development Mode (Hot Reload)

Run FastAPI in one terminal and the Vite dev server in another (Vite proxies `/api` and `/uploads` to `127.0.0.1:8001` via `VITE_API_TARGET`):

```bash
# Terminal 1 (Backend)
.venv/bin/uvicorn birthday_webpage.app:app --host 127.0.0.1 --port 8001 --reload

# Terminal 2 (Frontend)
npm --prefix frontend run dev -- --port 5174
```

Then open `http://localhost:5174/`.

## How Invites Work (`/bd-admin` -> `/host` -> `/`)

1. **Organizer signs in (`/bd-admin`)**: Log in using `BIRTHDAY_ADMIN_USERNAME` and `BIRTHDAY_ADMIN_PASSWORD` (default local dev values: `admin` / `change-me-admin`).
2. **Generate a Host Link**: On `/bd-admin`, pick an expiry window (`24h`, `72h`, or `7d`) and click **Generate host link**. Send the resulting `/host?token=...` URL to the birthday host.
3. **Host creates guest codes (`/host`)**: Opening the link automatically claims the single-use token, removes `?token=` from the address bar, and sets an `HttpOnly` host session cookie. From `/host`, the host can create, copy, or cancel 6-digit guest invite codes. While signed in, the host also sees an **Invite friends** button in the main header and can pin Polaroids directly.
4. **Guests upload memories (`/`)**: Guests click **Invite code** on `/`, enter their 6-digit code, and pin a photo + birthday wish.
5. **Revocation**: From `/bd-admin`, clicking **Revoke** on any pending or active host token or guest code immediately revokes both the token and any active session linked to it.

## Production Notes

- Set `BIRTHDAY_COOKIE_SECURE=true` when serving behind HTTPS. Startup intentionally refuses to boot if `BIRTHDAY_COOKIE_SECURE=true` while `BIRTHDAY_SECRET_KEY` or `BIRTHDAY_ADMIN_PASSWORD` still uses a default placeholder.
- Behind a reverse proxy (Nginx, Caddy, Render, Fly.io, etc.), run Uvicorn with `--proxy-headers --forwarded-allow-ips=<proxy-ip>` so per-guest rate limits use real client IPs instead of the proxy's loopback address.
- Persisted SQLite data (`data/birthday.db`) and uploaded images (`data/uploads/`) live under `/data/` (ignored by Git). On startup, `init_db` runs idempotent column migrations automatically.

## Testing & Verification

```bash
# Backend unit & integration tests (pytest)
.venv/bin/pytest -v

# Frontend type-check, production build & ESLint
npm --prefix frontend run build
npm --prefix frontend run lint
```

## Project Structure

```text
.
├── .env.example                 # Environment variable template
├── pyproject.toml               # Python dependencies & metadata
├── src/birthday_webpage/
│   ├── app.py                   # FastAPI routes, auth cookies, upload & SPA serving
│   ├── config.py                # Env-driven Settings & production safety checks
│   ├── database.py              # SQLite WAL engine, seeding & schema migration
│   ├── images.py                # Pillow EXIF orientation, resizing & cleanup
│   ├── models.py                # SQLAlchemy ORM tables
│   ├── schemas.py               # Pydantic request/response schemas
│   └── security.py              # HMAC hashing, token generators & rate limiter
├── tests/
│   └── test_backend.py          # Pytest API, concurrency, auth & SPA tests
└── frontend/
    ├── package.json             # Frontend scripts & dependencies
    ├── vite.config.ts           # Vite & dev proxy configuration
    └── src/
        ├── App.tsx              # Client route handling (/, /host, /bd-admin)
        ├── api/client.ts        # Typed API client & timestamp helper
        └── components/          # Memory wall, Polaroids, dialogs, AdminPage, HostPage
```
