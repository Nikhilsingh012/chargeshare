# ChargeShare

A cinematic EV charging marketplace. Drivers find, book and share EV charging; hosts list their charger and earn locally. The repo is an npm workspace with a React (Vite) frontend and an Express + TypeScript API backed by PostgreSQL.

## Tech stack

**Frontend (`apps/web`)**
- React 19 + TypeScript, built with Vite 6
- Tailwind CSS 4 (design system in `src/styles.css`) + a custom cinematic landing stylesheet (`src/styles.cinematic.css`)
- React Router 7 for routing (lazy-loaded routes)
- GSAP + ScrollTrigger and Lenis for the scroll-driven landing page
- Framer Motion for UI transitions
- Leaflet + React Leaflet for the interactive charger map (OpenStreetMap tiles, no token needed)
- Three.js + React Three Fiber + Drei for the 3D charging-station previews (GLB models in `public/models`)
- Lucide icons

**Backend (`apps/api`)**
- Express 5 under `/api/v1`
- Zod environment + request validation
- Helmet, CORS (locked to `WEB_ORIGIN`), express-rate-limit
- bcrypt password hashing, JWT auth (`jsonwebtoken`)
- PostgreSQL via `pg` (money stored as integer paise; lat/lng as validated numbers, PostGIS optional)
- Nodemailer for email (password reset falls back to a dev code when SMTP is unset)
- Vitest + Supertest for tests

**Database**
- PostgreSQL 16+ (a PostGIS image is provided in `docker-compose.yml` for local dev)
- Versioned SQL migrations in `db/migrations`, recorded in `schema_migrations`

**Tooling**
- npm workspaces (`apps/web`, `apps/api`), Concurrently for the dev runner

## Prerequisites

- Node.js 20+ and npm 10+
- Docker Desktop, or a local PostgreSQL 16+ server
- ~1 GB free RAM for the Vite dev server / build (the build crashes on low-memory machines)

## Run the project manually

1. **Configure environment**
   ```sh
   copy .env.example .env
   ```
   Edit `.env` and set at least `DATABASE_URL` and a strong `JWT_SECRET` (32+ random chars).

2. **Start PostgreSQL** (either use the included dev database or your own)
   ```sh
   docker compose up -d postgres
   ```
   This creates the `ev_station` database on `localhost:5432` (user/pass `charge_share`).

3. **Install dependencies**
   ```sh
   npm install
   ```

4. **Apply the database schema**
   ```sh
   npm run db:migrate
   ```
   Optional demo data (fictional host/driver accounts):
   ```sh
   npm run db:seed
   ```

5. **Start both apps**
   ```sh
   npm run dev
   ```
   - Web: http://localhost:5176
   - API: http://localhost:4000  (health check: http://localhost:4000/health)

   To run them separately instead:
   ```sh
   npm run dev -w apps/api     # API only
   npm run dev -w apps/web     # Web only
   ```

6. **Verify**
   - Open http://localhost:5176
   - `GET http://localhost:4000/health` should return `{"connected":true,...}`

## Production build

```sh
npm run build -w apps/api     # -> apps/api/dist
npm run build -w apps/web     # -> apps/web/dist (static)
```

- Deploy `apps/web/dist` to any static host (Netlify, Vercel, Cloudflare Pages, S3+CloudFront).
- Run the API with `NODE_ENV=production node apps/api/dist/server.js`.
- Set `VITE_API_URL` **at build time** to the deployed API URL, then rebuild the web app.
- Set `WEB_ORIGIN` to the deployed frontend origin (CORS + OAuth depend on it).
- Run `npm run db:migrate` against the production database.

## Environment variables

See `.env.example`. Key ones:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | 32+ char secret for auth tokens |
| `WEB_ORIGIN` | Frontend origin allowed by CORS |
| `API_PORT` | API port (default 4000) |
| `VITE_API_URL` | API base URL used by the web (build-time) |
| `VITE_MAP_PROVIDER` / `VITE_MAP_TOKEN` | Map provider (OpenStreetMap needs no token) |
| `PAYMENT_PROVIDER` + keys | Payments (mock by default; no real charges without keys) |
| `SMTP_*` | Email (optional) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | Optional Google OAuth (the sign-in button is currently disabled in the UI) |

## API routes

All application routes are under `/api/v1`:

- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`
- `GET /chargers`, `GET /chargers/:id`, `GET /chargers/nearby`
- `GET /chargers/:id/photos`, `GET /chargers/:id/verification`
- `POST /chargers`, `GET /me/chargers`, `PATCH /chargers/:id`, `DELETE /chargers/:id` (host/admin)
- `GET /me/dashboard`
- `POST /bookings`, `GET /me/bookings`, `PATCH /bookings/:id/cancel` (authenticated)
- `GET /health` (DB connectivity)

## Database notes

- Migrations are additive and recorded in `schema_migrations`; existing data is preserved.
- Money is stored as integer paise; coordinates are validated lat/lng columns (works on standard PostgreSQL without PostGIS).
- Booking creation uses a transaction-scoped advisory lock per charger to prevent overlapping confirmed reservations.
- New host listings stay `pending_verification` and are excluded from public search until approved.

## Known limitations

- Payments are in mock/test mode until a provider and keys are configured.
- The Vite dev server / build needs ~1 GB RAM; on low-memory machines use the production build served by a static server, or build in CI.
- Google sign-in is disabled in the UI (backend endpoint remains but returns 503 without config).