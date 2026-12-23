"""SQLAlchemy ORM models for invoices, trusted_history, and audit_logs."""

import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, List, Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    JSON,
    Numeric,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid.uuid4())


class Invoice(Base):
    __tablename__ = "invoices"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="PENDING_REVIEW",
        index=True,
    )  # PENDING_REVIEW | APPROVED | APPROVED_OVERRIDE | REJECTED

    # Original file metadata
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_filename: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    mime_type: Mapped[str] = mapped_column(String(128), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(nullable=False)
    file_sha256: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)

    # Editable extracted invoice fields
    vendor_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, index=True)
    vendor_name_normalized: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, index=True)
    vendor_abn_or_tax_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    invoice_number: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, index=True)
    invoice_number_normalized: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, index=True)
    invoice_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)  # ISO YYYY-MM-DD
    due_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)      # ISO YYYY-MM-DD

    line_items_json: Mapped[List[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)

    subtotal: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True)
    tax_amount: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True)
    total_amount: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True, index=True)

    bank_bsb_or_routing: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    bank_account_number: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)

    # AI confidence & raw snapshot
    confidence_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    low_confidence_fields_json: Mapped[List[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    ai_extracted_snapshot_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    ai_model_used: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)

    # Deterministic guardrail evaluation results
    risk_level: Mapped[str] = mapped_column(
        String(16), nullable=False, default="LOW", index=True
    )  # LOW | MEDIUM | HIGH
    math_check_passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    duplicate_check_passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    guardrail_results_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)

    # Cold-start state when invoice was originally processed
    cold_start_mode: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Clerk review metadata
    reviewed_by: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    override_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    rejection_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    rejected_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    exported_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    audit_logs: Mapped[List["AuditLog"]] = relationship(
        "AuditLog",
        back_populates="invoice",
        cascade="all, delete-orphan",
    )

    __table_args__ = (
        Index("ix_invoices_vendor_inv_norm", "vendor_name_normalized", "invoice_number_normalized"),
    )


class TrustedHistory(Base):
    __tablename__ = "trusted_history"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    vendor_name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    vendor_name_normalized: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    invoice_number: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    invoice_number_normalized: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    invoice_date: Mapped[str] = mapped_column(String(32), nullable=False)  # ISO YYYY-MM-DD
    total_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, index=True)

    source: Mapped[str] = mapped_column(
        String(32), nullable=False, default="CSV_IMPORT"
    )  # CSV_IMPORT | CLERK_APPROVED
    source_invoice_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("invoices.id", ondelete="SET NULL"), nullable=True
    )
    import_batch_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    __table_args__ = (
        Index("ix_trusted_vendor_inv_norm", "vendor_name_normalized", "invoice_number_normalized"),
    )


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    invoice_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("invoices.id", ondelete="CASCADE"), nullable=True, index=True
    )
    event_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    actor: Mapped[str] = mapped_column(String(128), nullable=False, default="system")
    summary: Mapped[str] = mapped_column(String(500), nullable=False)
    details_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow, index=True)

    invoice: Mapped[Optional["Invoice"]] = relationship("Invoice", back_populates="audit_logs")
