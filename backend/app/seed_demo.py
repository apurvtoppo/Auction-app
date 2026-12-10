"""Set up the dress-rehearsal demo auction. Run with `python -m app.seed_demo [--reset]`.

Creates the admin from .env if missing, the 5 demo users with known PINs, and a draft
football demo auction with 30 players and 3 teams. `--reset` deletes the demo auction and makes it
again, which is how you rehearse a second time.
"""

import argparse

from app.core.config import get_settings
from app.core.db import SessionLocal, init_db
from app.repositories.user_repository import UserRepository
from app.services.demo_seed_service import DEMO_USERS, PLAYERS, TEAMS, DemoSeedService
from app.services.user_service import UserService


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--reset", action="store_true", help="delete the demo auction and create it again"
    )
    args = parser.parse_args()

    settings = get_settings()
    problems = settings.production_problems()
    if problems:
        raise SystemExit("Refusing to seed in production: " + "; ".join(problems))
    init_db()
    with SessionLocal() as db:
        UserService(UserRepository(db)).ensure_admin(
            settings.admin_username, settings.admin_display_name, settings.admin_pin
        )
        result = DemoSeedService(db).run(reset=args.reset)

    if result.created:
        print(
            f"Created '{result.auction.name}' (id {result.auction.id}): "
            f"{len(PLAYERS)} players, {len(TEAMS)} teams, status draft."
        )
    else:
        print(
            f"'{result.auction.name}' (id {result.auction.id}) already exists; left as it is. "
            "Use --reset to start it again."
        )
    print("\nLogins (username / PIN):")
    print(f"  {settings.admin_username:<11} {'(ADMIN_PIN in .env)':<22} admin")
    for user in DEMO_USERS:
        roles = ", ".join(r.value for r in user.roles)
        print(f"  {user.username:<11} {user.pin:<22} {roles}")


if __name__ == "__main__":
    main()
