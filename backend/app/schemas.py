"""Pydantic v2 schemas for Gemini structured outputs and REST API contracts."""

from datetime import datetime
from typing import Any, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


# ---------------------------------------------------------------------------
# Gemini Structured Output Schemas (sent via Interactions API response_format)
# ---------------------------------------------------------------------------

class ExtractedLineItem(BaseModel):
    description: str = Field(description="Line item description or service rendered.")
    qty: float = Field(description="Quantity billed for this line item. Use 1 if unstated.")
    unit_price: float = Field(description="Unit price before or matching line total.")
    line_total: float = Field(description="Total amount for this line item as printed on the invoice.")


class LowConfidenceField(BaseModel):
    field: str = Field(
        description=(
            "Exact schema field name with low OCR/extraction confidence, e.g. "
            "vendor_name, vendor_abn_or_tax_id, invoice_number, invoice_date, due_date, "
            "line_items, subtotal, tax_amount, total_amount, bank_bsb_or_routing, bank_account_number."
        )
    )
    reason: str = Field(description="Brief explanation of why confidence is low (blurry, missing, ambiguous).")


class InvoiceExtractionSchema(BaseModel):
    vendor_name: Optional[str] = Field(default=None, description="Legal or trading name of the supplier/vendor.")
    vendor_abn_or_tax_id: Optional[str] = Field(default=None, description="Vendor ABN, EIN, VAT, or Tax ID.")
    invoice_number: Optional[str] = Field(default=None, description="Unique invoice reference number.")
    invoice_date: Optional[str] = Field(default=None, description="Invoice issue date normalized to YYYY-MM-DD.")
    due_date: Optional[str] = Field(default=None, description="Payment due date normalized to YYYY-MM-DD.")
    line_items: List[ExtractedLineItem] = Field(default_factory=list, description="All itemized billing lines.")
    subtotal: Optional[float] = Field(default=None, description="Sum of line items before tax.")
    tax_amount: Optional[float] = Field(default=None, description="Total tax/GST/VAT amount. Use 0.0 if explicitly tax-free or not charged.")
    total_amount: Optional[float] = Field(default=None, description="Final total payable amount on the invoice.")
    bank_bsb_or_routing: Optional[str] = Field(default=None, description="Bank BSB, routing number, or sort code.")
    bank_account_number: Optional[str] = Field(default=None, description="Vendor bank account number.")
    confidence_notes: str = Field(
        default="",
        description="Overall assessment of extraction quality, legibility, missing data, or ambiguities.",
    )
    low_confidence_fields: List[LowConfidenceField] = Field(
        default_factory=list,
        description="Any fields where the value is missing, smudged, ambiguous, or inferred with low confidence.",
    )


# ---------------------------------------------------------------------------
# Guardrail Output Schemas
# ---------------------------------------------------------------------------

class DuplicateMatch(BaseModel):
    source: Literal["trusted_history", "invoices"]
    match_type: Literal["EXACT", "FUZZY"]
    record_id: str
    vendor_name: str
    invoice_number: Optional[str] = None
    invoice_date: Optional[str] = None
    total_amount: Optional[float] = None
    similarity_score: float = Field(ge=0.0, le=1.0)
    days_apart: Optional[int] = None
    detail: str


class MathCheckResult(BaseModel):
    line_items_sum: float
    subtotal: Optional[float] = None
    subtotal_diff: Optional[float] = None
    line_sum_matches_subtotal: bool
    tax_amount: Optional[float] = None
    computed_total: Optional[float] = None
    total_amount: Optional[float] = None
    total_diff: Optional[float] = None
    subtotal_plus_tax_matches_total: bool
    line_item_warnings: List[str] = Field(default_factory=list)
    passed: bool
    tolerance: float


class GuardrailResults(BaseModel):
    math_check: MathCheckResult
    exact_duplicates: List[DuplicateMatch] = Field(default_factory=list)
    fuzzy_duplicates: List[DuplicateMatch] = Field(default_factory=list)
    risk_flags: List[str] = Field(default_factory=list)
    risk_level: Literal["LOW", "MEDIUM", "HIGH"]
    requires_override: bool
    math_check_passed: bool
    duplicate_check_passed: bool
    checked_at: str


# ---------------------------------------------------------------------------
# API Response / Request Schemas
# ---------------------------------------------------------------------------

class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    invoice_id: Optional[str] = None
    event_type: str
    actor: str
    summary: str
    details_json: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class InvoiceSummaryOut(BaseModel):
    id: str
    status: str
    original_filename: str
    mime_type: str
    file_sha256: str
    vendor_name: Optional[str] = None
    invoice_number: Optional[str] = None
    invoice_date: Optional[str] = None
    due_date: Optional[str] = None
    total_amount: Optional[float] = None
    risk_level: str
    math_check_passed: bool
    duplicate_check_passed: bool
    cold_start_mode: bool
    low_confidence_count: int
    created_at: datetime
    approved_at: Optional[datetime] = None


class InvoiceDetailOut(BaseModel):
    id: str
    status: str
    original_filename: str
    mime_type: str
    file_size_bytes: int
    file_sha256: str
    vendor_name: Optional[str] = None
    vendor_abn_or_tax_id: Optional[str] = None
    invoice_number: Optional[str] = None
    invoice_date: Optional[str] = None
    due_date: Optional[str] = None
    line_items: List[ExtractedLineItem] = Field(default_factory=list)
    subtotal: Optional[float] = None
    tax_amount: Optional[float] = None
    total_amount: Optional[float] = None
    bank_bsb_or_routing: Optional[str] = None
    bank_account_number: Optional[str] = None
    confidence_notes: Optional[str] = None
    low_confidence_fields: List[LowConfidenceField] = Field(default_factory=list)
    ai_model_used: Optional[str] = None
    risk_level: str
    math_check_passed: bool
    duplicate_check_passed: bool
    guardrail_results: dict[str, Any] = Field(default_factory=dict)
    cold_start_mode: bool
    reviewed_by: Optional[str] = None
    override_reason: Optional[str] = None
    rejection_reason: Optional[str] = None
    approved_at: Optional[datetime] = None
    rejected_at: Optional[datetime] = None
    exported_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    file_url: str
    audit_logs: List[AuditLogOut] = Field(default_factory=list)


class InvoiceUpdateRequest(BaseModel):
    actor: str = Field(default="accounts_clerk", min_length=1, max_length=128)
    vendor_name: Optional[str] = None
    vendor_abn_or_tax_id: Optional[str] = None
    invoice_number: Optional[str] = None
    invoice_date: Optional[str] = None
    due_date: Optional[str] = None
    line_items: Optional[List[ExtractedLineItem]] = None
    subtotal: Optional[float] = None
    tax_amount: Optional[float] = None
    total_amount: Optional[float] = None
    bank_bsb_or_routing: Optional[str] = None
    bank_account_number: Optional[str] = None


class InvoiceApproveRequest(BaseModel):
    actor: str = Field(default="accounts_clerk", min_length=1, max_length=128)
    override_reason: Optional[str] = Field(default=None, max_length=2000)


class InvoiceRejectRequest(BaseModel):
    actor: str = Field(default="accounts_clerk", min_length=1, max_length=128)
    reason: str = Field(min_length=3, max_length=2000)


class BatchExportRequest(BaseModel):
    invoice_ids: Optional[List[str]] = None
    format: Literal["json", "csv"] = "json"
    actor: str = "accounts_clerk"


# ---------------------------------------------------------------------------
# Trusted History / CSV Import Schemas
# ---------------------------------------------------------------------------

class HistoryStatusOut(BaseModel):
    trusted_history_count: int
    invoices_count: int
    pending_review_count: int
    approved_count: int
    high_risk_count: int
    audit_logs_count: int
    cold_start_mode: bool


class TrustedHistoryRowOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    vendor_name: str
    invoice_number: str
    invoice_date: str
    total_amount: float
    source: str
    source_invoice_id: Optional[str] = None
    import_batch_id: Optional[str] = None
    created_at: datetime


class CsvRowError(BaseModel):
    row_number: int
    column: Optional[str] = None
    value: Optional[str] = None
    message: str


class CsvPreviewRow(BaseModel):
    row_number: int
    vendor_name: str
    invoice_number: str
    invoice_date: str
    total_amount: float
    status: Literal["VALID", "WARNING_DUPLICATE_IN_DB", "ERROR"]
    note: Optional[str] = None


class CsvValidationResponse(BaseModel):
    filename: str
    total_rows: int
    valid_rows: int
    error_count: int
    duplicate_in_db_count: int
    can_commit: bool
    required_columns: List[str]
    missing_columns: List[str] = Field(default_factory=list)
    errors: List[CsvRowError] = Field(default_factory=list)
    preview: List[CsvPreviewRow] = Field(default_factory=list)


class CsvImportResponse(BaseModel):
    import_batch_id: str
    committed_count: int
    skipped_duplicates: int
    trusted_history_total: int
    cold_start_mode: bool
