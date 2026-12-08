"use client";

import { useT } from "@/lib/i18n";
import type { Message } from "@/lib/tasks";
import { TaskChat } from "../TaskChat";
import { panel } from "./Spec";

/** Conversations in place: the customer picks a vendor (unread counts beside each), a vendor talks to the customer. */
export function Messages({
  taskId, me, contacts, current, onPick, name, chosenVendor, threadOf, unreadOf, canSend, onSent, vendorId,
}: {
  taskId: string;
  me: string;
  contacts: string[]; // the customer's: everyone who bid or asked (empty for a vendor)
  current: string | null;
  onPick: (vendorId: string) => void;
  name: (vendorId: string) => string;
  chosenVendor: string | null;
  threadOf: (vendorId: string) => Message[];
  unreadOf: (vendorId: string) => number;
  canSend: (vendorId: string) => boolean;
  onSent: (message: Message) => void;
  vendorId: string | null; // set when a vendor is looking: their own thread with the customer
}) {
  const t = useT();
  if (vendorId) {
    return (
      <div className={`${panel} h-[34rem] overflow-hidden`}>
        <TaskChat fill taskId={taskId} vendorId={vendorId} me={me} title={t("Chat with the customer")} messages={threadOf(vendorId)} canSend={canSend(vendorId)} onSent={onSent} />
      </div>
    );
  }
  if (!contacts.length) {
    return <p className={`${panel} border-dashed p-8 text-center text-sm text-slate-500`}>{t("Vendors who bid or ask a question appear here.")}</p>;
  }
  return (
    <div className={`${panel} grid h-[34rem] grid-rows-[auto_minmax(0,1fr)] overflow-hidden md:grid-cols-[13rem_minmax(0,1fr)] md:grid-rows-1`}>
      <div role="tablist" aria-label={t("Vendors")} className="flex gap-1.5 overflow-x-auto border-b border-slate-100 p-2 [scrollbar-width:none] md:flex-col md:overflow-y-auto md:border-b-0 md:border-e">
        {contacts.map((v) => (
          <button key={v} type="button" role="tab" aria-selected={current === v} onClick={() => onPick(v)}
            className={`flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-sm transition ${current === v ? "bg-brand-navy text-white" : "text-slate-700 hover:bg-slate-50"}`}>
            <span dir="auto" className="max-w-[10rem] truncate font-medium">{name(v)}{chosenVendor === v && <span className={`ms-1 text-xs ${current === v ? "text-white/70" : "text-emerald-700"}`}>· {t("Selected")}</span>}</span>
            {unreadOf(v) > 0 && <span className="rounded-full bg-brand-amber px-1.5 text-[11px] font-semibold text-brand-navy">{unreadOf(v)}</span>}
          </button>
        ))}
      </div>
      <div className="min-h-0">
        {current && (
          <TaskChat fill taskId={taskId} vendorId={current} me={me} title={chosenVendor === current ? t("{name} · your vendor", { name: name(current) }) : name(current)}
            messages={threadOf(current)} canSend={canSend(current)} onSent={onSent} />
        )}
      </div>
    </div>
  );
}
