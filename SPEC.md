# Mock Auction App: Product Spec

## 1. Goal
A web app to run fun, live **mock auctions** (sports-style player auctions, quiz-show auctions, office games). An admin imports items from an Excel/CSV file, assigns roles to users, and runs a live auction where teams bid in real time. Each role gets its own interface.

## 2. Users and roles
| Role | Can do | Interface |
|---|---|---|
| **Admin** | Create auctions, import items, create users, assign roles/teams, set rules and theme, override anything, export results | Control-panel dashboard |
| **Auctioneer** | Start/pause lots, accept or reject bids, mark SOLD/UNSOLD, move to next lot | Big-screen "stage" view with large controls |
| **Bidder** (team owner) | Place bids for their team, see own budget and squad | Mobile-first bidding view, large buttons |
| **Spectator** | Watch live lot, bid history, leaderboard | Read-only display |

One user has exactly one role per auction. Admin can change roles at any time.

## 3. Core concepts
- **Auction**: name, status (draft / live / paused / completed), theme, rules, list of lots.
- **Lot (item)**: imported row, e.g. name, category, base price, plus any extra columns kept as free-form attributes.
- **Team**: name, colour, budget, owner (a bidder user), won lots.
- **Bid**: team, lot, amount, timestamp, accepted flag.
- **User**: username, display name, role, team (optional), join PIN.

## 4. Rules (configurable per auction, with these defaults)
- Starting price = lot's base price.
- Bid increment: fixed amount, or tiered (e.g. +1 up to 10, +2 above).
- Lot timer: 30 s, reset to 10 s if a bid lands in the last 10 s.
- A team cannot bid above its remaining budget.
- Optional: max lots per team; minimum lots per team.
- Highest accepted bid when timer ends = SOLD. No bids = UNSOLD.
- A team cannot outbid itself.
- Auctioneer can pause, undo the last bid, or force-sell/unsold.

## 5. Data import (the "user-added database")
- Admin uploads `.xlsx` or `.csv`.
- Flow: upload → preview first 20 rows → map columns (name, category, base price, others) → validation report (missing names, non-numeric prices, duplicates) → confirm import.
- Extra columns are stored as lot attributes and shown on the lot card.
- Provide a downloadable **template file** with sample data.
- Re-import into the same auction should offer "replace" or "append".
- Export results to `.xlsx`/`.csv`: lots, buyer team, final price, unsold list, team budgets left.

## 6. Screens
**Admin:** auctions list; auction setup (rules, theme); import wizard; users and roles; team setup; live monitor; results and export.
**Auctioneer:** current lot (large), timer, current high bid and team, bid feed, buttons: Start, Pause, Sold, Unsold, Undo bid, Next lot.
**Bidder:** current lot card, timer, current price, one big "Bid +X" button, own budget and squad, other teams' remaining budgets.
**Spectator:** current lot, bid ticker, team leaderboard (budget left, lots won), recently sold list.

## 7. Realtime behaviour
- All connected clients see state changes within about 1 second via WebSocket.
- The server is the single source of truth for the timer and bid validation. Clients never decide.
- Concurrent bids: first valid bid received wins; the other gets a clear "outbid" message.
- Reconnect restores the current state.

## 8. Fun layer
- Themes: Classic, IPL-style, Quiz-show, Retro-arcade (colours, fonts, sounds on/off).
- Sound/animation on SOLD, countdown tension in the last 5 s.
- "Simulate bidders" admin button: bots bid randomly, for solo testing.
- Team colours and logos.

## 9. Non-goals (v1)
- No real payments or real money.
- No public sign-up; the admin creates all users.
- No multi-admin organisations or billing.

## 10. Acceptance criteria (v1 done when)
1. Admin imports a 100-row Excel file with a validation report.
2. Admin creates 4 users with 4 different roles, plus 3 teams with budgets.
3. A full auction of 10 lots runs with 3 bidder devices, 1 auctioneer and 1 spectator, all in sync.
4. Budgets and bid rules are enforced server-side.
5. Results export opens correctly in Excel.
6. The app works on phone, laptop and projector screens.
