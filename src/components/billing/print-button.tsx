"use client";

import { useEffect } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

// Opens the print dialog for the bill PDF, so what's printed is exactly what
// Download PDF gives.
function printPdf(url: string) {
  // Some phone browsers can't show a PDF inside a page; open it instead.
  if (!navigator.pdfViewerEnabled) {
    window.open(url, "_blank", "noopener");
    return;
  }
  document.getElementById("bill-print-frame")?.remove();
  const frame = document.createElement("iframe");
  frame.id = "bill-print-frame";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  };
  frame.src = url;
  document.body.appendChild(frame);
}

export function PrintButton({ pdfUrl }: { pdfUrl?: string }) {
  // Ctrl+P should print the same thing as the button.
  useEffect(() => {
    if (!pdfUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        printPdf(pdfUrl);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.getElementById("bill-print-frame")?.remove();
    };
  }, [pdfUrl]);

  return (
    <Button onClick={() => (pdfUrl ? printPdf(pdfUrl) : window.print())} className="gap-2">
      <Printer className="size-4" />
      Print
    </Button>
  );
}
