"""Creating users and assigning roles. Only the admin calls these."""

import re

from app.core.security import hash_pin
from app.models.user import PIN_ROLES, Role, User
from app.repositories.auction_repository import TeamRepository
from app.repositories.user_repository import UserRepository
from app.services.auth_service import normalise_username
from app.services.errors import ConflictError, NotFoundError, RoleConflictError, ServiceError
from app.services.profile_rules import clean_display_name, free_username, normalise_email
from app.services.role_rules import validate_roles

_PIN_RE = re.compile(r"^\d{4,6}$")
PIN_FORMAT = "PIN must be 4 to 6 digits."
PIN_REQUIRED = "Admins, auctioneers and bidders need a PIN (4 to 6 digits). Spectators don't."


def _needs_pin(roles: list[Role]) -> bool:
    return bool(PIN_ROLES.intersection(roles))


class UserService:
    """User management rules: unique usernames and emails, valid role combinations, a PIN
    for every role that needs one, and always at least one admin."""

    def __init__(self, users: UserRepository, teams: TeamRepository | None = None) -> None:
        self.users = users
        self.teams = teams

    def list_users(self) -> list[User]:
        """All users, oldest first."""
        return self.users.list_all()

    def create_user(
        self,
        username: str | None,
        display_name: str,
        pin: str | None,
        roles: list[Role],
        email: str | None = None,
    ) -> User:
        """Create a user. Needs a username or an email (or both); a PIN only for staff roles."""
        clean_roles = validate_roles(roles)
        clean_email = normalise_email(email) if email else None
        if clean_email and self.users.get_by_email(clean_email):
            raise ConflictError(f"A profile with the email '{clean_email}' already exists.")
        if username:
            key = normalise_username(username)
            if not key:
                raise ServiceError("Username can't be blank.")
            if self.users.get_by_username(key):
                raise ConflictError(f"Username '{key}' is already taken.")
        elif clean_email:
            key = free_username(clean_email, self.users.get_by_username)
        else:
            raise ServiceError("Give the user a username or an email.")
        pin_hash = self._pin_hash_for(clean_roles, pin)
        return self.users.create(
            key, clean_display_name(display_name), pin_hash, clean_roles, email=clean_email
        )

    def set_roles(self, user_id: int, roles: list[Role], pin: str | None = None) -> User:
        """Replace a user's roles. The last admin cannot lose the Admin role.

        Giving a staff role to someone without a PIN (for example a spectator who signed up)
        needs a PIN in the same request.
        """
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
        if pin is not None:
            if not _PIN_RE.match(pin):
                raise ServiceError(PIN_FORMAT)
            self.users.update(user, {"pin_hash": hash_pin(pin)})
        elif _needs_pin(clean_roles) and not user.has_pin:
            raise ServiceError(
                f"{user.display_name} has no PIN yet. Set a PIN to give them this role."
            )
        return self.users.set_roles(user, clean_roles)

    def update_user(
        self,
        user_id: int,
        display_name: str | None,
        pin: str | None,
        email: str | None = None,
        username: str | None = None,
    ) -> User:
        """Change a user's display name, username or email, and/or reset their PIN."""
        user = self.users.get_by_id(user_id)
        if user is None:
            raise NotFoundError("User not found.")
        changes: dict[str, object] = {}
        if username is not None:
            key = normalise_username(username)
            if not key:
                raise ServiceError("Username can't be blank.")
            other = self.users.get_by_username(key)
            if other is not None and other.id != user.id:
                raise ConflictError(f"Username '{key}' is already taken.")
            changes["username"] = key
        if display_name is not None:
            if not display_name.strip():
                raise ServiceError("Display name can't be blank.")
            changes["display_name"] = clean_display_name(display_name)
        if email is not None:
            if email.strip():
                clean_email = normalise_email(email)
                other = self.users.get_by_email(clean_email)
                if other is not None and other.id != user.id:
                    raise ConflictError(f"A profile with the email '{clean_email}' already exists.")
                changes["email"] = clean_email
            else:
                changes["email"] = None
        if pin is not None:
            if not _PIN_RE.match(pin):
                raise ServiceError(PIN_FORMAT)
            changes["pin_hash"] = hash_pin(pin)
        return self.users.update(user, changes) if changes else user

    def delete_user(self, user_id: int, acting_user_id: int) -> None:
        """Delete a profile. Not yourself, not the last admin, and not a team owner.

        Their chat messages go with them; bids they placed stay, without their name.
        """
        user = self.users.get_by_id(user_id)
        if user is None:
            raise NotFoundError("User not found.")
        if user.id == acting_user_id:
            raise RoleConflictError("You can't delete your own profile.")
        if Role.ADMIN in user.roles and self.users.count_with_role(Role.ADMIN) <= 1:
            raise RoleConflictError("This is the last admin. Make someone else admin first.")
        owned = self.teams.list_owned_by(user.id) if self.teams else []
        if owned:
            names = ", ".join(t.name for t in owned)
            raise RoleConflictError(
                f"{user.display_name} owns {names}. Give the team another owner first."
            )
        self.users.delete(user)

    def ensure_admin(self, username: str, display_name: str, pin: str) -> tuple[User, bool]:
        """Create the first admin if missing. Returns (user, created)."""
        existing = self.users.get_by_username(normalise_username(username))
        if existing:
            return existing, False
        return self.create_user(username, display_name, pin, [Role.ADMIN]), True

    # ----- helpers -----

    @staticmethod
    def _pin_hash_for(roles: list[Role], pin: str | None) -> str:
        if pin:
            if not _PIN_RE.match(pin):
                raise ServiceError(PIN_FORMAT)
            return hash_pin(pin)
        if _needs_pin(roles):
            raise ServiceError(PIN_REQUIRED)
        return ""
