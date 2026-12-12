# Cognizant Football League Auction: Product Spec (v1.8)

> v1.8 (12 Dec 2026): a **tier plan** for the player order (section 4.8): the admin or auctioneer lines up tier blocks that come first (which tier, how many players, picked at random or by hand) and can set the total number of players in the auction. The player list shows that play order to everyone.
> v1.7 (10 Dec 2026): a **Squads** button in the top bar for bidders, the auctioneer and spectators shows every team's squad pitch side by side (view only); bidders also flip their squad pitch to any rival; spectators get the Players list too.
> v1.6 (10 Dec 2026): a full-width bidder screen for PCs (section 6.1), with a formation each team picks for its squad pitch. The side size follows the admin's minimum squad; the rest of the maximum squad are substitutes.
> v1.5 (10 Dec 2026): the app is the **Cognizant Football League Auction**, and all sample and demo data is football (30 demo players). Every player is on a **60-second clock** that restarts on each bid; the last 6 seconds show Going 1, Going 2, Going 3, then SOLD (the Going button is gone). Sell player and Unsold work at any time. A pop-up shows all of a player's details, and a live ticker sits above the chat.
> v1.4 (29 Nov 2026): the admin edits and deletes user profiles; player photos and team logos (section 4.9); any picture format and size for photos, logos and backgrounds.
> v1.1 (28 Nov 2026): includes Preeti's auction rules and her answers to the open questions.
> v1.3 (29 Nov 2026): the admin or auctioneer sets the order players come up (grouped by tier or category, entry or random order).
> v1.2 (29 Nov 2026): self-service profiles (email or Google), no PIN for spectators, admin edits and deletes auctions, player list for admin, auctioneer and bidders, football background pictures.

## 1. Goal
A web app to run the **Cognizant Football League Auction**: a fun, live mock auction of football players. An admin imports players from an Excel/CSV file, sets up teams, points and rules, assigns roles to users, and runs a live auction in which teams bid points in real time. Each role gets its own interface.

## 2. Users and roles
| Role | Can do | Interface |
|---|---|---|
| **Admin** | Create, edit and delete auctions, import and edit players and their photos, create, edit and delete users, assign roles and teams, set rules, points, timer, theme and the background picture, override anything, export results | Control-panel dashboard |
| **Auctioneer** | Show the next player, start bidding (which starts the clock), confirm the sale with **Sell player** at any time, mark a player unsold at any time, undo the last bid, pick unsold players for re-bidding, set the timer and increment, see the player list | Big-screen "stage" view with large controls |
| **Bidder** (team owner) | Bid for their team, rename their own team and change its logo, see their points and squad, see the player list | Mobile-first bidding view, large buttons |
| **Spectator** | Watch the auction (view only), see the player list and every team's squad, and use the chat. | Read-only display plus chat |

- A user can have **several roles** (for example Admin + Auctioneer, or Admin + Bidder). The admin assigns roles and can change them at any time. A user who has more than one role picks which view to open.
- A bidder is linked to exactly one team per auction.
- A user **cannot hold both the Auctioneer and Bidder roles**. The server rejects that combination. Admin can be combined with either one.
- **Profiles.** Anyone can create a profile with their **name** (required) and **email**, or with their **Google account** (Sign in with Google). A new profile is a **Spectator**. Only the admin gives out the Admin, Auctioneer and Bidder roles.
- **PINs.** Admins, auctioneers and bidders log in with their username or email **plus a 4 to 6 digit PIN** set by the admin (with Google: the Google account plus the PIN). Spectators need **no PIN**. When the admin gives a staff role to a profile without a PIN, the admin sets the PIN at the same time.
- The admin can still create users directly (username and/or email, name, roles, and a PIN for staff roles), and can switch self-service sign-up off.
- The admin can **edit** any profile (name, username, email, PIN) and **delete** it after a confirm. The server refuses to delete your own profile, the last admin, or a bidder who still owns a team (give the team another owner first). A deleted user's chat messages go with them; their bids stay, without their name.

## 3. Core concepts
- **Auction**: name, status (draft / live / paused / completed), theme, rules, list of players, teams.
- **Player (lot)**: an imported row with name, category, **tier**, **base points**, **captain flag**, plus any extra columns, which are kept as free-form attributes.
- **Tier**: a label set by the admin, for example A / B / C or Platinum / Gold / Silver.
- **Team**: name (editable by the admin and by the team's own bidder), colour, points budget, owner (a bidder), drafted players and the price paid for each.
- **Bid**: team, player, amount in points, timestamp.
- **Sale**: player, team, final points. A sale exists only once the Auctioneer presses **Sell player**.
- **Chat message**: author, auction, text, timestamp.
- **User**: username, display name, email (optional, unique), linked Google account (optional), roles, PIN (only needed for Admin, Auctioneer and Bidder).
- **Background picture**: one app-wide picture chosen by the admin: a built-in football picture, an uploaded picture, or none.

## 4. Rules (set per auction by the admin; the auctioneer can also change the timer and increment)
### 4.1 Points
- Money is **points**, stored as whole numbers. The admin sets the starting points for each team. Every team gets the same amount by default; the admin can adjust a single team.
- Every player has **base points**. The first bid on a player is the base points. Each later bid is the current bid plus the increment.
- The increment is a fixed number of points, set by the admin or the auctioneer. It can be changed between players.
- A team's **Bid** button is disabled whenever the team can't legally make the next bid: not enough points, the team is full, the tier limit is reached, or the team already holds the highest bid. The server checks every bid again; the button state is only a hint.
- A team must keep enough points to reach the minimum squad size. Maximum bid = remaining points − (players still needed to reach the minimum − 1) × the lowest base points among players still available.

### 4.2 Squad limits
- The admin sets the **minimum and maximum players per team**.
- The admin sets the **maximum players per tier per team** (for example at most 2 tier-A players).
- Captains count towards squad size and tier limits.

### 4.3 Captains
- The admin can mark a player as a captain.
- Captains are **not auctioned**. Before the auction starts, the admin assigns each captain to a team at 0 points.

### 4.4 Flow of one player
1. **Show player.** The Auctioneer brings up the next player. Everyone sees the player's details. Bidding is closed.
2. **Start bid.** The Auctioneer presses **Start bid**. Bidders can now bid and the **60-second clock** starts (section 4.5).
3. **Bidding.** Bids are accepted automatically if the server's checks pass. Two bids at the same moment: the first valid one wins and the other bidder sees "You were outbid". **Every accepted bid restarts the clock at the full 60 seconds.**
4. **Going 1 → Going 2 → Going 3.** In the clock's last 6 seconds, when someone has bid, every screen shows **Going 1** (6 seconds left), **Going 2** (4 seconds left) and **Going 3** (2 seconds left). Nobody clicks anything for this. A new bid restarts the clock, so the countdown starts again.
5. **Sold.** When the clock reaches zero with a high bid, bidding closes and every screen shows "SOLD to <team>", waiting for the Auctioneer. With no bids it shows "Time is up: no bids".
6. **Sell player.** The Auctioneer presses **Sell player**. Only then is the player drafted to the highest bidder and the points taken from that team. Reaching SOLD on the clock never moves the player by itself.
7. **Sell player and Unsold work at any time** while a player is on stage: Sell player once somebody has bid (it closes bidding early), Unsold whether or not there are bids. Unsold drops that player's bids, so they come back later at their base points.
- The Auctioneer can **undo the last bid** while the player is on stage. This reopens bidding with a fresh clock.
- The Admin can do everything the Auctioneer can.

### 4.5 Timer
- Every player is on the clock. It runs for **60 seconds** by default; the Admin or the Auctioneer can change the length between players.
- The server runs the clock. Start bid starts it, every bid restarts it at the full time, and at zero bidding closes (4.4 step 5).
- Pause freezes the clock and blocks bids until Resume, which carries on from where it stopped.
- Countdown sound: a knock for each Going call, and a tick for each of the last 5 seconds when nobody has bid.

### 4.6 Unsold players
- Unsold players go to an **unsold pool**.
- After every player has been up once, the Auctioneer opens the **unsold round** and **picks** which unsold player comes back next. The bidding flow is the same as 4.4.
- A returning player starts at the same base points.
- A player can go unsold again. The Auctioneer can keep re-running the unsold round or end the auction.

### 4.7 End of auction
- The Auctioneer or the Admin presses **End auction**. The status becomes completed.
- Teams below the minimum squad size at the end get a warning on the results page.

### 4.8 Player order (first round)
- The Admin or the Auctioneer decides the order players come up in the first round:
  - **Groups:** no groups, **by tier**, or **by category**. With groups, they set the order of the groups (for example tier A first, then B, then C). Players with no tier or category come last.
  - **Inside each group:** **entry order** (the order players were added or imported) or **random**. A random order is drawn once and shown in advance; "Shuffle again" draws a new one.
- The admin's setup page, the admin live monitor and the auctioneer stage show the upcoming players in that order. A change applies from the next "Show next player"; captains are never in the list.
- **Tier plan (runs first):** the Admin or the Auctioneer can line up **tier blocks**, in any order. Each block is one tier and a number of players, for example: tier B, 5 players; then tier A, 10 players; then tier C, 8 players. The same tier can appear in more than one block, and a player never comes up twice.
  - Each block's players are either **drawn at random** from that tier (drawn once and shown in advance, like the random order above; "Shuffle again" draws again) or **hand-picked** by the Admin or Auctioneer, who also sets their order. A random block skips players that any block picked by hand.
  - If a tier has fewer players left than its block asks for, the block takes what is left and the screen says so.
  - Players in no block come after the blocks, in the group and inside-group order above.
- **Number of players:** the Admin or the Auctioneer can set how many players come up in the first round (for example 40 of 50), or leave it at all players. Players past that number are **not in this auction**: they are not shown on stage and don't count as players still to come. Players already up always count towards the number.
- The plan can change at any time, also during the auction; it applies from the next "Show next player".
- **Everyone sees the order:** the player list (admin Players section and the Players button for the Auctioneer, Bidders and Spectators) lists players in play order, numbered #1, #2, ...; players not in this auction come next, marked "Not in this auction", then captains.
- The unsold round is unchanged: the Auctioneer picks each player.

### 4.9 Pictures: player photos and team logos
- The admin can add, change or remove a **photo for every player** (from the add-player form or a player's Edit form).
- A team can have a **logo picture**, shown instead of the emoji or initials everywhere the team appears. The admin sets it for any team; the team's bidder (the captain who owns the team) sets it for their own team only.
- **Any picture works, at any size**: phone photos including iPhone HEIC, JPEG, PNG, WebP, GIF, BMP, TIFF, AVIF, ICO and SVG drawings. The same goes for background pictures. The server turns every upload the right way up, shrinks it (photos to 1000 px, logos to 512 px, backgrounds to 2400 px on the longest side) and stores it as WebP, so a 20 MB camera photo becomes a few hundred KB. SVG is turned into PNG in the browser first. The only limit is 50 MB per file, so uploads stay possible on a phone connection.
- When a player is **up for auction**, their photo is shown with their details on the auctioneer stage, bidder, spectator and admin live screens. Photos also show in the player list.
- Deleting a player, team or auction deletes its pictures.

## 5. Data import and player management
- The admin uploads `.xlsx` or `.csv`.
- Flow: upload → preview the first 20 rows → map columns (name, category, **tier**, **base points**, **captain**, others) → validation report (missing names, non-numeric or negative base points, unknown tiers, duplicates) → confirm import.
- Rows with errors are skipped, and the report lists them. Duplicates (same name, ignoring case and spaces) are flagged and skipped unless the admin keeps them.
- A **Players** section, where the admin sees every player once added or imported, and adds, edits or deletes players, including tier, base points and the captain flag. Editing is allowed while the auction is a draft, and during a live auction for players not yet up.
- The **Auctioneer**, **Bidders** and **Spectators** see the same player list (read-only) from their screens (a **Players** button in the top bar): name, tier, category, base points, captain flag and status (not yet up, sold to which team for how much, unsold).
- Extra columns are stored as player attributes and shown on the player card.
- Provide a downloadable **template file** with sample data, including tier, base points and captain columns. All sample and demo data is football (positions such as Goalkeeper, Defender, Midfielder, Forward), never cricket.
- Re-import into the same auction offers "replace" (draft only) or "append".
- Export results to `.xlsx`/`.csv`: players, buying team, final points, unsold list, team points left.

## 6. Screens
**Admin:** auctions list with Edit and Delete (only a draft or completed auction can be deleted, after a confirm; it removes its players, teams, bids and chat); auction setup (points, increment, timer, squad and tier limits, theme); import wizard; players section; users and roles; background picture; teams; live monitor; results and export.
**Auctioneer:** current player (large); status (Showing / Bidding / Going 1 / 2 / 3 / Sold-pending); the clock; current high bid and team; bid feed. Buttons: Show next player, Start bid, Sell player, Unsold, Undo bid, Pause, Unsold round, End auction.
**Bidder:** current player card, status and clock, current price, one big **Bid +X** button (disabled with the reason shown when the team can't bid), own points and squad, rename own team.
**Bidder on a PC** (screens 1280 px wide or more; phones keep the one-column view): see section 6.1.
**Spectator:** current player, bid ticker, all teams.
**Everyone:**
- **Player details pop-up**: the player on stage (and every name in the player list) has a "View full details" button that opens a pop-up with the photo, position, tier, base points, captain flag, status and every extra column, nothing cut short.
- **Going banner**: Going 1 / 2 / 3 and SOLD are shown large on every live screen.
- **Live ticker** just above the chat: short automatic lines on what is happening, newest first (auction started, player up next, bidding open, each bid, Going calls, SOLD, sold to a team, unsold, bid undone, pause and resume, unsold round, auction ended). It is kept in the server's memory, so a restart empties it.
- **Team panel**: every team's points left and squad, with the points paid for each player.
- **Chat window**: anyone in the auction can post. Spectators can chat too. The admin can delete messages and mute a user.

### 6.1 Bidder screen on a PC
- **League table strip** across the top: every team's points left, squad size and tier slots. The team holding the top bid and the bidder's own team are marked.
- **Left:** the bidder's team (rename, logo), a **budget planner** (points left, max bid now, points per slot still needed, and "if you win at X": points left, next max bid, players still needed), the **squad on a football pitch**, and **scout notes**.
- **Squad pitch:** the number of players on the pitch is the admin's **minimum squad** (2 to 11 a side; with no minimum set, the maximum squad, up to 11). The rest of the **maximum squad** sits on a **bench** as substitutes. For example, min 7 and max 10 gives a 7-a-side pitch and 3 substitutes; min 11 and max 15 gives 11 a side and 4 substitutes. Bought players sit in their positions (Goalkeeper, Defender, Midfielder, Forward, read from the player's category) in the team's **formation**; players beyond the formation's places for their position, or with no football position, go to the bench. Each team's bidder picks its own formation from the shapes that fit the side size (for 7 a side: 2-3-1 by default, 3-2-1, 2-2-2, 3-1-2; for 11 a side: 4-3-3 by default, 4-4-2, 4-2-3-1, 3-5-2, 3-4-3, 5-3-2). If the admin changes the squad size, a pick that no longer fits falls back to that size's default. The player on stage shows in yellow where they would fit (on the bench if the pitch places are full). The formation is a guide only, never a bidding rule.
- **Rivals' squads:** tabs on the squad pitch flip between the bidder's own team and every other team, so they can plan bids and spot which positions rivals still need. Other teams' pitches are view only; only the owning bidder changes a formation.
- **Scout notes** for the player on stage: whether the team can afford the next bid, whether it has a slot in the player's tier, whether it needs the position in its formation, how many players of that position are still to come, and what that tier has sold for so far.
- **Centre:** the Going banner, the player card, a **bidding war chart** (each bid on this player as a step chart in team colours), a **rivals board** (each team's points left, max bid, tier slots left, and whether it can make the next bid), then the live ticker above the chat.
- **Right, pinned while the page scrolls:** the **bid dock**: current bid, a **countdown ring** that drains round the Bid button (green, amber, then red) with three Going dots, the keyboard shortcut (**Space** or **B** bids, except while typing), and a one-click "outbid, bid again" bar. Below it, **coming up next**: the next 5 players in the order, each with a star for the bidder's **watchlist** (kept in that browser).
- **Alerts when in another tab** (the bidder switches them on): the tab title flashes and, if the browser allows, a desktop notification appears when the team is outbid or a starred player comes on stage.

## 7. Realtime behaviour
- All connected clients see state changes within about 1 second via WebSocket.
- The server is the single source of truth for the timer, bids, points and sales. Clients never decide.
- Reconnect restores the current state, including recent chat.

## 8. Fun layer
- Themes: Classic, Stadium Lights (league style), Quiz-show, Retro-arcade (colours, fonts, sounds on/off). The admin picks the theme; each viewer can mute sound on their own device.
- Sound and animation on SOLD and during Going 1/2/3, plus countdown tension in the clock's last seconds.
- "Simulate bidders" admin button: bots bid randomly for teams that have no connected owner, staying within points and limits, for solo testing.
- Team colours, with an emoji or initials as the logo, or an uploaded logo picture (section 4.9).
- **Background picture**: football-themed pictures (stadium at night, pitch from above, match ball, goal net) shown faintly behind every screen, including the login page, under the theme's colours so text stays readable. The admin picks one, uploads their own (any picture format, up to 50 MB; see section 4.9), or switches it off.

## 9. Non-goals (v1)
- No real payments or real money.
- No email verification or password reset: a profile's email is not confirmed (Google sign-in is). Spectators log in with their email alone, so a spectator profile is only as private as its email address.
- No multi-admin organisations or billing.

## 10. Acceptance criteria (v1 done when)
1. The admin imports a 100-row Excel file with tiers, base points and captains, and gets a validation report, then edits a player's tier and base points.
2. The admin creates users with several roles (including one user with two roles), and 3 teams with points, squad limits and tier limits.
3. A full auction of the 30 demo football players runs with 3 bidder devices, 1 auctioneer and 1 spectator, all in sync, using Start bid, the 60-second clock with Going 1/2/3, and Sell player.
4. At least one unsold player is picked by the Auctioneer and re-auctioned in the unsold round.
5. Points, squad limits, tier limits and bid rules are enforced server-side, and a Bid button is disabled when the team can't bid.
6. Chat messages appear for every connected user within about 1 second.
7. The results export opens correctly in Excel.
8. The app works on phone, laptop and projector screens.
