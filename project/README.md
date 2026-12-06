# DemandIQ — Inventory Forecasting

Three parts work together:

| Part | Folder | Runs on | Role |
|---|---|---|---|
| Frontend | `client/` | Vite dev server, port 5173 | React UI; proxies `/api/*` to the backend |
| Backend | `server/src/` | Express + tRPC, port 3000 | Auth, waitlist, saved workspace (MySQL via Drizzle); proxies `/api/demand/*` to the Python service |
| ML service | `server/src/ml/` | FastAPI/uvicorn, port 8000 | CSV analysis, forecasting, model evaluation, reports. Started automatically by the backend |

## First-time setup

1. **MySQL** — make sure the MySQL server is running and create the database once:
   ```sql
   CREATE DATABASE demandiq;
   ```
2. **server/.env** — set `DATABASE_URL=mysql://USER:PASSWORD@127.0.0.1:3306/demandiq`.
   URL-encode special characters in the password (`@` → `%40`). See `server/.env.example`.
   Put your email in `ADMIN_EMAIL` if you want access to the `/admin` waitlist page.
3. **Install and migrate**
   ```bash
   cd server
   npm install
   npm run db:migrate        # creates users, user_credentials, waitlist_signups, user_progress
   python -m venv .venv
   .venv\Scripts\pip install -r requirements.txt     # macOS/Linux: .venv/bin/pip install -r requirements.txt
   cd ../client
   npm install
   ```

## Running (start in this order)

1. **MySQL** must be running (Windows: `net start MySQL80` in an Administrator terminal, or start it from Services).
2. **Backend** — `cd server && npm run dev`. Wait for `Server listening on port 3000` and
   `[Database] Connected to MySQL database "demandiq".` It also starts the Python service on :8000 by
   itself; do not start uvicorn separately (two copies would fight over port 8000).
3. **Frontend** — in a second terminal, `cd client && npm run dev`, then open http://localhost:5173.

Keep both terminals open. If the backend is stopped, the UI says so instead of failing silently.
If the backend prints `[Database] NOT READY: …`, the message says what to fix (MySQL not running, wrong
password, missing database, or migrations not run). `GET http://localhost:3000/api/health` shows the same status.
MySQL 8+ needs `?allowPublicKeyRetrieval=true` on `DATABASE_URL` unless you connect over TLS.

## Production

```bash
cd client && npm run build
cd ../server && npm run build && npm start    # serves client/dist and the API on :3000
```

## Other commands (in `server/`)

- `npm run check` / `npm test`: type-check and unit tests. `cd client && npm run check` type-checks the UI.
- `npm run db:generate`: create a new migration after editing `drizzle/schema.ts`; then `npm run db:migrate`.
- `.venv\Scripts\python -m pytest src/ml/test_api.py`: Python API tests (needs `pip install -r requirements-dev.txt`).
