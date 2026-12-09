"use client";

/** Design D · Compact item panel: the selected piece of a room collection's room. Its name, its size in metres (lock
 * ratio on: the other sides follow; off: each side on its own, the model stretched), its turn on the floor with the
 * tilts tucked away, then Duplicate · Reset · Delete · More and Edit model. */

import { useState } from "react";
import { ChevronDown, Copy, Lock, LockOpen, MoreHorizontal, RotateCcw, RotateCw, Trash2, Undo2, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { formatPrice } from "@/lib/plan/pricing";
import type { PlacedItem } from "@/lib/plan/types";

type Axis = "x" | "y" | "z";
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function CompactItemPanel({ item, swatch, onClose, onPatch, onTurn, onUpright, onDuplicate, onReset, onDelete, onMore, onEdit }: {
  item: PlacedItem;
  /** Its colour in the room's list. */
  swatch: string;
  onClose: () => void;
  onPatch: (patch: Partial<PlacedItem>) => void;
  onTurn: (axis: Axis, step: number) => void;
  onUpright: () => void;
  onDuplicate: () => void;
  onReset: () => void;
  onDelete: () => void;
  /** The full item panel (materials, parts, saving to My designs). */
  onMore: () => void;
  onEdit: () => void;
}) {
  const t = useT();
  const [tilts, setTilts] = useState(Boolean(item.rotation_x || item.rotation_z));
  const lock = !item.stretch;
  const catalogue = item.catalogSize ?? { width: item.width_m, height: item.height_m, depth: item.depth_m };
  const same = Math.abs(catalogue.width - item.width_m) < 1e-3 && Math.abs(catalogue.height - item.height_m) < 1e-3 && Math.abs(catalogue.depth - item.depth_m) < 1e-3;

  const setDim = (key: "width_m" | "height_m" | "depth_m", metres: number) => {
    if (!(metres > 0) || metres > 20) return;
    const k = metres / (item[key] || metres);
    const size = lock ? { width_m: r3(item.width_m * k), height_m: r3(item.height_m * k), depth_m: r3(item.depth_m * k), [key]: metres } : { [key]: metres };
    onPatch({ ...size, sizedByUser: true, catalogSize: item.catalogSize ?? { width: item.width_m, height: item.height_m, depth: item.depth_m } });
  };
  const field = (key: "width_m" | "height_m" | "depth_m", short: string, label: string) => (
    <label className="flex h-[38px] items-center gap-1 rounded-lg border border-[#E6E2DA] px-2 text-[11px] text-[#5A6476] focus-within:border-brand-amber" title={t(label)}>
      {t(short)}
      <input type="number" step={0.01} min={0.05} max={20} dir="ltr" aria-label={t(label)} value={r3(item[key])}
        onChange={(e) => setDim(key, Number(e.target.value))}
        className="min-w-0 flex-1 border-0 bg-transparent text-left text-[13px] text-[#1F2A3D] tabular-nums outline-none" />
    </label>
  );
  const turnRow = (axis: Axis, value: number, label?: string) => (
    <div className="flex items-center gap-1.5">
      {label && <span className="w-14 shrink-0 text-[11px] text-[#5A6476]">{t(label)}</span>}
      <button type="button" onClick={() => onTurn(axis, -15)} aria-label={`${t(label ?? "Turn")} −15°`}
        className="grid h-10 w-11 cursor-pointer place-items-center rounded-lg border border-[#E6E2DA] bg-white text-[#1F2A3D] hover:bg-slate-50"><RotateCcw className="size-4" aria-hidden /></button>
      <span dir="ltr" className="grid h-10 flex-1 place-items-center rounded-lg bg-[#F4F2EE] text-sm font-semibold tabular-nums">{Math.round(value)}°</span>
      <button type="button" onClick={() => onTurn(axis, 15)} aria-label={`${t(label ?? "Turn")} +15°`}
        className="grid h-10 w-11 cursor-pointer place-items-center rounded-lg border border-[#E6E2DA] bg-white text-[#1F2A3D] hover:bg-slate-50"><RotateCw className="size-4" aria-hidden /></button>
    </div>
  );
  const actions: { label: string; Icon: typeof Copy; onClick: () => void; danger?: boolean }[] = [
    { label: "Duplicate", Icon: Copy, onClick: onDuplicate },
    { label: "Reset", Icon: Undo2, onClick: onReset },
    { label: "Delete", Icon: Trash2, onClick: onDelete, danger: true },
    { label: "More", Icon: MoreHorizontal, onClick: onMore },
  ];

  return (
    <aside aria-label={t("Item details")} className="flex h-full w-[300px] shrink-0 flex-col border-s border-[#E6E2DA] bg-white text-[#1F2A3D] max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-40 max-md:h-[72dvh] max-md:w-full max-md:rounded-t-2xl max-md:shadow-2xl">
      <div className="flex items-center gap-3 border-b border-[#EFEBE4] px-4 pb-3.5 pt-4">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-[#F4F2EE]"><span className="size-6 rounded-full" style={{ background: swatch }} /></span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span dir="auto" className="truncate text-sm font-semibold" title={item.title}>{item.title}</span>
          <span className="text-xs text-[#5A6476]">{formatPrice(item.price, item.price_unit ?? "item")}</span>
        </div>
        <button type="button" onClick={onClose} aria-label={t("Deselect")} className="grid size-9 cursor-pointer place-items-center rounded-lg text-[#5A6476] hover:bg-slate-100"><X className="size-4" /></button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto p-4">
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold">{t("Size (m)")}</h2>
            <button type="button" aria-pressed={lock} onClick={() => onPatch({ stretch: lock })}
              className={`inline-flex h-[30px] cursor-pointer items-center gap-1 rounded-lg border px-2 text-xs ${lock ? "border-brand-amber bg-[#FFF6EC] text-[#8A4B0F]" : "border-[#E6E2DA] bg-white text-[#5A6476]"}`}>
              {lock ? <Lock className="size-3.5" aria-hidden /> : <LockOpen className="size-3.5" aria-hidden />}{t("Lock ratio")}
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {field("width_m", "W", "Width")}
            {field("height_m", "H", "Height")}
            {field("depth_m", "D", "Depth")}
          </div>
          <span className="text-[11px] text-[#6B7383]">{t("Width · height · depth")} — {t(same ? "matches the catalogue size" : "changed from the catalogue size")}</span>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-[13px] font-semibold">{t("Rotation")}</h2>
          {turnRow("y", item.rotation_y)}
          <button type="button" aria-expanded={tilts} onClick={() => setTilts((v) => !v)}
            className="flex h-9 cursor-pointer items-center gap-1.5 text-xs text-[#5A6476] hover:text-[#1F2A3D]">
            <ChevronDown className={`size-3.5 transition ${tilts ? "" : "rotate-90 rtl:-rotate-90"}`} aria-hidden />
            {t("Advanced tilt (X / Z)")} · {item.rotation_x || item.rotation_z ? `${Math.round(item.rotation_x ?? 0)}° / ${Math.round(item.rotation_z ?? 0)}°` : t("Upright")}
          </button>
          {tilts && (
            <div className="flex flex-col gap-1.5">
              {turnRow("x", item.rotation_x ?? 0, "Tilt X")}
              {turnRow("z", item.rotation_z ?? 0, "Tilt Z")}
              <button type="button" onClick={onUpright} className="h-9 cursor-pointer rounded-lg border border-[#E6E2DA] text-xs font-semibold hover:bg-slate-50">{t("Upright")}</button>
            </div>
          )}
        </section>

        <div className="flex-1" />

        <div className="grid grid-cols-4 gap-1.5">
          {actions.map(({ label, Icon, onClick, danger }) => (
            <button key={label} type="button" onClick={onClick}
              className={`flex h-14 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[10px] border border-[#E6E2DA] bg-white text-[11px] hover:bg-slate-50 ${danger ? "text-[#B42318]" : "text-[#1F2A3D]"}`}>
              <Icon className="size-[17px]" aria-hidden />{t(label)}
            </button>
          ))}
        </div>
        <button type="button" onClick={onEdit} className="h-11 cursor-pointer rounded-[10px] bg-[#E8A54F] text-sm font-bold text-[#1F2A3D] hover:bg-[#df9940]">{t("Edit model")}</button>
      </div>
    </aside>
  );
}
