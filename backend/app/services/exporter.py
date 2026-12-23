"""Standardized JSON and CSV payment batch export generators."""

import csv
import io
import json
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import List

from app.models import Invoice


def _fmt_decimal(value) -> float:
    if value is None:
        return 0.0
    return float(Decimal(str(value)).quantize(Decimal("0.01")))


def build_payment_batch_payload(invoices: List[Invoice]) -> dict:
    """Build a standardized municipal ERP payment batch JSON document."""
    batch_id = f"PAY-{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}-{str(uuid.uuid4())[:6].upper()}"
    generated_at = datetime.now(timezone.utc).isoformat()

    total_batch = sum(
        (Decimal(str(inv.total_amount or 0)) for inv in invoices),
        Decimal("0.00"),
    ).quantize(Decimal("0.01"))

    records = []
    for inv in invoices:
        records.append(
            {
                "payment_reference": f"{inv.invoice_number or inv.id[:8]}",
                "invoice_id": inv.id,
                "status": inv.status,
                "vendor_name": inv.vendor_name or "",
                "vendor_abn_or_tax_id": inv.vendor_abn_or_tax_id or "",
                "invoice_number": inv.invoice_number or "",
                "invoice_date": inv.invoice_date or "",
                "due_date": inv.due_date or "",
                "subtotal": _fmt_decimal(inv.subtotal),
                "tax_amount": _fmt_decimal(inv.tax_amount),
                "total_amount": _fmt_decimal(inv.total_amount),
                "bank_bsb_or_routing": inv.bank_bsb_or_routing or "",
                "bank_account_number": inv.bank_account_number or "",
                "file_sha256": inv.file_sha256,
                "risk_level": inv.risk_level,
                "reviewed_by": inv.reviewed_by or "",
                "override_reason": inv.override_reason or "",
                "approved_at": inv.approved_at.isoformat() if inv.approved_at else "",
            }
        )

    return {
        "batch_id": batch_id,
        "generated_at": generated_at,
        "organization": "City Council Accounts Payable",
        "currency": "AUD",
        "record_count": len(records),
        "total_batch_amount": float(total_batch),
        "payments": records,
    }


def render_payment_batch_json(invoices: List[Invoice]) -> tuple[str, dict]:
    payload = build_payment_batch_payload(invoices)
    return json.dumps(payload, indent=2), payload


def render_payment_batch_csv(invoices: List[Invoice]) -> tuple[str, dict]:
    payload = build_payment_batch_payload(invoices)
    buf = io.StringIO()
    fieldnames = [
        "batch_id",
        "payment_reference",
        "invoice_id",
        "status",
        "vendor_name",
        "vendor_abn_or_tax_id",
        "invoice_number",
        "invoice_date",
        "due_date",
        "subtotal",
        "tax_amount",
        "total_amount",
        "bank_bsb_or_routing",
        "bank_account_number",
        "risk_level",
        "reviewed_by",
        "override_reason",
        "approved_at",
        "file_sha256",
    ]
    writer = csv.DictWriter(buf, fieldnames=fieldnames)
    writer.writeheader()
    for p in payload["payments"]:
        row = {"batch_id": payload["batch_id"]}
        for key in fieldnames[1:]:
            row[key] = p.get(key, "")
        writer.writerow(row)
    return buf.getvalue(), payload
