"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, ClipboardList, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { fetchAuditLogs } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { AuditLogEntry } from "@/types/invoice";

const EVENT_TYPES = [
  "ALL",
  "AI_EXTRACTION_COMPLETED",
  "AI_EXTRACTION_FAILED",
  "DUPLICATE_FILE_REJECTED",
  "RISK_FLAG_RAISED",
  "CLERK_FIELD_EDIT",
  "INVOICE_APPROVED",
  "INVOICE_APPROVED_WITH_OVERRIDE",
  "INVOICE_REJECTED",
  "TRUSTED_HISTORY_IMPORTED",
  "PAYMENT_BATCH_EXPORTED",
];

function badgeClass(eventType: string): string {
  if (eventType.includes("REJECTED") || eventType.includes("RISK_FLAG") || eventType.includes("FAILED")) {
    return "bg-red-100 text-red-800";
  }
  if (eventType.includes("OVERRIDE")) {
    return "bg-orange-100 text-orange-800";
  }
  if (eventType.includes("APPROVED") || eventType.includes("EXPORTED")) {
    return "bg-emerald-100 text-emerald-800";
  }
  if (eventType.includes("EDIT")) {
    return "bg-amber-100 text-amber-900";
  }
  return "bg-civic-100 text-civic-800";
}

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [eventFilter, setEventFilter] = useState("ALL");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAuditLogs({ event_type: eventFilter, limit: 300 });
      setLogs(data);
    } finally {
      setLoading(false);
    }
  }, [eventFilter]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
              <ClipboardList className="h-5 w-5 text-civic-700" />
              Compliance Audit Log
            </h1>
            <p className="mt-0.5 text-sm text-slate-600">
              Immutable timestamped log of AI extractions, risk flags, clerk edits, overrides, CSV
              imports, and payment batch exports.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={eventFilter}
              onChange={(e) => setEventFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-civic-500 focus:outline-none"
            >
              {EVENT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type === "ALL" ? "All Event Types" : type}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void loadLogs()}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="divide-y divide-slate-200">
            {loading && logs.length === 0 ? (
              <div className="px-5 py-12 text-center text-sm text-slate-400">
                Loading audit trail…
              </div>
            ) : logs.length === 0 ? (
              <div className="px-5 py-12 text-center text-sm text-slate-500">
                No audit events recorded yet. Events appear automatically as invoices are processed or
                historical CSVs are imported.
              </div>
            ) : (
              logs.map((entry) => {
                const isOpen = Boolean(expanded[entry.id]);
                const hasDetails =
                  entry.details_json && Object.keys(entry.details_json).length > 0;
                return (
                  <div key={entry.id} className="px-5 py-3 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${badgeClass(
                              entry.event_type
                            )}`}
                          >
                            {entry.event_type}
                          </span>
                          <span className="text-slate-500">actor: {entry.actor}</span>
                          {entry.invoice_id && (
                            <Link
                              href={`/invoices/${entry.invoice_id}`}
                              className="font-mono text-[11px] font-medium text-civic-700 hover:underline"
                            >
                              Invoice {entry.invoice_id.slice(0, 8)}
                            </Link>
                          )}
                        </div>
                        <p className="mt-1 text-sm text-slate-800">{entry.summary}</p>
                        {hasDetails && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpanded((prev) => ({ ...prev, [entry.id]: !prev[entry.id] }))
                            }
                            className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-500 hover:text-slate-800"
                          >
                            {isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                            {isOpen ? "Hide payload" : "View details JSON"}
                          </button>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400">
                        {formatDateTime(entry.created_at)}
                      </span>
                    </div>
                    {isOpen && hasDetails && (
                      <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-100">
                        {JSON.stringify(entry.details_json, null, 2)}
                      </pre>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
