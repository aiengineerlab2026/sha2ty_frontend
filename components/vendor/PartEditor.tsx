"use client";

import { useT, type T } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { MaterialPicker } from "./MaterialPicker";
import { Archive, Box, CheckSquare, ChevronDown, ClipboardPaste, RotateCw, DoorClosed, Eye, EyeOff, Layers, ImageUp, MousePointerClick, Pencil, Redo2, RotateCcw, Search, Trash2, Undo2 } from "lucide-react";
import { TextureStudio } from "./TextureStudio";
import type { MaterialEdit, PartInfo } from "@/lib/vendor/parts";
import { meshNameAr } from "@/lib/vendor/meshNames";
import { arabicName } from "@/lib/designs/partNames";

/** "Seat Cushion 2" → "وسادة المقعد 2": the part word is translated, the number kept. Vendor names show as typed. */
export function partLabel(t: T, name: string, nameAr?: string | null): string {
  if (nameAr && t("Part") === "جزء") return nameAr; // the vision analysis named it in Arabic
  const match = /^(.*?)(?:\s+(\d+))?$/.exec(name);
  const base = match?.[1] || name;
  const label = match?.[2] ? `${t(base)} ${match[2]}` : t(base);
  // In Arabic, mesh names from the file ("Door_Right", "frame_left_side") are worded from their parts.
  // Names the dictionary does not know are translated word by word (as on the request page: "Chair Base" → "قاعدة كرسي").
  return label === name && t("Part") === "جزء" ? (meshNameAr(name) ?? arabicName(name)) : label;
}

// ponytail: name-based (English and Arabic words); a part type field in the model data is the upgrade path.
export type PartKind = "body" | "doors" | "drawers";
const DRAWER_NAME = /drawer|درج|أدراج/i;
const DOOR_NAME = /door|باب|أبواب/i;
export const kindOf = (item: { name: string; nameAr?: string | null }): PartKind => {
  const name = `${item.name} ${item.nameAr ?? ""}`;
  return DRAWER_NAME.test(name) ? "drawers" : DOOR_NAME.test(name) ? "doors" : "body";
};
const KIND_ICON = { body: Box, doors: DoorClosed, drawers: Archive } as const;
const KIND_LABEL = { body: "Structure", doors: "Door", drawers: "Drawer" } as const;


export function PartList({
  parts,
  selected,
  also,
  onSelectAll,
  limits,
  onSelect,
  onRename,
  hidden,
  onToggle,
  onRemove,
  canRemove,
  removedCount = 0,
  onRestore,
  removal,
  flat = false,
}: {
  /** Inside the customer's panel: no card of its own, no title (the tab names it). */
  flat?: boolean;
  parts: PartInfo[];
  selected: string | null;
  /** More selected parts besides `selected`. */
  also?: Set<string>;
  /** The "Select all" / "Deselect all" button: true selects every part, false clears the selection. */
  onSelectAll?: (all: boolean) => void;
  limits?: string | null;
  /** `add`: Ctrl / ⌘ held (add to the selection, or take out). Without it a click selects that part alone. */
  onSelect: (id: string, add?: boolean) => void;
  /** Without it (customers), part names cannot be changed. */
  onRename?: (id: string, name: string) => void;
  /** With `onToggle`: a checkbox per part shows / hides it in the 3D view. */
  hidden?: Set<string>;
  onToggle?: (id: string, shown: boolean) => void;
  /** Removes a part from the model (not only from the view); `canRemove` says which can be cut out of the file. */
  onRemove?: (id: string) => void;
  canRemove?: (id: string) => boolean;
  removedCount?: number;
  onRestore?: () => void;
  /** yours: this customer's design only. everyone: the shared catalogue model. */
  removal?: "yours" | "everyone";
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null); // the part being renamed in place
  const allSelected = parts.length > 0 && parts.every((p) => p.id === selected || Boolean(also?.has(p.id)));
  const shown = parts.filter((p) => partLabel(t, p.name, p.nameAr).toLowerCase().includes(query.trim().toLowerCase()));
  return (
    // Grows to the space it is given: in a full-height panel only the list scrolls (its header and notes stay put).
    <aside className={`flex min-h-0 flex-col ${flat ? "" : "rounded-2xl border border-slate-200/80 bg-white shadow-sm"}`}>
      {!flat && (
        <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3.5">
          <p className="text-[13px] font-semibold tracking-tight text-brand-navy">{t("Parts")}</p>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-500">{parts.length}</span>
        </div>
      )}
      {onSelectAll && parts.length > 1 && (
        // Several parts only on purpose: Ctrl / ⌘ + click adds one, this button takes them all (or none).
        <div className={`mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 ${flat ? "" : "mx-4"}`}>
          <button
            type="button"
            onClick={() => onSelectAll(!allSelected)}
            className="inline-flex h-9 items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 text-[13px] font-semibold text-slate-600 transition hover:border-slate-300 hover:text-brand-navy"
          >
            <CheckSquare className={`size-4 ${allSelected ? "text-brand-amber" : ""}`} aria-hidden />
            {t(allSelected ? "Deselect all" : "Select all")}
          </button>
          <span className="text-[11px] text-slate-500">{t("Hold Ctrl (⌘ on Mac) and click to select more than one part.")}</span>
        </div>
      )}
      {(!flat || parts.length > 6) && (
        <div className={`relative ${flat ? "mb-2" : "px-3"}`}>
          <Search className={`pointer-events-none absolute top-1/2 size-4 -translate-y-1/2 text-slate-400 ${flat ? "start-3" : "start-5"}`} aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search parts")}
            className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/60 pe-3 ps-9 text-sm outline-none transition focus:border-brand-amber focus:bg-white focus:ring-2 focus:ring-brand-amber/20"
          />
        </div>
      )}
      <ul className={`min-h-0 flex-1 space-y-1.5 ${flat ? "" : "mt-2 overflow-y-auto overscroll-contain px-2 pb-2 [scrollbar-width:thin]"}`}>
        {shown.map((part) => {
          const active = selected === part.id || Boolean(also?.has(part.id));
          const off = hidden?.has(part.id);
          const label = partLabel(t, part.name, part.nameAr);
          const kind = kindOf(part);
          const KindIcon = KIND_ICON[kind];
          return (
            <li key={part.id} className={`group relative flex items-center gap-1 rounded-xl border pe-1.5 transition-colors ${active ? "border-brand-amber bg-brand-amber-soft/60 shadow-[0_1px_2px_rgba(27,34,48,0.06)]" : "border-transparent hover:border-slate-200 hover:bg-slate-50"}`}>
              {editing === part.id ? (
                <input
                  autoFocus
                  defaultValue={label}
                  aria-label={t("Part name")}
                  onBlur={(e) => {
                    setEditing(null);
                    if (e.target.value.trim() && e.target.value.trim() !== label) onRename?.(part.id, e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setEditing(null);
                  }}
                  className="m-1 min-w-0 flex-1 rounded-lg border border-brand-amber bg-white px-2 py-1.5 text-sm text-slate-900 outline-none ring-2 ring-brand-amber/20"
                />
              ) : (
                <button
                  type="button"
                  onClick={(e) => onSelect(part.id, e.ctrlKey || e.metaKey)}
                  onDoubleClick={() => onRename && setEditing(part.id)}
                  aria-current={active}
                  title={off ? t("Hidden: not shown and not requested") : t("Select to customise")}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-2 ps-2 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand-amber/40"
                >
                  {/* The part's type: body, door or drawer. */}
                  <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors ${active ? "bg-brand-amber text-brand-navy" : off ? "bg-slate-100 text-slate-300" : "bg-slate-100 text-slate-500 group-hover:bg-white"}`} title={t(KIND_LABEL[kind])} aria-hidden>
                    <KindIcon className="size-[18px]" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className={`truncate ${active ? "font-semibold text-brand-navy" : off ? "text-slate-400 line-through" : "font-medium text-slate-700"}`}>{label}</span>
                    <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      {t(KIND_LABEL[kind])}
                      {off && <span className="rounded-full bg-slate-200 px-1.5 font-semibold text-slate-600">{t("Hidden")}</span>}
                      {active && <span className="rounded-full bg-brand-amber px-1.5 font-semibold text-brand-navy">{t("Editing")}</span>}
                    </span>
                  </span>
                </button>
              )}
              {editing !== part.id && (
                <span className="flex shrink-0 items-center">
                  {onRename && (
                    <button type="button" onClick={() => setEditing(part.id)} title={t("Rename")} aria-label={t("Rename {name}", { name: label })} className={`rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-brand-navy ${active ? "" : "opacity-0 group-hover:opacity-100 focus:opacity-100"}`}>
                      <Pencil className="size-3.5" aria-hidden />
                    </button>
                  )}
                  {onRemove && (
                    <button
                      type="button"
                      disabled={canRemove ? !canRemove(part.id) : false}
                      onClick={() => window.confirm(t(removal === "everyone" ? "Remove “{name}” from this model for everyone? After you save, every customer sees it gone. You can restore it before saving." : removal === "yours" ? "Remove “{name}” from your design only? Other people still see it on the original model. You can restore it." : "Remove “{name}” from this model? It is left out of the saved model and requests. You can restore it.", { name: label })) && onRemove(part.id)}
                      title={canRemove && !canRemove(part.id) ? t("This part shares one mesh with others in the file, so it cannot be removed alone. Hide it instead.") : t("Remove part")}
                      aria-label={t("Remove {name}", { name: label })}
                      className={`rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-red-600 disabled:opacity-30 disabled:hover:text-slate-400 ${active ? "" : "opacity-0 group-hover:opacity-100 focus:opacity-100"}`}
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  )}
                  {onToggle && (
                    // Showing or hiding is its own control, apart from selecting the part.
                    <button
                      type="button"
                      onClick={() => onToggle(part.id, Boolean(off))}
                      aria-pressed={!off}
                      title={off ? t("Show it again") : onRename ? t("Hide in the 3D view") : t("Hide it: it is left out of your request")}
                      aria-label={t(off ? "Show {name}" : "Hide {name}", { name: label })}
                      className={`flex size-9 items-center justify-center rounded-lg border transition ${off ? "border-slate-300 bg-slate-100 text-slate-500 hover:text-brand-navy" : "border-transparent text-slate-400 hover:border-slate-200 hover:bg-white hover:text-brand-navy"}`}
                    >
                      {off ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                    </button>
                  )}
                </span>
              )}
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-2 py-6 text-center text-sm text-slate-400">{t("No parts match.")}</li>}
      </ul>
      {removedCount > 0 && onRestore && (
        <div className={`flex items-center justify-between gap-2 border-t border-slate-100 py-2.5 text-xs text-slate-500 ${flat ? "mt-2" : "px-4"}`}>
          <span>{t("{n} removed", { n: removedCount })}</span>
          <button type="button" onClick={onRestore} className="font-medium text-brand-navy underline-offset-2 hover:underline">{t("Restore removed parts")}</button>
        </div>
      )}
      {onToggle && !flat && <p className="border-t border-slate-100 px-4 py-2.5 text-[11px] leading-snug text-slate-400">{onRename ? t("Use the eye to show or hide a part. Double-click a name to rename it.") : t("Hide a part with the eye to leave it out of your request.")}</p>}
      {limits && <p className={`border-t border-slate-100 py-3 text-xs leading-snug text-slate-500 ${flat ? "mt-2" : "px-4"}`}>{t(limits)}</p>}
    </aside>
  );
}

/** A collapsible panel section (native <details>, so keyboard and screen readers work without extra code). */
export function Section({ title, defaultOpen = true, children }: { title: string; defaultOpen?: boolean; children: ReactNode }) {
  return (
    <details open={defaultOpen} className="group border-t border-[#E5E7EB] pt-3 first:border-t-0 first:pt-0">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg py-1.5 text-sm font-bold text-[#111827] transition-colors hover:text-brand-navy/80 [&::-webkit-details-marker]:hidden">
        {title}
        <span className="flex size-7 items-center justify-center rounded-full bg-[#F3F4F6] text-slate-500 transition group-open:bg-brand-amber-soft group-open:text-brand-navy"><ChevronDown className="size-4 transition-transform duration-200 group-open:rotate-180" aria-hidden /></span>
      </summary>
      <div className="space-y-3.5 pt-3">{children}</div>
    </details>
  );
}

const IMAGE = /^image\/(png|jpeg|webp)$/;

/** A copied picture: some browsers put it in `files`, others only in `items`. */
function pastedFile(data: DataTransfer | null): File | null {
  if (!data) return null;
  const file = [...data.files].find((f) => IMAGE.test(f.type));
  if (file) return file;
  return [...data.items].find((item) => item.kind === "file" && IMAGE.test(item.type))?.getAsFile() ?? null;
}

const MAPPING_LABEL = {
  upholstery: "Continuous fabric (wraps the borders)",
  box: "Flat sides (boards)",
  cylinder: "Around the part (round)",
  uv: "The model's own layout",
} as const;

/** How a repeating pattern sits on the part: its fit to the main face (exact physical size, or whole repeats so the
 * edges do not cut it at random), where it is anchored, and a quarter turn (stripes front-to-back or side-to-side). */
export function PatternPlacement({ edit, onPattern }: { edit: MaterialEdit; onPattern: (patch: MaterialEdit) => void }) {
  const t = useT();
  const tiling = edit.tiling ?? (edit.fit === "tile" ? "complete" : "real");
  const align = edit.align ?? "center";
  const seg = (on: boolean) => `flex-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${on ? "bg-white text-brand-navy shadow-xs" : "text-slate-500 hover:text-slate-800"}`;
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-2.5">
      <p className="text-[13px] font-semibold text-brand-navy">{t("Pattern placement")}</p>
      <div role="radiogroup" aria-label={t("Fit to the part")} className="flex gap-1 rounded-lg bg-slate-100 p-0.5">
        {([["complete", "Complete repeats"], ["real", "Real scale"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={tiling === id} onClick={() => tiling !== id && onPattern({ tiling: id })} className={seg(tiling === id)}>{t(label)}</button>
        ))}
      </div>
      <p className="text-[11px] leading-snug text-slate-500">{t(tiling === "complete" ? "Whole repeats across the part's main face, so its edges do not cut the pattern at random." : "The pattern's exact real size; the edges cut it where they fall.")}</p>
      <div role="radiogroup" aria-label={t("Alignment")} className="flex gap-1 rounded-lg bg-slate-100 p-0.5">
        {([["start", "Start"], ["center", "Centre"], ["end", "End"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={align === id} onClick={() => align !== id && onPattern({ align: id })} className={seg(align === id)}>{t(label)}</button>
        ))}
      </div>
      <label className="block text-[11px] text-slate-600">
        <span className="font-semibold text-slate-700">{t("Fabric mapping")}</span>
        <select value={edit.projection ?? "auto"} onChange={(e) => onPattern({ projection: e.target.value as NonNullable<MaterialEdit["projection"]> })} className="mt-1 block h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs">
          <option value="auto">{t("Automatic")}{edit.mapping && (edit.projection ?? "auto") === "auto" ? ` (${t(MAPPING_LABEL[edit.mapping])})` : ""}</option>
          {(["upholstery", "box", "cylinder", "uv"] as const).map((id) => <option key={id} value={id}>{t(MAPPING_LABEL[id])}</option>)}
        </select>
      </label>
      <button type="button" onClick={() => onPattern({ rotation: ((edit.rotation ?? 0) + Math.PI / 2) % (2 * Math.PI) })} className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-brand-navy hover:bg-slate-50">
        <RotateCw className="size-3.5" aria-hidden /> {t("Turn the pattern 90°")}
      </button>
    </div>
  );
}

const SIZE_MIN = 2, SIZE_MAX = 300; // cm: a fine weave to a large print
const toSlider = (cm: number) => Math.round((Math.log(Math.min(SIZE_MAX, Math.max(SIZE_MIN, cm)) / SIZE_MIN) / Math.log(SIZE_MAX / SIZE_MIN)) * 1000);
const fromSlider = (p: number) => Math.round(SIZE_MIN * Math.pow(SIZE_MAX / SIZE_MIN, p / 1000) * 10) / 10;

/** The pattern's real size on the furniture (one repeat's width; its height follows the picture), from small to large:
 * shown on the part while dragging (`onInput`), recorded once on release (`onCommit`). */
export function SizeSlider({ cm, onInput, onCommit, hint }: { cm: number; onInput?: (cm: number) => void; onCommit?: (cm: number) => void; hint?: string }) {
  const t = useT();
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? cm;
  const frame = useRef(0);
  const live = (value: number) => {
    setDraft(value);
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => onInput?.(value));
  };
  const commit = () => {
    if (draft !== null) onCommit?.(draft);
    setDraft(null);
  };
  const step = (k: number) => {
    const next = fromSlider(toSlider(shown) + k * 60);
    onInput?.(next);
    onCommit?.(next);
  };
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs text-slate-600">
        <span className="font-semibold text-slate-700">{t("Pattern size")}</span>
        <bdi className="tabular-nums font-semibold text-brand-navy">{shown} {t("cm")}</bdi>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => step(-1)} aria-label={t("Smaller")} className="flex size-7 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-600 hover:bg-slate-50">−</button>
        <input type="range" min={0} max={1000} value={toSlider(shown)} aria-label={t("Pattern size")} aria-valuetext={`${shown} ${t("cm")}`}
          onChange={(e) => live(fromSlider(Number(e.target.value)))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} className="min-w-0 flex-1 accent-[#EA580C]" />
        <button type="button" onClick={() => step(1)} aria-label={t("Larger")} className="flex size-7 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-600 hover:bg-slate-50">+</button>
      </div>
      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

/** Textures this browser uploaded (newest first): the whole look, so one click puts the same fabric on another part. */
const TEXTURE_HISTORY = "sha2ty.textureHistory";
const HISTORY_SIZE = 12;

export function textureHistory(): MaterialEdit[] {
  try {
    const list = JSON.parse(localStorage.getItem(TEXTURE_HISTORY) ?? "[]") as MaterialEdit[];
    return Array.isArray(list) ? list.filter((e) => typeof e?.mapUrl === "string" && /^https?:/.test(e.mapUrl)) : [];
  } catch {
    return [];
  }
}

/** Kept once (by its image), newest first; only stored files (never a blob: preview). */
export function rememberTexture(look: MaterialEdit, list = textureHistory()): MaterialEdit[] {
  if (!look.mapUrl || !/^https?:/.test(look.mapUrl)) return list;
  const next = [look, ...list.filter((e) => e.mapUrl !== look.mapUrl)].slice(0, HISTORY_SIZE);
  try {
    localStorage.setItem(TEXTURE_HISTORY, JSON.stringify(next));
  } catch {
    // ponytail: storage full or blocked: the history just is not kept
  }
  return next;
}

function forgetTexture(url: string): MaterialEdit[] {
  const next = textureHistory().filter((e) => e.mapUrl !== url);
  localStorage.setItem(TEXTURE_HISTORY, JSON.stringify(next));
  return next;
}

export function CustomTexture({ edit, onApply, onTile, onPreview, onEndPreview, quiet = false }: {
  edit: MaterialEdit | null;
  onApply: (patch: MaterialEdit) => void;
  onTile?: (metres: number) => void;
  onPreview?: (patch: MaterialEdit) => void;
  onEndPreview?: (putBack: boolean) => void;
  /** After the catalogue: a quieter dropzone, not the first action. */
  quiet?: boolean;
}) {
  const t = useT();
  const [photo, setPhoto] = useState<File | null>(null);
  const [round, setRound] = useState(0); // a fresh studio for each photo
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<MaterialEdit[]>([]);
  useEffect(() => setHistory(textureHistory()), []); // eslint-disable-line react-hooks/set-state-in-effect -- read once from this browser
  // Every texture made in the studio joins the history, then goes on the part(s).
  const apply = (look: MaterialEdit) => {
    setHistory(rememberTexture(look));
    onApply(look);
  };
  const custom = Boolean(edit?.fit && edit.mapUrl);
  // A photo is never put on the part as it is: it opens the texture studio, which reads the material out of it.
  const choose = useCallback((file: File | null) => {
    if (!file) return;
    if (!IMAGE.test(file.type)) {
      setError(t("Choose a PNG, JPG or WEBP image."));
      return;
    }
    setError(null);
    setRound((n) => n + 1);
    setPhoto(file);
  }, [t]);
  // Ctrl/⌘+V anywhere on the page, except into a text field (the tile width stays a number).
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable=true]")) return;
      const file = pastedFile(event.clipboardData);
      if (!file) return;
      event.preventDefault();
      choose(file);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [choose]);
  const pasteFromClipboard = async () => {
    setError(null);
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((kind) => IMAGE.test(kind));
        if (!type) continue;
        const blob = await item.getType(type);
        choose(new File([blob], `pasted.${type.split("/")[1] ?? "png"}`, { type }));
        return;
      }
      setError(t("No image on the clipboard. Copy an image first."));
    } catch {
      setError(t("Browser blocked clipboard access. Press Ctrl+V (⌘V on Mac) instead."));
    }
  };
  const tiled = custom && edit?.fit === "tile";
  return (
    <div className="space-y-3">
      {/* The obvious way in: a big target for a photo of any fabric or pattern; paste works too. */}
      <label className={`group flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed p-3 transition ${quiet ? "border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-white" : "border-brand-amber/50 bg-brand-amber-soft/30 hover:border-brand-amber hover:bg-brand-amber-soft/60"}`}>
        <span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${quiet ? "bg-white text-brand-navy ring-1 ring-slate-200" : "bg-brand-amber text-brand-navy shadow-[0_4px_12px_rgba(242,163,58,0.35)]"}`} aria-hidden>
          <ImageUp className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-bold text-brand-navy">{t(custom ? "Upload another texture" : "Upload a photo of your fabric")}</span>
          <span className="block text-xs text-slate-600">{t("A photo of any fabric or pattern · PNG, JPG or WEBP")}</span>
        </span>
        <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => { choose(event.target.files?.[0] ?? null); event.target.value = ""; }} />
      </label>
      <button type="button" onClick={() => void pasteFromClipboard()} title={t("Paste an image you copied (or press Ctrl/⌘+V)")} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-brand-navy">
        <ClipboardPaste className="size-3.5" aria-hidden /> {t("Or paste a copied image")}
      </button>
      {custom && edit?.origin === "ai" && <span className="inline-block rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-800 ring-1 ring-violet-200">{t("AI approximation")}</span>}
      {tiled && onTile && (
        <SizeSlider
          cm={Math.round((edit?.tile ?? 0.3) * 1000) / 10}
          onInput={(cm) => onPreview?.({ ...edit!, tile: cm / 100 })}
          onCommit={(cm) => {
            onEndPreview?.(false);
            onTile(cm / 100);
          }}
        />
      )}
      {error && <p className="text-xs text-amber-800">{error}</p>}
      {history.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("Your textures")}</p>
          <div className="grid grid-cols-6 gap-1.5">
            {history.map((look) => {
              const on = edit?.mapUrl === look.mapUrl;
              return (
                <div key={look.mapUrl} className="group relative">
                  <button type="button" onClick={() => apply(look)} title={t("Use this texture")} aria-pressed={on}
                    className={`block aspect-square w-full overflow-hidden rounded-lg ring-2 transition ${on ? "ring-brand-amber" : "ring-transparent hover:ring-slate-300"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={look.mapUrl!} alt="" className="size-full object-cover" />
                  </button>
                  <button type="button" onClick={() => setHistory(forgetTexture(look.mapUrl!))} aria-label={t("Remove from your textures")}
                    className="absolute -end-1 -top-1 hidden size-4 items-center justify-center rounded-full bg-slate-700 text-[10px] leading-none text-white group-hover:flex">×</button>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <TextureStudio key={round} file={photo} mode={custom && edit?.fit === "stretch" ? "single" : "tile"} onClose={() => setPhoto(null)} onApply={apply} onPreview={onPreview} onEndPreview={onEndPreview} />
    </div>
  );
}

export function PartControls({
  name,
  edit,
  area,
  onLibrary,
  onPaint,
  onReset,
  onPattern,
  onUnpaint,
  onTile,
  onPreview,
  onEndPreview,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  flat = false,
  onBrowse,
  edited = true,
  look,
}: {
  /** Inside the customer's panel: no card; the part's name leads, the empty state offers the parts list. */
  flat?: boolean;
  /** Opens the parts list (customers' "Change part"). */
  onBrowse?: () => void;
  /** The part has a material of its own (Reset is shown only then). */
  edited?: boolean;
  /** The part's look now, for its chip: a pattern image or a colour. */
  look?: { url?: string; color?: string };
  name: string | null;
  edit: MaterialEdit | null;
  mapping?: "uv" | "box" | "upholstery" | "cylinder";
  /** The selected part's surface area in m², for the material estimate. */
  area?: number | null;
  /** No longer shown (colour picking was removed); kept so callers compile. */
  onColor?: (hex: string) => void;
  /** No longer shown (finish presets were removed); kept so callers compile. */
  onPreset?: (roughness: number, metalness: number) => void;
  /** A fabric or wood picked for the part: its pattern, tile size, and the whole material edit (surface, choice). */
  onLibrary: (url: string, tile: number, patch?: MaterialEdit) => void;
  /** A paint picked for the part (a palette colour, no pattern); not offered without it. */
  onPaint?: (patch: MaterialEdit) => void;
  /** No longer shown (the pattern controls were removed: fabrics and woods lay themselves out at their real
   * size); kept so callers compile. */
  onRepeat?: (repeat: [number, number]) => void;
  /** A texture shown on the part while it is sized (not recorded), and the end of that (`putBack`: the saved look). */
  onPreview?: (patch: MaterialEdit) => void;
  onEndPreview?: (putBack: boolean) => void;
  /** Paint taken off the part: its board's look (the wood it is made of) shown again. */
  onUnpaint?: (look: MaterialEdit) => void;
  /** A repeating pattern's placement on the part (fit, anchor, quarter turn). */
  onPattern?: (patch: MaterialEdit) => void;
  /** No longer shown: an uploaded texture's size is estimated by the vision model and its angle is the pattern's own
   * (Texture Studio); kept so callers compile. */
  onTile?: (metres: number) => void;
  onRotation?: (turns: number) => void;
  onOffset?: (offset: [number, number]) => void;
  /** No longer shown (the roughness and metal sliders were removed); kept so callers compile. */
  onRoughness?: (value: number) => void;
  onMetalness?: (value: number) => void;
  onReset: () => void;
  /** Left out: no undo / redo here (the page has its own). */
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo: boolean;
  canRedo: boolean;
}) {
  const t = useT();
  if (flat) {
    if (!name)
      return (
        // Nothing selected yet: an intentional start card, with the parts list one click away.
        <div className="flex flex-col items-center rounded-2xl border border-[#E5E7EB] bg-[radial-gradient(ellipse_at_50%_0%,#fff7ed_0%,#ffffff_70%)] px-5 pb-5 pt-6 text-center">
          <span className="relative flex size-14 items-center justify-center rounded-2xl bg-white text-brand-amber shadow-[0_6px_20px_rgba(234,88,12,0.15)] ring-1 ring-brand-amber/30">
            <MousePointerClick className="size-7" aria-hidden />
            <span className="absolute -end-1 -top-1 size-3 rounded-full bg-brand-amber motion-safe:animate-ping" aria-hidden />
          </span>
          <p className="mt-4 text-[15px] font-bold leading-snug text-[#111827]">{t("Tap any part of the model to edit its colour and material")}</p>
          <p className="mt-1 text-xs text-slate-500">{t("Or pick it from the list of parts.")}</p>
          {onBrowse && (
            <button type="button" onClick={onBrowse} className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-navy px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(27,34,48,0.18)] transition hover:bg-brand-navy-hover">
              <Layers className="size-4" aria-hidden /> {t("Choose a part")}
            </button>
          )}
        </div>
      );
    return (
      <div className="space-y-4">
        {/* The active part: what every control below changes. */}
        <div className="flex items-center gap-3 rounded-2xl border border-brand-amber/40 bg-brand-amber-soft/50 p-3">
          <span className="size-14 shrink-0 overflow-hidden rounded-xl bg-white shadow-[inset_0_0_0_1px_rgba(27,34,48,0.08)]" style={look?.color && !look.url ? { background: look.color } : undefined} aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {look?.url && <img src={look.url} alt="" className="size-full object-cover" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <span className="size-1.5 rounded-full bg-brand-amber" aria-hidden />
              {t("Now editing")}
              <span className="rounded-full bg-white px-1.5 py-px text-[11px] text-slate-600 ring-1 ring-slate-200">{t(KIND_LABEL[kindOf({ name })])}</span>
            </p>
            <p className="mt-0.5 truncate text-base font-bold tracking-tight text-brand-navy">{name}</p>
          </div>
          {onBrowse && (
            <button type="button" onClick={onBrowse} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 text-xs font-semibold text-brand-navy shadow-sm transition hover:border-brand-amber hover:bg-brand-amber-soft">
              <Layers className="size-3.5" aria-hidden /> {t("Change part")}
            </button>
          )}
        </div>
        <MaterialPicker mode="fabric" edit={edit} area={area} onPick={(next) => onLibrary(next.mapUrl!, next.tile ?? 0.3, next)} onClear={onReset}
          upload={
            <div className="space-y-3">
              <CustomTexture quiet edit={edit} onApply={(patch) => onLibrary(patch.mapUrl!, patch.tile ?? 0.3, patch)} onTile={onTile} onPreview={onPreview} onEndPreview={onEndPreview} />
              {onPattern && edit?.mapUrl && edit.fit !== "stretch" && edit.material?.kind !== "wood" && edit.material?.kind !== "paint" && (
                <details className="group rounded-xl border border-slate-200">
                  <summary className="flex cursor-pointer list-none items-center justify-between px-2.5 py-2 text-xs font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
                    {t("Advanced settings")}
                    <ChevronDown className="size-3.5 transition group-open:rotate-180" aria-hidden />
                  </summary>
                  <div className="px-2.5 pb-2.5"><PatternPlacement edit={edit} onPattern={onPattern} /></div>
                </details>
              )}
            </div>
          } />
        {onPaint && <MaterialPicker mode="paint" edit={edit} area={area} onPick={onPaint} onUnpaint={onUnpaint} />}
        {edited && (
          <button type="button" onClick={onReset} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-brand-navy">
            <RotateCcw className="size-3.5" aria-hidden /> {t("Back to its original look")}
          </button>
        )}
      </div>
    );
  }
  return (
    <aside className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-3 text-sm shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{t("Selected")}</p>
          <p className="truncate text-[15px] font-semibold tracking-tight text-brand-navy">{name ?? "—"}</p>
        </div>
        {onUndo && <div className="flex shrink-0 gap-1">
          <button type="button" disabled={!canUndo} onClick={onUndo} title={t("Undo")} aria-label={t("Undo")} className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-50 hover:text-brand-navy disabled:opacity-35">
            <Undo2 className="size-4" aria-hidden />
          </button>
          <button type="button" disabled={!canRedo} onClick={onRedo} title={t("Redo")} aria-label={t("Redo")} className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-50 hover:text-brand-navy disabled:opacity-35">
            <Redo2 className="size-4" aria-hidden />
          </button>
        </div>}
      </div>
      {!name && (
        // One line: on a phone the materials under it (the model's wood) stay in view.
        <p className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
          <MousePointerClick className="size-4 shrink-0 text-slate-400" aria-hidden />
          {t("Click a part in the 3D view or the parts list to change its texture.")}
        </p>
      )}
      {name && (
        <>
          <MaterialPicker mode="fabric" edit={edit} area={area} onPick={(next) => onLibrary(next.mapUrl!, next.tile ?? 0.3, next)} onClear={onReset}
            upload={
              <div className="space-y-3">
                <CustomTexture quiet edit={edit} onApply={(patch) => onLibrary(patch.mapUrl!, patch.tile ?? 0.3, patch)} onTile={onTile} onPreview={onPreview} onEndPreview={onEndPreview} />
                {onPattern && edit?.mapUrl && edit.fit !== "stretch" && edit.material?.kind !== "wood" && edit.material?.kind !== "paint" && (
                  <details className="group rounded-xl border border-slate-200">
                    <summary className="flex cursor-pointer list-none items-center justify-between px-2.5 py-2 text-xs font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
                      {t("Advanced settings")}
                      <ChevronDown className="size-3.5 transition group-open:rotate-180" aria-hidden />
                    </summary>
                    <div className="px-2.5 pb-2.5"><PatternPlacement edit={edit} onPattern={onPattern} /></div>
                  </details>
                )}
              </div>
            } />
          {onPaint && <MaterialPicker mode="paint" edit={edit} area={area} onPick={onPaint} onUnpaint={onUnpaint} />}
          <button type="button" onClick={onReset} className="inline-flex items-center gap-1.5 text-xs text-slate-500 transition hover:text-brand-navy">
            <RotateCcw className="size-3.5" aria-hidden /> {t("Reset material")}
          </button>
        </>
      )}
    </aside>
  );
}
