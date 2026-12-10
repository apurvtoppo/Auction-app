# Deploying a public test link

The whole app runs as one Docker container: the React build is served by the FastAPI
server, so pages, API and WebSockets share one URL. Data lives in SQLite inside the
container, which is fine for testing but is **wiped whenever the server restarts**. On every
start the container runs `python -m app.seed_demo`, so the demo users and the draft
the football demo auction are always there.

## Render (free, no card)

1. Sign up at render.com (GitHub or email).
2. Open <https://render.com/deploy?repo=https://github.com/apurvtoppo/Auction-app>.
3. Render reads `render.yaml`. When it asks for **ADMIN_PIN**, type a private 4 to 6 digit
   PIN. `JWT_SECRET` is generated for you.
4. Click **Deploy Blueprint**. The first build takes about 5 minutes. The link looks like
   `https://mock-auction-xxxx.onrender.com`.

The free plan sleeps after 15 minutes without visits. The next visit wakes it in about a
minute, with fresh demo data. Open the link a minute before you test with others.

## Logins

| User | PIN | Role |
|---|---|---|
| admin | the ADMIN_PIN you set | admin |
| auctioneer | 2222 | auctioneer |
| bidder1, bidder2, bidder3 | 3331, 3332, 3333 | bidder |
| spectator | none (leave the PIN empty) | spectator |

Anyone can also press **Create profile** on the login page, enter a name and an email (or use
Google), and join as a spectator. The admin can then give them another role and a PIN.

## Google sign-in (optional)

The Google button appears only when `GOOGLE_CLIENT_ID` is set. To set it up (about 10 minutes):

1. Open <https://console.cloud.google.com/> and create a project, for example "Cognizant Football League Auction".
2. Go to **APIs & Services → OAuth consent screen** (also called **Google Auth Platform →
   Branding**). Enter the app name and your support email. Choose **External** as the audience,
   add your email as a developer contact, and save. While the app is in "Testing", only the
   test users you add can sign in; press **Publish app** when anyone should. The app only asks
   for name and email, so Google doesn't need to review it.
3. Go to **APIs & Services → Credentials → Create credentials → OAuth client ID**
   (or **Google Auth Platform → Clients → Create client**). Pick **Web application**.
4. Under **Authorized JavaScript origins**, add every address the app is opened from:
   `https://mock-auction.onrender.com` (your Render link), and for local testing
   `http://localhost` and `http://localhost:5173`. No redirect URI is needed.
5. Press **Create** and copy the **Client ID**. It ends in `.apps.googleusercontent.com`.
   It is not a secret. You don't need the client secret.
6. In Render, open the service → **Environment** → **Add environment variable**:
   `GOOGLE_CLIENT_ID` = the client id. Save; Render redeploys. Locally, put the same line in
   `backend/.env`.

The server checks every Google sign-in token (signature, audience, issuer, expiry) before
trusting it. A Google account is matched to a profile by its Google id, or by its verified
email the first time, so an admin can create `asha@gmail.com` as a bidder and Asha can then
use the Google button plus her PIN.

## Safety checks

The image sets `APP_ENV=production`. In production the server and the seed script refuse to
start when `ADMIN_PIN` is the old default or one of the demo PINs, or when `JWT_SECRET` is
the built-in development value or shorter than 32 characters. Check the deploy log if the
service will not start.

## Any other Docker host

Build with `docker build -t mock-auction .` and run with
`docker run -p 8000:8000 -e ADMIN_PIN=<private> -e JWT_SECRET=<random 40+ chars> mock-auction`.
The host must support WebSockets and must run one instance only (auction state and timers
live in that one process).
