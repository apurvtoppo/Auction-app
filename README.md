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
| GET / POST | `/api/v1/auctions` | admin (create a draft auction, optional tier limits) |
| GET | `/api/v1/auctions/{id}` | admin |
| GET / POST | `/api/v1/auctions/{id}/players` | admin |
| PATCH / DELETE | `/api/v1/auctions/{id}/players/{player_id}` | admin (edit tier, base points, captain flag...) |
| GET | `/api/v1/imports/template` | admin (template .xlsx with sample players) |
| POST | `/api/v1/auctions/{id}/imports` | admin (upload .xlsx/.csv, max 5 MB: preview of first 20 rows + mapping guess) |
| POST | `/api/v1/auctions/{id}/imports/{import_id}/validate` | admin (column mapping in, validation report out; saves nothing) |
| POST | `/api/v1/auctions/{id}/imports/{import_id}/confirm` | admin (save valid rows, `append` or `replace` (draft only), optionally keeping chosen duplicates) |

Sample files are in `sample_data/`: `template.xlsx` and a 100-player `sample_players.csv`.

## Realtime (WebSocket)

One room per auction at `ws://<host>/api/v1/auctions/{id}/ws` (Vite proxies it in dev).

1. Send `{"type": "auth", "token": "<jwt>"}` first (within 10 s). Browsers can't set headers on a WebSocket, and a token in the URL ends up in logs.
2. The server answers with a full `state_sync`: the live state, the last 50 chat messages, who is muted and who you are. Every reconnect gets the same.
3. Then events stream in: `lot_shown`, `lot_started`, `bid_placed`, `going`, `lot_sold`, `timer_tick`, `chat_message` and the rest (`backend/app/realtime/events.py`, mirrored in `frontend/src/api/realtime.ts`). Bidders also get their own `bid_eligibility` after each change.
4. Commands: `action` (auctioneer/admin), `bid` (bidders), `chat_send` (everyone), `chat_delete` / `chat_mute` / `chat_unmute` (admin), `ping`, `resync`. Add a `ref` to get an `ack` or `error` with the same `ref`.

Chat is also on REST: `GET/POST /api/v1/auctions/{id}/chat`, `DELETE /chat/{message_id}`, `PUT/DELETE /chat/mutes/{user_id}` (admin).

The frontend uses `useAuctionSocket(auctionId)` (auto-reconnect with backoff). Open `/live-debug/{auctionId}` in a few browsers to watch events end to end.
