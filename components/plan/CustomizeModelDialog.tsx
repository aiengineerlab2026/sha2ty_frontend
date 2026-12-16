"use client";

import { Suspense, useState, type ReactNode } from "react";
import { Ruler } from "lucide-react";
import { ZoomLimit } from "@/components/three/ZoomLimit";
import { Canvas } from "@react-three/fiber";
import { Bounds, ContactShadows } from "@react-three/drei";
import { OrbitControls } from "@/components/three/OrbitControls";
import { LoadingModel } from "@/components/three/LoadingModel";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { FurnitureObject } from "@/components/plan/FurnitureObject";
import { ALL_AXES, type SizeAxes } from "@/components/three/MeshDimensions";
import { GALLERY } from "@/lib/plan/roomMaterials";
import { useT } from "@/lib/i18n";
import type { PartInfo } from "@/lib/vendor/parts";
import type { PlacedItem } from "@/lib/plan/types";

/** "Customize": one piece of the room on its own, to click its meshes (each click adds or takes out a part) and change their
 * fabric or colour in `panel` (the planner's item editor). Edits patch the room's own item (by instance), so the room
 * behind shows them too; closing without Apply is the panel's Cancel. */
export function CustomizeModelDialog({ open, item, partId, alsoParts, onPickPart, onParts, onClose, children }: {
  /** Off: the panel is shown as it is (docked beside the plan), no window. */
  open: boolean;
  item: PlacedItem;
  partId: string | null;
  alsoParts: string[];
  onPickPart: (id: string, add?: boolean) => void;
  onParts: (id: string, parts: PartInfo[], separated: boolean) => void;
  /** Closed with the window's ✕ or Esc: the panel's Cancel. */
  onClose: () => void;
  /** The editor panel (fabrics, colours, parts). */
  children: ReactNode;
}) {
  const t = useT();
  const [partSizes, setPartSizes] = useState(false);
  const [axes, setAxes] = useState<SizeAxes>(ALL_AXES);
  const AXIS: { id: keyof SizeAxes; label: string }[] = [
    { id: "width", label: "Width" },
    { id: "depth", label: "Depth" },
    { id: "height", label: "Height" },
  ];
  if (!open) return <>{children}</>;
  const count = partId ? 1 + alsoParts.filter((id) => id !== partId).length : 0;
  // The piece at the origin, facing the camera: its own size, edits and parts, never its place in the room.
  const shown: PlacedItem = { ...item, x: 0, y: 0, z: 0, rotation_y: 0, warnings: [] };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[90dvh] w-[min(72rem,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none md:flex-row">
        <DialogTitle className="sr-only">{item.title}</DialogTitle>
        <div className="relative min-h-[45dvh] flex-1" style={{ background: GALLERY.bg }}>
          {/* How to pick parts: one click, or several with Ctrl / ⌘ held (or "Select all" in the parts list). */}
          <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-center gap-2">
            <p className="rounded-full bg-white/90 px-3 py-1.5 text-xs text-slate-700 shadow-sm ring-1 ring-slate-200">
              {count > 1
                ? t("{n} parts selected: fabric and colour go to all of them.", { n: count })
                : t("Click a part to select it. Hold Ctrl (⌘ on Mac) and click to select more than one part.")}
            </p>
            <div className="pointer-events-auto ms-auto flex items-center gap-1.5">
              {partSizes && (
                <div role="group" aria-label={t("Show dimensions")} className="flex gap-0.5 rounded-full bg-white/90 p-0.5 shadow-sm ring-1 ring-slate-200">
                  {AXIS.map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={axes[id]}
                      title={t(axes[id] ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`)}
                      onClick={() => setAxes((now) => ({ ...now, [id]: !now[id] }))}
                      className={`h-7 rounded-full px-2.5 text-[11px] font-semibold transition ${axes[id] ? "bg-brand-navy text-white" : "text-slate-500 hover:text-brand-navy"}`}
                    >
                      {t(label)}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                className={`flex size-9 items-center justify-center rounded-full shadow-sm ring-1 transition ${partSizes ? "bg-brand-navy text-white ring-brand-navy" : "bg-white/90 text-brand-navy ring-slate-200"}`}
                aria-pressed={partSizes}
                aria-label={t(partSizes ? "Hide dimensions" : "Show dimensions")}
                title={t(partSizes ? "Hide dimensions" : "Show dimensions")}
                onClick={() => setPartSizes((on) => !on)}
              >
                <Ruler className="size-4" aria-hidden />
              </button>
            </div>
          </div>
          <Suspense fallback={<LoadingModel />}>
            <Canvas flat shadows dpr={[1, 2]} camera={{ fov: 38, position: [2.6, 1.9, 2.6] }}>
              <hemisphereLight args={["#ffffff", GALLERY.floor, 0.6 * Math.PI]} />
              <directionalLight position={[4, 6, 3]} intensity={0.8 * Math.PI} castShadow />
              <ZoomLimit>
              <Bounds fit clip observe margin={1.25}>
                <FurnitureObject
                  item={shown}
                  selected={false}
                  editing
                  partId={partId}
                  alsoParts={alsoParts}
                  showPartSizes={partSizes}
                  sizeAxes={axes}
                  onPickPart={onPickPart}
                  onParts={onParts}
                  onSelect={() => undefined}
                />
              </Bounds>
              </ZoomLimit>
              <ContactShadows position={[0, 0.002, 0]} scale={6} blur={2.2} far={2} opacity={0.4} color="#2D2014" />
              <OrbitControls makeDefault enableDamping maxPolarAngle={Math.PI / 2 - 0.05} />
            </Canvas>
          </Suspense>
        </div>
        <div className="flex min-h-0 shrink-0 md:h-full">{children}</div>
      </DialogContent>
    </Dialog>
  );
}
