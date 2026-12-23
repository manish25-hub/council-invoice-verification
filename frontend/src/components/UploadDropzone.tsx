"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  CheckCircle2,
  ClipboardList,
  Cpu,
  Fingerprint,
  Loader2,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { ApiError, processInvoiceFile } from "@/lib/api";
import { formatDateTime, truncateHash } from "@/lib/format";
import type { DuplicateFileErrorDetail, InvoiceDetail } from "@/types/invoice";

interface UploadDropzoneProps {
  onProcessed: (invoice: InvoiceDetail) => void;
}

const PIPELINE_STEPS = [
  { id: 1, label: "SHA-256 Hash", icon: Fingerprint },
  { id: 2, label: "AI Extraction", icon: Cpu },
  { id: 3, label: "Guardrails", icon: ShieldCheck },
  { id: 4, label: "Audit Log", icon: ClipboardList },
];

export function UploadDropzone({ onProcessed }: UploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [activeStep, setActiveStep] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [duplicateInfo, setDuplicateInfo] = useState<DuplicateFileErrorDetail | null>(null);

  async function handleFile(file: File) {
    setErrorMessage(null);
    setDuplicateInfo(null);
    setProcessing(true);
    setActiveStep(1);

    const stepTimer1 = setTimeout(() => setActiveStep((s) => (s < 2 ? 2 : s)), 300);

    try {
      const result = await processInvoiceFile(file);
      setActiveStep(4);
      window.dispatchEvent(new Event("ledger-updated"));
      onProcessed(result);
    } catch (err) {
      if (err instanceof ApiError) {
        const dup = err.duplicateDetail;
        if (dup) {
          setDuplicateInfo(dup);
        } else {
          setErrorMessage(err.message);
        }
      } else {
        setErrorMessage(err instanceof Error ? err.message : "Upload failed.");
      }
      setActiveStep(0);
    } finally {
      clearTimeout(stepTimer1);
      setProcessing(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && !processing) {
      void handleFile(file);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Process Supplier Invoice
          </h2>
          <p className="text-xs text-slate-500">
            PDF, PNG, JPEG, or WEBP up to 20 MB — runs the 4-stage verification pipeline
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {PIPELINE_STEPS.map(({ id, label, icon: Icon }) => {
            const done = activeStep > id || (activeStep === 4 && id === 4);
            const current = processing && activeStep === id;
            return (
              <div
                key={id}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${
                  done
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : current
                    ? "border-civic-300 bg-civic-50 text-civic-800"
                    : "border-slate-200 bg-slate-50 text-slate-500"
                }`}
              >
                {current ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : done ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <Icon className="h-3 w-3" />
                )}
                {id}. {label}
              </div>
            );
          })}
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!processing) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => !processing && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && !processing) {
            inputRef.current?.click();
          }
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-8 text-center transition ${
          processing
            ? "cursor-wait border-civic-300 bg-civic-50/60"
            : dragging
            ? "border-civic-600 bg-civic-50"
            : "border-slate-300 bg-slate-50/70 hover:border-civic-400 hover:bg-civic-50/40"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
        {processing ? (
          <>
            <Loader2 className="mb-2 h-8 w-8 animate-spin text-civic-700" />
            <p className="text-sm font-semibold text-civic-900">
              {activeStep === 1 && "Step 1/4: Computing SHA-256 fingerprint & checking exact duplicates…"}
              {activeStep === 2 && "Step 2/4: Extracting structured fields with Gemini AI…"}
              {activeStep === 3 && "Step 3/4: Running deterministic math & duplicate guardrails…"}
              {activeStep === 4 && "Step 4/4: Writing compliance audit trail…"}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              AI PDF extraction can take 15–90 seconds depending on Gemini API latency.
            </p>
          </>
        ) : (
          <>
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-civic-100 text-civic-700">
              <UploadCloud className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-slate-800">
              Drop an invoice PDF or image here, or <span className="text-civic-700 underline">browse</span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Exact duplicate files are rejected immediately before AI processing
            </p>
          </>
        )}
      </div>

      {duplicateInfo && (
        <div className="mt-4 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">
          <div className="flex items-start gap-2.5">
            <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-red-900">
                Duplicate File Rejected Immediately (HTTP 409)
              </p>
              <p className="mt-0.5 text-xs text-red-800">
                {duplicateInfo.message} SHA-256:{" "}
                <code className="rounded bg-red-100 px-1 py-0.5 font-mono text-[11px]">
                  {truncateHash(duplicateInfo.sha256, 14, 10)}
                </code>
              </p>
              <p className="mt-1.5 text-xs text-red-800">
                Matches existing invoice{" "}
                <span className="font-semibold">
                  {duplicateInfo.existing_invoice_number || duplicateInfo.existing_filename}
                </span>
                {duplicateInfo.existing_vendor ? ` (${duplicateInfo.existing_vendor})` : ""} uploaded{" "}
                {formatDateTime(duplicateInfo.existing_created_at)}.
              </p>
              <Link
                href={`/invoices/${duplicateInfo.existing_invoice_id}`}
                className="mt-2 inline-flex items-center rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-100"
              >
                Open Existing Invoice
              </Link>
            </div>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <div className="flex items-start gap-2">
            <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{errorMessage}</span>
          </div>
        </div>
      )}
    </div>
  );
}
