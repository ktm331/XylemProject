"""Inspect a user-provided XLSX worksheet for EquiFlow's explicit import mapping."""
import argparse
import datetime
import hashlib
import json
from pathlib import Path

from openpyxl import load_workbook


def stage(path, sheet, header_row):
    raw = path.read_bytes()
    if len(raw) > 10_000_000 or header_row < 1:
        raise ValueError("Choose a workbook under 10 MB and a positive header row.")
    book = load_workbook(path, read_only=True, data_only=False, keep_links=False)
    try:
        worksheet = book[sheet]
        if worksheet.max_column > 200 or worksheet.max_row - header_row > 10_000:
            raise ValueError("Worksheet exceeds 200 columns or 10,000 records.")
        cells = iter(worksheet.iter_rows(min_row=header_row))
        header = next(cells)
        end = max((i for i, cell in enumerate(header, 1) if cell.value is not None), default=0)
        headers = [str(c.value).strip() if c.value is not None else "" for c in header[:end]]
        if not headers or "" in headers or len(set(headers)) != len(headers):
            raise ValueError("Active headers must be distinct and nonempty.")
        rows = []
        for row in cells:
            if all(cell.value is None for cell in row):
                continue
            if any(cell.value is not None for cell in row[end:]):
                raise ValueError("Data extends beyond the labeled columns.")
            values = []
            for cell in row[:end]:
                value = cell.value
                if cell.data_type in {"f", "e"}:
                    # Preserve a recognizable cell error so typed fields are rejected in staging.
                    values.append("#UNRESOLVED_CELL")
                elif isinstance(value, datetime.datetime):
                    values.append(value.date().isoformat() if value.time() == datetime.time() else value.isoformat())
                else:
                    values.append("" if value is None else str(value))
            rows.append(values)
        return {"schema": "equiflow-xlsx-table-v1", "sourceSha256": hashlib.sha256(raw).hexdigest(),
                "sheet": sheet, "headerRow": header_row, "headers": headers, "rows": rows}
    finally:
        book.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--sheet", required=True)
    parser.add_argument("--header-row", type=int, required=True)
    args = parser.parse_args()
    staged = stage(args.input, args.sheet, args.header_row)
    with args.output.open("x", encoding="utf-8") as handle:
        json.dump(staged, handle, ensure_ascii=False, indent=2)
    print(f"Prepared {len(staged['rows'])} rows for review.")
