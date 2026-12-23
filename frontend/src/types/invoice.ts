export interface LineItem {
  description: string;
  qty: number;
  unit_price: number;
  line_total: number;
}

export interface LowConfidenceField {
  field: string;
  reason: string;
}

export interface DuplicateMatch {
  source: "trusted_history" | "invoices";
  match_type: "EXACT" | "FUZZY";
  record_id: string;
  vendor_name: string;
  invoice_number: string | null;
  invoice_date: string | null;
  total_amount: number | null;
  similarity_score: number;
  days_apart: number | null;
  detail: string;
}

export interface MathCheckResult {
  line_items_sum: number;
  subtotal: number | null;
  subtotal_diff: number | null;
  line_sum_matches_subtotal: boolean;
  tax_amount: number | null;
  computed_total: number | null;
  total_amount: number | null;
  total_diff: number | null;
  subtotal_plus_tax_matches_total: boolean;
  line_item_warnings: string[];
  passed: boolean;
  tolerance: number;
}

export interface GuardrailResults {
  math_check: MathCheckResult;
  exact_duplicates: DuplicateMatch[];
  fuzzy_duplicates: DuplicateMatch[];
  risk_flags: string[];
  risk_level: "LOW" | "MEDIUM" | "HIGH";
  requires_override: boolean;
  math_check_passed: boolean;
  duplicate_check_passed: boolean;
  checked_at: string;
}

export interface AuditLogEntry {
  id: string;
  invoice_id: string | null;
  event_type: string;
  actor: string;
  summary: string;
  details_json: Record<string, unknown>;
  created_at: string;
}

export interface InvoiceSummary {
  id: string;
  status: "PENDING_REVIEW" | "APPROVED" | "APPROVED_OVERRIDE" | "REJECTED";
  original_filename: string;
  mime_type: string;
  file_sha256: string;
  vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  total_amount: number | null;
  risk_level: "LOW" | "MEDIUM" | "HIGH";
  math_check_passed: boolean;
  duplicate_check_passed: boolean;
  cold_start_mode: boolean;
  low_confidence_count: number;
  created_at: string;
  approved_at: string | null;
}

export interface InvoiceDetail {
  id: string;
  status: "PENDING_REVIEW" | "APPROVED" | "APPROVED_OVERRIDE" | "REJECTED";
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  file_sha256: string;
  vendor_name: string | null;
  vendor_abn_or_tax_id: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  line_items: LineItem[];
  subtotal: number | null;
  tax_amount: number | null;
  total_amount: number | null;
  bank_bsb_or_routing: string | null;
  bank_account_number: string | null;
  confidence_notes: string | null;
  low_confidence_fields: LowConfidenceField[];
  ai_model_used: string | null;
  risk_level: "LOW" | "MEDIUM" | "HIGH";
  math_check_passed: boolean;
  duplicate_check_passed: boolean;
  guardrail_results: GuardrailResults;
  cold_start_mode: boolean;
  reviewed_by: string | null;
  override_reason: string | null;
  rejection_reason: string | null;
  approved_at: string | null;
  rejected_at: string | null;
  exported_at: string | null;
  created_at: string;
  updated_at: string;
  file_url: string;
  audit_logs: AuditLogEntry[];
}

export interface HistoryStatus {
  trusted_history_count: number;
  invoices_count: number;
  pending_review_count: number;
  approved_count: number;
  high_risk_count: number;
  audit_logs_count: number;
  cold_start_mode: boolean;
}

export interface TrustedHistoryRow {
  id: string;
  vendor_name: string;
  invoice_number: string;
  invoice_date: string;
  total_amount: number;
  source: string;
  source_invoice_id: string | null;
  import_batch_id: string | null;
  created_at: string;
}

export interface CsvRowError {
  row_number: number;
  column: string | null;
  value: string | null;
  message: string;
}

export interface CsvPreviewRow {
  row_number: number;
  vendor_name: string;
  invoice_number: string;
  invoice_date: string;
  total_amount: number;
  status: "VALID" | "WARNING_DUPLICATE_IN_DB" | "ERROR";
  note: string | null;
}

export interface CsvValidationResponse {
  filename: string;
  total_rows: number;
  valid_rows: number;
  error_count: number;
  duplicate_in_db_count: number;
  can_commit: boolean;
  required_columns: string[];
  missing_columns: string[];
  errors: CsvRowError[];
  preview: CsvPreviewRow[];
}

export interface CsvImportResponse {
  import_batch_id: string;
  committed_count: number;
  skipped_duplicates: number;
  trusted_history_total: number;
  cold_start_mode: boolean;
}

export interface DuplicateFileErrorDetail {
  code: string;
  message: string;
  sha256: string;
  existing_invoice_id: string;
  existing_filename: string;
  existing_vendor: string | null;
  existing_invoice_number: string | null;
  existing_created_at: string;
}
