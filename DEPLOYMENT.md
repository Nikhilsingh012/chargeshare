# Deployment

ChargeShare is an npm workspace: `apps/web` (Vite/React static) and `apps/api`
(Express/TypeScript). They deploy independently.

## Prerequisites
- Node.js 20+, npm 10+
- PostgreSQL 14+ (PostGIS optional; the app falls back to bounding-box distance)

## Environment
Copy `.env.example` to `.env` and set real values. Never commit `.env`.
Key variables: `DATABASE_URL`, `JWT_SECRET` (>=32 chars), `WEB_ORIGIN`,
`API_PORT`, `VITE_API_URL`, payment keys (optional, mock by default).

## Database
```
npm install
npm run db:migrate
```
Migrations are additive and recorded in `schema_migrations`; existing data is preserved.

## Backend (apps/api)
```
npm run build -w apps/api      # -> apps/api/dist
node apps/api/dist/server.js   # set NODE_ENV=production
```
Health check: `GET /health` (DB connectivity). Set `WEB_ORIGIN` to the frontend origin.

## Frontend (apps/web)
```
npm run build -w apps/web      # -> apps/web/dist (static)
```
Deploy `apps/web/dist` to any static host (Netlify, Vercel, Cloudflare Pages,
S3+CloudFront). Set `VITE_API_URL` at build time to the deployed API URL.

## CORS
The API allows exactly `WEB_ORIGIN`. Set it to the deployed frontend origin.

## Free-tier suggestions
- DB: Neon / Supabase / Render Postgres
- API: Render / Railway / Fly.io (Node web service)
- Web: Netlify / Vercel / Cloudflare Pages

## Notes
- Payments stay in mock/test mode until `PAYMENT_PROVIDER` and keys are set.
- The AI assistant is optional; a non-AI recommendation engine works with no key.
- The web dev server (Vite) needs ~1 GB RAM to compile; build on a machine with
  sufficient memory or CI.