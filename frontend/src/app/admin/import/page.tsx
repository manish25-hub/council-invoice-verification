"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  Loader2,
  UploadCloud,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  fetchTrustedHistory,
  getCsvTemplateUrl,
  importHistoryCsv,
  validateHistoryCsv,
} from "@/lib/api";
import { formatCurrency, formatDateTime } from "@/lib/format";
import type {
  CsvImportResponse,
  CsvValidationResponse,
  TrustedHistoryRow,
} from "@/types/invoice";

export default function AdminImportPage() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validation, setValidation] = useState<CsvValidationResponse | null>(null);
  const [importResult, setImportResult] = useState<CsvImportResponse | null>(null);
  const [historyRows, setHistoryRows] = useState<TrustedHistoryRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [busy, setBusy] = useState<"validate" | "commit" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const rows = await fetchTrustedHistory(200);
      setHistoryRows(rows);
    } catch {
      // ignore initial offline error cleanly
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  async function handleFileSelected(file: File) {
    setSelectedFile(file);
    setImportResult(null);
    setValidation(null);
    setError(null);
    setBusy("validate");
    try {
      const result = await validateHistoryCsv(file);
      setValidation(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "CSV validation failed.");
    } finally {
      setBusy(null);
    }
  }

  async function handleCommit() {
    if (!selectedFile || !validation?.can_commit) return;
    setBusy("commit");
    setError(null);
    try {
      const result = await importHistoryCsv(selectedFile, "council_admin");
      setImportResult(result);
      setValidation(null);
      setSelectedFile(null);
      if (inputRef.current) inputRef.current.value = "";
      window.dispatchEvent(new Event("ledger-updated"));
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import commit failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
              <Database className="h-5 w-5 text-civic-700" />
              Admin: Import Trusted History
            </h1>
            <p className="mt-0.5 text-sm text-slate-600">
              Seed <code className="rounded bg-slate-200/70 px-1 text-xs">trusted_history</code> from
              legacy ERP records to enable full historical exact &amp; fuzzy duplicate detection.
            </p>
          </div>

          <a
            href={getCsvTemplateUrl()}
            download="trusted_history_template.csv"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
          >
            <Download className="h-4 w-4 text-civic-700" />
            Download CSV Template
          </a>
        </div>

        {/* Upload & Validate Card */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                1. Upload Historical CSV for Pre-Commit Validation
              </h2>
              <p className="text-xs text-slate-500">
                Required columns:{" "}
                <code className="font-mono text-[11px] text-slate-700">
                  vendor_name, invoice_number, invoice_date, total_amount
                </code>
              </p>
            </div>
          </div>

          <div
            onClick={() => busy === null && inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && busy === null) {
                inputRef.current?.click();
              }
            }}
            className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50/70 px-6 py-8 text-center transition hover:border-civic-400 hover:bg-civic-50/40"
          >
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileSelected(file);
              }}
            />
            {busy === "validate" ? (
              <>
                <Loader2 className="mb-2 h-7 w-7 animate-spin text-civic-700" />
                <p className="text-sm font-semibold text-civic-900">Validating CSV rows…</p>
              </>
            ) : (
              <>
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-civic-100 text-civic-700">
                  <UploadCloud className="h-6 w-6" />
                </div>
                <p className="text-sm font-semibold text-slate-800">
                  {selectedFile ? selectedFile.name : "Select a historical invoice CSV file"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Every row is validated for headers, date format, numeric amounts, and duplicate keys
                  before committing.
                </p>
              </>
            )}
          </div>

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {importResult && (
            <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <div>
                  <p className="font-semibold">Trusted History Committed Successfully</p>
                  <p className="mt-0.5 text-xs text-emerald-800">
                    Imported <strong>{importResult.committed_count}</strong> new record(s) (batch{" "}
                    <code className="font-mono">{importResult.import_batch_id.slice(0, 8)}</code>).
                    Skipped {importResult.skipped_duplicates} existing duplicate(s). Total ledger size:{" "}
                    <strong>{importResult.trusted_history_total}</strong> records.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Validation Results Preview */}
          {validation && (
            <div className="mt-5 space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-medium text-slate-500">Total Rows</div>
                  <div className="tabular-nums text-lg font-bold text-slate-900">
                    {validation.total_rows}
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                  <div className="text-[11px] font-medium text-emerald-700">Ready to Import</div>
                  <div className="tabular-nums text-lg font-bold text-emerald-800">
                    {validation.valid_rows}
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <div className="text-[11px] font-medium text-amber-800">Existing Duplicates</div>
                  <div className="tabular-nums text-lg font-bold text-amber-900">
                    {validation.duplicate_in_db_count}
                  </div>
                </div>
                <div className="rounded-lg border border-red-200 bg-red-50 p-3">
                  <div className="text-[11px] font-medium text-red-700">Blocking Errors</div>
                  <div className="tabular-nums text-lg font-bold text-red-800">
                    {validation.error_count}
                  </div>
                </div>
              </div>

              {validation.errors.length > 0 && (
                <div className="rounded-lg border border-red-300 bg-red-50 p-4">
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-red-900">
                    <AlertOctagon className="h-4 w-4 text-red-600" />
                    Validation Errors — Fix Before Importing
                  </h3>
                  <ul className="max-h-48 space-y-1 overflow-y-auto text-xs text-red-800">
                    {validation.errors.map((e, i) => (
                      <li key={i}>
                        <strong>Row {e.row_number}</strong>
                        {e.column ? ` [${e.column}]` : ""}: {e.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {validation.preview.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700">
                    <span className="flex items-center gap-1.5">
                      <FileSpreadsheet className="h-4 w-4 text-civic-700" />
                      Row Preview ({validation.filename})
                    </span>
                    <button
                      type="button"
                      disabled={!validation.can_commit || busy === "commit"}
                      onClick={() => void handleCommit()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy === "commit" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      Commit {validation.valid_rows} Valid Row(s) to Ledger
                    </button>
                  </div>
                  <div className="max-h-72 overflow-auto">
                    <table className="w-full min-w-[600px] text-left text-xs">
                      <thead className="sticky top-0 bg-slate-100 text-[11px] uppercase text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Row</th>
                          <th className="px-3 py-2">Vendor</th>
                          <th className="px-3 py-2">Invoice #</th>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2 text-right">Amount</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {validation.preview.map((row) => (
                          <tr
                            key={row.row_number}
                            className={
                              row.status === "ERROR"
                                ? "bg-red-50/60"
                                : row.status === "WARNING_DUPLICATE_IN_DB"
                                ? "bg-amber-50/50"
                                : ""
                            }
                          >
                            <td className="px-3 py-2 font-mono text-slate-500">{row.row_number}</td>
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {row.vendor_name || "—"}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-700">
                              {row.invoice_number || "—"}
                            </td>
                            <td className="px-3 py-2 text-slate-700">{row.invoice_date || "—"}</td>
                            <td className="tabular-nums px-3 py-2 text-right font-medium">
                              {formatCurrency(row.total_amount)}
                            </td>
                            <td className="px-3 py-2">
                              {row.status === "VALID" && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                  <CheckCircle2 className="h-3 w-3" /> Valid
                                </span>
                              )}
                              {row.status === "WARNING_DUPLICATE_IN_DB" && (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800"
                                  title={row.note ?? ""}
                                >
                                  <AlertTriangle className="h-3 w-3" /> Skip (Duplicate)
                                </span>
                              )}
                              {row.status === "ERROR" && (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-800"
                                  title={row.note ?? ""}
                                >
                                  <AlertOctagon className="h-3 w-3" /> Error
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Current Trusted History Table */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Current Trusted History Ledger ({historyRows.length} shown)
            </h2>
            <p className="text-xs text-slate-500">
              Includes both CSV-imported historical records and clerk-approved invoices.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-2.5">Vendor</th>
                  <th className="px-4 py-2.5">Invoice #</th>
                  <th className="px-4 py-2.5">Invoice Date</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-5 py-2.5">Committed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loadingHistory ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                      Loading trusted ledger…
                    </td>
                  </tr>
                ) : historyRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-slate-500">
                      <Database className="mx-auto mb-2 h-7 w-7 text-slate-300" />
                      <p className="font-medium text-slate-700">Ledger is currently empty (Cold-Start Mode)</p>
                      <p className="mt-0.5 text-xs">
                        Upload a validated CSV above or approve verified invoices to populate this table.
                      </p>
                    </td>
                  </tr>
                ) : (
                  historyRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-5 py-2.5 font-medium text-slate-900">{row.vendor_name}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">{row.invoice_number}</td>
                      <td className="px-4 py-2.5 text-slate-700">{row.invoice_date}</td>
                      <td className="tabular-nums px-4 py-2.5 text-right font-semibold text-slate-900">
                        {formatCurrency(row.total_amount)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            row.source === "CLERK_APPROVED"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-civic-100 text-civic-800"
                          }`}
                        >
                          {row.source}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 text-slate-500">
                        {formatDateTime(row.created_at)}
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
