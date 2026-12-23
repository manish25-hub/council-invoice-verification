"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { RiskBadge, WorkflowStatusBadge } from "@/components/StatusBadge";
import { UploadDropzone } from "@/components/UploadDropzone";
import { downloadBatchExport, fetchHistoryStatus, fetchInvoices } from "@/lib/api";
import { formatCurrency, formatDateTime, truncateHash } from "@/lib/format";
import type { HistoryStatus, InvoiceDetail, InvoiceSummary } from "@/types/invoice";

export default function DashboardPage() {
  const router = useRouter();
  const [status, setStatus] = useState<HistoryStatus | null>(null);
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [riskFilter, setRiskFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [exporting, setExporting] = useState<"json" | "csv" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, list] = await Promise.all([
        fetchHistoryStatus(),
        fetchInvoices({ status: statusFilter, risk_level: riskFilter, search }),
      ]);
      setStatus(s);
      setInvoices(list);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message}. Ensure the FastAPI backend is running on port 8000.`
          : "Failed to load invoice queue."
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, riskFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadData]);

  function handleProcessed(inv: InvoiceDetail) {
    router.push(`/invoices/${inv.id}`);
  }

  async function handleBatchExport(format: "json" | "csv") {
    setExporting(format);
    setError(null);
    try {
      await downloadBatchExport(format);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Batch export failed.");
    } finally {
      setExporting(null);
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        {/* KPI Strip */}
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Pending Review
              <Clock className="h-4 w-4 text-civic-600" />
            </div>
            <div className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
              {status?.pending_review_count ?? 0}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Awaiting clerk approval</div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              High Risk Flags
              <AlertOctagon className="h-4 w-4 text-red-600" />
            </div>
            <div className="tabular-nums mt-2 text-2xl font-bold text-red-700">
              {status?.high_risk_count ?? 0}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Duplicate or math alerts</div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Approved Invoices
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="tabular-nums mt-2 text-2xl font-bold text-emerald-700">
              {status?.approved_count ?? 0}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Ready for batch payment</div>
          </div>

          <Link
            href="/admin/import"
            className="group rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-civic-300"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Trusted History Ledger
              <Database className="h-4 w-4 text-amber-600" />
            </div>
            <div className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
              {status?.trusted_history_count ?? 0}
            </div>
            <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-civic-700 group-hover:underline">
              {status?.cold_start_mode ? "Cold-Start — Seed CSV" : "Manage history CSV"}
              <ArrowRight className="h-3 w-3" />
            </div>
          </Link>
        </section>

        {/* Upload Dropzone */}
        <UploadDropzone onProcessed={handleProcessed} />

        {/* Invoice Queue */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Verification Queue</h2>
              <p className="text-xs text-slate-500">
                Click any invoice to open the Split-Screen Clerk Verification Workspace
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search vendor or invoice #…"
                  className="w-48 rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs focus:border-civic-500 focus:outline-none focus:ring-1 focus:ring-civic-300"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-civic-500 focus:outline-none"
              >
                <option value="ALL">All Statuses</option>
                <option value="PENDING_REVIEW">Pending Review</option>
                <option value="APPROVED">Approved</option>
                <option value="APPROVED_OVERRIDE">Approved (Override)</option>
                <option value="REJECTED">Rejected</option>
              </select>

              <select
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-civic-500 focus:outline-none"
              >
                <option value="ALL">All Risk Levels</option>
                <option value="HIGH">High Risk</option>
                <option value="MEDIUM">Medium Risk</option>
                <option value="LOW">Checks Passed</option>
              </select>

              <button
                type="button"
                onClick={() => void loadData()}
                className="inline-flex items-center rounded-md border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                title="Refresh queue"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </button>

              <div className="flex items-center gap-1.5 border-l border-slate-200 pl-2">
                <button
                  type="button"
                  disabled={!status?.approved_count || exporting !== null}
                  onClick={() => void handleBatchExport("csv")}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {exporting === "csv" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Export CSV
                </button>
                <button
                  type="button"
                  disabled={!status?.approved_count || exporting !== null}
                  onClick={() => void handleBatchExport("json")}
                  className="inline-flex items-center gap-1 rounded-md bg-civic-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-civic-900 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {exporting === "json" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Export JSON
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div className="border-b border-red-200 bg-red-50 px-5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-2.5">Vendor / File</th>
                  <th className="px-4 py-2.5">Invoice #</th>
                  <th className="px-4 py-2.5">Invoice Date</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                  <th className="px-4 py-2.5">Risk Status</th>
                  <th className="px-4 py-2.5">Workflow</th>
                  <th className="px-4 py-2.5">Uploaded</th>
                  <th className="px-5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading && invoices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-400">
                      <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-civic-500" />
                      Loading invoices…
                    </td>
                  </tr>
                ) : invoices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-12 text-center">
                      <FileText className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                      <p className="text-sm font-medium text-slate-700">
                        No invoices processed yet
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Clean cold-start database ready. Upload a supplier invoice PDF or image above to
                        run verification.
                      </p>
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => (
                    <tr key={inv.id} className="transition hover:bg-slate-50">
                      <td className="px-5 py-3">
                        <div className="font-semibold text-slate-900">
                          {inv.vendor_name || "Unknown Vendor"}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="max-w-[200px] truncate">{inv.original_filename}</span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {truncateHash(inv.file_sha256, 6, 4)}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-800">
                        {inv.invoice_number || "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {inv.invoice_date || "—"}
                      </td>
                      <td className="tabular-nums px-4 py-3 text-right text-xs font-semibold text-slate-900">
                        {formatCurrency(inv.total_amount)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <RiskBadge risk={inv.risk_level} />
                          {inv.low_confidence_count > 0 && (
                            <span className="text-[10px] font-medium text-amber-700">
                              {inv.low_confidence_count} amber field(s)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <WorkflowStatusBadge status={inv.status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {formatDateTime(inv.created_at)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Link
                          href={`/invoices/${inv.id}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-civic-800 hover:border-civic-400 hover:bg-civic-50"
                        >
                          Verify
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
