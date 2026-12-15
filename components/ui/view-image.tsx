"use client";

import { useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

/** A picture that opens large, fitted to the screen, in a dialog closed by its ×, Escape or a click outside it.
 * `children` is what is shown in the page (the thumbnail). */
export function ViewImage({ src, alt = "", className, children }: { src: string; alt?: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`cursor-zoom-in ${className ?? ""}`} aria-label={alt || undefined}>
        {children}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-auto max-w-[95vw] bg-white p-2 sm:max-w-[95vw] [&>[data-slot=dialog-close]]:bg-white/90 [&>[data-slot=dialog-close]]:shadow">
          <DialogTitle className="sr-only">{alt || "Image"}</DialogTitle>
          {/* eslint-disable-next-line @next/next/no-img-element -- any picture: signed files, uploads */}
          <img src={src} alt={alt} className="max-h-[90dvh] max-w-[calc(95vw-1rem)] rounded-lg object-contain" />
        </DialogContent>
      </Dialog>
    </>
  );
}
