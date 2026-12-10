# CLAUDE.md: Cognizant Football League Auction

Read `SPEC.md` first. It is the source of truth for product behaviour.

## Stack
- **Frontend:** React + Vite + TypeScript, React Router, TanStack Query, Tailwind CSS
- **Backend:** FastAPI (Python 3.11+), Pydantic v2, SQLAlchemy 2.x
- **Database:** SQLite for the running app. Excel/CSV files are **import/export formats only**, not the live store.
- **Excel/CSV handling:** pandas + openpyxl
- **Realtime:** FastAPI WebSockets (one room per auction)
- **Auth:** username or email + PIN (PIN only for admin, auctioneer and bidder), optional Google sign-in (ID token checked server-side), JWT in an Authorization header. Anyone can create a spectator profile; only the admin gives other roles.
- **Tests:** pytest (backend), Vitest + React Testing Library (frontend)

## Repo layout
```
auction-app/
  backend/
    app/
      main.py
      core/            # config, security, db session
      models/          # SQLAlchemy models
      schemas/         # Pydantic schemas
      routers/         # controllers: thin, no business logic
      services/        # business logic (bidding rules, import, auction state)
      repositories/    # all DB access
      realtime/        # websocket manager, event types
    tests/
  frontend/
    src/
      pages/{admin,auctioneer,bidder,spectator}/
      components/
      hooks/           # useAuctionSocket, etc.
      themes/
      api/
  sample_data/         # template.xlsx, sample_players.csv
  SPEC.md
  CLAUDE.md
```

## Architecture rules
- Backend is layered: **Router -> Service -> Repository**. Routers never touch the DB. Repositories never contain rules.
- The **server owns the auction state machine and the timer**. Clients display state; they never decide bids, timers or budgets.
- Every bid is validated in `services/bidding_service.py`: auction live, lot active, amount >= current + increment, team budget sufficient, not self-outbid, role allowed.
- Use one asyncio lock per auction when processing bids, so concurrent bids are handled in order.
- WebSocket events are typed (`bid_placed`, `lot_started`, `lot_sold`, `lot_unsold`, `timer_tick`, `auction_paused`, `state_sync`). Define them in one place and mirror the types in the frontend.
- On WebSocket connect or reconnect, send a full `state_sync`.
- Role checks use one reusable FastAPI dependency (`require_role(...)`). Never inline role checks.

## Import rules
- Accept `.xlsx` and `.csv` only, with a size limit (5 MB).
- Never write the upload to disk with the user's filename; use a temp path.
- Flow: parse -> preview -> column mapping -> validation report -> confirm. Nothing is saved before confirm.
- Treat uploaded cell values as data only; never evaluate or render them as HTML (escape in UI). Prefix exports with `'` where a cell starts with `=`, `+`, `-` or `@` to avoid formula injection.

## Conventions
- Python: type hints everywhere, `ruff` + `black`, small functions, docstrings on services.
- TypeScript: strict mode, no `any`, functional components and hooks.
- API paths: `/api/v1/...`. Errors return `{ "detail": "<human-readable message>" }` with correct status codes.
- Money is stored as **integers** (smallest unit, e.g. lakhs or points), never floats.
- Timestamps are stored in UTC.
- Secrets live in `.env` (never committed). Provide `.env.example`.

## Commands
- Backend: `cd backend && uvicorn app.main:app --reload`
- Backend tests: `cd backend && pytest -q`
- Frontend: `cd frontend && npm run dev`
- Frontend tests: `cd frontend && npm test`
- Lint: `ruff check backend && npm --prefix frontend run lint`

## Working agreements for Claude
1. Use **plan mode** first for any feature touching more than 2 files. Propose, then build.
2. Build **one vertical slice at a time** (see build order below). After each slice: run the tests, run the app, fix errors, then summarise what changed in 3 lines.
3. Write or update tests for every service-level rule (bidding, budgets, import validation).
4. Do not add libraries without saying why.
5. Do not change `SPEC.md` silently; propose spec changes and wait for approval.
6. For all UI work, use the `frontend-design` skill. Each role gets a clearly different layout, and every theme must keep text readable.
7. Keep commits small. Suggest a commit message after each working slice.

## Build order
1. Project scaffold, DB models, auth (PIN login), roles
2. Excel/CSV import wizard (template, preview, mapping, validation, confirm)
3. Auction setup (rules, teams, budgets, user/role assignment)
4. Bidding engine (state machine, timer, validation) with tests
5. WebSocket realtime layer
6. Four role interfaces
7. Results page + export
8. Themes, sounds, "Simulate bidders" bots
9. Polish, mobile checks, deployment notes

## Definition of done (per slice)
Tests pass, the app runs without console or server errors, the behaviour matches `SPEC.md`, and the relevant acceptance criterion is demonstrably met.
