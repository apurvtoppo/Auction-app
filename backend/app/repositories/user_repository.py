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

    def list_all(self) -> list[User]:
        return list(self.db.scalars(select(User).order_by(User.id)))

    def count_with_role(self, role: Role) -> int:
        stmt = select(func.count()).select_from(UserRole).where(UserRole.role == role)
        return int(self.db.scalar(stmt) or 0)

    def create(self, username: str, display_name: str, pin_hash: str, roles: list[Role]) -> User:
        user = User(username=username, display_name=display_name, pin_hash=pin_hash)
        user.role_rows = [UserRole(role=r) for r in roles]
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        return user

    def set_roles(self, user: User, roles: list[Role]) -> User:
        user.role_rows = [UserRole(role=r) for r in roles]
        self.db.commit()
        self.db.refresh(user)
        return user
