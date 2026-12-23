"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ClipboardList,
  Database,
  FileSearch,
  Landmark,
  ShieldAlert,
} from "lucide-react";
import { fetchHistoryStatus } from "@/lib/api";
import type { HistoryStatus } from "@/types/invoice";
import { ColdStartBanner } from "./ColdStartBanner";

interface AppShellProps {
  children: React.ReactNode;
  fullBleed?: boolean;
}

const NAV_ITEMS = [
  { href: "/", label: "Invoice Queue", icon: FileSearch },
  { href: "/admin/import", label: "Import History", icon: Database },
  { href: "/audit", label: "Audit Logs", icon: ClipboardList },
];

export function AppShell({ children, fullBleed = false }: AppShellProps) {
  const pathname = usePathname();
  const [status, setStatus] = useState<HistoryStatus | null>(null);
  const [apiOffline, setApiOffline] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const data = await fetchHistoryStatus();
      setStatus(data);
      setApiOffline(false);
    } catch {
      setApiOffline(true);
    }
  }, []);

  useEffect(() => {
    loadStatus();
    const handler = () => {
      loadStatus();
    };
    window.addEventListener("ledger-updated", handler);
    return () => window.removeEventListener("ledger-updated", handler);
  }, [loadStatus, pathname]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-civic-800 bg-civic-900 text-white shadow-sm">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between px-4">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-amber-300 ring-1 ring-white/20">
                <Landmark className="h-5 w-5" />
              </div>
              <div className="leading-tight">
                <div className="text-sm font-semibold tracking-tight text-white">
                  City Council AP
                </div>
                <div className="text-[11px] font-medium text-civic-200">
                  AI Invoice Verification
                </div>
              </div>
            </Link>

            <nav className="flex items-center gap-1">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active =
                  href === "/"
                    ? pathname === "/" || pathname.startsWith("/invoices")
                    : pathname.startsWith(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                      active
                        ? "bg-white/15 text-white shadow-sm"
                        : "text-civic-200 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="hidden sm:inline">{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3 text-xs">
            {apiOffline ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-red-400/40 bg-red-500/20 px-2.5 py-1 font-medium text-red-100">
                <ShieldAlert className="h-3.5 w-3.5" />
                Backend Offline
              </span>
            ) : status ? (
              <div className="hidden items-center gap-2 md:flex">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ${
                    status.cold_start_mode
                      ? "border border-amber-300/40 bg-amber-400/20 text-amber-100"
                      : "border border-emerald-300/40 bg-emerald-400/20 text-emerald-100"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      status.cold_start_mode ? "bg-amber-300" : "bg-emerald-300"
                    }`}
                  />
                  {status.cold_start_mode
                    ? "Cold-Start Mode"
                    : `Trusted Ledger: ${status.trusted_history_count.toLocaleString()} records`}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <ColdStartBanner visible={Boolean(status?.cold_start_mode)} />

      <main className={fullBleed ? "flex-1" : "mx-auto w-full max-w-[1600px] flex-1 px-4 py-6"}>
        {children}
      </main>
    </div>
  );
}
