"use client";

import React from "react";
import { ExternalLink, Eye, FileText, Images } from "lucide-react";
import { openDocumentPreview } from "@/components/modals/DocumentPreviewModal";

interface PaymentProofGalleryProps {
  urls: string[];
  titlePrefix?: string;
  emptyMessage?: string;
}

export default function PaymentProofGallery({
  urls,
  titlePrefix = "Payment Proof",
  emptyMessage = "No screenshot uploaded.",
}: PaymentProofGalleryProps) {
  const isPdfUrl = (url: string) => /\.pdf($|\?)/i.test(url);

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[11px] font-semibold text-slate-600 flex items-center gap-1.5">
          <Images className="h-3.5 w-3.5 text-sky-600" />
          Payment Proofs / Screenshots ({urls.length})
        </span>
      </div>

      {urls.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-1.5">
          {urls.map((url, idx) => {
            const isPdf = isPdfUrl(url);
            const slipLabel = `Slip ${idx + 1} of ${urls.length}`;
            const modalTitle = `${titlePrefix} — ${slipLabel}`;

            return (
              <div
                key={`${url}-${idx}`}
                className="group rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs hover:shadow-md transition-all flex flex-col"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    openDocumentPreview(url, modalTitle, isPdf ? "pdf" : "image")
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openDocumentPreview(
                        url,
                        modalTitle,
                        isPdf ? "pdf" : "image"
                      );
                    }
                  }}
                  className="relative h-28 bg-slate-50 flex items-center justify-center overflow-hidden cursor-pointer"
                  title="Click to open full resolution preview"
                >
                  {isPdf ? (
                    <div className="flex flex-col items-center gap-1 text-rose-600">
                      <FileText className="h-8 w-8" />
                      <span className="text-[10px] font-bold uppercase">
                        PDF Receipt
                      </span>
                    </div>
                  ) : (
                    <img
                      src={url}
                      alt={modalTitle}
                      className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-200"
                    />
                  )}
                  <span className="absolute top-1.5 left-1.5 rounded-full bg-slate-900/75 text-white px-2 py-0.5 text-[10px] font-bold backdrop-blur-xs">
                    {slipLabel}
                  </span>
                </div>

                <div className="px-2.5 py-2 border-t border-slate-100 flex items-center justify-between gap-1 bg-white">
                  <button
                    type="button"
                    onClick={() =>
                      openDocumentPreview(
                        url,
                        modalTitle,
                        isPdf ? "pdf" : "image"
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
                  >
                    <Eye className="h-3 w-3" />
                    Preview
                  </button>

                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900"
                    title="Open original file in new tab"
                  >
                    New Tab
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-slate-400 italic text-[11px] mt-0.5">
          {emptyMessage}
        </p>
      )}
    </div>
  );
}
