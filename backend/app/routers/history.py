"""Trusted historical ledger and CSV import/validation endpoints."""

from typing import List

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AuditLog, Invoice, TrustedHistory
from app.schemas import (
    CsvImportResponse,
    CsvValidationResponse,
    HistoryStatusOut,
    TrustedHistoryRowOut,
)
from app.services.csv_importer import (
    commit_trusted_history_csv,
    validate_trusted_history_csv,
)

router = APIRouter(prefix="/api/history", tags=["history"])

CSV_TEMPLATE = (
    "vendor_name,invoice_number,invoice_date,total_amount\n"
    "Metro Civil Works Pty Ltd,INV-2026-0412,2026-10-14,18450.00\n"
    "CivicFleet Maintenance Services,CF-88219,2026-10-28,4290.50\n"
    "Harbourview IT Solutions,HIS-2026-109,2026-11-02,12650.00\n"
    "GreenSpace Parks & Grounds,GS-4491,2026-11-09,6180.75\n"
    "Bayside Waste Management,BWM-90231,2026-11-18,23940.00\n"
)


@router.get("/status", response_model=HistoryStatusOut)
def get_history_status(db: Session = Depends(get_db)):
    trusted_count = db.query(TrustedHistory).count()
    invoices_count = db.query(Invoice).count()
    pending_count = db.query(Invoice).filter(Invoice.status == "PENDING_REVIEW").count()
    approved_count = (
        db.query(Invoice)
        .filter(Invoice.status.in_(["APPROVED", "APPROVED_OVERRIDE"]))
        .count()
    )
    high_risk_count = db.query(Invoice).filter(Invoice.risk_level == "HIGH").count()
    audit_count = db.query(AuditLog).count()

    return HistoryStatusOut(
        trusted_history_count=trusted_count,
        invoices_count=invoices_count,
        pending_review_count=pending_count,
        approved_count=approved_count,
        high_risk_count=high_risk_count,
        audit_logs_count=audit_count,
        cold_start_mode=(trusted_count == 0),
    )


@router.get("", response_model=List[TrustedHistoryRowOut])
def list_trusted_history(
    limit: int = Query(default=200, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(TrustedHistory)
        .order_by(TrustedHistory.created_at.desc())
        .limit(limit)
        .all()
    )
    return [
        TrustedHistoryRowOut(
            id=r.id,
            vendor_name=r.vendor_name,
            invoice_number=r.invoice_number,
            invoice_date=r.invoice_date,
            total_amount=float(r.total_amount),
            source=r.source,
            source_invoice_id=r.source_invoice_id,
            import_batch_id=r.import_batch_id,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.get("/template")
def download_csv_template():
    return Response(
        content=CSV_TEMPLATE,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="trusted_history_template.csv"'},
    )


@router.post("/validate", response_model=CsvValidationResponse)
async def validate_history_csv(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    filename = file.filename or "history.csv"
    if not filename.lower().endswith(".csv"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only .csv files are accepted for Trusted History import.",
        )
    raw = await file.read()
    return validate_trusted_history_csv(db, raw, filename)


@router.post("/import", response_model=CsvImportResponse, status_code=status.HTTP_201_CREATED)
async def import_history_csv(
    file: UploadFile = File(...),
    actor: str = Query(default="council_admin", max_length=128),
    db: Session = Depends(get_db),
):
    filename = file.filename or "history.csv"
    if not filename.lower().endswith(".csv"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only .csv files are accepted for Trusted History import.",
        )
    raw = await file.read()
    try:
        batch_id, committed, skipped, total_count = commit_trusted_history_csv(
            db, raw, filename, actor=actor
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    return CsvImportResponse(
        import_batch_id=batch_id,
        committed_count=committed,
        skipped_duplicates=skipped,
        trusted_history_total=total_count,
        cold_start_mode=(total_count == 0),
    )
