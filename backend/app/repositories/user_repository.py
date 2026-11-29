"""All database access for users and roles. No business rules here."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.user import Role, User, UserRole


class UserRepository:
    """Reads and writes `users` and `user_roles`."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get_by_id(self, user_id: int) -> User | None:
        return self.db.get(User, user_id)

    def get_by_username(self, username: str) -> User | None:
        return self.db.scalar(select(User).where(User.username == username))

    def get_by_email(self, email: str) -> User | None:
        return self.db.scalar(select(User).where(User.email == email))

    def get_by_google_sub(self, google_sub: str) -> User | None:
        return self.db.scalar(select(User).where(User.google_sub == google_sub))

    def list_all(self) -> list[User]:
        return list(self.db.scalars(select(User).order_by(User.id)))

    def count_with_role(self, role: Role) -> int:
        stmt = select(func.count()).select_from(UserRole).where(UserRole.role == role)
        return int(self.db.scalar(stmt) or 0)

    def create(
        self,
        username: str,
        display_name: str,
        pin_hash: str,
        roles: list[Role],
        email: str | None = None,
        google_sub: str | None = None,
    ) -> User:
        user = User(
            username=username,
            display_name=display_name,
            pin_hash=pin_hash,
            email=email,
            google_sub=google_sub,
        )
        user.role_rows = [UserRole(role=r) for r in roles]
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        return user

    def list_by_ids(self, ids: list[int]) -> list[User]:
        if not ids:
            return []
        return list(self.db.scalars(select(User).where(User.id.in_(ids))))

    def update(self, user: User, fields: dict[str, object]) -> User:
        for key, value in fields.items():
            setattr(user, key, value)
        self.db.commit()
        self.db.refresh(user)
        return user

    def set_roles(self, user: User, roles: list[Role]) -> User:
        # Keep rows for roles the user still holds; replacing them all would insert a
        # duplicate (user_id, role) before the old row is deleted.
        wanted = set(roles)
        kept = [row for row in user.role_rows if row.role in wanted]
        held = {row.role for row in kept}
        user.role_rows = kept + [UserRole(role=r) for r in roles if r not in held]
        self.db.commit()
        self.db.refresh(user)
        return user

    def delete(self, user: User) -> None:
        self.db.delete(user)
        self.db.commit()
