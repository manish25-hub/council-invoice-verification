"use client";

import { AlertOctagon, AlertTriangle, CheckCircle2, Clock, XCircle } from "lucide-react";

export function RiskBadge({ risk }: { risk: "LOW" | "MEDIUM" | "HIGH" | string }) {
  if (risk === "HIGH") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">
        <AlertOctagon className="h-3 w-3" />
        High Risk
      </span>
    );
  }
  if (risk === "MEDIUM") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
        <AlertTriangle className="h-3 w-3" />
        Review Caution
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
      <CheckCircle2 className="h-3 w-3" />
      Checks Passed
    </span>
  );
}

export function WorkflowStatusBadge({ status }: { status: string }) {
  switch (status) {
    case "APPROVED":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-3 w-3" />
          Approved
        </span>
      );
    case "APPROVED_OVERRIDE":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-semibold text-orange-800">
          <AlertTriangle className="h-3 w-3" />
          Approved (Override)
        </span>
      );
    case "REJECTED":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
          <XCircle className="h-3 w-3" />
          Rejected
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-civic-100 px-2.5 py-0.5 text-xs font-semibold text-civic-800">
          <Clock className="h-3 w-3" />
          Pending Review
        </span>
      );
  }
}
