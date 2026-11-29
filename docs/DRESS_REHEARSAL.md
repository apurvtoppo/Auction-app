# Dress rehearsal checklist

A short walk through the acceptance criteria in `SPEC.md` section 10. Allow about 30 minutes. Tick each box as you go.

## 0. Set up (5 min)

1. Start the app as in the README (backend on :8000, frontend on :5173).
2. In `backend/`, run `python -m app.seed_demo`. It prints the logins below and creates a draft **Demo auction** with 10 players and 3 teams. Run it again with `--reset` to start the auction over.
3. Open five browser windows. Use a private window or a different browser for each, because a window keeps one login. Phones on the same Wi-Fi work too: open `http://<your-computer-ip>:5173`.

| Window / device | Username or email | PIN | Opens |
|---|---|---|---|
| Laptop (admin) | `admin` | `ADMIN_PIN` in `.env` (default `1234`) | Admin control panel |
| Laptop or projector | `auctioneer` | `2222` | Auctioneer stage |
| Phone 1 | `bidder1` | `3331` | Mumbai Mavericks 🦈 |
| Phone 2 | `bidder2` | `3332` | Delhi Dynamos 🔥 |
| Phone 3 | `bidder3` | `3333` | Chennai Chargers ⚡ |
| Projector | `spectator` | none (leave empty) | Spectator display |

Demo rules: 1,000 points per team, increment 20, 3 to 4 players per team, at most 1 tier-A, 2 tier-B and 2 tier-C player per team, timer off. Tier A players have base 200, tier B 100, tier C 50.

## 1. Import 100 rows, then edit a player (criterion 1)

- [ ] Admin: **Auctions and teams** → create an auction called "Import test" with tiers A, B and C.
- [ ] **Import players** → upload `sample_data/rehearsal_players.xlsx` (100 rows) → check the mapping → **Validate**.
- [ ] The report shows **95 valid, 4 errors, 1 duplicate, 1 warning**: row 11 has no name, row 21 has base points "abc", row 31 has −50, row 41 has tier "Z", row 51 duplicates row 6, and row 61 has a country that looks like a formula.
- [ ] **Confirm** → 95 players, 4 of them captains. Row 71's name `<b>Bold Test</b>` shows as plain text, not in bold.
- [ ] **Players** → change one player's tier and base points → save → the new values stay after a page reload.

## 2. Users, roles and teams (criterion 2)

- [ ] **Users and roles** → create `meera` / PIN `5555` with **Admin + Spectator**. Log in as her: she's asked which view to open.
- [ ] Try to give a user **Auctioneer + Bidder**: it's refused with "A user cannot be both Auctioneer and Bidder."
- [ ] Open **Demo auction**: 3 teams with 1,000 points, each with a bidder, squad 3 to 4, tier limits A1 / B2 / C2, and "Ready to start".

## 3. Full auction, timer off then on (criteria 3 and 5)

Keep every screen visible. After each step, every screen should change within about a second.

- [ ] Auctioneer: **Start auction** → **Show next player** (Arjun Rao). Bidders see the player, and their Bid button is disabled with "hasn't started yet".
- [ ] **Start bid**. bidder1 bids 200, then bidder2 bids 220. bidder1 sees **"You were outbid"**, and bidder2's button is off with "You already have the highest bid".
- [ ] Auctioneer: **Going 1**. All screens show Going 1. bidder3 bids 240: the stage goes back to open bidding.
- [ ] **Going 1 → Going 2 → Going 3** (one click each) → every screen shows **SOLD to Chennai Chargers (pending)**. Points haven't changed yet.
- [ ] **Sell player** → SOLD everywhere, and Chennai drops to 760 points.
- [ ] Next player (Kabir Mehta, tier A) → **Start bid**: bidder3's button is **disabled with the tier-limit reason**. bidder1 buys him.
- [ ] Next player (Liam Foster): bidder2 bids → Auctioneer **Undo bid** → bidder2 bids again → Going ×3 → Sell.
- [ ] Next player (Rohan Iyer): nobody bids → **Unsold**.
- [ ] Next player (Sam Okafor): sell him to anyone through Going 1/2/3.
- [ ] **Turn the timer on**: in the auctioneer's *Increment and timer* box, tick **Timer on**, set 15 seconds, then **Save**. Every screen says "15 s timer".
- [ ] Run the last 5 players with the timer. Each time: Show → Start bid → someone bids → the clock runs out → "pending" → **Sell player**. Once, press **Going 1** while the clock runs: the clock stops. Once, press **Pause**: bids are blocked and the clock freezes until **Resume**.
- [ ] Reload one bidder's page during bidding: it comes back with the same player, price and button state.

## 4. Unsold round (criterion 4)

- [ ] After the 10th player, the auctioneer sees **Open the unsold round** → press it → pick **Rohan Iyer** → he comes back at base 100 → sell him.
- [ ] **End auction** (confirm). Every screen shows that the auction is over.

## 5. Chat (criterion 6)

- [ ] The spectator sends a message: it appears on every screen within about a second.
- [ ] The admin (Live monitor) **deletes** it: it disappears everywhere. The admin **mutes** a bidder: that bidder sees "The admin has muted you".

## 6. Results export (criterion 7)

- [ ] Admin → **Results** → Demo auction → **Excel (.xlsx)**. It opens in Excel with three sheets: Players, Teams and Unsold. Any team under 3 players has a warning.
- [ ] **CSV** opens in Excel too, with no strange characters.

## 7. Screens (criterion 8)

- [ ] Phone: the bidder view, plus the auctioneer stage on a phone (the buttons stack two per row).
- [ ] Laptop: the admin live monitor and the results page.
- [ ] Projector or full-screen TV: the spectator display (press F11), readable from the back of the room.
- [ ] Optional: Admin → Rules → switch the theme to Retro-arcade and check that text stays readable on every screen.

## 8. Profiles, player list and background (Dec 2026 additions)

- [ ] Log out. On the login page press **Create profile**, enter a name and an email → you land on the spectator screen with no PIN asked.
- [ ] Log out and log back in with just that email and an empty PIN.
- [ ] Admin → **Users and roles**: the new profile shows "No PIN". Tick **Bidder**: Save stays disabled until you type a PIN. Save, then log in as that email with the PIN.
- [ ] Admin → **Players**: edit a player's tier and base points; the auctioneer's and a bidder's **Players** button (top bar) shows the change within a few seconds.
- [ ] Admin → **Auctions and teams**: **Delete** a test auction (it asks first). Delete is disabled while an auction is live or paused.
- [ ] Admin → **Background picture**: pick **Goal net**, then upload your own picture (any format, even a big phone photo). Every screen and the login page show it faintly behind the content; text stays readable.
- [ ] Auctioneer stage → **Player order**: choose **By tier**, move tier C to the top with ↑, pick **Random**. Start the auction and press **Show next player**: the first name in the Tier C list comes up.
- [ ] Only if `GOOGLE_CLIENT_ID` is set: **Sign in with Google** creates a spectator profile; a staff user types the PIN first, then presses the Google button.

## 9. Photos, logos and user profiles

- [ ] Admin → **Players** → **Edit** a player → **Add photo**: pick a photo straight from a phone (HEIC on iPhone is fine). The thumbnail appears in the list.
- [ ] Admin → **Auctions and teams** → **Edit** a team → **Add logo**. Log in as that team's bidder on a phone → **Rename or change logo** → change it. Every screen's team panel shows the new logo.
- [ ] Start the auction and **Show next player**: the photo shows next to the name on the auctioneer, bidder, spectator and admin live screens.
- [ ] Admin → **Users and roles**: **Edit details** of a test user (name, username, email), then **Delete** it (asks first). Deleting a bidder who owns a team is refused with a message naming the team.
- [ ] On Render's free plan the database starts fresh on every restart, so photos, logos and uploads made during the rehearsal disappear after a restart.

## Optional: solo test with bots

Leave bidder3 logged out. Admin → **Live monitor** → **Start bots**: Chennai Chargers bids by itself, within its points and limits.
