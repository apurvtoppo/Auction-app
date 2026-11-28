# First prompts for Claude Code

Run these in order inside the `auction-app/` folder, after placing `SPEC.md` and `CLAUDE.md` in it.
Start `claude`, press Shift+Tab to enter plan mode for prompts 1, 3, 4 and 5, approve the plan, then let it build.
After each prompt: run the tests, run the app, `git commit`.

---

## Prompt 0: Orientation (no code)
Read SPEC.md and CLAUDE.md. Summarise the product in 5 bullets, list any ambiguities or missing decisions in the spec, and propose sensible defaults for each. Do not write code yet.

## Prompt 1: Scaffold + auth + roles
Scaffold the monorepo exactly as in CLAUDE.md. Backend: FastAPI app with SQLAlchemy models for User, Auction, Team, Lot, Bid, using the Router/Service/Repository layers. Add username+PIN login that returns a JWT, a `require_role` dependency, and a seed script that creates one admin (credentials printed to the console, read from .env). Frontend: Vite + React + TypeScript + Tailwind, a login page, and role-based redirects to four empty placeholder pages (admin, auctioneer, bidder, spectator). Add a health-check endpoint and one pytest for login. Give me the run commands.

## Prompt 2: Import wizard (backend first)
Build the Excel/CSV import in the backend: endpoints to (a) download a template .xlsx with sample rows, (b) upload a file and return a preview of the first 20 rows with detected columns, (c) accept a column mapping and return a validation report (missing names, non-numeric or negative prices, duplicates), (d) confirm to save lots into an auction (replace or append). Follow the import rules in CLAUDE.md. Add pytest tests with a good file, a messy file, and a file with formula-like cells.

## Prompt 3: Import wizard (admin UI)
Build the admin import wizard UI: upload, preview table, column mapping dropdowns, validation report with row-level errors, confirm step, and a success summary. Use the `frontend-design` skill: it should feel clean and friendly, with a stepper at the top. Handle loading and error states.

## Prompt 4: Auction setup
Build admin features: create/edit an auction with rules (increment, timer, last-seconds reset, max lots per team), create teams with colour and budget, create users and assign roles and teams, and show everything on an auction setup page. Include backend endpoints, services with validation, tests, and the UI.

## Prompt 5: Bidding engine
Implement the server-side auction state machine and bidding service per SPEC.md section 4: statuses, start/pause/resume lot, place bid, undo last bid, mark sold/unsold, timer with last-seconds reset, one asyncio lock per auction. Write thorough pytest tests, including concurrent bids, budget limits, self-outbid, and timer reset. No UI yet.

## Prompt 6: Realtime layer
Add the WebSocket layer: one room per auction, typed events defined in one place, full `state_sync` on connect/reconnect, role-aware permissions (only auctioneer/admin can control, only bidders can bid). Add a `useAuctionSocket` hook on the frontend with auto-reconnect, and a tiny debug page that shows live events so we can verify end to end.

## Prompt 7: The four role interfaces
Using the `frontend-design` skill, build the four interfaces from SPEC.md section 6: Admin live monitor, Auctioneer stage view, Bidder mobile-first view (big Bid +X button, own budget, squad), and Spectator display (live lot, ticker, leaderboard). Each must look distinctly different but share the same data hooks. Check each at phone and projector sizes.

## Prompt 8: Results, themes, bots
Add the results page with Excel/CSV export (with formula-injection protection), then themes (Classic, IPL-style, Quiz-show, Retro-arcade) switchable per auction by the admin, optional sounds on SOLD and the final 5-second countdown, and an admin "Simulate bidders" button that adds bots who bid randomly within their budgets.

## Prompt 9: Full dress rehearsal
Create a seed script that sets up a demo auction with 10 lots, 3 teams, 3 bidders, 1 auctioneer and 1 spectator. Then write a short manual test checklist that walks me through the acceptance criteria in SPEC.md section 10, and fix any bugs you find while running through it yourself.

---

### Handy follow-up prompts
- "Review the whole bidding flow for race conditions and rule gaps. List issues, then fix the top 3."
- "Make the Bidder view work well on a small phone in one hand."
- "Write deployment steps for a single small server, with env vars and a process manager."
- "Turn our auction rules and conventions into a reusable skill." (uses skill-creator)
