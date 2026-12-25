"""The XLSX adapter leaves worksheet mapping and commit to the review workflow."""
import sys
from pathlib import Path

import pytest
from openpyxl import Workbook

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from v21_stage_xlsx import stage


def test_stage_preserves_excel_zero_formula_and_date(tmp_path):
    import datetime

    path = tmp_path / "test.xlsx"
    book = Workbook()
    sheet = book.active
    sheet.title = "Example"
    sheet.append(["Source header note"])
    sheet.append(["ID", "Amount", "Effective"])
    sheet.append(["S1", 0, datetime.date(2026, 2, 17)])
    sheet.append(["S2", "=2+2", None])
    book.save(path)
    staged = stage(path, "Example", 2)
    assert staged["headers"] == ["ID", "Amount", "Effective"]
    assert staged["rows"] == [["S1", "0", "2026-02-17"], ["S2", "#UNRESOLVED_CELL", ""]]
    assert len(staged["sourceSha256"]) == 64


def test_stage_rejects_duplicate_headers_and_missing_sheet(tmp_path):
    path = tmp_path / "invalid.xlsx"
    book = Workbook()
    book.active.append(["ID", "ID"])
    book.save(path)
    with pytest.raises(ValueError, match="distinct"):
        stage(path, "Sheet", 1)
    with pytest.raises(KeyError):
        stage(path, "Missing", 1)
