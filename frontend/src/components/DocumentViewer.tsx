"use client";

import { useState } from "react";
import {
  ExternalLink,
  FileText,
  Maximize2,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { getInvoiceFileUrl } from "@/lib/api";
import { formatFileSize, truncateHash } from "@/lib/format";

interface DocumentViewerProps {
  fileUrl: string;
  mimeType: string;
  filename: string;
  fileSizeBytes: number;
  sha256: string;
}

export function DocumentViewer({
  fileUrl,
  mimeType,
  filename,
  fileSizeBytes,
  sha256,
}: DocumentViewerProps) {
  const fullUrl = getInvoiceFileUrl(fileUrl);
  const isPdf = mimeType === "application/pdf";
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  return (
    <div className="flex h-full flex-col bg-slate-800 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 bg-slate-900 px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-civic-300" />
          <div className="min-w-0">
            <div className="truncate font-medium text-white" title={filename}>
              {filename}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <span>{formatFileSize(fileSizeBytes)}</span>
              <span>•</span>
              <span className="font-mono" title={sha256}>
                SHA-256: {truncateHash(sha256, 8, 6)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {!isPdf && (
            <>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(2))))}
                className="rounded p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white"
                title="Zoom out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="w-11 text-center font-mono text-[11px] text-slate-300">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.2).toFixed(2))))}
                className="rounded p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white"
                title="Zoom in"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setRotation(0);
                }}
                className="rounded p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white"
                title="Reset view"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="rounded p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white"
                title="Rotate 90°"
              >
                <RotateCw className="h-4 w-4" />
              </button>
            </>
          )}
          <a
            href={fullUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded border border-slate-600 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
          >
            Open
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      <div className="pane-scroll relative flex-1 overflow-auto">
        {isPdf ? (
          <object
            data={`${fullUrl}#toolbar=1&navpanes=0`}
            type="application/pdf"
            className="h-full min-h-[600px] w-full"
          >
            <iframe
              src={fullUrl}
              title={filename}
              className="h-full min-h-[600px] w-full border-0 bg-white"
            />
          </object>
        ) : (
          <div className="flex min-h-full items-center justify-center p-6">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={fullUrl}
              alt={filename}
              className="max-w-none rounded bg-white shadow-2xl transition-transform duration-150"
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
                transformOrigin: "center center",
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
