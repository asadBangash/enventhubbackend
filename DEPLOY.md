# Deploy backend (Node API)

Live API: https://eventhubbackend.ayelectronicss.com  
Frontend: https://eventhubfrontend.ayelectronicss.com

## After `git pull` on the server

```bash
cd /path/to/enventhubbackend
npm ci
npx prisma migrate deploy
npm run start    # or pm2 restart eventhub-api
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