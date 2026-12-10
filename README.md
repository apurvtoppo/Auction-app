# Cognizant Football League Auction

Live mock football auctions with Admin, Auctioneer, Bidder and Spectator views. Read `SPEC.md` for behaviour and `CLAUDE.md` for how the code is organised.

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

## Demo auction (dress rehearsal)

```bash
cd backend
python -m app.seed_demo           # admin + 5 demo users with known PINs, and a draft football demo auction (30 players)
python -m app.seed_demo --reset   # delete the demo auction and build it again
```

It creates 1 auctioneer, 3 bidders and 1 spectator, plus 30 football players in tiers A/B/C and 3 teams. Logins and a step-by-step walk through SPEC.md section 10 are in [`docs/DRESS_REHEARSAL.md`](docs/DRESS_REHEARSAL.md). `sample_data/rehearsal_players.xlsx` is a 100-row import file with a few deliberate mistakes, so the validation report has something to show.

## Public test link

`Dockerfile` builds the whole app into one container and `render.yaml` deploys it to Render's
free plan. Steps, logins and the production safety checks are in [`docs/DEPLOY.md`](docs/DEPLOY.md).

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
| POST | `/api/v1/auth/login` | anyone (username or email; PIN for admin, auctioneer and bidder; returns a JWT) |
| POST | `/api/v1/auth/signup` | anyone (name + email, creates a spectator with no PIN; off when `ALLOW_SIGNUP=false`) |
| POST | `/api/v1/auth/google` | anyone (Google ID token, plus PIN for staff roles; only when `GOOGLE_CLIENT_ID` is set) |
| GET | `/api/v1/auth/config` | anyone (is sign-up on, Google client id) |
| GET | `/api/v1/auth/me` | logged in |
| GET / POST | `/api/v1/users` | admin |
| PATCH / DELETE | `/api/v1/users/{id}` | admin (edit name, username, email, PIN; delete: not yourself, the last admin or a team owner) |
| PUT | `/api/v1/users/{id}/roles` | admin |
| GET / POST | `/api/v1/auctions` | admin (create a draft auction, optional tier limits) |
| GET / PATCH / DELETE | `/api/v1/auctions/{id}` | admin (delete only a draft or completed auction) |
| GET / PATCH | `/api/v1/auctions/{id}/player-order` | admin, auctioneer (group by tier/category, group order, entry or random; preview of upcoming players) |
| GET | `/api/v1/lobby/auctions/{id}/players` | admin, auctioneer, bidder (read-only player list with status and buying team) |
| GET | `/api/v1/appearance` | anyone (the active background picture) |
| GET / POST | `/api/v1/appearance/backgrounds` | admin (list choices; upload any picture, max 50 MB, converted to WebP) |
| PUT | `/api/v1/appearance/background` | admin (`{"key": "builtin:goal-net"}`, `upload:<id>` or `none`) |
| DELETE | `/api/v1/appearance/backgrounds/{id}` | admin |
| GET | `/api/v1/appearance/backgrounds/{id}/image` | anyone (the uploaded picture) |
| GET / POST | `/api/v1/auctions/{id}/players` | admin |
| PATCH / DELETE | `/api/v1/auctions/{id}/players/{player_id}` | admin (edit tier, base points, captain flag...) |
| PUT / DELETE | `/api/v1/auctions/{id}/players/{player_id}/photo` | admin (multipart `file`: any picture, max 50 MB) |
| PUT / DELETE | `/api/v1/auctions/{id}/teams/{team_id}/logo` | admin (multipart `file`) |
| PUT / DELETE | `/api/v1/me/teams/{team_id}/logo` | bidder who owns the team (multipart `file`) |
| GET | `/api/v1/images/{id}` | anyone (a stored photo or logo, WebP, cached for a year) |
| GET | `/api/v1/imports/template` | admin (template .xlsx with sample players) |
| POST | `/api/v1/auctions/{id}/imports` | admin (upload .xlsx/.csv, max 5 MB: preview of first 20 rows + mapping guess) |
| POST | `/api/v1/auctions/{id}/imports/{import_id}/validate` | admin (column mapping in, validation report out; saves nothing) |
| POST | `/api/v1/auctions/{id}/imports/{import_id}/confirm` | admin (save valid rows, `append` or `replace` (draft only), optionally keeping chosen duplicates) |

| GET | `/api/v1/auctions/{id}/results` | admin (every squad with the price paid, unsold list, totals) |
| GET | `/api/v1/auctions/{id}/results/export?format=xlsx\|csv` | admin (Players, Teams and Unsold; text cells starting with `= + - @` are prefixed with `'`) |
| PUT | `/api/v1/auctions/{id}/live/bots` | admin (`{"enabled": true}` starts "Simulate bidders") |

Sample files are in `sample_data/`: `template.xlsx` and a 100-player `sample_players.csv`.

## Realtime (WebSocket)

One room per auction at `ws://<host>/api/v1/auctions/{id}/ws` (Vite proxies it in dev).

1. Send `{"type": "auth", "token": "<jwt>"}` first (within 10 s). Browsers can't set headers on a WebSocket, and a token in the URL ends up in logs.
2. The server answers with a full `state_sync`: the live state, the last 50 chat messages, who is muted and who you are. Every reconnect gets the same.
3. Then events stream in: `lot_shown`, `lot_started`, `bid_placed`, `going`, `lot_sold`, `timer_tick`, `chat_message` and the rest (`backend/app/realtime/events.py`, mirrored in `frontend/src/api/realtime.ts`). Bidders also get their own `bid_eligibility` after each change.
4. Commands: `action` (auctioneer/admin), `bid` (bidders), `chat_send` (everyone), `chat_delete` / `chat_mute` / `chat_unmute` (admin), `ping`, `resync`. Add a `ref` to get an `ack` or `error` with the same `ref`.

Chat is also on REST: `GET/POST /api/v1/auctions/{id}/chat`, `DELETE /chat/{message_id}`, `PUT/DELETE /chat/mutes/{user_id}` (admin).

The frontend uses `useAuctionSocket(auctionId)` (auto-reconnect with backoff). Open `/live-debug/{auctionId}` in a few browsers to watch events end to end.

## Themes, sounds and bots

- **Themes** (Classic, IPL-style, Quiz-show, Retro-arcade) are picked by the admin on the auction's Rules card and reach the auctioneer, bidder and spectator screens live. Each screen keeps its own layout; a theme re-tints the screen's colour families at the same lightness (`frontend/src/themes/`), and `src/test/themes.test.ts` checks WCAG contrast for every theme and screen.
- **Sounds** are synthesised with Web Audio (no files): a fanfare on SOLD, a knock for each Going call in the clock's last 6 seconds and a tick in the last 5 seconds when nobody has bid. The admin can switch them off per auction; each viewer can mute their own device.
- **Simulate bidders** (admin live monitor) starts bots that bid for teams whose owner isn't connected. Every bot bid goes through the same checks as a person's bid (points, minimum-squad reserve, squad and tier caps). Bots never press Sell or Unsold.
- An existing `auction.db` gets new columns (such as `auctions.sounds_enabled`) added on start, so you don't need to delete it.
