import type {
  AuditLogEntry,
  CsvImportResponse,
  CsvValidationResponse,
  DuplicateFileErrorDetail,
  HistoryStatus,
  InvoiceDetail,
  InvoiceSummary,
  LineItem,
  TrustedHistoryRow,
} from "@/types/invoice";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(status: number, message: string, detail: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }

  get duplicateDetail(): DuplicateFileErrorDetail | null {
    if (
      this.status === 409 &&
      this.detail &&
      typeof this.detail === "object" &&
      "code" in this.detail &&
      (this.detail as DuplicateFileErrorDetail).code === "DUPLICATE_FILE"
    ) {
      return this.detail as DuplicateFileErrorDetail;
    }
    return null;
  }
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail: unknown = null;
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      detail = data?.detail ?? data;
      if (typeof data?.detail === "string") {
        message = data.detail;
      } else if (data?.detail && typeof data.detail === "object" && "message" in data.detail) {
        message = String((data.detail as { message: unknown }).message);
      }
    } catch {
      const txt = await res.text().catch(() => "");
      if (txt) message = txt;
    }
    throw new ApiError(res.status, message, detail);
  }
  return res.json() as Promise<T>;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

function extractFilename(res: Response, fallback: string): string {
  const disposition = res.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="?([^"]+)"?/i);
  return match?.[1] || fallback;
}

export async function fetchHistoryStatus(): Promise<HistoryStatus> {
  const res = await fetch(`${API_BASE}/api/history/status`, { cache: "no-store" });
  return handleResponse<HistoryStatus>(res);
}

export async function fetchTrustedHistory(limit = 200): Promise<TrustedHistoryRow[]> {
  const res = await fetch(`${API_BASE}/api/history?limit=${limit}`, { cache: "no-store" });
  return handleResponse<TrustedHistoryRow[]>(res);
}

export async function validateHistoryCsv(file: File): Promise<CsvValidationResponse> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/history/validate`, {
    method: "POST",
    body: form,
  });
  return handleResponse<CsvValidationResponse>(res);
}

export async function importHistoryCsv(file: File, actor = "council_admin"): Promise<CsvImportResponse> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/history/import?actor=${encodeURIComponent(actor)}`, {
    method: "POST",
    body: form,
  });
  return handleResponse<CsvImportResponse>(res);
}

export function getCsvTemplateUrl(): string {
  return `${API_BASE}/api/history/template`;
}

export async function processInvoiceFile(
  file: File,
  actor = "accounts_clerk"
): Promise<InvoiceDetail> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/invoices/process?actor=${encodeURIComponent(actor)}`, {
    method: "POST",
    body: form,
  });
  return handleResponse<InvoiceDetail>(res);
}

export async function fetchInvoices(params?: {
  status?: string;
  risk_level?: string;
  search?: string;
}): Promise<InvoiceSummary[]> {
  const qs = new URLSearchParams();
  if (params?.status && params.status !== "ALL") qs.set("status", params.status);
  if (params?.risk_level && params.risk_level !== "ALL") qs.set("risk_level", params.risk_level);
  if (params?.search) qs.set("search", params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await fetch(`${API_BASE}/api/invoices${suffix}`, { cache: "no-store" });
  return handleResponse<InvoiceSummary[]>(res);
}

export async function fetchInvoiceDetail(id: string): Promise<InvoiceDetail> {
  const res = await fetch(`${API_BASE}/api/invoices/${encodeURIComponent(id)}`, {
    cache: "no-store",
  });
  return handleResponse<InvoiceDetail>(res);
}

export function getInvoiceFileUrl(fileUrl: string): string {
  return fileUrl.startsWith("http") ? fileUrl : `${API_BASE}${fileUrl}`;
}

export interface UpdateInvoicePayload {
  actor?: string;
  vendor_name?: string | null;
  vendor_abn_or_tax_id?: string | null;
  invoice_number?: string | null;
  invoice_date?: string | null;
  due_date?: string | null;
  line_items?: LineItem[];
  subtotal?: number | null;
  tax_amount?: number | null;
  total_amount?: number | null;
  bank_bsb_or_routing?: string | null;
  bank_account_number?: string | null;
}

export async function updateInvoice(
  id: string,
  payload: UpdateInvoicePayload
): Promise<InvoiceDetail> {
  const res = await fetch(`${API_BASE}/api/invoices/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<InvoiceDetail>(res);
}

export async function approveInvoice(
  id: string,
  payload: { actor?: string; override_reason?: string }
): Promise<InvoiceDetail> {
  const res = await fetch(`${API_BASE}/api/invoices/${encodeURIComponent(id)}/approve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<InvoiceDetail>(res);
}

export async function rejectInvoice(
  id: string,
  payload: { actor?: string; reason: string }
): Promise<InvoiceDetail> {
  const res = await fetch(`${API_BASE}/api/invoices/${encodeURIComponent(id)}/reject`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<InvoiceDetail>(res);
}

export async function downloadSingleInvoiceExport(
  id: string,
  format: "json" | "csv"
): Promise<void> {
  const res = await fetch(
    `${API_BASE}/api/invoices/${encodeURIComponent(id)}/export?format=${format}`
  );
  if (!res.ok) {
    await handleResponse(res);
  }
  const blob = await res.blob();
  const filename = extractFilename(res, `payment-batch-${id.slice(0, 8)}.${format}`);
  triggerDownload(blob, filename);
}

export async function downloadBatchExport(
  format: "json" | "csv",
  invoiceIds?: string[]
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/invoices/export-batch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ format, invoice_ids: invoiceIds }),
  });
  if (!res.ok) {
    await handleResponse(res);
  }
  const blob = await res.blob();
  const filename = extractFilename(res, `payment-batch.${format}`);
  triggerDownload(blob, filename);
}

export async function fetchAuditLogs(params?: {
  event_type?: string;
  invoice_id?: string;
  limit?: number;
}): Promise<AuditLogEntry[]> {
  const qs = new URLSearchParams();
  if (params?.event_type && params.event_type !== "ALL") qs.set("event_type", params.event_type);
  if (params?.invoice_id) qs.set("invoice_id", params.invoice_id);
  if (params?.limit) qs.set("limit", String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await fetch(`${API_BASE}/api/audit${suffix}`, { cache: "no-store" });
  return handleResponse<AuditLogEntry[]>(res);
}
