# Deploying a public test link

The whole app runs as one Docker container: the React build is served by the FastAPI
server, so pages, API and WebSockets share one URL. Data lives in SQLite inside the
container, which is fine for testing but is **wiped whenever the server restarts**. On every
start the container runs `python -m app.seed_demo`, so the demo users and the draft
"Demo auction" are always there.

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
| spectator | 4444 | spectator |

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
