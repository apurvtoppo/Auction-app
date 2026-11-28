"""Short-lived, in-memory holding area for parsed uploads between preview and confirm.

Nothing reaches the database before the admin confirms. A staged upload belongs to one
admin and one auction and expires after `TTL_SECONDS`. This lives in process memory, so it
assumes a single server process (fine for v1).
"""

import secrets
import threading
import time
from dataclasses import dataclass, field

from app.services.errors import NotFoundError
from app.services.import_parser import ParsedTable

TTL_SECONDS = 30 * 60
MAX_STAGED = 50


@dataclass
class StagedImport:
    import_id: str
    auction_id: int
    user_id: int
    filename: str
    table: ParsedTable
    created: float = field(default_factory=time.monotonic)


class ImportStaging:
    """Thread-safe store of staged uploads keyed by a random id."""

    def __init__(self) -> None:
        self._items: dict[str, StagedImport] = {}
        self._lock = threading.Lock()

    def put(self, auction_id: int, user_id: int, filename: str, table: ParsedTable) -> str:
        """Stage a parsed table and return its id."""
        with self._lock:
            self._evict()
            while len(self._items) >= MAX_STAGED:
                oldest = min(self._items.values(), key=lambda s: s.created)
                del self._items[oldest.import_id]
            import_id = secrets.token_urlsafe(16)
            self._items[import_id] = StagedImport(import_id, auction_id, user_id, filename, table)
            return import_id

    def get(self, import_id: str, auction_id: int, user_id: int) -> StagedImport:
        """Return the staged upload, or raise if missing, expired or someone else's."""
        with self._lock:
            self._evict()
            item = self._items.get(import_id)
            if item is None or item.auction_id != auction_id or item.user_id != user_id:
                raise NotFoundError("This upload has expired. Please upload the file again.")
            return item

    def drop(self, import_id: str) -> None:
        with self._lock:
            self._items.pop(import_id, None)

    def clear(self) -> None:
        with self._lock:
            self._items.clear()

    def _evict(self) -> None:
        cutoff = time.monotonic() - TTL_SECONDS
        for key in [k for k, v in self._items.items() if v.created < cutoff]:
            del self._items[key]


import_staging = ImportStaging()
