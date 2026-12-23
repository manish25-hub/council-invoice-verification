"use client";

import { useMemo, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  approveInvoice,
  downloadSingleInvoiceExport,
  rejectInvoice,
  updateInvoice,
} from "@/lib/api";
import { formatCurrency, formatDateTime } from "@/lib/format";
import type { InvoiceDetail, LineItem } from "@/types/invoice";
import { RiskBadge, WorkflowStatusBadge } from "./StatusBadge";

interface VerificationFormProps {
  invoice: InvoiceDetail;
  onUpdated: (updated: InvoiceDetail) => void;
}

function numOrNull(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export function VerificationForm({ invoice, onUpdated }: VerificationFormProps) {
  const isLocked = invoice.status === "APPROVED" || invoice.status === "APPROVED_OVERRIDE";

  const [vendorName, setVendorName] = useState(invoice.vendor_name ?? "");
  const [vendorAbn, setVendorAbn] = useState(invoice.vendor_abn_or_tax_id ?? "");
  const [invoiceNumber, setInvoiceNumber] = useState(invoice.invoice_number ?? "");
  const [invoiceDate, setInvoiceDate] = useState(invoice.invoice_date ?? "");
  const [dueDate, setDueDate] = useState(invoice.due_date ?? "");
  const [bankBsb, setBankBsb] = useState(invoice.bank_bsb_or_routing ?? "");
  const [bankAccount, setBankAccount] = useState(invoice.bank_account_number ?? "");
  const [subtotal, setSubtotal] = useState(invoice.subtotal !== null ? String(invoice.subtotal) : "");
  const [taxAmount, setTaxAmount] = useState(invoice.tax_amount !== null ? String(invoice.tax_amount) : "");
  const [totalAmount, setTotalAmount] = useState(
    invoice.total_amount !== null ? String(invoice.total_amount) : ""
  );
  const [lineItems, setLineItems] = useState<LineItem[]>(
    invoice.line_items.length > 0 ? invoice.line_items : []
  );

  const [clerkName, setClerkName] = useState("accounts_clerk");
  const [overrideReason, setOverrideReason] = useState(invoice.override_reason ?? "");
  const [rejectReason, setRejectReason] = useState("");
  const [showRejectModal, setShowRejectModal] = useState(false);

  const [busy, setBusy] = useState<"save" | "approve" | "reject" | "export-json" | "export-csv" | null>(
    null
  );
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const lowConfidenceMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of invoice.low_confidence_fields) {
      map.set(item.field.toLowerCase(), item.reason);
    }
    return map;
  }, [invoice.low_confidence_fields]);

  const liveMath = useMemo(() => {
    const lineSum = lineItems.reduce((acc, item) => acc + (Number(item.line_total) || 0), 0);
    const sub = numOrNull(subtotal);
    const tax = numOrNull(taxAmount) ?? 0;
    const tot = numOrNull(totalAmount);
    const tol = invoice.guardrail_results?.math_check?.tolerance ?? 0.01;
    const subOk = sub !== null && lineItems.length > 0 && Math.abs(lineSum - sub) <= tol;
    const totOk = sub !== null && tot !== null && Math.abs(sub + tax - tot) <= tol;
    return {
      lineSum: Number(lineSum.toFixed(2)),
      computedTotal: sub !== null ? Number((sub + tax).toFixed(2)) : null,
      subOk,
      totOk,
      allOk: subOk && totOk,
    };
  }, [lineItems, subtotal, taxAmount, totalAmount, invoice.guardrail_results]);

  const guardrails = invoice.guardrail_results;
  const hasHighRiskAlert =
    guardrails?.requires_override ||
    !invoice.math_check_passed ||
    !invoice.duplicate_check_passed;

  function fieldClasses(fieldName: string, base = ""): string {
    const lowReason = lowConfidenceMap.get(fieldName.toLowerCase());
    if (lowReason) {
      return `${base} w-full rounded-md border border-amber-400 bg-amber-50/90 px-3 py-1.5 text-sm text-slate-900 ring-1 ring-amber-300 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-300 disabled:opacity-75`;
    }
    return `${base} w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-civic-500 focus:outline-none focus:ring-2 focus:ring-civic-200 disabled:bg-slate-100 disabled:text-slate-600`;
  }

  function renderLabel(label: string, fieldName: string) {
    const reason = lowConfidenceMap.get(fieldName.toLowerCase());
    return (
      <div className="mb-1 flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-slate-700">{label}</label>
        {reason && (
          <span
            className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900"
            title={reason}
          >
            <AlertTriangle className="h-3 w-3 text-amber-600" />
            Low confidence
          </span>
        )}
      </div>
    );
  }

  function buildPayload() {
    return {
      actor: clerkName.trim() || "accounts_clerk",
      vendor_name: vendorName.trim() || null,
      vendor_abn_or_tax_id: vendorAbn.trim() || null,
      invoice_number: invoiceNumber.trim() || null,
      invoice_date: invoiceDate.trim() || null,
      due_date: dueDate.trim() || null,
      bank_bsb_or_routing: bankBsb.trim() || null,
      bank_account_number: bankAccount.trim() || null,
      subtotal: numOrNull(subtotal),
      tax_amount: numOrNull(taxAmount),
      total_amount: numOrNull(totalAmount),
      line_items: lineItems.map((it) => ({
        description: it.description,
        qty: Number(it.qty) || 0,
        unit_price: Number(it.unit_price) || 0,
        line_total: Number(it.line_total) || 0,
      })),
    };
  }

  async function handleSave() {
    setBusy("save");
    setFeedback(null);
    try {
      const updated = await updateInvoice(invoice.id, buildPayload());
      onUpdated(updated);
      setFeedback({
        type: "success",
        text: "Changes saved, diff logged to audit trail, and guardrails re-evaluated.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to save changes.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function handleApprove() {
    setBusy("approve");
    setFeedback(null);
    try {
      // Save any pending edits before approval so DB + ledger match the visible form
      await updateInvoice(invoice.id, buildPayload());
      const approved = await approveInvoice(invoice.id, {
        actor: clerkName.trim() || "accounts_clerk",
        override_reason: overrideReason.trim() || undefined,
      });
      onUpdated(approved);
      window.dispatchEvent(new Event("ledger-updated"));
      setFeedback({
        type: "success",
        text: "Invoice approved and committed to the trusted_history ledger. Ready for payment batch export.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Approval failed.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function handleReject() {
    if (rejectReason.trim().length < 3) return;
    setBusy("reject");
    setFeedback(null);
    try {
      const rejected = await rejectInvoice(invoice.id, {
        actor: clerkName.trim() || "accounts_clerk",
        reason: rejectReason.trim(),
      });
      setShowRejectModal(false);
      onUpdated(rejected);
      window.dispatchEvent(new Event("ledger-updated"));
      setFeedback({ type: "success", text: "Invoice rejected and recorded in audit log." });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Rejection failed.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function handleExport(format: "json" | "csv") {
    setBusy(format === "json" ? "export-json" : "export-csv");
    setFeedback(null);
    try {
      await downloadSingleInvoiceExport(invoice.id, format);
      setFeedback({
        type: "success",
        text: `Downloaded standardized ${format.toUpperCase()} payment batch file.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Export failed.",
      });
    } finally {
      setBusy(null);
    }
  }

  function updateLineItem(idx: number, patch: Partial<LineItem>) {
    setLineItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  }

  const allMatches = [
    ...(guardrails?.exact_duplicates ?? []),
    ...(guardrails?.fuzzy_duplicates ?? []),
  ];

  const approveDisabled =
    isLocked ||
    busy !== null ||
    (hasHighRiskAlert && overrideReason.trim().length < 10);

  return (
    <div className="pane-scroll flex h-full flex-col overflow-y-auto bg-white">
      {/* Top summary bar */}
      <div className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-5 py-3 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <WorkflowStatusBadge status={invoice.status} />
            <RiskBadge risk={invoice.risk_level} />
            {invoice.ai_model_used && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                <Sparkles className="h-3 w-3 text-civic-600" />
                {invoice.ai_model_used}
              </span>
            )}
          </div>
          <div className="text-right text-[11px] text-slate-500">
            Processed {formatDateTime(invoice.created_at)}
          </div>
        </div>
      </div>

      <div className="space-y-5 p-5">
        {/* Feedback toast */}
        {feedback && (
          <div
            className={`rounded-lg border px-4 py-2.5 text-sm ${
              feedback.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-800"
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Approved Export Panel */}
        {isLocked && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Approved &amp; Committed to Trusted Ledger
                </h3>
                <p className="mt-0.5 text-xs text-emerald-800">
                  Approved by <span className="font-semibold">{invoice.reviewed_by || "clerk"}</span>{" "}
                  on {formatDateTime(invoice.approved_at)}.
                  {invoice.override_reason && (
                    <>
                      {" "}
                      Override reason: <em className="font-medium">&ldquo;{invoice.override_reason}&rdquo;</em>
                    </>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => handleExport("csv")}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 shadow-sm hover:bg-emerald-100 disabled:opacity-60"
                >
                  {busy === "export-csv" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Payment Batch CSV
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => handleExport("json")}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60"
                >
                  {busy === "export-json" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Payment Batch JSON
                </button>
              </div>
            </div>
          </div>
        )}

        {/* RED ALERT BANNER or GREEN VERIFICATION BADGE */}
        {hasHighRiskAlert ? (
          <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-red-950">
            <div className="flex items-start gap-2.5">
              <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div className="min-w-0 flex-1 space-y-2">
                <div>
                  <h3 className="text-sm font-bold text-red-900">
                    Verification Alert — Manual Override Required
                  </h3>
                  <p className="text-xs text-red-800">
                    Deterministic guardrails detected duplicate or mathematical discrepancies. Correct the
                    values and re-verify, or provide an explicit clerk override reason below to approve.
                  </p>
                </div>

                {guardrails?.risk_flags && guardrails.risk_flags.length > 0 && (
                  <ul className="space-y-1 rounded-md border border-red-200 bg-white/80 p-2.5 text-xs text-red-900">
                    {guardrails.risk_flags.map((flag, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                        <span>{flag}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {allMatches.length > 0 && (
                  <div className="overflow-hidden rounded-md border border-red-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-red-100/70 text-[11px] uppercase tracking-wide text-red-900">
                        <tr>
                          <th className="px-2.5 py-1.5">Match</th>
                          <th className="px-2.5 py-1.5">Source</th>
                          <th className="px-2.5 py-1.5">Vendor / Inv #</th>
                          <th className="px-2.5 py-1.5 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-red-100">
                        {allMatches.map((m, i) => (
                          <tr key={`${m.record_id}-${i}`}>
                            <td className="px-2.5 py-1.5 font-semibold text-red-800">
                              {m.match_type}
                              {m.match_type === "FUZZY" && (
                                <span className="ml-1 font-normal text-red-600">
                                  ({Math.round(m.similarity_score * 100)}%, {m.days_apart}d)
                                </span>
                              )}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-700">
                              {m.source}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-800">
                              {m.vendor_name} · #{m.invoice_number || "N/A"} ({m.invoice_date || "—"})
                            </td>
                            <td className="tabular-nums px-2.5 py-1.5 text-right font-medium text-slate-900">
                              {formatCurrency(m.total_amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {!isLocked && (
                  <div className="pt-1">
                    <label className="mb-1 block text-xs font-semibold text-red-900">
                      Explicit Clerk Override Reason (required to approve flagged invoice, min 10 chars)
                    </label>
                    <textarea
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      rows={2}
                      placeholder="e.g., Confirmed with Metro Civil Works that INV-2026-0412B is a separate milestone invoice; verified PO #8812..."
                      className="w-full rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-200"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <div className="text-sm font-semibold">
                Math &amp; Duplicate Guardrails Passed
              </div>
              <p className="text-xs text-emerald-800">
                Line items sum to subtotal, subtotal + tax matches total within ±$0.01, and no exact or
                fuzzy duplicate invoices were found.
              </p>
            </div>
          </div>
        )}

        {/* AI Confidence Notes */}
        {(invoice.confidence_notes || invoice.low_confidence_fields.length > 0) && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
              AI Extraction Confidence Notes
              {invoice.low_confidence_fields.length > 0 && (
                <span className="rounded-full bg-amber-200 px-1.5 py-0.5 text-[10px]">
                  {invoice.low_confidence_fields.length} highlighted field(s)
                </span>
              )}
            </div>
            {invoice.confidence_notes && <p className="leading-relaxed">{invoice.confidence_notes}</p>}
            {invoice.low_confidence_fields.length > 0 && (
              <ul className="mt-2 list-inside list-disc space-y-0.5 text-amber-900">
                {invoice.low_confidence_fields.map((lf, idx) => (
                  <li key={`${lf.field}-${idx}`}>
                    <code className="rounded bg-amber-100 px-1 font-mono text-[11px]">{lf.field}</code>:{" "}
                    {lf.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Vendor & Invoice Metadata */}
        <section className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Supplier &amp; Invoice Details
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              {renderLabel("Vendor Name", "vendor_name")}
              <input
                type="text"
                disabled={isLocked}
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                className={fieldClasses("vendor_name")}
              />
            </div>
            <div>
              {renderLabel("Vendor ABN / Tax ID", "vendor_abn_or_tax_id")}
              <input
                type="text"
                disabled={isLocked}
                value={vendorAbn}
                onChange={(e) => setVendorAbn(e.target.value)}
                className={fieldClasses("vendor_abn_or_tax_id", "font-mono")}
              />
            </div>
            <div>
              {renderLabel("Invoice Number", "invoice_number")}
              <input
                type="text"
                disabled={isLocked}
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                className={fieldClasses("invoice_number", "font-mono")}
              />
            </div>
            <div>
              {renderLabel("Invoice Date (YYYY-MM-DD)", "invoice_date")}
              <input
                type="date"
                disabled={isLocked}
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                className={fieldClasses("invoice_date")}
              />
            </div>
            <div>
              {renderLabel("Due Date (YYYY-MM-DD)", "due_date")}
              <input
                type="date"
                disabled={isLocked}
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className={fieldClasses("due_date")}
              />
            </div>
          </div>
        </section>

        {/* Line Items Table */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Line Items ({lineItems.length})
              {lowConfidenceMap.has("line_items") && (
                <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold normal-case text-amber-900">
                  Low confidence
                </span>
              )}
            </h3>
            {!isLocked && (
              <button
                type="button"
                onClick={() =>
                  setLineItems((prev) => [
                    ...prev,
                    { description: "", qty: 1, unit_price: 0, line_total: 0 },
                  ])
                }
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Line
              </button>
            )}
          </div>

          <div
            className={`overflow-x-auto rounded-lg border ${
              lowConfidenceMap.has("line_items")
                ? "border-amber-400 bg-amber-50/40"
                : "border-slate-200"
            }`}
          >
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-2.5 py-2">Description</th>
                  <th className="w-20 px-2 py-2 text-right">Qty</th>
                  <th className="w-28 px-2 py-2 text-right">Unit Price</th>
                  <th className="w-28 px-2 py-2 text-right">Line Total</th>
                  {!isLocked && <th className="w-9 px-2 py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {lineItems.length === 0 ? (
                  <tr>
                    <td colSpan={isLocked ? 4 : 5} className="px-3 py-4 text-center text-slate-400">
                      No line items extracted. Add a row to verify against subtotal.
                    </td>
                  </tr>
                ) : (
                  lineItems.map((item, idx) => (
                    <tr key={idx}>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          disabled={isLocked}
                          value={item.description}
                          onChange={(e) => updateLineItem(idx, { description: e.target.value })}
                          className="w-full rounded border border-slate-200 px-2 py-1 text-xs focus:border-civic-500 focus:outline-none disabled:bg-slate-50"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          step="any"
                          disabled={isLocked}
                          value={item.qty}
                          onChange={(e) => updateLineItem(idx, { qty: Number(e.target.value) })}
                          className="tabular-nums w-full rounded border border-slate-200 px-2 py-1 text-right text-xs focus:border-civic-500 focus:outline-none disabled:bg-slate-50"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          step="0.01"
                          disabled={isLocked}
                          value={item.unit_price}
                          onChange={(e) =>
                            updateLineItem(idx, { unit_price: Number(e.target.value) })
                          }
                          className="tabular-nums w-full rounded border border-slate-200 px-2 py-1 text-right text-xs focus:border-civic-500 focus:outline-none disabled:bg-slate-50"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          step="0.01"
                          disabled={isLocked}
                          value={item.line_total}
                          onChange={(e) =>
                            updateLineItem(idx, { line_total: Number(e.target.value) })
                          }
                          className="tabular-nums w-full rounded border border-slate-200 px-2 py-1 text-right text-xs font-medium focus:border-civic-500 focus:outline-none disabled:bg-slate-50"
                        />
                      </td>
                      {!isLocked && (
                        <td className="px-1 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setLineItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            title="Remove line item"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {guardrails?.math_check?.line_item_warnings?.length > 0 && (
            <ul className="space-y-0.5 text-[11px] text-amber-800">
              {guardrails.math_check.line_item_warnings.map((w, i) => (
                <li key={i}>• {w}</li>
              ))}
            </ul>
          )}
        </section>

        {/* Totals & Live Deterministic Math Bar */}
        <section className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
              <Calculator className="h-3.5 w-3.5" />
              Totals &amp; Math Verification (±$0.01)
            </h3>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                liveMath.allOk
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-red-100 text-red-800"
              }`}
            >
              {liveMath.allOk ? "Live Check: Balanced" : "Live Check: Mismatch"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              {renderLabel("Subtotal", "subtotal")}
              <input
                type="number"
                step="0.01"
                disabled={isLocked}
                value={subtotal}
                onChange={(e) => setSubtotal(e.target.value)}
                className={fieldClasses("subtotal", "tabular-nums text-right")}
              />
              <div
                className={`mt-1 text-[11px] tabular-nums ${
                  liveMath.subOk ? "text-emerald-700" : "text-red-700"
                }`}
              >
                Sum of lines: {formatCurrency(liveMath.lineSum)}
              </div>
            </div>
            <div>
              {renderLabel("Tax / GST", "tax_amount")}
              <input
                type="number"
                step="0.01"
                disabled={isLocked}
                value={taxAmount}
                onChange={(e) => setTaxAmount(e.target.value)}
                className={fieldClasses("tax_amount", "tabular-nums text-right")}
              />
            </div>
            <div>
              {renderLabel("Total Amount", "total_amount")}
              <input
                type="number"
                step="0.01"
                disabled={isLocked}
                value={totalAmount}
                onChange={(e) => setTotalAmount(e.target.value)}
                className={fieldClasses("total_amount", "tabular-nums text-right font-semibold")}
              />
              <div
                className={`mt-1 text-[11px] tabular-nums ${
                  liveMath.totOk ? "text-emerald-700" : "text-red-700"
                }`}
              >
                Sub + Tax: {formatCurrency(liveMath.computedTotal)}
              </div>
            </div>
          </div>
        </section>

        {/* Bank Payment Details */}
        <section className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Vendor Bank Payment Details
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              {renderLabel("Bank BSB / Routing", "bank_bsb_or_routing")}
              <input
                type="text"
                disabled={isLocked}
                value={bankBsb}
                onChange={(e) => setBankBsb(e.target.value)}
                className={fieldClasses("bank_bsb_or_routing", "font-mono")}
              />
            </div>
            <div>
              {renderLabel("Bank Account Number", "bank_account_number")}
              <input
                type="text"
                disabled={isLocked}
                value={bankAccount}
                onChange={(e) => setBankAccount(e.target.value)}
                className={fieldClasses("bank_account_number", "font-mono")}
              />
            </div>
          </div>
        </section>

        {/* Clerk Action Controls */}
        {!isLocked && (
          <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-slate-600">Clerk ID:</label>
                <input
                  type="text"
                  value={clerkName}
                  onChange={(e) => setClerkName(e.target.value)}
                  className="w-40 rounded border border-slate-300 bg-white px-2 py-1 text-xs focus:border-civic-500 focus:outline-none"
                />
              </div>
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-100 disabled:opacity-60"
              >
                {busy === "save" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Save Changes &amp; Re-verify
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setShowRejectModal(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-60"
              >
                <XCircle className="h-4 w-4" />
                Reject Invoice
              </button>

              <button
                type="button"
                disabled={approveDisabled}
                onClick={handleApprove}
                className={`inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  hasHighRiskAlert
                    ? "bg-orange-600 hover:bg-orange-700"
                    : "bg-emerald-700 hover:bg-emerald-800"
                }`}
              >
                {busy === "approve" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                {hasHighRiskAlert
                  ? "Approve with Override & Commit to Ledger"
                  : "Approve & Commit to Trusted Ledger"}
              </button>
            </div>
          </section>
        )}

        {/* Per-Invoice Audit Trail */}
        <section className="space-y-2 pb-6">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Invoice Audit Trail ({invoice.audit_logs.length})
          </h3>
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {invoice.audit_logs.map((log) => (
              <div key={log.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                      {log.event_type}
                    </span>
                    <span className="text-[11px] text-slate-500">by {log.actor}</span>
                  </div>
                  <p className="mt-0.5 text-slate-800">{log.summary}</p>
                </div>
                <span className="shrink-0 text-[11px] text-slate-400">
                  {formatDateTime(log.created_at)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Reject Reason Modal */}
      {showRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">Reject Invoice</h3>
            <p className="mt-1 text-xs text-slate-600">
              Rejected invoices remain in the audit trail and will not be added to the trusted payment
              ledger.
            </p>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={3}
              placeholder="Enter rejection reason (e.g., Duplicate submission confirmed with vendor)..."
              className="mt-3 w-full rounded-md border border-slate-300 p-2.5 text-sm focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-200"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={rejectReason.trim().length < 3 || busy === "reject"}
                onClick={handleReject}
                className="inline-flex items-center gap-1 rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {busy === "reject" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
