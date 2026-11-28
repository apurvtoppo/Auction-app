"""Domain errors raised by services and turned into `{"detail": ...}` responses."""


class ServiceError(Exception):
    """Base service error with an HTTP status and a human-readable message."""

    status_code = 400

    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


class InvalidCredentialsError(ServiceError):
    status_code = 401


class LockedOutError(ServiceError):
    status_code = 429


class RoleConflictError(ServiceError):
    status_code = 422


class ConflictError(ServiceError):
    status_code = 409


class NotFoundError(ServiceError):
    status_code = 404


class PayloadTooLargeError(ServiceError):
    status_code = 413


class UnsupportedFileError(ServiceError):
    status_code = 415


class ForbiddenError(ServiceError):
    status_code = 403
