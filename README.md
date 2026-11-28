# Mock Auction App

Live mock auctions with Admin, Auctioneer, Bidder and Spectator views. Read `SPEC.md` for behaviour and `CLAUDE.md` for how the code is organised.

## First run

Backend (Python 3.11+):

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env          # then set JWT_SECRET and ADMIN_PIN
python -m app.seed            # creates the first admin and prints the login
uvicorn app.main:app --reload # http://localhost:8000, API docs at /docs
```

Frontend (Node 20+), in a second terminal:

```bash
cd frontend
npm install
npm run dev                   # http://localhost:5173 (proxies /api to :8000)
```

## Tests and lint

```bash
cd backend && pytest -q
cd frontend && npm test
ruff check backend && npm --prefix frontend run lint
```

## API so far

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/health` | anyone |
| POST | `/api/v1/auth/login` | anyone (username + PIN, returns a JWT) |
| GET | `/api/v1/auth/me` | logged in |
| GET / POST | `/api/v1/users` | admin |
| PUT | `/api/v1/users/{id}/roles` | admin |
