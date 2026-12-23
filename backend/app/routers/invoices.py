"""Invoice verification pipeline, clerk review, approval, and export endpoints."""

from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.models import AuditLog, Invoice, TrustedHistory
from app.schemas import (
    AuditLogOut,
    BatchExportRequest,
    ExtractedLineItem,
    InvoiceApproveRequest,
    InvoiceDetailOut,
    InvoiceRejectRequest,
    InvoiceSummaryOut,
    InvoiceUpdateRequest,
    LowConfidenceField,
)
from app.services.audit import log_audit_event
from app.services.exporter import render_payment_batch_csv, render_payment_batch_json
from app.services.gemini_extractor import extract_invoice_with_gemini
from app.services.guardrails import (
    evaluate_guardrails,
    normalize_invoice_number,
    normalize_text,
    to_decimal,
)
from app.services.storage import (
    compute_sha256,
    delete_stored_file,
    normalize_mime_type,
    save_uploaded_file,
    validate_magic_bytes,
)

router = APIRouter(prefix="/api/invoices", tags=["invoices"])


def _to_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    return float(Decimal(str(val)).quantize(Decimal("0.01")))


def _serialize_summary(inv: Invoice) -> InvoiceSummaryOut:
    return InvoiceSummaryOut(
        id=inv.id,
        status=inv.status,
        original_filename=inv.original_filename,
        mime_type=inv.mime_type,
        file_sha256=inv.file_sha256,
        vendor_name=inv.vendor_name,
        invoice_number=inv.invoice_number,
        invoice_date=inv.invoice_date,
        due_date=inv.due_date,
        total_amount=_to_float(inv.total_amount),
        risk_level=inv.risk_level,
        math_check_passed=inv.math_check_passed,
        duplicate_check_passed=inv.duplicate_check_passed,
        cold_start_mode=inv.cold_start_mode,
        low_confidence_count=len(inv.low_confidence_fields_json or []),
        created_at=inv.created_at,
        approved_at=inv.approved_at,
    )


def _serialize_detail(inv: Invoice, db: Session) -> InvoiceDetailOut:
    logs = (
        db.query(AuditLog)
        .filter(AuditLog.invoice_id == inv.id)
        .order_by(AuditLog.created_at.desc())
        .all()
    )
    return InvoiceDetailOut(
        id=inv.id,
        status=inv.status,
        original_filename=inv.original_filename,
        mime_type=inv.mime_type,
        file_size_bytes=inv.file_size_bytes,
        file_sha256=inv.file_sha256,
        vendor_name=inv.vendor_name,
        vendor_abn_or_tax_id=inv.vendor_abn_or_tax_id,
        invoice_number=inv.invoice_number,
        invoice_date=inv.invoice_date,
        due_date=inv.due_date,
        line_items=[ExtractedLineItem(**item) for item in (inv.line_items_json or [])],
        subtotal=_to_float(inv.subtotal),
        tax_amount=_to_float(inv.tax_amount),
        total_amount=_to_float(inv.total_amount),
        bank_bsb_or_routing=inv.bank_bsb_or_routing,
        bank_account_number=inv.bank_account_number,
        confidence_notes=inv.confidence_notes,
        low_confidence_fields=[
            LowConfidenceField(**lf) for lf in (inv.low_confidence_fields_json or [])
        ],
        ai_model_used=inv.ai_model_used,
        risk_level=inv.risk_level,
        math_check_passed=inv.math_check_passed,
        duplicate_check_passed=inv.duplicate_check_passed,
        guardrail_results=inv.guardrail_results_json or {},
        cold_start_mode=inv.cold_start_mode,
        reviewed_by=inv.reviewed_by,
        override_reason=inv.override_reason,
        rejection_reason=inv.rejection_reason,
        approved_at=inv.approved_at,
        rejected_at=inv.rejected_at,
        exported_at=inv.exported_at,
        created_at=inv.created_at,
        updated_at=inv.updated_at,
        file_url=f"/api/invoices/{inv.id}/file",
        audit_logs=[AuditLogOut.model_validate(l) for l in logs],
    )


@router.post("/process", response_model=InvoiceDetailOut, status_code=status.HTTP_201_CREATED)
async def process_invoice(
    file: UploadFile = File(...),
    actor: str = Query(default="accounts_clerk", max_length=128),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    """
    4-Stage Invoice Verification Pipeline:
      1) SHA-256 file hash deduplication (immediate reject on duplicate bytes)
      2) Structured AI extraction via google-genai SDK
      3) Pure Python deterministic math + exact/fuzzy duplicate guardrails
      4) Immutable compliance audit logging
    """
    filename = file.filename or "invoice"
    mime_type = normalize_mime_type(filename, file.content_type)
    raw_bytes = await file.read()

    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )
    if len(raw_bytes) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum size of {settings.max_upload_size_mb} MB.",
        )

    validate_magic_bytes(raw_bytes, mime_type)

    # ── STEP 1: SHA-256 File Hash Deduplication ──────────────────────────────
    file_hash = compute_sha256(raw_bytes)
    existing = db.query(Invoice).filter(Invoice.file_sha256 == file_hash).first()
    if existing:
        log_audit_event(
            db,
            invoice_id=existing.id,
            event_type="DUPLICATE_FILE_REJECTED",
            actor=actor,
            summary=(
                f"Rejected exact file duplicate '{filename}' (SHA-256 matches invoice "
                f"'{existing.invoice_number or existing.original_filename}')."
            ),
            details={
                "uploaded_filename": filename,
                "sha256": file_hash,
                "existing_invoice_id": existing.id,
                "existing_filename": existing.original_filename,
                "existing_vendor": existing.vendor_name,
                "existing_invoice_number": existing.invoice_number,
            },
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "DUPLICATE_FILE",
                "message": "Exact duplicate document detected (matching SHA-256 file hash).",
                "sha256": file_hash,
                "existing_invoice_id": existing.id,
                "existing_filename": existing.original_filename,
                "existing_vendor": existing.vendor_name,
                "existing_invoice_number": existing.invoice_number,
                "existing_created_at": existing.created_at.isoformat(),
            },
        )

    stored_filename, _ = save_uploaded_file(raw_bytes, filename, mime_type, settings)

    try:
        # ── STEP 2: AI Structured Extraction (Gemini) ────────────────────────
        extracted, model_used = extract_invoice_with_gemini(raw_bytes, mime_type, settings)
    except HTTPException as exc:
        delete_stored_file(stored_filename, settings)
        log_audit_event(
            db,
            event_type="AI_EXTRACTION_FAILED",
            actor=actor,
            summary=f"AI extraction failed for '{filename}': {exc.detail}",
            details={"filename": filename, "sha256": file_hash, "status_code": exc.status_code},
        )
        db.commit()
        raise

    cold_start_mode = db.query(TrustedHistory).count() == 0
    line_items_dicts = [item.model_dump() for item in extracted.line_items]
    low_conf_dicts = [lf.model_dump() for lf in extracted.low_confidence_fields]

    # ── STEP 3: Deterministic Guardrails (Pure Python) ───────────────────────
    guardrails = evaluate_guardrails(
        db,
        exclude_invoice_id=None,
        vendor_name=extracted.vendor_name,
        invoice_number=extracted.invoice_number,
        invoice_date=extracted.invoice_date,
        line_items=line_items_dicts,
        subtotal=extracted.subtotal,
        tax_amount=extracted.tax_amount,
        total_amount=extracted.total_amount,
        low_confidence_count=len(low_conf_dicts),
        settings=settings,
    )

    invoice = Invoice(
        status="PENDING_REVIEW",
        original_filename=filename,
        stored_filename=stored_filename,
        mime_type=mime_type,
        file_size_bytes=len(raw_bytes),
        file_sha256=file_hash,
        vendor_name=extracted.vendor_name,
        vendor_name_normalized=normalize_text(extracted.vendor_name),
        vendor_abn_or_tax_id=extracted.vendor_abn_or_tax_id,
        invoice_number=extracted.invoice_number,
        invoice_number_normalized=normalize_invoice_number(extracted.invoice_number),
        invoice_date=extracted.invoice_date,
        due_date=extracted.due_date,
        line_items_json=line_items_dicts,
        subtotal=to_decimal(extracted.subtotal),
        tax_amount=to_decimal(extracted.tax_amount),
        total_amount=to_decimal(extracted.total_amount),
        bank_bsb_or_routing=extracted.bank_bsb_or_routing,
        bank_account_number=extracted.bank_account_number,
        confidence_notes=extracted.confidence_notes,
        low_confidence_fields_json=low_conf_dicts,
        ai_extracted_snapshot_json=extracted.model_dump(),
        ai_model_used=model_used,
        risk_level=guardrails.risk_level,
        math_check_passed=guardrails.math_check_passed,
        duplicate_check_passed=guardrails.duplicate_check_passed,
        guardrail_results_json=guardrails.model_dump(),
        cold_start_mode=cold_start_mode,
    )

    try:
        db.add(invoice)
        db.flush()  # Obtain invoice.id before writing audit logs

        # ── STEP 4: Immutable Audit Logging ──────────────────────────────────
        log_audit_event(
            db,
            invoice_id=invoice.id,
            event_type="AI_EXTRACTION_COMPLETED",
            actor=f"ai:{model_used}",
            summary=(
                f"Extracted invoice '{invoice.invoice_number or 'UNKNOWN'}' from "
                f"'{invoice.vendor_name or 'UNKNOWN'}' (${_to_float(invoice.total_amount) or 0:.2f})."
            ),
            details={
                "filename": filename,
                "sha256": file_hash,
                "model": model_used,
                "cold_start_mode": cold_start_mode,
                "low_confidence_fields": low_conf_dicts,
                "extracted": extracted.model_dump(),
            },
        )

        for flag in guardrails.risk_flags:
            log_audit_event(
                db,
                invoice_id=invoice.id,
                event_type="RISK_FLAG_RAISED",
                actor="guardrails:engine",
                summary=flag,
                details={
                    "risk_level": guardrails.risk_level,
                    "math_check_passed": guardrails.math_check_passed,
                    "duplicate_check_passed": guardrails.duplicate_check_passed,
                },
            )

        db.commit()
        db.refresh(invoice)
    except Exception:
        db.rollback()
        delete_stored_file(stored_filename, settings)
        raise

    return _serialize_detail(invoice, db)


@router.get("", response_model=List[InvoiceSummaryOut])
def list_invoices(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    risk_level: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(Invoice)
    if status_filter and status_filter != "ALL":
        query = query.filter(Invoice.status == status_filter)
    if risk_level and risk_level != "ALL":
        query = query.filter(Invoice.risk_level == risk_level)
    if search:
        term = f"%{search.strip()}%"
        query = query.filter(
            (Invoice.vendor_name.ilike(term))
            | (Invoice.invoice_number.ilike(term))
            | (Invoice.original_filename.ilike(term))
        )
    rows = query.order_by(Invoice.created_at.desc()).all()
    return [_serialize_summary(r) for r in rows]


@router.get("/{invoice_id}", response_model=InvoiceDetailOut)
def get_invoice(invoice_id: str, db: Session = Depends(get_db)):
    inv = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found.")
    return _serialize_detail(inv, db)


@router.get("/{invoice_id}/file")
def get_invoice_file(
    invoice_id: str,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    inv = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found.")
    file_path = (settings.upload_path / inv.stored_filename).resolve()
    if settings.upload_path.resolve() not in file_path.parents or not file_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored file missing.")
    safe_name = inv.original_filename.replace('"', "").replace("\r", "").replace("\n", "")
    return FileResponse(
        path=str(file_path),
        media_type=inv.mime_type,
        filename=safe_name,
        headers={"Content-Disposition": f'inline; filename="{safe_name}"'},
    )


@router.patch("/{invoice_id}", response_model=InvoiceDetailOut)
def update_invoice(
    invoice_id: str,
    payload: InvoiceUpdateRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    """Apply clerk edits, log exact field diffs, and re-run deterministic guardrails."""
    inv = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found.")
    if inv.status in ("APPROVED", "APPROVED_OVERRIDE"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Approved invoices are immutable and cannot be edited.",
        )

    changes: dict[str, dict[str, Any]] = {}
    updates = payload.model_dump(exclude_unset=True, exclude={"actor"})

    string_fields = [
        "vendor_name",
        "vendor_abn_or_tax_id",
        "invoice_number",
        "invoice_date",
        "due_date",
        "bank_bsb_or_routing",
        "bank_account_number",
    ]
    for field in string_fields:
        if field in updates:
            old_val = getattr(inv, field)
            new_val = updates[field]
            if old_val != new_val:
                changes[field] = {"before": old_val, "after": new_val}
                setattr(inv, field, new_val)

    numeric_fields = ["subtotal", "tax_amount", "total_amount"]
    for field in numeric_fields:
        if field in updates:
            old_dec = getattr(inv, field)
            new_dec = to_decimal(updates[field])
            if old_dec != new_dec:
                changes[field] = {
                    "before": _to_float(old_dec),
                    "after": _to_float(new_dec),
                }
                setattr(inv, field, new_dec)

    if "line_items" in updates and updates["line_items"] is not None:
        old_items = inv.line_items_json or []
        new_items = updates["line_items"]
        if old_items != new_items:
            changes["line_items"] = {"before_count": len(old_items), "after_count": len(new_items), "after": new_items}
            inv.line_items_json = new_items

    inv.vendor_name_normalized = normalize_text(inv.vendor_name)
    inv.invoice_number_normalized = normalize_invoice_number(inv.invoice_number)

    # Re-evaluate deterministic guardrails after edit
    guardrails = evaluate_guardrails(
        db,
        exclude_invoice_id=inv.id,
        vendor_name=inv.vendor_name,
        invoice_number=inv.invoice_number,
        invoice_date=inv.invoice_date,
        line_items=inv.line_items_json or [],
        subtotal=inv.subtotal,
        tax_amount=inv.tax_amount,
        total_amount=inv.total_amount,
        low_confidence_count=len(inv.low_confidence_fields_json or []),
        settings=settings,
    )
    inv.risk_level = guardrails.risk_level
    inv.math_check_passed = guardrails.math_check_passed
    inv.duplicate_check_passed = guardrails.duplicate_check_passed
    inv.guardrail_results_json = guardrails.model_dump()

    if changes:
        log_audit_event(
            db,
            invoice_id=inv.id,
            event_type="CLERK_FIELD_EDIT",
            actor=payload.actor,
            summary=f"Clerk updated {len(changes)} field(s): {', '.join(changes.keys())}.",
            details={
                "changes": changes,
                "post_edit_risk_level": guardrails.risk_level,
                "math_check_passed": guardrails.math_check_passed,
                "duplicate_check_passed": guardrails.duplicate_check_passed,
            },
        )
        for flag in guardrails.risk_flags:
            log_audit_event(
                db,
                invoice_id=inv.id,
                event_type="RISK_FLAG_RAISED",
                actor="guardrails:engine",
                summary=f"[Post-Edit] {flag}",
                details={"risk_level": guardrails.risk_level},
            )

    db.commit()
    db.refresh(inv)
    return _serialize_detail(inv, db)


@router.post("/{invoice_id}/approve", response_model=InvoiceDetailOut)
def approve_invoice(
    invoice_id: str,
    payload: InvoiceApproveRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    """
    Approve invoice and commit to trusted_history ledger.
    High-risk invoices (duplicate or math mismatch) require an explicit override_reason.
    """
    inv = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found.")
    if inv.status in ("APPROVED", "APPROVED_OVERRIDE"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invoice has already been approved.",
        )

    # Re-run guardrails authoritatively right before approval
    guardrails = evaluate_guardrails(
        db,
        exclude_invoice_id=inv.id,
        vendor_name=inv.vendor_name,
        invoice_number=inv.invoice_number,
        invoice_date=inv.invoice_date,
        line_items=inv.line_items_json or [],
        subtotal=inv.subtotal,
        tax_amount=inv.tax_amount,
        total_amount=inv.total_amount,
        low_confidence_count=len(inv.low_confidence_fields_json or []),
        settings=settings,
    )
    inv.risk_level = guardrails.risk_level
    inv.math_check_passed = guardrails.math_check_passed
    inv.duplicate_check_passed = guardrails.duplicate_check_passed
    inv.guardrail_results_json = guardrails.model_dump()

    override_reason = (payload.override_reason or "").strip()
    if guardrails.requires_override and len(override_reason) < 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "This invoice has active duplicate or math guardrail alerts. "
                "An explicit clerk override reason (at least 10 characters) is required to approve."
            ),
        )

    now = datetime.now(timezone.utc)
    inv.status = "APPROVED_OVERRIDE" if guardrails.requires_override else "APPROVED"
    inv.reviewed_by = payload.actor
    inv.override_reason = override_reason if guardrails.requires_override else None
    inv.approved_at = now

    # Save to trusted ledger (trusted_history)
    if inv.vendor_name and inv.invoice_number and inv.total_amount is not None:
        db.add(
            TrustedHistory(
                vendor_name=inv.vendor_name,
                vendor_name_normalized=normalize_text(inv.vendor_name),
                invoice_number=inv.invoice_number,
                invoice_number_normalized=normalize_invoice_number(inv.invoice_number),
                invoice_date=inv.invoice_date or now.date().isoformat(),
                total_amount=inv.total_amount,
                source="CLERK_APPROVED",
                source_invoice_id=inv.id,
            )
        )

    event_type = "INVOICE_APPROVED_WITH_OVERRIDE" if guardrails.requires_override else "INVOICE_APPROVED"
    summary = (
        f"Approved invoice '{inv.invoice_number or inv.id[:8]}' "
        f"(${_to_float(inv.total_amount) or 0:.2f}) and committed to trusted ledger"
        + (f" WITH OVERRIDE: {override_reason[:120]}" if guardrails.requires_override else ".")
    )
    log_audit_event(
        db,
        invoice_id=inv.id,
        event_type=event_type,
        actor=payload.actor,
        summary=summary,
        details={
            "override_reason": inv.override_reason,
            "risk_level": guardrails.risk_level,
            "risk_flags": guardrails.risk_flags,
            "committed_to_trusted_history": True,
        },
    )

    db.commit()
    db.refresh(inv)
    return _serialize_detail(inv, db)


@router.post("/{invoice_id}/reject", response_model=InvoiceDetailOut)
def reject_invoice(
    invoice_id: str,
    payload: InvoiceRejectRequest,
    db: Session = Depends(get_db),
):
    inv = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found.")
    if inv.status in ("APPROVED", "APPROVED_OVERRIDE"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Approved invoices cannot be rejected.",
        )

    inv.status = "REJECTED"
    inv.reviewed_by = payload.actor
    inv.rejection_reason = payload.reason.strip()
    inv.rejected_at = datetime.now(timezone.utc)

    log_audit_event(
        db,
        invoice_id=inv.id,
        event_type="INVOICE_REJECTED",
        actor=payload.actor,
        summary=f"Rejected invoice '{inv.invoice_number or inv.original_filename}': {inv.rejection_reason[:180]}",
        details={"reason": inv.rejection_reason},
    )
    db.commit()
    db.refresh(inv)
    return _serialize_detail(inv, db)


@router.get("/{invoice_id}/export")
def export_single_invoice(
    invoice_id: str,
    export_format: str = Query(default="json", alias="format", pattern="^(json|csv)$"),
    actor: str = Query(default="accounts_clerk"),
    db: Session = Depends(get_db),
):
    inv = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found.")
    if inv.status not in ("APPROVED", "APPROVED_OVERRIDE"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only approved invoices can be exported to a payment batch.",
        )

    inv.exported_at = datetime.now(timezone.utc)
    if export_format == "csv":
        content, batch_meta = render_payment_batch_csv([inv])
        media_type = "text/csv"
        ext = "csv"
    else:
        content, batch_meta = render_payment_batch_json([inv])
        media_type = "application/json"
        ext = "json"

    log_audit_event(
        db,
        invoice_id=inv.id,
        event_type="PAYMENT_BATCH_EXPORTED",
        actor=actor,
        summary=f"Exported payment batch {batch_meta['batch_id']} ({ext.upper()}) for 1 invoice.",
        details={"batch_id": batch_meta["batch_id"], "format": ext},
    )
    db.commit()

    filename = f"{batch_meta['batch_id']}.{ext}"
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/export-batch")
def export_batch_invoices(
    payload: BatchExportRequest,
    db: Session = Depends(get_db),
):
    query = db.query(Invoice).filter(Invoice.status.in_(["APPROVED", "APPROVED_OVERRIDE"]))
    if payload.invoice_ids:
        query = query.filter(Invoice.id.in_(payload.invoice_ids))
    invoices = query.order_by(Invoice.approved_at.desc()).all()

    if not invoices:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No approved invoices available to export.",
        )

    now = datetime.now(timezone.utc)
    for inv in invoices:
        inv.exported_at = now

    if payload.format == "csv":
        content, batch_meta = render_payment_batch_csv(invoices)
        media_type = "text/csv"
        ext = "csv"
    else:
        content, batch_meta = render_payment_batch_json(invoices)
        media_type = "application/json"
        ext = "json"

    log_audit_event(
        db,
        event_type="PAYMENT_BATCH_EXPORTED",
        actor=payload.actor,
        summary=(
            f"Exported payment batch {batch_meta['batch_id']} ({ext.upper()}) "
            f"covering {len(invoices)} invoice(s) totaling ${batch_meta['total_batch_amount']:.2f}."
        ),
        details={
            "batch_id": batch_meta["batch_id"],
            "format": ext,
            "invoice_ids": [i.id for i in invoices],
            "total_batch_amount": batch_meta["total_batch_amount"],
        },
    )
    db.commit()

    filename = f"{batch_meta['batch_id']}.{ext}"
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
