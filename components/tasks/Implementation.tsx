"use client";

import { ViewImage } from "@/components/ui/view-image";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle, Ban, Banknote, Check, ChevronDown, CircleDot, ClipboardCopy, FileText, Flag, Hammer, History, Landmark, Loader2, Package, Paperclip,
  PauseCircle, PlayCircle, ScanSearch, Smartphone, Truck, Upload, Wallet, X,
} from "lucide-react";
import { useT } from "@/lib/i18n";
import { formatPrice } from "@/lib/plan/pricing";
import {
  actionKey, fileHref, KIND_NAME, type ActionPayload, type Complaint, type ComplaintCategory, type ComplaintStatus, type ImplFile, type Implementation as Impl,
  type MilestoneNo, type Payment, type PaymentMethod,
} from "@/lib/implementation";

/** How the timeline reaches the backend: the request's parties through their routes, the admin through theirs. */
export interface ImplApi {
  load: () => Promise<Impl>;
  action: (action: string, payload: ActionPayload, key: string, revision?: number) => Promise<unknown>;
  upload?: (file: File) => Promise<ImplFile>;
  complain?: (category: ComplaintCategory, description: string, files: string[], key: string) => Promise<unknown>;
  respond: (complaintId: string, body: string, files: string[], status?: ComplaintStatus) => Promise<unknown>;
}

const MILESTONES: { n: MilestoneNo; title: string; icon: typeof Wallet }[] = [
  { n: 1, title: "Initial payment and materials", icon: Wallet },
  { n: 2, title: "Making", icon: Hammer },
  { n: 3, title: "Product review", icon: ScanSearch },
  { n: 4, title: "Delivery", icon: Truck },
];
export const NEXT: Record<string, string> = {
  pay_initial: "Pay the initial payment to the vendor and upload the receipt.",
  provide_materials: "Hand over the materials you agreed to provide, then confirm it here.",
  review_product: "Review the finished product: approve it or ask for corrections.",
  confirm_received: "Confirm when you have received the product.",
  pay_remaining: "Pay the remaining amount and upload the receipt.",
  confirm_payment: "A payment was reported: confirm whether it arrived.",
  prepare_materials: "Prepare the materials, post photos or invoices, then mark them ready.",
  materials_received: "Confirm you received the customer's materials.",
  start_execution: "Start making the product.",
  update_progress: "Post progress updates, then mark the product ready for review.",
  submit_review: "Upload photos of the finished product for the customer's review.",
  schedule_delivery: "Schedule the delivery.",
  dispatch: "Mark the product dispatched or delivered.",
};
const PAYMENT_STATE: Record<string, string> = {
  not_required: "Not required", awaiting: "Awaiting payment", submitted: "Waiting for the vendor's confirmation", partial: "Partly paid",
  confirmed: "Confirmed", disputed: "Disputed by the vendor", resolved: "Settled by an admin",
};
export const CATEGORY: Record<ComplaintCategory, string> = { payment: "Payment issue", materials: "Incorrect materials", delay: "Implementation delay", quality: "Product quality", delivery: "Delivery issue", other: "Other disagreement" };
export const COMPLAINT_STATUS: Record<ComplaintStatus, string> = { open: "Open (complaint)", under_review: "Under review", awaiting_response: "Awaiting response", resolved: "Resolved", closed: "Closed" };
const ACTION_LABEL: Record<string, string> = {
  bid_accepted: "Bid accepted", pay_initial: "Initial payment reported", pay_remaining: "Remaining payment reported", confirm_payment: "Payment confirmed",
  dispute_payment: "Payment disputed", resolve_payment: "Payment settled by an admin", material_update: "Materials update", materials_ready: "Materials ready",
  provide_materials: "Customer provided materials", materials_received: "Vendor received the materials", milestone_completed: "Milestone completed",
  start_execution: "Making started", progress: "Progress update", ready_for_review: "Ready for review", submit_review: "Finished product submitted",
  approve_product: "Product approved", request_corrections: "Corrections requested", schedule_delivery: "Delivery scheduled", mark_dispatched: "Dispatched",
  mark_delivered: "Delivered", confirm_received: "Receipt confirmed", completed: "Completed", complaint_opened: "Complaint raised",
  complaint_response: "Complaint answered", pause: "Paused by an admin", resume: "Resumed by an admin", cancel: "Agreement cancelled", resolve_payments: "Payments settled by an admin",
  admin_note: "Admin note",
};
const card = "rounded-2xl border border-slate-200/80 bg-white shadow-sm";
const date = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");

/** The request's implementation after a bid is accepted: where it stands, what the person must do next, the four
 * milestones (the active one open, the others to inspect), the agreement, complaints and the full history. Every
 * button is a backend transition; nothing advances here on its own. */
export function Implementation({ api, vendorName, onChanged }: { api: ImplApi; vendorName: string; onChanged?: () => void }) {
  const t = useT();
  const [data, setData] = useState<Impl | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<MilestoneNo | null>(null);
  const [panel, setPanel] = useState<"agreement" | "complaints" | "history" | null>(null);

  const reload = useCallback(() => api.load().then((d) => { setData(d); setError(null); }, (e: Error) => setError(e.message)), [api]);
  useEffect(() => {
    void reload();
    const every = setInterval(() => void reload(), 10 * 60_000); // file links expire after 15 minutes
    return () => clearInterval(every);
  }, [reload]);

  const after = async () => {
    await reload();
    onChanged?.();
  };

  if (error && !data) return <p className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{t(error)}</p>;
  if (!data) return <div className={`${card} h-64 animate-pulse`} aria-busy="true" />;
  const { summary: s, workflow: w, agreement: a, role } = data;
  const shown = open ?? (w.status === "completed" ? null : w.milestone);
  const done = w.status === "completed" ? 100 : Math.round((w.milestone - 1) * 25 + (w.milestone === 2 ? w.progress * 0.25 : 0));
  const mine = role === "customer" ? s.customer_next : role === "vendor" ? s.vendor_next : null;
  const other = role === "customer" ? s.vendor_next : s.customer_next;
  const ctx: Ctx = { data, api, role, after, t };

  return (
    <section className="space-y-4" aria-labelledby="implementation">
      <div className={`${card} overflow-hidden`}>
        <div className="flex flex-wrap items-start justify-between gap-3 p-5">
          <div className="min-w-0">
            <h2 id="implementation" className="text-lg font-bold text-brand-navy">{t("Implementation")}</h2>
            <p className="text-sm text-slate-500">{t("With {name} · agreed {date}", { name: vendorName, date: new Date(a.accepted_at).toLocaleDateString() })}</p>
          </div>
          <StatusChip status={w.status} />
        </div>
        <div className="px-5 pb-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{w.status === "completed" ? t("All milestones done") : t("Milestone {n} of 4 · {title}", { n: w.milestone, title: t(MILESTONES[w.milestone - 1].title) })}</span>
            <span className="tabular-nums">{done}%</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={100} aria-label={t("Progress")}>
            <div className="h-full rounded-full bg-brand-amber transition-all" style={{ width: `${done}%` }} />
          </div>
        </div>
        <dl className="grid grid-cols-3 border-t border-slate-100 bg-slate-50/60 text-sm">
          {[["Total", s.total], ["Confirmed paid", s.confirmed], ["Outstanding", s.outstanding]].map(([label, value]) => (
            <div key={label} className="px-4 py-3 [&:not(:last-child)]:border-e [&:not(:last-child)]:border-slate-100">
              <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{t(String(label))}</dt>
              <dd className="font-bold tabular-nums text-brand-navy">{formatPrice(Number(value))}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* What to do now (or why nothing can happen). */}
      {w.status === "paused" && <Banner tone="amber" icon={PauseCircle}>{t("An admin paused this request while a complaint is reviewed: {reason}", { reason: w.paused_reason ?? "" })}</Banner>}
      {w.status === "cancelled" && <Banner tone="slate" icon={Ban}>{t("The agreement was cancelled by an admin: {reason}", { reason: w.cancel_reason ?? "" })}</Banner>}
      {w.status === "completed" && <Banner tone="emerald" icon={Check}>{t("Completed. Every milestone and payment was confirmed.")}</Banner>}
      {w.status === "active" && role !== "admin" && (
        mine ? <Banner tone="amber" icon={CircleDot} strong>{t(NEXT[mine] ?? mine)}</Banner>
          : <Banner tone="sky" icon={Loader2}>{other ? t(role === "customer" ? "Nothing to do now: waiting for the vendor." : "Nothing to do now: waiting for the customer.") : t("Nothing to do now.")}</Banner>
      )}
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{t(error)}</p>}

      <ol className="space-y-2">
        {MILESTONES.map((m) => {
          const state = data.milestones.find((x) => x.n === m.n)?.status ?? "upcoming";
          const expanded = shown === m.n;
          const Icon = m.icon;
          return (
            <li key={m.n} className={`${card} ${state === "active" && w.status === "active" ? "ring-2 ring-brand-amber/50" : ""}`}>
              <button type="button" onClick={() => setOpen(expanded ? (0 as MilestoneNo) : m.n)} aria-expanded={expanded} className="flex w-full items-center gap-3 p-4 text-start">
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${state === "completed" ? "bg-emerald-100 text-emerald-700" : state === "active" ? "bg-brand-amber text-brand-navy" : "bg-slate-100 text-slate-400"}`} aria-hidden>
                  {state === "completed" ? <Check className="size-5" strokeWidth={3} /> : <Icon className="size-5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">{t("Milestone {n}", { n: m.n })}</span>
                  <span className="block font-semibold text-brand-navy">{t(m.title)}</span>
                  <span className="block text-xs text-slate-500">{state === "completed" ? t("Done") : state === "active" ? (m.n === 2 && w.execution_started_at ? t("In progress · {n}%", { n: w.progress }) : t("Now")) : t("Upcoming")}</span>
                </span>
                <ChevronDown className={`size-4 shrink-0 text-slate-400 transition ${expanded ? "rotate-180" : ""}`} aria-hidden />
              </button>
              {expanded && (
                <div className="space-y-4 border-t border-slate-100 p-4">
                  {m.n === 1 && <MilestoneOne ctx={ctx} />}
                  {m.n === 2 && <MilestoneTwo ctx={ctx} />}
                  {m.n === 3 && <MilestoneThree ctx={ctx} />}
                  {m.n === 4 && <MilestoneFour ctx={ctx} />}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {/* The agreement, complaints and history: inspected on demand. */}
      <div className="flex flex-wrap gap-2">
        {([["agreement", "Agreement", FileText], ["complaints", "Complaints", Flag], ["history", "History", History]] as const).map(([id, label, Icon]) => (
          <button key={id} type="button" aria-pressed={panel === id} onClick={() => setPanel(panel === id ? null : id)} className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition ${panel === id ? "border-brand-navy bg-brand-navy text-white" : "border-slate-200 bg-white text-brand-navy hover:bg-slate-50"}`}>
            <Icon className="size-4" aria-hidden /> {t(label)}
            {id === "complaints" && s.open_complaints > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[11px] text-white">{s.open_complaints}</span>}
          </button>
        ))}
        {role !== "admin" && api.complain && (
          <button type="button" onClick={() => setPanel("complaints")} className="ms-auto inline-flex h-10 items-center gap-2 rounded-xl border border-red-200 bg-white px-3.5 text-sm font-semibold text-red-700 hover:bg-red-50">
            <AlertTriangle className="size-4" aria-hidden /> {t("Raise a complaint")}
          </button>
        )}
      </div>
      {panel === "agreement" && <AgreementPanel ctx={ctx} />}
      {panel === "complaints" && <Complaints ctx={ctx} />}
      {panel === "history" && <HistoryPanel ctx={ctx} />}
    </section>
  );
}

type Ctx = { data: Impl; api: ImplApi; role: Impl["role"]; after: () => Promise<void>; t: ReturnType<typeof useT> };

/** One action at a time, with a key so a retried click does not act twice, and the page's revision so an action
 * from an out-of-date page is refused. */
function useAct(ctx: Ctx) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const keys = useRef<Record<string, string>>({});
  const run = async (action: string, payload: ActionPayload = {}, confirm?: string) => {
    if (confirm && !window.confirm(ctx.t(confirm))) return false;
    setBusy(action);
    setError(null);
    keys.current[action] ??= actionKey();
    try {
      await ctx.api.action(action, payload, keys.current[action], ctx.role === "admin" ? undefined : ctx.data.summary.revision);
      delete keys.current[action];
      await ctx.after();
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      if (caught instanceof Error && /changed meanwhile/.test(caught.message)) await ctx.after();
      return false;
    } finally {
      setBusy(null);
    }
  };
  const failure = error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{ctx.t(error)}</p> : null;
  return { run, busy, failure };
}

const can = (ctx: Ctx, role: "customer" | "vendor") => ctx.role === role && ctx.data.workflow.status === "active";

// ---- milestone 1 -------------------------------------------------------------------------------------------------

function MilestoneOne({ ctx }: { ctx: Ctx }) {
  const { t, data } = ctx;
  const { agreement: a, workflow: w } = data;
  const act = useAct(ctx);
  const records = data.materials;
  return (
    <>
      <PaymentBlock ctx={ctx} kind="initial" />
      <div className="space-y-3 rounded-xl border border-slate-200 p-3">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-brand-navy"><Package className="size-4 text-slate-400" aria-hidden /> {t("Materials")}</h4>
        <p className="text-xs text-slate-500">{t("Provided by: {who}", { who: t({ vendor: "The vendor", customer: "The customer", shared: "Both (shared)" }[a.material_provider]) })}</p>
        <ul className="flex flex-wrap gap-2 text-xs">
          {a.material_provider !== "customer" && <Step done={Boolean(w.materials_ready_at)} label={t("Vendor's materials ready")} />}
          {a.material_provider !== "vendor" && <Step done={Boolean(w.customer_materials_at)} label={t("Customer provided materials")} />}
          {a.material_provider !== "vendor" && <Step done={Boolean(w.vendor_received_materials_at)} label={t("Vendor received them")} />}
        </ul>
        <Feed ctx={ctx} items={records.map((r) => ({ id: r.id, title: t(ACTION_LABEL[{ vendor_update: "material_update", vendor_ready: "materials_ready", customer_provided: "provide_materials", vendor_received: "materials_received" }[r.kind ?? ""] ?? ""] ?? r.kind ?? ""), note: r.note, at: r.created_at, type: "material" }))} />
        {can(ctx, "vendor") && w.milestone === 1 && a.material_provider !== "customer" && !w.materials_ready_at && (
          <EvidenceForm ctx={ctx} label={t("Materials update")} placeholder={t("What you bought or prepared, invoices…")} submit={t("Post update")} requireFiles
            onSubmit={(note, files) => act.run("material_update", { note, files })} busy={act.busy}
            extra={<button type="button" disabled={Boolean(act.busy)} onClick={() => void act.run("materials_ready", {}, "Mark the materials ready? The customer is told.")} className="h-10 rounded-xl bg-brand-navy px-4 text-sm font-semibold text-white disabled:opacity-50">{t("Materials are ready")}</button>} />
        )}
        {can(ctx, "customer") && w.milestone === 1 && a.material_provider !== "vendor" && !w.customer_materials_at && (
          <EvidenceForm ctx={ctx} label={t("The materials you provide")} placeholder={t("What you handed over, and when")} submit={t("Confirm I provided the materials")} onSubmit={(note, files) => act.run("provide_materials", { note, files })} busy={act.busy} />
        )}
        {can(ctx, "vendor") && w.milestone === 1 && w.customer_materials_at && !w.vendor_received_materials_at && (
          <button type="button" disabled={Boolean(act.busy)} onClick={() => void act.run("materials_received", {}, "Confirm you received the customer's materials?")} className="h-10 rounded-xl bg-brand-navy px-4 text-sm font-semibold text-white disabled:opacity-50">{t("Confirm I received the materials")}</button>
        )}
        {act.failure}
      </div>
    </>
  );
}

/** A payment's state, its history with receipts, the customer's form to report one and the vendor's answer. */
function PaymentBlock({ ctx, kind }: { ctx: Ctx; kind: "initial" | "remaining" }) {
  const { t, data } = ctx;
  const { agreement: a, workflow: w } = data;
  const act = useAct(ctx);
  const required = kind === "initial" ? a.initial_amount : a.remaining_amount;
  const state = kind === "initial" ? w.initial_status : w.remaining_status;
  const payments = data.payments.filter((p) => p.kind === kind);
  const confirmed = payments.filter((p) => p.status === "confirmed").reduce((sum, p) => sum + Number(p.amount), 0);
  const due = Math.max(required - confirmed, 0);
  const milestone = kind === "initial" ? 1 : 4;
  const payable = can(ctx, "customer") && w.milestone === milestone && ["awaiting", "partial", "disputed"].includes(state);
  if (state === "not_required") {
    return <p className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-600"><Check className="size-4 text-emerald-600" aria-hidden /> {t(kind === "initial" ? "No initial payment in this agreement." : "Nothing remains to be paid.")}</p>;
  }
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-brand-navy"><Banknote className="size-4 text-slate-400" aria-hidden /> {t(kind === "initial" ? "Initial payment" : "Remaining payment")} · <span className="tabular-nums">{formatPrice(required)}</span></h4>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${state === "confirmed" || state === "resolved" ? "bg-emerald-50 text-emerald-700" : state === "disputed" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>{t(PAYMENT_STATE[state])}</span>
      </div>
      {kind === "remaining" && a.bid_snapshot.remaining_payment_terms && <p dir="auto" className="text-xs text-slate-500">{a.bid_snapshot.remaining_payment_terms}</p>}
      <ul className="space-y-2">
        {payments.map((p) => <PaymentRow key={p.id} ctx={ctx} payment={p} act={act} />)}
      </ul>
      {payable && <PayForm ctx={ctx} kind={kind} due={due} act={act} />}
      {act.failure}
    </div>
  );
}

function PaymentRow({ ctx, payment: p, act }: { ctx: Ctx; payment: Payment; act: ReturnType<typeof useAct> }) {
  const { t } = ctx;
  const [reason, setReason] = useState<string | null>(null);
  const vendorAnswers = can(ctx, "vendor") && p.status === "submitted";
  const adminSettles = ctx.role === "admin" && (p.status === "submitted" || p.status === "disputed");
  return (
    <li className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold tabular-nums text-brand-navy">{formatPrice(Number(p.amount))}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${p.status === "confirmed" ? "bg-emerald-100 text-emerald-800" : p.status === "disputed" ? "bg-red-100 text-red-800" : p.status === "voided" ? "bg-slate-200 text-slate-600" : "bg-amber-100 text-amber-800"}`}>
          {t({ submitted: "Reported, not yet confirmed", confirmed: "Confirmed by the vendor", disputed: "Disputed", voided: "Voided" }[p.status])}{p.decided_role === "admin" ? ` · ${t("by an admin")}` : ""}
        </span>
      </div>
      <p className="text-xs text-slate-600">{t("{method} · reference {ref} · {date}", { method: methodName(t, p.method), ref: p.reference, date: date(p.submitted_at) })}</p>
      {p.note && <p dir="auto" className="text-xs text-slate-600">{p.note}</p>}
      <Attachments ctx={ctx} type="payment" id={p.id} />
      {p.decision_note && <p dir="auto" className="rounded-md bg-white px-2 py-1.5 text-xs text-slate-700">{t("Note: {text}", { text: p.decision_note })}</p>}
      {vendorAnswers && (reason === null ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={Boolean(act.busy)} onClick={() => void act.run("confirm_payment", { payment_id: p.id }, "Confirm this money arrived in your account? Only confirm after checking.")} className="h-9 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-50">{t("I received it")}</button>
          <button type="button" onClick={() => setReason("")} className="h-9 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700">{t("Not received")}</button>
        </div>
      ) : (
        <div className="space-y-2">
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={1000} placeholder={t("What is wrong (no transfer found, a different amount…)")} className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" />
          <div className="flex gap-2">
            <button type="button" disabled={Boolean(act.busy) || reason.trim().length < 5} onClick={() => void act.run("dispute_payment", { payment_id: p.id, note: reason.trim() })} className="h-9 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white disabled:opacity-50">{t("Dispute the payment")}</button>
            <button type="button" onClick={() => setReason(null)} className="h-9 rounded-lg px-3 text-xs font-semibold text-slate-600">{t("Cancel")}</button>
          </div>
        </div>
      ))}
      {adminSettles && <AdminSettle ctx={ctx} payment={p} act={act} />}
    </li>
  );
}

function AdminSettle({ ctx, payment, act }: { ctx: Ctx; payment: Payment; act: ReturnType<typeof useAct> }) {
  const { t } = ctx;
  const [note, setNote] = useState("");
  return (
    <div className="space-y-2 rounded-md border border-dashed border-slate-300 p-2">
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={t("The evidence behind your decision")} className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" />
      <div className="flex gap-2">
        <button type="button" disabled={Boolean(act.busy) || note.trim().length < 5} onClick={() => void act.run("resolve_payment", { payment_id: payment.id, decision: "confirm", note: note.trim() })} className="h-9 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-50">{t("Confirm as paid")}</button>
        <button type="button" disabled={Boolean(act.busy) || note.trim().length < 5} onClick={() => void act.run("resolve_payment", { payment_id: payment.id, decision: "void", note: note.trim() })} className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 disabled:opacity-50">{t("Void it")}</button>
      </div>
    </div>
  );
}

function PayForm({ ctx, kind, due, act }: { ctx: Ctx; kind: "initial" | "remaining"; due: number; act: ReturnType<typeof useAct> }) {
  const { t, data } = ctx;
  const methods = data.agreement.payment_instructions;
  const [method, setMethod] = useState(methods.find((m) => m.preferred)?.id ?? methods[0]?.id ?? "");
  const [amount, setAmount] = useState(String(due));
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<ImplFile[]>([]);
  const value = Number(amount);
  const valid = method && value > 0 && value <= due && reference.trim() && files.length > 0;
  return (
    <div className="space-y-3 rounded-xl bg-brand-amber-soft/30 p-3">
      <p className="text-sm font-semibold text-brand-navy">{t("1. Transfer {amount} to the vendor", { amount: formatPrice(due) })}</p>
      <div role="radiogroup" aria-label={t("Payment method")} className="grid gap-2 sm:grid-cols-2">
        {methods.map((m) => <MethodCard key={m.id} ctx={ctx} method={m} selected={method === m.id} onSelect={() => setMethod(m.id)} />)}
      </div>
      <p className="text-xs text-slate-600">{t("Pay through your bank, InstaPay or Vodafone Cash. Sha2ty never receives the money and will never ask for your passwords, PINs or OTPs.")}</p>
      <p className="text-sm font-semibold text-brand-navy">{t("2. Report the transfer")}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-xs text-slate-600">{t("Amount paid")}<input type="number" min="1" max={due} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm tabular-nums" /></label>
        <label className="block text-xs text-slate-600">{t("Transaction reference")}<input dir="ltr" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm" /></label>
      </div>
      {value > due && <p className="text-xs text-red-700">{t("At most {amount} is due.", { amount: formatPrice(due) })}</p>}
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder={t("Note for the vendor (optional)")} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm" />
      <Uploader ctx={ctx} files={files} onChange={setFiles} label={t("Receipt (screenshot or PDF)")} />
      <button type="button" disabled={!valid || Boolean(act.busy)} onClick={() => void act.run(kind === "initial" ? "pay_initial" : "pay_remaining", { amount: value, method_id: method, reference: reference.trim(), note: note.trim(), files: files.map((f) => f.id) }).then((ok) => ok && setFiles([]))} className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-amber px-4 text-sm font-bold text-brand-navy disabled:opacity-50">
        {act.busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />} {t("Send payment evidence")}
      </button>
      <p className="text-xs text-slate-500">{t("The vendor confirms when the money arrives. A receipt alone is not a confirmed payment.")}</p>
    </div>
  );
}

function MethodCard({ ctx, method: m, selected, onSelect }: { ctx: Ctx; method: PaymentMethod; selected?: boolean; onSelect?: () => void }) {
  const { t } = ctx;
  const rows: [string, string | null][] = m.kind === "bank_transfer"
    ? [[t("Bank"), m.bank_name], [t("Account holder"), m.account_holder], [t("Account number"), m.account_number], ["IBAN", m.iban]]
    : m.kind === "vodafone_cash" ? [[t("Vodafone Cash number"), m.instapay_mobile]]
    : [[t("Mobile"), m.instapay_mobile], [t("InstaPay address"), m.instapay_ipa]];
  return (
    <div role={onSelect ? "radio" : undefined} aria-checked={onSelect ? selected : undefined} tabIndex={onSelect ? 0 : undefined} onClick={onSelect} onKeyDown={(e) => onSelect && (e.key === "Enter" || e.key === " ") && onSelect()}
      className={`space-y-1.5 rounded-xl border bg-white p-3 text-sm ${onSelect ? "cursor-pointer" : ""} ${selected ? "border-brand-amber ring-2 ring-brand-amber/40" : "border-slate-200"}`}>
      <p className="flex items-center gap-2 font-semibold text-brand-navy">
        {m.kind === "bank_transfer" ? <Landmark className="size-4" aria-hidden /> : <Smartphone className="size-4" aria-hidden />} {methodName(t, m)}
      </p>
      <dl className="space-y-1">
        {rows.filter(([, v]) => v).map(([label, v]) => (
          <div key={label} className="flex items-center justify-between gap-2 text-xs">
            <dt className="text-slate-500">{label}</dt>
            <dd className="flex min-w-0 items-center gap-1"><bdi dir="ltr" className="truncate font-mono text-slate-800">{v}</bdi><Copy value={v!} label={t("Copy {what}", { what: label })} /></dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Copy({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" aria-label={label} title={label} onClick={(e) => { e.stopPropagation(); void navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }} className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-navy">
      {done ? <Check className="size-3.5 text-emerald-600" aria-hidden /> : <ClipboardCopy className="size-3.5" aria-hidden />}
    </button>
  );
}

const methodName = (t: Ctx["t"], m: PaymentMethod) => m.label || t(KIND_NAME[m.kind]);

// ---- milestone 2 -------------------------------------------------------------------------------------------------

function MilestoneTwo({ ctx }: { ctx: Ctx }) {
  const { t, data } = ctx;
  const w = data.workflow;
  const act = useAct(ctx);
  const [progress, setProgress] = useState(w.progress);
  const active = w.milestone === 2;
  return (
    <>
      {!w.execution_started_at && <p className="text-sm text-slate-500">{t(w.milestone < 2 ? "Making starts once the initial payment and materials are done." : "The vendor has not started yet.")}</p>}
      {can(ctx, "vendor") && active && !w.execution_started_at && (
        <button type="button" disabled={Boolean(act.busy)} onClick={() => void act.run("start_execution", {}, "Start making the product now?")} className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-amber px-4 text-sm font-bold text-brand-navy disabled:opacity-50"><PlayCircle className="size-4" aria-hidden /> {t("Start implementation")}</button>
      )}
      {w.execution_started_at && <p className="text-xs text-slate-500">{t("Started {date}", { date: date(w.execution_started_at) })}</p>}
      <Feed ctx={ctx} items={data.progress.map((p) => ({ id: p.id, title: t("Progress {n}%", { n: p.progress ?? 0 }), note: p.note, at: p.created_at, type: "progress" }))} />
      {can(ctx, "vendor") && active && w.execution_started_at && (
        <>
          <EvidenceForm ctx={ctx} label={t("Progress update")} placeholder={t("What was done, what comes next")} submit={t("Post update")} busy={act.busy}
            onSubmit={(note, files) => act.run("progress", { progress, note, files })}
            extra={(
              <label className="flex flex-1 items-center gap-2 text-xs text-slate-600">
                <input type="range" min={0} max={100} step={5} value={progress} onChange={(e) => setProgress(Number(e.target.value))} className="flex-1 accent-[#EA580C]" aria-label={t("Progress")} />
                <span className="w-10 text-end font-semibold tabular-nums text-brand-navy">{progress}%</span>
              </label>
            )} />
          <button type="button" disabled={Boolean(act.busy)} onClick={() => void act.run("ready_for_review", {}, "Is the product finished and ready for the customer's review?")} className="h-10 rounded-xl bg-brand-navy px-4 text-sm font-semibold text-white disabled:opacity-50">{t("Ready for customer review")}</button>
        </>
      )}
      {act.failure}
    </>
  );
}

// ---- milestone 3 -------------------------------------------------------------------------------------------------

function MilestoneThree({ ctx }: { ctx: Ctx }) {
  const { t, data } = ctx;
  const act = useAct(ctx);
  const [mode, setMode] = useState<"corrections" | null>(null);
  const reviews = data.reviews;
  const current = reviews[reviews.length - 1];
  if (!reviews.length) return <p className="text-sm text-slate-500">{t("The vendor sends the finished product here when making is done.")}</p>;
  return (
    <>
      <ol className="space-y-3">
        {reviews.map((r) => (
          <li key={r.id} className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
            <p className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-brand-navy">{t("Review {n}", { n: r.attempt })}</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.status === "approved" ? "bg-emerald-100 text-emerald-800" : r.status === "corrections" ? "bg-amber-100 text-amber-800" : "bg-sky-100 text-sky-800"}`}>
                {t({ awaiting_submission: "Waiting for the vendor's photos", pending: "Waiting for the customer", approved: "Approved", corrections: "Corrections requested" }[r.status])}
              </span>
            </p>
            {r.submitted_at && <p className="text-xs text-slate-500">{t("Submitted {date}", { date: date(r.submitted_at) })}</p>}
            {r.vendor_note && <p dir="auto" className="text-slate-700">{r.vendor_note}</p>}
            <Attachments ctx={ctx} type="review" id={r.id} role="vendor" />
            {r.customer_note && <p dir="auto" className="rounded-md bg-slate-50 px-2 py-1.5 text-slate-700"><b>{t("Customer")}:</b> {r.customer_note}</p>}
            <Attachments ctx={ctx} type="review" id={r.id} role="customer" />
          </li>
        ))}
      </ol>
      {can(ctx, "vendor") && current?.status === "awaiting_submission" && (
        <EvidenceForm ctx={ctx} label={t("Finished product")} placeholder={t("Final details for the customer")} submit={t("Send for review")} requireFiles onSubmit={(note, files) => act.run("submit_review", { note, files })} busy={act.busy} />
      )}
      {can(ctx, "customer") && current?.status === "pending" && (mode === null ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={Boolean(act.busy)} onClick={() => void act.run("approve_product", {}, "Approve the product as shown? Delivery can then be scheduled.")} className="h-10 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-50">{t("Approve the product")}</button>
          <button type="button" onClick={() => setMode("corrections")} className="h-10 rounded-xl border border-amber-300 bg-white px-4 text-sm font-semibold text-amber-800">{t("Request corrections")}</button>
        </div>
      ) : (
        <EvidenceForm ctx={ctx} label={t("What needs correcting")} placeholder={t("Describe each correction against your design")} submit={t("Send corrections")} requireNote onSubmit={(note, files) => act.run("request_corrections", { note, files }).then((ok) => { if (ok) setMode(null); return ok; })} busy={act.busy} onCancel={() => setMode(null)} />
      ))}
      {act.failure}
    </>
  );
}

// ---- milestone 4 -------------------------------------------------------------------------------------------------

function MilestoneFour({ ctx }: { ctx: Ctx }) {
  const { t, data } = ctx;
  const w = data.workflow;
  const act = useAct(ctx);
  const active = w.milestone === 4;
  const [when, setWhen] = useState(w.delivery_date ?? "");
  const [arrangements, setArrangements] = useState(w.delivery_arrangements);
  const [tracking, setTracking] = useState(w.delivery_tracking);
  if (w.milestone < 4) return <p className="text-sm text-slate-500">{t("Delivery starts after you approve the finished product.")}</p>;
  return (
    <>
      <div className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
        <h4 className="flex items-center gap-2 font-semibold text-brand-navy"><Truck className="size-4 text-slate-400" aria-hidden /> {t("Delivery")}</h4>
        <ul className="flex flex-wrap gap-2 text-xs">
          <Step done={Boolean(w.delivery_date)} label={w.delivery_date ? t("Scheduled for {date}", { date: new Date(w.delivery_date).toLocaleDateString() }) : t("Not scheduled")} />
          <Step done={Boolean(w.dispatched_at)} label={t("Dispatched")} />
          <Step done={Boolean(w.delivered_at)} label={t("Delivered (vendor)")} />
          <Step done={Boolean(w.received_at)} label={t("Received (customer)")} />
        </ul>
        {w.delivery_arrangements && <p dir="auto" className="text-slate-700">{w.delivery_arrangements}</p>}
        {w.delivery_tracking && <p className="text-xs text-slate-500">{t("Tracking: {code}", { code: w.delivery_tracking })}</p>}
        <Feed ctx={ctx} items={data.deliveries.filter((d) => d.note).map((d) => ({ id: d.id, title: t({ scheduled: "Delivery scheduled", dispatched: "Dispatched", delivered: "Delivered", received: "Receipt confirmed" }[d.kind ?? "scheduled"] ?? ""), note: d.note, at: d.created_at, type: "delivery" }))} />
        {can(ctx, "vendor") && active && !w.dispatched_at && !w.delivered_at && (
          <div className="space-y-2 rounded-lg bg-slate-50 p-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-xs text-slate-600">{t("Delivery date")}<input type="date" min={new Date().toISOString().slice(0, 10)} value={when} onChange={(e) => setWhen(e.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm" /></label>
              <label className="block text-xs text-slate-600">{t("Tracking (optional)")}<input maxLength={300} value={tracking} onChange={(e) => setTracking(e.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm" /></label>
            </div>
            <textarea value={arrangements} onChange={(e) => setArrangements(e.target.value)} rows={2} maxLength={1000} placeholder={t("Arrangements: time window, people, assembly…")} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm" />
            <button type="button" disabled={!when || Boolean(act.busy)} onClick={() => void act.run("schedule_delivery", { delivery_date: when, arrangements: arrangements.trim(), tracking: tracking.trim() })} className="h-10 rounded-xl bg-brand-navy px-4 text-sm font-semibold text-white disabled:opacity-50">{t(w.delivery_date ? "Update the schedule" : "Schedule delivery")}</button>
          </div>
        )}
        {can(ctx, "vendor") && active && w.delivery_date && !w.delivered_at && (
          <div className="flex flex-wrap gap-2">
            {!w.dispatched_at && <button type="button" disabled={Boolean(act.busy)} onClick={() => void act.run("mark_dispatched", { tracking: tracking.trim() }, "Mark the product dispatched?")} className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-brand-navy">{t("Mark dispatched")}</button>}
            <button type="button" disabled={Boolean(act.busy)} onClick={() => void act.run("mark_delivered", {}, "Mark the product delivered? The customer is asked to confirm.")} className="h-10 rounded-xl bg-brand-navy px-4 text-sm font-semibold text-white">{t("Mark delivered")}</button>
          </div>
        )}
        {can(ctx, "customer") && active && (w.dispatched_at || w.delivered_at) && !w.received_at && (
          <EvidenceForm ctx={ctx} label={t("Confirm receipt")} placeholder={t("Condition on arrival (optional)")} submit={t("I received the product")} onSubmit={(note, files) => act.run("confirm_received", { note, files }, "Confirm you received the product?")} busy={act.busy} />
        )}
        {act.failure}
      </div>
      <PaymentBlock ctx={ctx} kind="remaining" />
    </>
  );
}

// ---- shared pieces -----------------------------------------------------------------------------------------------

function Step({ done, label }: { done: boolean; label: string }) {
  return (
    <li className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${done ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-500"}`}>
      {done ? <Check className="size-3" strokeWidth={3} aria-hidden /> : <CircleDot className="size-3" aria-hidden />} {label}
    </li>
  );
}

function Banner({ tone, icon: Icon, strong, children }: { tone: "amber" | "sky" | "emerald" | "slate"; icon: typeof Check; strong?: boolean; children: ReactNode }) {
  const tones = { amber: "border-amber-200 bg-amber-50 text-amber-900", sky: "border-sky-200 bg-sky-50 text-sky-900", emerald: "border-emerald-200 bg-emerald-50 text-emerald-900", slate: "border-slate-200 bg-slate-50 text-slate-700" };
  return (
    <p role="status" className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm ${tones[tone]} ${strong ? "font-semibold" : ""}`}>
      <Icon className={`mt-0.5 size-4 shrink-0 ${Icon === Loader2 ? "" : ""}`} aria-hidden /> <span>{children}</span>
    </p>
  );
}

function StatusChip({ status }: { status: Impl["workflow"]["status"] }) {
  const t = useT();
  const tone = { active: "bg-indigo-50 text-indigo-800 ring-indigo-200", paused: "bg-amber-50 text-amber-800 ring-amber-200", completed: "bg-emerald-50 text-emerald-800 ring-emerald-200", cancelled: "bg-slate-100 text-slate-600 ring-slate-200" }[status];
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${tone}`}><span className="size-1.5 rounded-full bg-current" aria-hidden />{t({ active: "In progress", paused: "Paused", completed: "Completed", cancelled: "Cancelled" }[status])}</span>;
}

/** Updates in time order, each with its files. */
function Feed({ ctx, items }: { ctx: Ctx; items: { id: string; title: string; note: string; at: string; type: string }[] }) {
  if (!items.length) return null;
  return (
    <ol className="space-y-2 border-s-2 border-slate-100 ps-3">
      {items.map((i) => (
        <li key={i.id} className="space-y-1 text-sm">
          <p className="flex flex-wrap items-baseline gap-x-2"><span className="font-semibold text-slate-800">{i.title}</span><span className="text-[11px] text-slate-400">{date(i.at)}</span></p>
          {i.note && <p dir="auto" className="whitespace-pre-wrap text-slate-600">{i.note}</p>}
          <Attachments ctx={ctx} type={i.type} id={i.id} />
        </li>
      ))}
    </ol>
  );
}

/** A record's files: pictures and videos shown, PDFs as links (all through short-lived private links). */
function Attachments({ ctx, type, id, role }: { ctx: Ctx; type: string; id: string; role?: "customer" | "vendor" }) {
  const files = ctx.data.files.filter((f) => f.linked_type === type && f.linked_id === id && (!role || f.uploader_role === role));
  if (!files.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {files.map((f) => (
        <li key={f.id}>
          {f.content_type.startsWith("image/") ? (
            <ViewImage src={fileHref(f)} alt={f.filename} className="block">
              {/* eslint-disable-next-line @next/next/no-img-element -- a private, signed file */}
              <img src={fileHref(f)} alt={f.filename} className="size-20 rounded-lg border border-slate-200 bg-slate-50 object-cover" loading="lazy" />
            </ViewImage>
          ) : f.content_type.startsWith("video/") ? (
            <video src={fileHref(f)} controls preload="metadata" className="h-28 rounded-lg border border-slate-200 bg-black" />
          ) : (
            <a href={fileHref(f)} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-brand-navy hover:bg-slate-50">
              <FileText className="size-3.5" aria-hidden /> <bdi className="max-w-40 truncate">{f.filename}</bdi>
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Pick files: each uploads at once to private storage (checked by the server) and is attached on submit. */
function Uploader({ ctx, files, onChange, label }: { ctx: Ctx; files: ImplFile[]; onChange: (files: ImplFile[]) => void; label: string }) {
  const { t } = ctx;
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  if (!ctx.api.upload) return null;
  const add = async (list: FileList | null) => {
    if (!list) return;
    setError(null);
    const picked = [...list].slice(0, 10 - files.length);
    setUploading((n) => n + picked.length);
    const next = [...files];
    for (const file of picked) {
      try {
        next.push(await ctx.api.upload!(file));
        onChange([...next]);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };
  return (
    <div className="space-y-2">
      <label className="flex cursor-pointer items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-brand-navy hover:border-brand-amber">
        <Paperclip className="size-4" aria-hidden /> {label}
        <span className="ms-auto text-[11px] font-normal text-slate-500">{t("JPG, PNG, WEBP, PDF, MP4 · up to 10")}</span>
        <input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4,video/quicktime,video/webm" className="sr-only" onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
      </label>
      {(files.length > 0 || uploading > 0) && (
        <ul className="flex flex-wrap gap-1.5">
          {files.map((f) => (
            <li key={f.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pe-1 ps-2.5 text-xs text-slate-700">
              <bdi className="max-w-36 truncate">{f.filename}</bdi>
              <button type="button" aria-label={t("Remove {name}", { name: f.filename })} onClick={() => onChange(files.filter((x) => x.id !== f.id))} className="rounded-full p-0.5 hover:bg-slate-200"><X className="size-3" aria-hidden /></button>
            </li>
          ))}
          {uploading > 0 && <li className="inline-flex items-center gap-1 text-xs text-slate-500"><Loader2 className="size-3 animate-spin" aria-hidden />{t("Uploading…")}</li>}
        </ul>
      )}
      {error && <p className="text-xs text-red-700">{t(error)}</p>}
    </div>
  );
}

function EvidenceForm({ ctx, label, placeholder, submit, onSubmit, busy, requireFiles, requireNote, extra, onCancel }: {
  ctx: Ctx; label: string; placeholder: string; submit: string; busy: string | null; requireFiles?: boolean; requireNote?: boolean; extra?: ReactNode; onCancel?: () => void;
  onSubmit: (note: string, files: string[]) => Promise<boolean>;
}) {
  const { t } = ctx;
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<ImplFile[]>([]);
  const ok = (!requireFiles || files.length > 0) && (!requireNote || note.trim().length >= 5);
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3">
      <p className="text-sm font-semibold text-brand-navy">{label}</p>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} placeholder={placeholder} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm" />
      <Uploader ctx={ctx} files={files} onChange={setFiles} label={t(requireFiles ? "Photos, videos or documents (required)" : "Photos, videos or documents")} />
      <div className="flex flex-wrap items-center gap-2">
        {extra}
        <button type="button" disabled={!ok || Boolean(busy)} onClick={() => void onSubmit(note.trim(), files.map((f) => f.id)).then((done) => { if (done) { setNote(""); setFiles([]); } })} className="h-10 rounded-xl bg-brand-amber px-4 text-sm font-bold text-brand-navy disabled:opacity-50">{submit}</button>
        {onCancel && <button type="button" onClick={onCancel} className="h-10 rounded-xl px-3 text-sm font-semibold text-slate-600">{t("Cancel")}</button>}
      </div>
    </div>
  );
}

// ---- agreement, complaints, history ------------------------------------------------------------------------------

function AgreementPanel({ ctx }: { ctx: Ctx }) {
  const { t, data } = ctx;
  const a = data.agreement;
  const b = a.bid_snapshot;
  const facts: [string, ReactNode][] = [
    [t("Total"), formatPrice(a.total)],
    [t("Initial payment"), a.initial_amount ? formatPrice(a.initial_amount) : t("None")],
    [t("Remaining"), formatPrice(a.remaining_amount)],
    [t("Remaining payment terms"), b.remaining_payment_terms || "—"],
    [t("Materials provided by"), t({ vendor: "The vendor", customer: "The customer", shared: "Both (shared)" }[a.material_provider])],
    [t("Schedule"), t("{m} + {i} + {d} days", { m: a.material_days, i: a.implementation_days, d: a.delivery_days })],
    [t("Delivery terms"), b.delivery_terms || "—"],
    [t("Material and wood"), b.material || "—"],
    [t("Fabric"), b.fabric || "—"],
    [t("Installation"), b.installation == null ? "—" : t(b.installation ? "Included" : "Not included")],
    [t("Warranty"), b.warranty || "—"],
    [t("Notes"), b.note || "—"],
  ];
  return (
    <div className={`${card} space-y-4 p-5`}>
      <div>
        <h3 className="font-bold text-brand-navy">{t("The accepted agreement")}</h3>
        <p className="text-xs text-slate-500">{t("Frozen when the bid was accepted on {date}: later changes to the vendor's profile or prices do not alter it.", { date: date(a.accepted_at) })}</p>
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {facts.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-b border-slate-100 pb-1.5">
            <dt className="text-slate-500">{k}</dt>
            <dd dir="auto" className="text-end font-medium text-brand-navy">{v}</dd>
          </div>
        ))}
      </dl>
      {a.payment_instructions.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-brand-navy">{t("Payment details")}</h4>
          <div className="grid gap-2 sm:grid-cols-2">{a.payment_instructions.map((m) => <MethodCard key={m.id} ctx={ctx} method={m} />)}</div>
        </div>
      )}
    </div>
  );
}

function Complaints({ ctx }: { ctx: Ctx }) {
  const { t, data, api } = ctx;
  const [category, setCategory] = useState<ComplaintCategory>("delay");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<ImplFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(actionKey());
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.complain!(category, text.trim(), files.map((f) => f.id), key.current);
      key.current = actionKey();
      setText("");
      setFiles([]);
      await ctx.after();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`${card} space-y-4 p-5`}>
      <h3 className="font-bold text-brand-navy">{t("Complaints")}</h3>
      {data.complaints.length === 0 && <p className="text-sm text-slate-500">{t("No complaints. If something goes wrong, raise one: an admin reviews it with the full history.")}</p>}
      <ul className="space-y-3">{data.complaints.map((c) => <ComplaintCard key={c.id} ctx={ctx} complaint={c} />)}</ul>
      {ctx.role !== "admin" && api.complain && (
        <div className="space-y-2 rounded-xl border border-red-200 bg-red-50/40 p-3">
          <p className="text-sm font-semibold text-red-800">{t("Raise a complaint")}</p>
          <p className="text-xs text-slate-600">{t("About milestone {n}. An admin is notified and can review the whole request.", { n: data.workflow.milestone })}</p>
          <select value={category} onChange={(e) => setCategory(e.target.value as ComplaintCategory)} aria-label={t("Category")} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm">
            {(Object.keys(CATEGORY) as ComplaintCategory[]).map((c) => <option key={c} value={c}>{t(CATEGORY[c])}</option>)}
          </select>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={4000} placeholder={t("What happened, when, and what you expect")} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm" />
          <Uploader ctx={ctx} files={files} onChange={setFiles} label={t("Evidence (photos, videos, PDFs)")} />
          {error && <p className="text-xs text-red-700">{t(error)}</p>}
          <button type="button" disabled={busy || text.trim().length < 10} onClick={() => void submit()} className="h-10 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white disabled:opacity-50">{t("Submit complaint")}</button>
        </div>
      )}
    </div>
  );
}

function ComplaintCard({ ctx, complaint: c }: { ctx: Ctx; complaint: Complaint }) {
  const { t } = ctx;
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<ImplFile[]>([]);
  const [status, setStatus] = useState<ComplaintStatus | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const who = (role: string) => t({ customer: "Customer", vendor: "Vendor", admin: "Sha2ty admin" }[role] ?? role);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await ctx.api.respond(c.id, body.trim(), files.map((f) => f.id), status || undefined);
      setBody("");
      setFiles([]);
      setStatus("");
      await ctx.after();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
      <p className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-brand-navy">{t(CATEGORY[c.category])} · {t("Milestone {n}", { n: c.milestone })}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${c.status === "resolved" || c.status === "closed" ? "bg-emerald-100 text-emerald-800" : c.status === "awaiting_response" ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800"}`}>{t(COMPLAINT_STATUS[c.status])}</span>
      </p>
      <p className="text-xs text-slate-500">{t("By the {who} · {date}", { who: who(c.raised_role).toLowerCase(), date: date(c.created_at) })}</p>
      <p dir="auto" className="whitespace-pre-wrap text-slate-700">{c.description}</p>
      <Attachments ctx={ctx} type="complaint" id={c.id} />
      {c.responses.length > 0 && (
        <ol className="space-y-2 border-s-2 border-slate-100 ps-3">
          {c.responses.map((r) => (
            <li key={r.id} className="space-y-1">
              <p className="text-xs"><b className="text-slate-800">{who(r.author_role)}</b> <span className="text-slate-400">{date(r.created_at)}</span>{r.status_change && <span className="ms-1 text-slate-500">→ {t(COMPLAINT_STATUS[r.status_change])}</span>}</p>
              <p dir="auto" className="whitespace-pre-wrap text-slate-700">{r.body}</p>
              <Attachments ctx={ctx} type="response" id={r.id} />
            </li>
          ))}
        </ol>
      )}
      {c.status !== "closed" && (
        <div className="space-y-2 rounded-lg bg-slate-50 p-2">
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={4000} placeholder={t(ctx.role === "admin" ? "Your note or decision (kept with the complaint)" : "Your response")} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm" />
          {ctx.role !== "admin" && <Uploader ctx={ctx} files={files} onChange={setFiles} label={t("Evidence")} />}
          <div className="flex flex-wrap items-center gap-2">
            {ctx.role === "admin" && (
              <select value={status} onChange={(e) => setStatus(e.target.value as ComplaintStatus | "")} aria-label={t("Status")} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs">
                <option value="">{t("Keep the status")}</option>
                {(Object.keys(COMPLAINT_STATUS) as ComplaintStatus[]).map((s) => <option key={s} value={s}>{t(COMPLAINT_STATUS[s])}</option>)}
              </select>
            )}
            <button type="button" disabled={busy || !body.trim()} onClick={() => void send()} className="h-9 rounded-lg bg-brand-navy px-3 text-xs font-semibold text-white disabled:opacity-50">{t("Send")}</button>
          </div>
          {error && <p className="text-xs text-red-700">{t(error)}</p>}
        </div>
      )}
    </li>
  );
}

function HistoryPanel({ ctx }: { ctx: Ctx }) {
  const { t, data } = ctx;
  const who = (role: string) => t({ customer: "Customer", vendor: "Vendor", admin: "Sha2ty admin", system: "Sha2ty" }[role] ?? role);
  const events = useMemo(() => [...data.events].reverse(), [data.events]);
  return (
    <div className={`${card} p-5`}>
      <h3 className="mb-3 font-bold text-brand-navy">{t("History")}</h3>
      <ol className="space-y-2 border-s-2 border-slate-100 ps-3 text-sm">
        {events.map((e) => (
          <li key={e.id}>
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold text-slate-800">{t(ACTION_LABEL[e.action] ?? e.action)}</span>
              <span className="text-xs text-slate-500">{who(e.actor_role)}{e.milestone ? ` · ${t("Milestone {n}", { n: e.milestone })}` : ""}</span>
              <span className="text-[11px] text-slate-400">{date(e.created_at)}</span>
            </p>
            {typeof e.data.note === "string" && <p dir="auto" className="text-xs text-slate-600">{e.data.note}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The admin's controls for a request's workflow: pause, resume, cancel the agreement, settle what is owed. */
export function AdminWorkflowControls({ api, data, onDone }: { api: ImplApi; data: Impl; onDone: () => void }) {
  const t = useT();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const w = data.workflow;
  const run = async (action: string, confirm: string) => {
    if (!window.confirm(t(confirm))) return;
    setBusy(true);
    setError(null);
    try {
      await api.action(action, { note: note.trim() }, actionKey());
      setNote("");
      onDone();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };
  const ok = note.trim().length >= 5 && !busy;
  return (
    <div className="space-y-2 rounded-xl border border-slate-300 bg-slate-50 p-3">
      <p className="text-sm font-semibold text-brand-navy">{t("Admin decision")}</p>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={t("The documented reason (shown to both parties and kept in the history)")} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm" />
      <div className="flex flex-wrap gap-2">
        {w.status === "active" && <button type="button" disabled={!ok} onClick={() => void run("pause", "Pause this request? Neither party can move it on until you resume it.")} className="h-9 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-800 disabled:opacity-50">{t("Pause")}</button>}
        {w.status === "paused" && <button type="button" disabled={!ok} onClick={() => void run("resume", "Resume this request?")} className="h-9 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-50">{t("Resume")}</button>}
        {(w.status === "active" || w.status === "paused") && w.milestone === 4 && <button type="button" disabled={!ok} onClick={() => void run("resolve_payments", "Formally settle what is still owed? The request completes once the customer has confirmed receipt.")} className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 disabled:opacity-50">{t("Settle remaining payments")}</button>}
        {(w.status === "active" || w.status === "paused") && <button type="button" disabled={!ok} onClick={() => void run("cancel", "Cancel the agreement? It cannot be resumed; all records are kept.")} className="h-9 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white disabled:opacity-50">{t("Cancel the agreement")}</button>}
      </div>
      {error && <p className="text-xs text-red-700">{t(error)}</p>}
    </div>
  );
}
