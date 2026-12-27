# FlameCare — Residential Gas Pipeline Platform

Website built by **CodeWrap** for **FlameCare** (Hyderabad, India).

## Project Structure

- `frontend/` — React + TypeScript + TanStack Start + Tailwind CSS web app (Client Portal, Request Pipeline Form, Google OAuth, Admin Dashboard)
- `backend/` — Supabase Edge Functions (`supabase/functions/`) and `API_AND_RPC.md`
- `database/` — PostgreSQL schema migrations (`migrations/`), combined `all_migrations.sql`, `seed.sql`, and `SETUP_GUIDE.md`

## Local Development

```bash
cd frontend
cp .env.example .env.local   # fill in your Supabase URL and Anon/Publishable Key
npm install
npm run dev
```

## Production Checks

```bash
cd frontend
npx tsc --noEmit
npm test
npm run build
```
