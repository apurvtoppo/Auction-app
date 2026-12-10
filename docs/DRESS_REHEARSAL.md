# Dress rehearsal checklist

A short walk through the acceptance criteria in `SPEC.md` section 10. Allow about 30 minutes. Tick each box as you go.

## 0. Set up (5 min)

1. Start the app as in the README (backend on :8000, frontend on :5173).
2. In `backend/`, run `python -m app.seed_demo`. It prints the logins below and creates a draft **Cognizant Football League Auction (demo)** with 30 football players and 3 teams. Run it again with `--reset` to start the auction over.
3. Open five browser windows. Use a private window or a different browser for each, because a window keeps one login. Phones on the same Wi-Fi work too: open `http://<your-computer-ip>:5173`.

| Window / device | Username or email | PIN | Opens |
|---|---|---|---|
| Laptop (admin) | `admin` | `ADMIN_PIN` in `.env` (default `1234`) | Admin control panel |
| Laptop or projector | `auctioneer` | `2222` | Auctioneer stage |
| Phone 1 | `bidder1` | `3331` | Mumbai Mariners FC ⚓ |
| Phone 2 | `bidder2` | `3332` | Delhi Thunder FC ⚡ |
| Phone 3 | `bidder3` | `3333` | Chennai Tuskers FC 🐘 |
| Projector | `spectator` | none (leave empty) | Spectator display |

Demo rules: 2,000 points per team, increment 20, 6 to 10 players per team, at most 2 tier-A, 4 tier-B and 5 tier-C players per team, a 60-second clock per player. 30 players: 6 in tier A (base 200), 12 in tier B (base 100), 12 in tier C (base 50), as goalkeepers, defenders, midfielders and forwards.

## 1. Import 100 rows, then edit a player (criterion 1)

- [ ] Admin: **Auctions and teams** → create an auction called "Import test" with tiers A, B and C.
- [ ] **Import players** → upload `sample_data/rehearsal_players.xlsx` (100 rows) → check the mapping → **Validate**.
- [ ] The report shows **95 valid, 4 errors, 1 duplicate, 1 warning**: row 11 has no name, row 21 has base points "abc", row 31 has −50, row 41 has tier "Z", row 51 duplicates row 6, and row 61 has a country that looks like a formula.
- [ ] **Confirm** → 95 players, 4 of them captains. Row 71's name `<b>Bold Test</b>` shows as plain text, not in bold.
- [ ] **Players** → change one player's tier and base points → save → the new values stay after a page reload.

## 2. Users, roles and teams (criterion 2)

- [ ] **Users and roles** → create `meera` / PIN `5555` with **Admin + Spectator**. Log in as her: she's asked which view to open.
- [ ] Try to give a user **Auctioneer + Bidder**: it's refused with "A user cannot be both Auctioneer and Bidder."
- [ ] Open the demo auction: 3 teams with 2,000 points, each with a bidder, squad 6 to 10, tier limits A2 / B4 / C5, and "Ready to start".

## 3. Full auction with the 60-second clock (criteria 3 and 5)

Keep every screen visible. After each step, every screen should change within about a second. The live ticker above each chat should log every step.

- [ ] Auctioneer: **Start auction** → **Show next player** (Rafael Costa). Bidders see the player, and their Bid button is disabled with "hasn't started yet". **View full details** opens a pop-up with every detail.
- [ ] **Start bid**: the clock starts at 60. bidder1 bids 200, then bidder2 bids 220. bidder1 sees **"You were outbid"**, and bidder2's button is off with "You already have the highest bid". Each bid puts the clock back to 60.
- [ ] Let the clock run down. At 6 seconds every screen shows **Going 1**, at 4 **Going 2**, at 2 **Going 3**. bidder3 bids 240 during Going 2: the clock goes back to 60.
- [ ] Let it run out: every screen shows **SOLD to Chennai Tuskers FC** (pending). Points haven't changed yet.
- [ ] **Sell player** → SOLD everywhere, and Chennai drops to 1,760 points.
- [ ] Next player: bidder1 bids, then the auctioneer presses **Sell player** straight away with time still on the clock: it sells at once.
- [ ] Next player: bidder2 bids → Auctioneer **Undo bid** (the clock restarts) → bidder2 bids again → Sell.
- [ ] Next player: nobody bids → **Unsold** (Unsold also works with bids on the table; the bids are dropped).
- [ ] Once, press **Pause**: bids are blocked and the clock freezes until **Resume**.
- [ ] Reload one bidder's page during bidding: it comes back with the same player, price, clock and button state.
- [ ] Admin live monitor: switch **Simulate bidders** on to run through the rest quickly.

## 4. Unsold round (criterion 4)

- [ ] After the 30th player, the auctioneer sees **Open the unsold round** → press it → pick an unsold player → they come back at their base points → sell them.
- [ ] **End auction** (confirm). Every screen shows that the auction is over.

## 5. Chat (criterion 6)

- [ ] The spectator sends a message: it appears on every screen within about a second.
- [ ] The admin (Live monitor) **deletes** it: it disappears everywhere. The admin **mutes** a bidder: that bidder sees "The admin has muted you".

## 6. Results export (criterion 7)

- [ ] Admin → **Results** → the demo auction → **Excel (.xlsx)**. It opens in Excel with three sheets: Players, Teams and Unsold. Any team under 6 players has a warning.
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
