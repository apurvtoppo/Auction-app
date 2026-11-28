"""Creating users and assigning roles. Only the admin calls these."""

import re

from app.core.security import hash_pin
from app.models.user import Role, User
from app.repositories.auction_repository import TeamRepository
from app.repositories.user_repository import UserRepository
from app.services.auth_service import normalise_username
from app.services.errors import ConflictError, NotFoundError, RoleConflictError, ServiceError
from app.services.role_rules import validate_roles

_PIN_RE = re.compile(r"^\d{4,6}$")


class UserService:
    """User management rules: unique usernames, valid role combinations, keep one admin."""

    def __init__(self, users: UserRepository, teams: TeamRepository | None = None) -> None:
        self.users = users
        self.teams = teams

    def list_users(self) -> list[User]:
        """All users, oldest first."""
        return self.users.list_all()

    def create_user(self, username: str, display_name: str, pin: str, roles: list[Role]) -> User:
        """Create a user after checking the username is free and the roles are allowed."""
        clean_roles = validate_roles(roles)
        if not _PIN_RE.match(pin):
            raise ServiceError("PIN must be 4 to 6 digits.")
        key = normalise_username(username)
        if self.users.get_by_username(key):
            raise ConflictError(f"Username '{key}' is already taken.")
        return self.users.create(key, display_name.strip(), hash_pin(pin), clean_roles)

    def set_roles(self, user_id: int, roles: list[Role]) -> User:
        """Replace a user's roles. The last admin cannot lose the Admin role."""
        clean_roles = validate_roles(roles)
        user = self.users.get_by_id(user_id)
        if user is None:
            raise NotFoundError("User not found.")
        losing_admin = Role.ADMIN in user.roles and Role.ADMIN not in clean_roles
        if losing_admin and self.users.count_with_role(Role.ADMIN) <= 1:
            raise RoleConflictError("This is the last admin. Make someone else admin first.")
        if Role.BIDDER in user.roles and Role.BIDDER not in clean_roles and self.teams:
            owned = self.teams.list_owned_by(user.id)
            if owned:
                names = ", ".join(t.name for t in owned)
                raise RoleConflictError(
                    f"{user.display_name} owns {names}. Give the team another owner first."
                )
        return self.users.set_roles(user, clean_roles)

    def update_user(self, user_id: int, display_name: str | None, pin: str | None) -> User:
        """Change a user's display name and/or reset their PIN."""
        user = self.users.get_by_id(user_id)
        if user is None:
            raise NotFoundError("User not found.")
        changes: dict[str, object] = {}
        if display_name is not None:
            if not display_name.strip():
                raise ServiceError("Display name can't be blank.")
            changes["display_name"] = display_name.strip()
        if pin is not None:
            if not _PIN_RE.match(pin):
                raise ServiceError("PIN must be 4 to 6 digits.")
            changes["pin_hash"] = hash_pin(pin)
        return self.users.update(user, changes) if changes else user

    def ensure_admin(self, username: str, display_name: str, pin: str) -> tuple[User, bool]:
        """Create the first admin if missing. Returns (user, created)."""
        existing = self.users.get_by_username(normalise_username(username))
        if existing:
            return existing, False
        return self.create_user(username, display_name, pin, [Role.ADMIN]), True
