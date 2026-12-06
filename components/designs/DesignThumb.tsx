"use client";

import { useT } from "@/lib/i18n";
import { useState } from "react";
import { Armchair, Building2, DoorOpen } from "lucide-react";
import type { DesignKind } from "@/lib/designs/schema";

const ICON = { item: Armchair, room: DoorOpen, apartment: Building2 };

/** A saved design's picture: a shimmer while it loads, and an intentional placeholder (never an empty grey block) when
 * there is no picture yet or it fails to load. Fills its parent (give the parent the aspect ratio). */
export function DesignThumb({ src, kind = "item", frame = "bg-[radial-gradient(ellipse_at_50%_35%,#ffffff_0%,#f8fafc_60%,#f1f5f9_100%)] p-2", fit = "contain" }: {
  src?: string | null;
  /** "cover": the picture fills its box (cut at the edges); "contain": all of it shows. */
  fit?: "contain" | "cover";
  kind?: DesignKind;
  /** The picture's backdrop and inner padding. */
  frame?: string;
}) {
  const t = useT();
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const Icon = ICON[kind];
  if (!src || state === "failed")
    return (
      <span className="flex size-full flex-col items-center justify-center gap-2 bg-[radial-gradient(ellipse_at_50%_30%,#ffffff_0%,#fdf3e4_60%,#f8e7cc_100%)] text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-white text-brand-amber shadow-[0_6px_20px_rgba(27,34,48,0.08)]">
          <Icon className="size-7" strokeWidth={1.6} aria-hidden />
        </span>
        <span className="text-xs font-semibold text-brand-navy/80">{t("No preview yet")}</span>
        <span className="text-[11px] text-slate-500">{t("Open it to see it in 3D")}</span>
      </span>
    );
  return (
    <span className={`relative block size-full ${frame}`}>
      {state === "loading" && <span className="absolute inset-0 animate-pulse bg-slate-100" aria-hidden />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" loading="lazy" decoding="async" onLoad={() => setState("ready")} onError={() => setState("failed")} className={`size-full ${fit === "cover" ? "object-cover" : "object-contain mix-blend-multiply"} transition-opacity duration-300 ${state === "ready" ? "opacity-100" : "opacity-0"}`} />
    </span>
  );
}
