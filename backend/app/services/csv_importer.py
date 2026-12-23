"""CSV validation and atomic import service for trusted_history."""

import csv
import io
import uuid
from decimal import Decimal
from typing import List, Set, Tuple

from sqlalchemy.orm import Session

from app.models import TrustedHistory
from app.schemas import CsvPreviewRow, CsvRowError, CsvValidationResponse
from app.services.audit import log_audit_event
from app.services.guardrails import (
    normalize_invoice_number,
    normalize_text,
    parse_iso_date,
    to_decimal,
)

REQUIRED_COLUMNS = ["vendor_name", "invoice_number", "invoice_date", "total_amount"]


def _parse_and_validate_csv(
    db: Session,
    raw_bytes: bytes,
    filename: str,
) -> Tuple[CsvValidationResponse, List[dict]]:
    """Validate CSV headers, data types, formats, and duplicate keys before commit."""
    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        return (
            CsvValidationResponse(
                filename=filename,
                total_rows=0,
                valid_rows=0,
                error_count=1,
                duplicate_in_db_count=0,
                can_commit=False,
                required_columns=REQUIRED_COLUMNS,
                missing_columns=[],
                errors=[
                    CsvRowError(
                        row_number=0,
                        message="CSV file must be UTF-8 encoded.",
                    )
                ],
                preview=[],
            ),
            [],
        )

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        return (
            CsvValidationResponse(
                filename=filename,
                total_rows=0,
                valid_rows=0,
                error_count=1,
                duplicate_in_db_count=0,
                can_commit=False,
                required_columns=REQUIRED_COLUMNS,
                missing_columns=REQUIRED_COLUMNS,
                errors=[
                    CsvRowError(
                        row_number=1,
                        message="CSV file is empty or missing header row.",
                    )
                ],
                preview=[],
            ),
            [],
        )

    normalized_headers = {h.strip().lower(): h for h in reader.fieldnames if h is not None}
    missing = [col for col in REQUIRED_COLUMNS if col not in normalized_headers]
    if missing:
        return (
            CsvValidationResponse(
                filename=filename,
                total_rows=0,
                valid_rows=0,
                error_count=len(missing),
                duplicate_in_db_count=0,
                can_commit=False,
                required_columns=REQUIRED_COLUMNS,
                missing_columns=missing,
                errors=[
                    CsvRowError(
                        row_number=1,
                        column=col,
                        message=f"Missing required column '{col}'.",
                    )
                    for col in missing
                ],
                preview=[],
            ),
            [],
        )

    # Pre-load existing normalized keys for duplicate warning detection
    existing_keys: Set[Tuple[str, str]] = {
        (r.vendor_name_normalized, r.invoice_number_normalized)
        for r in db.query(
            TrustedHistory.vendor_name_normalized,
            TrustedHistory.invoice_number_normalized,
        ).all()
    }

    seen_in_csv: Set[Tuple[str, str]] = set()
    errors: List[CsvRowError] = []
    preview: List[CsvPreviewRow] = []
    valid_records: List[dict] = []
    dup_in_db_count = 0
    total_rows = 0

    for row_idx, raw_row in enumerate(reader, start=2):
        # Skip completely blank trailing lines
        if not any((v or "").strip() for v in raw_row.values()):
            continue

        total_rows += 1
        vendor_name = (raw_row.get(normalized_headers["vendor_name"]) or "").strip()
        invoice_number = (raw_row.get(normalized_headers["invoice_number"]) or "").strip()
        invoice_date_raw = (raw_row.get(normalized_headers["invoice_date"]) or "").strip()
        total_raw = (raw_row.get(normalized_headers["total_amount"]) or "").strip()

        row_errors: List[CsvRowError] = []

        if not vendor_name:
            row_errors.append(
                CsvRowError(
                    row_number=row_idx,
                    column="vendor_name",
                    value=vendor_name,
                    message="vendor_name is required.",
                )
            )
        if not invoice_number:
            row_errors.append(
                CsvRowError(
                    row_number=row_idx,
                    column="invoice_number",
                    value=invoice_number,
                    message="invoice_number is required.",
                )
            )

        parsed_date = parse_iso_date(invoice_date_raw)
        if not parsed_date:
            row_errors.append(
                CsvRowError(
                    row_number=row_idx,
                    column="invoice_date",
                    value=invoice_date_raw,
                    message="invoice_date must be a valid date (YYYY-MM-DD recommended).",
                )
            )

        cleaned_amount = total_raw.replace(",", "").replace("$", "").strip()
        amount_dec = to_decimal(cleaned_amount)
        if amount_dec is None or amount_dec < Decimal("0.00"):
            row_errors.append(
                CsvRowError(
                    row_number=row_idx,
                    column="total_amount",
                    value=total_raw,
                    message="total_amount must be a valid non-negative number.",
                )
            )

        vendor_norm = normalize_text(vendor_name)
        inv_norm = normalize_invoice_number(invoice_number)
        key = (vendor_norm, inv_norm)

        if vendor_norm and inv_norm and key in seen_in_csv:
            row_errors.append(
                CsvRowError(
                    row_number=row_idx,
                    column="invoice_number",
                    value=invoice_number,
                    message=f"Duplicate entry within CSV for vendor '{vendor_name}' and invoice '{invoice_number}'.",
                )
            )
        elif vendor_norm and inv_norm:
            seen_in_csv.add(key)

        if row_errors:
            errors.extend(row_errors)
            preview.append(
                CsvPreviewRow(
                    row_number=row_idx,
                    vendor_name=vendor_name,
                    invoice_number=invoice_number,
                    invoice_date=invoice_date_raw,
                    total_amount=float(amount_dec) if amount_dec is not None else 0.0,
                    status="ERROR",
                    note="; ".join(e.message for e in row_errors),
                )
            )
            continue

        iso_date = parsed_date.isoformat()
        if key in existing_keys:
            dup_in_db_count += 1
            preview.append(
                CsvPreviewRow(
                    row_number=row_idx,
                    vendor_name=vendor_name,
                    invoice_number=invoice_number,
                    invoice_date=iso_date,
                    total_amount=float(amount_dec),
                    status="WARNING_DUPLICATE_IN_DB",
                    note="Already exists in trusted_history; will be skipped on import.",
                )
            )
        else:
            valid_records.append(
                {
                    "vendor_name": vendor_name,
                    "vendor_name_normalized": vendor_norm,
                    "invoice_number": invoice_number,
                    "invoice_number_normalized": inv_norm,
                    "invoice_date": iso_date,
                    "total_amount": amount_dec,
                }
            )
            preview.append(
                CsvPreviewRow(
                    row_number=row_idx,
                    vendor_name=vendor_name,
                    invoice_number=invoice_number,
                    invoice_date=iso_date,
                    total_amount=float(amount_dec),
                    status="VALID",
                    note=None,
                )
            )

    can_commit = total_rows > 0 and len(errors) == 0 and len(valid_records) > 0
    if total_rows == 0:
        errors.append(
            CsvRowError(
                row_number=1,
                message="CSV contains headers only and zero data rows.",
            )
        )

    validation = CsvValidationResponse(
        filename=filename,
        total_rows=total_rows,
        valid_rows=len(valid_records),
        error_count=len(errors),
        duplicate_in_db_count=dup_in_db_count,
        can_commit=can_commit,
        required_columns=REQUIRED_COLUMNS,
        missing_columns=[],
        errors=errors,
        preview=preview[:500],
    )
    return validation, valid_records


def validate_trusted_history_csv(
    db: Session, raw_bytes: bytes, filename: str
) -> CsvValidationResponse:
    validation, _ = _parse_and_validate_csv(db, raw_bytes, filename)
    return validation


def commit_trusted_history_csv(
    db: Session, raw_bytes: bytes, filename: str, actor: str = "admin"
) -> Tuple[str, int, int, int]:
    """Validate strictly and commit new trusted_history rows atomically."""
    validation, valid_records = _parse_and_validate_csv(db, raw_bytes, filename)
    if validation.error_count > 0:
        raise ValueError(
            f"CSV validation failed with {validation.error_count} error(s). "
            "Fix errors before committing."
        )

    batch_id = str(uuid.uuid4())
    for rec in valid_records:
        db.add(
            TrustedHistory(
                vendor_name=rec["vendor_name"],
                vendor_name_normalized=rec["vendor_name_normalized"],
                invoice_number=rec["invoice_number"],
                invoice_number_normalized=rec["invoice_number_normalized"],
                invoice_date=rec["invoice_date"],
                total_amount=rec["total_amount"],
                source="CSV_IMPORT",
                import_batch_id=batch_id,
            )
        )

    log_audit_event(
        db,
        event_type="TRUSTED_HISTORY_IMPORTED",
        actor=actor,
        summary=(
            f"Imported {len(valid_records)} historical invoice record(s) from '{filename}' "
            f"(skipped {validation.duplicate_in_db_count} existing duplicate(s))."
        ),
        details={
            "import_batch_id": batch_id,
            "filename": filename,
            "committed_count": len(valid_records),
            "skipped_duplicates": validation.duplicate_in_db_count,
            "total_rows": validation.total_rows,
        },
    )
    db.commit()

    total_count = db.query(TrustedHistory).count()
    return batch_id, len(valid_records), validation.duplicate_in_db_count, total_count
