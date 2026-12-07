#!/usr/bin/env python3
"""Convert a restricted-holiday workbook to portal JSON."""

import argparse
import json
from datetime import date, datetime
from pathlib import Path

try:
    from openpyxl import Workbook, load_workbook
    from openpyxl.utils.datetime import from_excel
except ImportError as error:
    raise SystemExit("Install spreadsheet support with: python3 -m pip install -r scripts/requirements.txt") from error


LOCATIONS = {"Chennai", "Bangalore", "Coimbatore", "Mumbai", "Noida", "Pune"}
REQUIRED_COLUMNS = (
    "Location",
    "Year",
    "Holiday Name",
    "Holiday Date (YYYY-MM-DD)",
    "Holiday Description",
    "Applicable (Yes/No)",
    "Source / HR Approval",
    "Status",
)
DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "app" / "data" / "restricted-holidays.json"
DEFAULT_TEMPLATE = Path(__file__).resolve().parents[1] / "data-source" / "restricted-holidays-template.xlsx"


def parse_date(value, row_number, epoch):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        try:
            converted = from_excel(value, epoch)
            return converted.date() if isinstance(converted, datetime) else converted
        except (OverflowError, TypeError, ValueError):
            pass
    if isinstance(value, str):
        try:
            return date.fromisoformat(value.strip())
        except ValueError:
            pass
    raise ValueError(f"Row {row_number}: Holiday Date must be an Excel date or ISO date (YYYY-MM-DD).")


def convert_workbook(workbook_path):
    workbook = load_workbook(workbook_path, read_only=True, data_only=True)
    sheet = workbook.active
    rows = sheet.iter_rows(values_only=True)
    header_row = next(rows, None)
    if not header_row:
        raise ValueError("The workbook is empty; required columns are missing.")

    headers = [str(value).strip().casefold() if value is not None else "" for value in header_row]
    required = {column.casefold(): column for column in REQUIRED_COLUMNS}
    missing = [column for normalized, column in required.items() if normalized not in headers]
    if missing:
        raise ValueError("Missing required columns: " + ", ".join(missing))
    duplicate_columns = [column for normalized, column in required.items() if headers.count(normalized) > 1]
    if duplicate_columns:
        raise ValueError("Duplicate required columns: " + ", ".join(duplicate_columns))
    positions = {column: headers.index(column.casefold()) for column in REQUIRED_COLUMNS}

    holidays = []
    seen = set()
    for row_number, values in enumerate(rows, start=2):
        row = list(values)
        if not any(value is not None and str(value).strip() for value in row):
            continue
        location = str(row[positions["Location"]] or "").strip()
        name = str(row[positions["Holiday Name"]] or "").strip()
        description_value = row[positions["Holiday Description"]]
        description = "" if description_value is None else str(description_value).strip()
        applicable = str(row[positions["Applicable (Yes/No)"]] or "").strip().title()
        source_approval = str(row[positions["Source / HR Approval"]] or "").strip()
        status = str(row[positions["Status"]] or "").strip()
        year_value = row[positions["Year"]]
        if location not in LOCATIONS:
            raise ValueError(f"Row {row_number}: unsupported or missing location {location!r}.")
        if not name:
            raise ValueError(f"Row {row_number}: Holiday Name is required.")
        holiday_date = parse_date(row[positions["Holiday Date (YYYY-MM-DD)"]], row_number, workbook.epoch)
        try:
            year_number = int(year_value)
        except (TypeError, ValueError):
            raise ValueError(f"Row {row_number}: Year must be a four-digit year.") from None
        if isinstance(year_value, bool) or float(year_value) != year_number or year_number != holiday_date.year:
            raise ValueError(f"Row {row_number}: Year must match Holiday Date year {holiday_date.year}.")
        if applicable not in {"Yes", "No"}:
            raise ValueError(f"Row {row_number}: Applicable must be Yes or No.")
        if not source_approval:
            raise ValueError(f"Row {row_number}: Source / HR Approval is required.")
        if not status:
            raise ValueError(f"Row {row_number}: Status is required.")
        identity = (location.casefold(), holiday_date.isoformat(), name.casefold())
        if identity in seen:
            raise ValueError(f"Row {row_number}: duplicate holiday for {location} on {holiday_date.isoformat()}: {name}.")
        seen.add(identity)
        holidays.append({
            "location": location,
            "year": year_number,
            "holidayName": name,
            "holidayDate": holiday_date.isoformat(),
            "day": holiday_date.strftime("%A"),
            "holidayDescription": description,
            "applicable": applicable,
            "sourceApproval": source_approval,
            "status": status,
            "isSample": "sample" in source_approval.casefold() or "simulated" in source_approval.casefold(),
        })

    workbook.close()
    return holidays


def create_template(output_path):
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Restricted Holidays"
    sheet.append(list(REQUIRED_COLUMNS))
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = f"A1:H1"
    for column, width in {"A": 18, "B": 12, "C": 30, "D": 28, "E": 42, "F": 24, "G": 64, "H": 16}.items():
        sheet.column_dimensions[column].width = width
    guidance = workbook.create_sheet("Instructions")
    guidance.append(["Enter only company-approved restricted holidays. Do not add sample dates."])
    guidance.append(["Allowed locations: " + ", ".join(sorted(LOCATIONS))])
    guidance.append(["Use Excel dates or YYYY-MM-DD values; Year must match the date."])
    guidance.append(["Status should be Published for holidays shown in the employee calendar."])
    output_path.parent.mkdir(parents=True, exist_ok=True)
    workbook.save(output_path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", nargs="?", type=Path, help="Company-approved .xlsx workbook")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help=f"JSON output (default: {DEFAULT_OUTPUT})")
    parser.add_argument("--create-template", action="store_true", help="Create an empty workbook template")
    parser.add_argument("--template-output", type=Path, default=DEFAULT_TEMPLATE, help="Where to write the empty workbook template")
    args = parser.parse_args()

    if args.create_template:
        create_template(args.template_output)
        print(f"Created blank workbook template: {args.template_output}")
        if args.workbook is None:
            return
    if args.workbook is None:
        parser.error("provide a workbook or use --create-template")
    if not args.workbook.is_file():
        raise SystemExit(f"Workbook not found: {args.workbook}")

    try:
        holidays = convert_workbook(args.workbook)
    except (OSError, ValueError, KeyError) as error:
        raise SystemExit(f"Holiday workbook validation failed: {error}") from error
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(holidays, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Converted {len(holidays)} holiday record(s) to {args.output}")


if __name__ == "__main__":
    main()
