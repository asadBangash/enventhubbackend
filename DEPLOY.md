# Deploy backend (Node API)

Live API: https://eventhubbackend.ayelectronicss.com  
Frontend: https://eventhubfrontend.ayelectronicss.com

## Hostinger Node.js (recommended)

1. **hPanel** → **eventhubbackend.ayelectronicss.com** → **Node.js**
   - Application startup file: `server.js`
   - Node version: **20**
   - Environment variables: see `.env.hostinger.example` (use `127.0.0.1` for MySQL from the app)
2. **Git deploy** (hPanel Git or Cursor Hostinger): repo `asadBangash/enventhubbackend`, branch `main`, type **nodejs**.
   - Build script: `build` (`prisma generate` + `prisma migrate deploy`)
   - Start: `npm start`
3. Health: `https://eventhubbackend.ayelectronicss.com/api/health`

One-time seed (SSH): `npx prisma db seed` — skip `seed:demo` on production unless you want demo users.

## After `git pull` on the server (manual)

```bash
cd /path/to/enventhubbackend
npm ci
npm run build
npm run start    # or Restart in hPanel
```

## Required environment (`.env` on server)

| Variable | Example |
|----------|---------|
| `DATABASE_URL` | MySQL connection string |
| `CLIENT_URL` | `https://eventhubfrontend.ayelectronicss.com` |
| `JWT_SECRET` | long random string |
| `NODE_ENV` | `production` |
| `PORT` | `5000` or your reverse-proxy target |

Optional: Stripe keys, `ADMIN_PASSWORD` for seeding, email settings.

## CORS and cookies

`CLIENT_URL` must match the exact frontend origin (scheme + host, no trailing slash).  
Restart the Node process after changing `.env`.

## Database

- Run migrations on every deploy that includes `prisma/migrations` changes.
- Do **not** run demo seed on production unless you want sample users (`npm run seed:demo`).