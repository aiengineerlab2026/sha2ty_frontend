"use client";

import { apiFetch } from "@/lib/api";
import { isAdmin } from "@/lib/auth/client";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Box, Check, Eye, LoaderCircle, Plus, Sparkles, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReportButton } from "@/components/tasks/ReportButton";
import { AdminTaskDetail } from "./AdminTaskDetail";
import { CATEGORY, COMPLAINT_STATUS } from "@/components/tasks/Implementation";
import { fileHref, type Complaint, type ComplaintStatus } from "@/lib/implementation";
import { Logo } from "@/components/shatably/Logo";
import { Header } from "@/components/shatably/Header";
import { useT } from "@/lib/i18n";

export type AdminCall = (path: string, init?: RequestInit) => Promise<Record<string, unknown> | null>;

/** Admins sign in on the same page as everyone else, then come back here. */
const ADMIN_LOGIN = `/login?next=${encodeURIComponent("/admin")}`;

/** Admins only: session checked, then the page; anyone else is sent to sign-in. */
export function AdminGate({ children }: { children: (call: AdminCall) => ReactNode }) {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const call: AdminCall = async (path, init) => {
    const res = await apiFetch(`/api/admin${path}`, init);
    if (res.status === 401) {
      router.replace(ADMIN_LOGIN);
      return null;
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(typeof body.detail === "string" ? body.detail : `Request failed (${res.status}).`);
    return body;
  };
  useEffect(() => {
    void isAdmin(true).then((yes) => (yes ? setAllowed(true) : router.replace(ADMIN_LOGIN)));
  }, [router]);
  if (!allowed) return <div className="min-h-dvh bg-slate-50" aria-busy="true" />;
  return (
    <div className="min-h-dvh bg-slate-50">
      <Header />
      <main className="mx-auto max-w-6xl px-4 py-8">{children(call)}</main>
    </div>
  );
}

/** Platform catalogue and generator settings (header: Admin). */
export function AdminRequests() {
  return (
    <AdminGate>
      {(call) => (
        <>
          <PlatformCatalog call={call} />
          <div className="mt-6"><VisionModelSetting call={call} /></div>
          <div className="mt-6"><GeneratorSetting call={call} /></div>
          <div className="mt-6"><MatchModelSetting call={call} /></div>
        </>
      )}
    </AdminGate>
  );
}

/** Customers' implementation requests: whether a vendor applied, and who (header: Requests). */
export function AdminCustomerRequests() {
  return <AdminGate>{(call) => <AdminTasks call={call} />}</AdminGate>;
}

/** Complaints from customers and vendors at any request step (header: Complaints). */
export function AdminComplaintsPage() {
  return <AdminGate>{(call) => <AdminComplaintsList call={call} />}</AdminGate>;
}

function AdminComplaintsList({ call }: { call: AdminCall }) {
  const t = useT();
  const [rows, setRows] = useState<Complaint[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Complaint | null>(null);
  const [taskOpened, setTaskOpened] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<ComplaintStatus | "">("");
  const [busy, setBusy] = useState(false);
  const load = () => {
    call("/complaints").then(
      (body) => body && setRows(body.complaints as Complaint[]),
      (caught: Error) => setError(caught.message),
    );
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async () => {
    if (!opened || !note.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await call(`/complaints/${opened.id}/responses`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: note.trim(), status: status || undefined }) });
      setNote("");
      setStatus("");
      setOpened(null);
      load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h1 className="text-2xl font-bold text-brand-navy">{t("Complaints")}</h1>
      <p className="mt-1 text-sm text-slate-500">{t("Customers and vendors can raise a complaint at any request step. Reply here and open the request if you need the full brief.")}</p>
      {error && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {!rows && !error && <p className="mt-3 text-sm text-slate-500">{t("Loading…")}</p>}
      {rows && !rows.length && <p className="mt-3 text-sm text-slate-500">{t("No complaints yet.")}</p>}
      {rows && rows.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
          {rows.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => { setOpened(c); setNote(""); setStatus(""); }} className="flex w-full flex-wrap items-start justify-between gap-3 px-4 py-3 text-start hover:bg-slate-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-brand-navy">{c.task?.title ?? t("Request")}</span>
                  <span className="mt-0.5 line-clamp-2 text-sm text-slate-600">{c.description}</span>
                  <span className="mt-1 block text-xs text-slate-500">{[t(CATEGORY[c.category]), t(c.raised_role === "customer" ? "Customer" : "Vendor"), new Date(c.updated_at).toLocaleString(), (c.files?.length ?? 0) ? t("{n} attachments", { n: c.files!.length }) : null].filter(Boolean).join(" · ")}</span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${c.status === "resolved" || c.status === "closed" ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200" : "bg-red-50 text-red-700 ring-1 ring-red-200"}`}>{t(COMPLAINT_STATUS[c.status])}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {taskOpened && <AdminTaskDetail id={taskOpened} call={call} onClose={() => setTaskOpened(null)} />}
      {opened && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true">
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <p className="text-lg font-bold text-brand-navy">{opened.task?.title ?? t("Complaint")}</p>
            <p className="mt-1 text-xs text-slate-500">{[t(CATEGORY[opened.category]), t(opened.raised_role === "customer" ? "Customer" : "Vendor"), t(COMPLAINT_STATUS[opened.status])].join(" · ")}</p>
            <p dir="auto" className="mt-3 whitespace-pre-wrap text-sm text-slate-800">{opened.description}</p>
            {(opened.files ?? []).length > 0 && (
              <ul className="mt-2 space-y-1">
                {opened.files!.map((f) => (
                  <li key={f.id}><a href={fileHref(f)} target="_blank" rel="noreferrer" className="text-sm font-medium text-brand-navy underline">{f.filename}</a></li>
                ))}
              </ul>
            )}
            {(opened.responses ?? []).length > 0 && (
              <ol className="mt-3 space-y-2 border-s-2 border-slate-100 ps-3 text-sm">
                {opened.responses.map((r) => (
                  <li key={r.id}>
                    <p className="text-xs text-slate-500">{t(r.author_role === "admin" ? "Sha2ty admin" : r.author_role === "customer" ? "Customer" : "Vendor")} · {new Date(r.created_at).toLocaleString()}</p>
                    <p dir="auto" className="whitespace-pre-wrap text-slate-700">{r.body}</p>
                  </li>
                ))}
              </ol>
            )}
            {opened.status !== "closed" && (
              <div className="mt-4 space-y-2">
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder={t("Your note or decision (kept with the complaint)")} className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" />
                <select value={status} onChange={(e) => setStatus(e.target.value as ComplaintStatus | "")} aria-label={t("Status")} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs">
                  <option value="">{t("Keep the status")}</option>
                  {(Object.keys(COMPLAINT_STATUS) as ComplaintStatus[]).map((s) => <option key={s} value={s}>{t(COMPLAINT_STATUS[s])}</option>)}
                </select>
                <button type="button" disabled={busy || !note.trim()} onClick={() => void send()} className="h-10 rounded-xl bg-brand-navy px-4 text-sm font-semibold text-white disabled:opacity-50">{t("Send")}</button>
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={() => { setTaskOpened(opened.task_id ?? null); setOpened(null); }} className="inline-flex h-9 items-center rounded-lg border border-slate-200 px-3 text-sm font-semibold text-brand-navy hover:bg-slate-50">{t("Open request")}</button>
              <button type="button" onClick={() => setOpened(null)} className="h-9 rounded-lg px-3 text-sm font-semibold text-slate-600 hover:bg-slate-50">{t("Close")}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

type VisionOption = { id: string; label: string; configured: boolean };

/** Which vision model reads floor plans and vendor product photos before 3D (saved on the server). */
function VisionModelSetting({ call }: { call: (path: string, init?: RequestInit) => Promise<Record<string, unknown> | null> }) {
  return <ServerChoice call={call} path="/vision" field="model" icon={<Eye className="size-5 text-brand-navy" aria-hidden />} title="Vision model" intro="Reads floor plans and vendor product photos into details before they are turned into 3D." />;
}

/** Which service turns vendors' photos into 3D models; vendors no longer choose (backend generator_setting.py). */
function GeneratorSetting({ call }: { call: (path: string, init?: RequestInit) => Promise<Record<string, unknown> | null> }) {
  return <ServerChoice call={call} path="/generator" field="provider" icon={<Box className="size-5 text-brand-navy" aria-hidden />} title="3D generator" intro="Turns vendors' product photos into 3D models, on the web and in the app. Vendors do not choose it." />;
}

/** Which GPT combines the model's photo and the other item's photo into one room ("See how it looks with other items"). */
function MatchModelSetting({ call }: { call: (path: string, init?: RequestInit) => Promise<Record<string, unknown> | null> }) {
  return <ServerChoice call={call} path="/match-model" field="provider" icon={<Wand2 className="size-5 text-brand-navy" aria-hidden />} title="Image combining model" intro="Combines a model's photo with another item's photo into one room for “See how it looks with other items”. GPT Sol by default." />;
}

/** One server setting picked from a few options, each usable only with its API key on the server. */
function ServerChoice({ call, path, field, icon, title, intro }: { call: (path: string, init?: RequestInit) => Promise<Record<string, unknown> | null>; path: string; field: string; icon: ReactNode; title: string; intro: string }) {
  const t = useT();
  const [model, setModel] = useState<string | null>(null);
  const [options, setOptions] = useState<VisionOption[]>([]);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    call(path)
      .then((body) => {
        if (!body) return;
        setModel((body[field] as string | undefined) ?? null);
        setOptions((body.options as VisionOption[] | undefined) ?? []);
      })
      .catch((caught: Error) => setError(caught.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = async (id: string) => {
    if (id === model || saving) return;
    setSaving(id);
    setError(null);
    try {
      const body = await call(path, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [field]: id }) });
      if (body?.[field]) setModel(body[field] as string);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setSaving(null);
    }
  };

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <div className="flex items-center gap-2">
        {icon}
        <h2 className="text-lg font-semibold text-brand-navy">{t(title)}</h2>
      </div>
      <p className="mt-1 text-sm text-slate-500">{t(intro)}</p>
      {!model && !error && <LoaderCircle className="mt-4 size-5 animate-spin text-slate-400" aria-label={t("Loading…")} />}
      <div role="radiogroup" aria-label={t(title)} className="mt-4 grid gap-3 sm:grid-cols-3">
        {options.map((o) => {
          const on = o.id === model;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={!o.configured || Boolean(saving)}
              onClick={() => void choose(o.id)}
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-start transition disabled:cursor-not-allowed disabled:opacity-60 ${on ? "border-brand-amber bg-amber-50/60 ring-2 ring-brand-amber/30" : "border-slate-200 hover:border-slate-300"}`}
            >
              <span>
                <span className="block font-semibold text-brand-navy">{o.label}</span>
                <span className="block text-xs text-slate-500" dir="ltr">{o.id}</span>
                {!o.configured && <span className="mt-1 block text-xs text-red-600">{t("No API key on the server")}</span>}
              </span>
              {saving === o.id ? <LoaderCircle className="size-4 animate-spin text-slate-400" aria-hidden /> : on ? <Check className="size-5 text-brand-amber" aria-hidden /> : null}
            </button>
          );
        })}
      </div>
      {error && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{t(error)}</p>}
    </section>
  );
}

/** Customers' implementation requests (newest first), each with its one-page PDF report. */
function AdminTasks({ call }: { call: AdminCall }) {
  const t = useT();
  type Applicant = { vendor_id: string; name: string; status: string };
  type Row = { id: string; title: string; status: string; created_at: string; budget_max: number | null; offers: number; customer: string; applicants?: Applicant[] };
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null); // the request whose details are open
  const [deleting, setDeleting] = useState<string | null>(null);
  // Deleted from the database with its bids, chat, proposals and review (backend DELETE /api/admin/tasks/{id}).
  const remove = async (r: Row) => {
    if (!window.confirm(t("Delete “{title}” permanently? Its offers, messages, proposed changes and review are deleted with it, for the customer and every vendor. This cannot be undone.", { title: r.title }))) return;
    setDeleting(r.id);
    setError(null);
    try {
      await call(`/tasks/${r.id}`, { method: "DELETE" });
      setRows((now) => now?.filter((x) => x.id !== r.id) ?? now);
      if (opened === r.id) setOpened(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setDeleting(null);
    }
  };
  useEffect(() => {
    call("/tasks").then(
      (body) => body && setRows(body.tasks as Row[]),
      (caught: Error) => setError(caught.message),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const applied = (r: Row) => {
    const names = (r.applicants ?? []).map((a) => a.name || t("Vendor")).filter(Boolean);
    if (names.length) return names.length === 1 ? t("{name} applied", { name: names[0] }) : t("{n} vendors applied: {names}", { n: names.length, names: names.join(", ") });
    if (r.offers > 0) return t("{n} vendors applied", { n: r.offers });
    return t("No vendor has applied");
  };
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h1 className="text-2xl font-bold text-brand-navy">{t("Requests")}</h1>
      <p className="mt-1 text-sm text-slate-500">{t("Track whether a vendor applied on each customer request. Open one for the customer's brief and every vendor's offer.")}</p>
      {opened && <AdminTaskDetail id={opened} call={call} onClose={() => setOpened(null)} />}
      {error && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {!rows && !error && <p className="mt-3 text-sm text-slate-500">{t("Loading…")}</p>}
      {rows && !rows.length && <p className="mt-3 text-sm text-slate-500">{t("No requests yet.")}</p>}
      {rows && rows.length > 0 && (
        <ul className="mt-4 max-h-[28rem] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <button type="button" onClick={() => setOpened(r.id)} className="min-w-0 flex-1 rounded-lg text-start hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-amber/40">
                <span className="block truncate font-medium text-brand-navy">{r.title}</span>
                <span className="block text-xs text-slate-500">
                  {[r.customer, new Date(r.created_at).toLocaleDateString(), applied(r), t(r.status)].filter(Boolean).join(" · ")}
                </span>
                {(r.applicants ?? []).some((a) => a.status === "accepted") && (
                  <span className="mt-1 inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">{t("A vendor was hired")}</span>
                )}
              </button>
              <button type="button" onClick={() => setOpened(r.id)} className="h-9 rounded-lg px-3 font-medium text-brand-navy ring-1 ring-slate-200 hover:bg-slate-50">
                {t("Details")}
              </button>
              <ReportButton taskId={r.id} />
              <button type="button" disabled={deleting === r.id} onClick={() => void remove(r)} className="h-9 rounded-lg px-3 font-medium text-red-600 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-60">
                {deleting === r.id ? t("Deleting…") : t("Delete")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The platform's own catalogue: models added by admins are listed by "Sha2ty" with its logo, in the same catalogue
 * and planner as vendor products. Opening it signs this browser in as the Sha2ty vendor (vendor pages reused). */
function PlatformCatalog({ call }: { call: (path: string, init?: RequestInit) => Promise<Record<string, unknown> | null> }) {
  const t = useT();
  const [info, setInfo] = useState<{ vendor: { name: string; logo_url: string | null }; models: number; ready: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    call("/studio").then(
      (body) => body && setInfo(body as unknown as NonNullable<typeof info>),
      (caught: Error) => setError(caught.message),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const enter = async (target: string) => {
    setOpening(target);
    setError(null);
    const res = await apiFetch("/api/auth/admin-studio", { method: "POST" }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) {
      setOpening(null);
      setError(typeof body.error === "string" ? body.error : typeof body.detail === "string" ? body.detail : t("Could not open the Sha2ty catalogue."));
      return;
    }
    window.location.assign(target); // a full load: the pages read the new session
  };

  return (
    <section className="flex flex-wrap items-center gap-4 rounded-2xl bg-brand-navy p-5 text-white shadow-sm">
      <span className="inline-flex items-center rounded-2xl bg-white px-3 py-2">
        <Logo size={28} />
      </span>
      <div className="min-w-[min(100%,16rem)] flex-1">
        <h2 className="text-lg font-semibold">{t("Sha2ty catalogue")}</h2>
        <p className="text-sm text-white/70">
          {info ? t("{ready} published · {all} models in total, listed by Sha2ty in the catalogue and the planner.", { ready: info.ready, all: info.models }) : t("Models added by the platform, listed by Sha2ty.")}
        </p>
        {error && <p className="mt-1 text-sm text-red-300">{error}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={opening !== null} onClick={() => void enter("/vendor/new")} className="bg-brand-amber text-brand-navy hover:bg-[#e8952a]">
          <Plus className="size-4" aria-hidden /> {t("Add a model")}
        </Button>
        <Button type="button" disabled={opening !== null} onClick={() => void enter("/vendor/generate")} className="bg-white text-brand-navy hover:bg-slate-100">
          <Sparkles className="size-4" aria-hidden /> {opening === "/vendor/generate" ? t("Opening…") : t("Generate furniture")}
        </Button>
        <Button type="button" variant="outline" disabled={opening !== null} onClick={() => void enter("/vendor")} className="border-white/30 bg-transparent text-white hover:bg-white/10">
          {opening === "/vendor" ? t("Opening…") : t("Manage Sha2ty models")}
        </Button>
      </div>
      <p className="basis-full text-xs text-white/60">{t("This browser then works as the Sha2ty vendor (upload a GLB, or a photo → 3D with Meshy, edit, publish). Sign out there to return.")}</p>
    </section>
  );
}
