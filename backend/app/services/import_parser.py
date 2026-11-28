"""Turn an uploaded .xlsx or .csv file into a plain table of strings.

Cell values are treated as data only. Excel formulas are never evaluated: a formula cell
comes back as its formula text (for example "=SUM(A1:A3)").
"""

import io
import os
import tempfile
from dataclasses import dataclass
from typing import BinaryIO

import pandas as pd
from openpyxl import load_workbook

from app.services.errors import PayloadTooLargeError, ServiceError, UnsupportedFileError

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_ROWS = 2000
MAX_COLUMNS = 50
ALLOWED_EXTENSIONS = (".xlsx", ".csv")
_ZIP_MAGIC = b"PK\x03\x04"
_CSV_ENCODINGS = ("utf-8-sig", "cp1252", "latin-1")


@dataclass
class ParsedTable:
    """Header names plus data rows. Every cell is a stripped string ('' when empty)."""

    columns: list[str]
    rows: list[list[str]]
    # Spreadsheet row number (1-based, as the admin sees it) for each data row.
    row_numbers: list[int]


def read_limited(stream: BinaryIO, limit: int = MAX_UPLOAD_BYTES) -> bytes:
    """Read the upload, refusing anything over `limit` bytes without reading it all."""
    data = stream.read(limit + 1)
    if len(data) > limit:
        raise PayloadTooLargeError(f"The file is larger than {limit // (1024 * 1024)} MB.")
    if not data:
        raise ServiceError("The file is empty.")
    return data


def file_kind(filename: str | None, data: bytes) -> str:
    """Return 'xlsx' or 'csv' from the extension, and check the content matches."""
    ext = os.path.splitext((filename or "").lower())[1]
    if ext not in ALLOWED_EXTENSIONS:
        raise UnsupportedFileError("Please upload an .xlsx or .csv file.")
    is_zip = data.startswith(_ZIP_MAGIC)
    if ext == ".xlsx" and not is_zip:
        raise UnsupportedFileError("This file is not a valid .xlsx workbook.")
    if ext == ".csv" and (is_zip or b"\x00" in data[:4096]):
        raise UnsupportedFileError("This file does not look like a CSV text file.")
    return ext[1:]


def parse_upload(filename: str | None, data: bytes) -> ParsedTable:
    """Parse the bytes of an uploaded file into a `ParsedTable`."""
    kind = file_kind(filename, data)
    raw = _read_xlsx(data) if kind == "xlsx" else _read_csv(data)
    return _to_table(raw)


def _read_xlsx(data: bytes) -> list[list[str]]:
    """Read the first worksheet via a temp file with a random name (never the user's)."""
    fd, path = tempfile.mkstemp(suffix=".xlsx")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        try:
            # data_only=False keeps formulas as text instead of cached results.
            workbook = load_workbook(path, read_only=True, data_only=False)
        except Exception as exc:  # openpyxl raises many types for corrupt files
            raise UnsupportedFileError("This file is not a valid .xlsx workbook.") from exc
        try:
            sheet = workbook.worksheets[0]
            rows: list[list[str]] = []
            for values in sheet.iter_rows(max_col=MAX_COLUMNS, values_only=True):
                rows.append([_cell_text(v) for v in values])
                if len(rows) > MAX_ROWS + 50:  # header search slack; real limit checked later
                    break
            return rows
        finally:
            workbook.close()
    finally:
        os.unlink(path)


def _read_csv(data: bytes) -> list[list[str]]:
    """Read CSV text with pandas, every cell as a string and nothing auto-converted."""
    for encoding in _CSV_ENCODINGS:
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:  # pragma: no cover - latin-1 decodes any byte string
        raise UnsupportedFileError("Could not read the text in this CSV file.")
    try:
        frame = pd.read_csv(
            io.StringIO(text),
            header=None,
            names=list(range(MAX_COLUMNS)),  # tolerate rows of uneven length
            dtype=str,
            keep_default_na=False,
            skip_blank_lines=False,
            sep=_guess_delimiter(text),
            nrows=MAX_ROWS + 50,
        )
    except (pd.errors.ParserError, pd.errors.EmptyDataError, ValueError) as exc:
        raise ServiceError("Could not read this CSV file. Check its separators.") from exc
    return [[_cell_text(v) for v in row[:MAX_COLUMNS]] for row in frame.itertuples(index=False)]


def _guess_delimiter(text: str) -> str:
    """Pick comma, semicolon or tab, whichever appears most in the first line."""
    first = next((line for line in text.splitlines() if line.strip()), "")
    return max((",", ";", "\t"), key=first.count)


def _cell_text(value: object) -> str:
    """Convert a cell to stripped text. Whole floats like 100.0 become '100'."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, float):
        if value != value:  # NaN
            return ""
        if value.is_integer():
            return str(int(value))
    return str(value).strip()


def _to_table(raw: list[list[str]]) -> ParsedTable:
    """Use the first non-empty row as the header; drop fully empty rows."""
    header_index = next((i for i, row in enumerate(raw) if any(row)), None)
    if header_index is None:
        raise ServiceError("The file has no data.")
    header = raw[header_index]
    width = max(i + 1 for i, cell in enumerate(header) if cell)
    columns = _unique_headers(header[:width])
    rows: list[list[str]] = []
    numbers: list[int] = []
    for offset, row in enumerate(raw[header_index + 1 :], start=header_index + 2):
        cells = (row + [""] * width)[:width]
        if any(cells):
            rows.append(cells)
            numbers.append(offset)
    if not rows:
        raise ServiceError("The file has a header row but no players.")
    if len(rows) > MAX_ROWS:
        raise ServiceError(f"The file has more than {MAX_ROWS} players. Split it into parts.")
    return ParsedTable(columns=columns, rows=rows, row_numbers=numbers)


def _unique_headers(header: list[str]) -> list[str]:
    """Name blank headers 'Column N' and make repeated names unique."""
    seen: dict[str, int] = {}
    result: list[str] = []
    for i, name in enumerate(header, start=1):
        base = name or f"Column {i}"
        count = seen.get(base.lower(), 0)
        seen[base.lower()] = count + 1
        result.append(base if count == 0 else f"{base} ({count + 1})")
    return result
