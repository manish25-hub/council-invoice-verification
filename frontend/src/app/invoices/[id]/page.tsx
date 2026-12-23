"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertOctagon, ArrowLeft, Loader2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { DocumentViewer } from "@/components/DocumentViewer";
import { VerificationForm } from "@/components/VerificationForm";
import { fetchInvoiceDetail } from "@/lib/api";
import type { InvoiceDetail } from "@/types/invoice";

export default function InvoiceWorkspacePage() {
  const params = useParams();
  const invoiceId = typeof params?.id === "string" ? params.id : "";

  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!invoiceId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchInvoiceDetail(invoiceId);
      setInvoice(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load invoice.");
    } finally {
      setLoading(false);
    }
  }, [invoiceId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell fullBleed>
      <div className="flex h-[calc(100vh-3.5rem)] flex-col">
        {/* Sub-header breadcrumb */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2 text-xs">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Queue
            </Link>
            {invoice && (
              <div className="flex items-center gap-2 text-slate-600">
                <span className="font-semibold text-slate-900">
                  {invoice.vendor_name || "Unknown Vendor"}
                </span>
                <span>•</span>
                <span className="font-mono">{invoice.invoice_number || "No Invoice #"}</span>
                <span className="hidden text-slate-400 sm:inline">({invoice.id.slice(0, 8)})</span>
              </div>
            )}
          </div>
          <div className="hidden text-[11px] font-medium text-slate-500 md:block">
            Split-Screen Clerk Verification Workspace
          </div>
        </div>

        {loading ? (
          <div className="flex flex-1 items-center justify-center bg-slate-50">
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <Loader2 className="h-5 w-5 animate-spin text-civic-700" />
              Loading verification workspace…
            </div>
          </div>
        ) : error || !invoice ? (
          <div className="flex flex-1 items-center justify-center bg-slate-50 p-6">
            <div className="max-w-md rounded-xl border border-red-200 bg-red-50 p-5 text-center text-sm text-red-900">
              <AlertOctagon className="mx-auto mb-2 h-7 w-7 text-red-600" />
              <p className="font-semibold">Unable to open invoice</p>
              <p className="mt-1 text-xs text-red-800">{error || "Invoice not found."}</p>
              <Link
                href="/"
                className="mt-3 inline-flex rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-red-800 ring-1 ring-red-300 hover:bg-red-100"
              >
                Return to Queue
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
            {/* LEFT PANE: Original PDF / Image Viewer */}
            <div className="min-h-[420px] border-b border-slate-300 lg:min-h-0 lg:border-b-0 lg:border-r">
              <DocumentViewer
                fileUrl={invoice.file_url}
                mimeType={invoice.mime_type}
                filename={invoice.original_filename}
                fileSizeBytes={invoice.file_size_bytes}
                sha256={invoice.file_sha256}
              />
            </div>

            {/* RIGHT PANE: Editable Risk-Coded Verification Form */}
            <div className="min-h-0">
              <VerificationForm
                key={invoice.updated_at}
                invoice={invoice}
                onUpdated={(updated) => setInvoice(updated)}
              />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
