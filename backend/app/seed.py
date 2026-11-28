"""Create the first admin from .env. Run with `python -m app.seed`."""

from app.core.config import get_settings
from app.core.db import SessionLocal, init_db
from app.repositories.user_repository import UserRepository
from app.services.user_service import UserService


def main() -> None:
    """Create tables and the admin user, then print the login details."""
    settings = get_settings()
    init_db()
    with SessionLocal() as db:
        user, created = UserService(UserRepository(db)).ensure_admin(
            settings.admin_username, settings.admin_display_name, settings.admin_pin
        )
    if created:
        print("Admin created.")
        print(f"  username: {user.username}")
        print(f"  PIN:      {settings.admin_pin}")
        print("Change ADMIN_PIN in .env before using this anywhere real.")
    else:
        print(f"Admin '{user.username}' already exists; nothing changed.")


if __name__ == "__main__":
    main()
