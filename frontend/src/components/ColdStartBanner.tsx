"use client";

import Link from "next/link";
import { AlertTriangle, ArrowRight, ShieldCheck } from "lucide-react";

interface ColdStartBannerProps {
  visible: boolean;
}

export function ColdStartBanner({ visible }: ColdStartBannerProps) {
  if (!visible) return null;

  return (
    <div className="border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-amber-950">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex items-start gap-2.5 sm:items-center">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 sm:mt-0" />
          <p className="leading-snug">
            <span className="font-semibold">Cold-Start Mode Active:</span>{" "}
            <code className="rounded bg-amber-100 px-1 py-0.5 text-xs font-medium">
              trusted_history
            </code>{" "}
            is currently empty. Historical duplicate checks only cover invoices processed since
            system launch.{" "}
            <span className="inline-flex items-center gap-1 font-medium text-amber-900">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
              SHA-256 file deduplication &amp; active-session duplicate checks remain enforced.
            </span>
          </p>
        </div>
        <Link
          href="/admin/import"
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-400 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 shadow-sm transition hover:bg-amber-100"
        >
          Import Trusted History
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}
