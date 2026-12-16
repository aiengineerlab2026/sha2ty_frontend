"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Paperclip, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  actionKey, fileHref, listTaskComplaints, raiseComplaint, respondToComplaint, uploadEvidence,
  type Complaint, type ComplaintCategory, type ImplFile,
} from "@/lib/implementation";
import { CATEGORY, COMPLAINT_STATUS } from "./Implementation";

/** Raise and follow complaints on a request at any step (text required, attachments optional). */
export function RaiseComplaint({ taskId, canRaise }: { taskId: string; canRaise: boolean }) {
  const t = useT();
  const [list, setList] = useState<Complaint[] | null>(null);
  const [category, setCategory] = useState<ComplaintCategory>("other");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<ImplFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(actionKey());
  const load = useCallback(() => {
    listTaskComplaints(taskId).then((body) => setList(body.complaints), () => setList([]));
  }, [taskId]);
  useEffect(() => { load(); }, [load]);

  const add = async (picked: FileList | null) => {
    if (!picked) return;
    setError(null);
    const next = [...files];
    const batch = [...picked].slice(0, 10 - files.length);
    setUploading((n) => n + batch.length);
    for (const file of batch) {
      try {
        next.push(await uploadEvidence(taskId, file));
        setFiles([...next]);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const submit = async () => {
    const body = text.trim();
    if (body.length < 10) return;
    setBusy(true);
    setError(null);
    try {
      await raiseComplaint(taskId, category, body, files.map((f) => f.id), key.current);
      key.current = actionKey();
      setText("");
      setFiles([]);
      load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 rounded-[22px] border border-[#E6E8EC] bg-white p-5">
      <h2 className="flex items-center gap-2 text-lg font-bold text-[#1C2333]">
        <AlertTriangle className="size-5 text-red-600" aria-hidden />
        {t("Complaints")}
      </h2>
      {list && list.length > 0 && (
        <ul className="space-y-2">
          {list.map((c) => (
            <li key={c.id} className="rounded-xl border border-slate-200 p-3 text-sm">
              <p className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-brand-navy">{t(CATEGORY[c.category])}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${c.status === "resolved" || c.status === "closed" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>{t(COMPLAINT_STATUS[c.status])}</span>
              </p>
              <p dir="auto" className="mt-1 whitespace-pre-wrap text-slate-700">{c.description}</p>
              {(c.files ?? []).length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {c.files!.map((f) => (
                    <li key={f.id}><a href={fileHref(f)} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand-navy underline">{f.filename}</a></li>
                  ))}
                </ul>
              )}
              {canRaise && c.status !== "closed" && <Reply complaint={c} onSent={load} />}
            </li>
          ))}
        </ul>
      )}
      {canRaise && (
        <div className="space-y-2 rounded-xl border border-red-200 bg-red-50/40 p-3">
          <p className="text-sm font-semibold text-red-800">{t("Raise a complaint")}</p>
          <p className="text-xs text-slate-600">{t("Describe the problem (required). Attachments are optional. An admin is notified.")}</p>
          <select value={category} onChange={(e) => setCategory(e.target.value as ComplaintCategory)} aria-label={t("Category")} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm">
            {(Object.keys(CATEGORY) as ComplaintCategory[]).map((c) => <option key={c} value={c}>{t(CATEGORY[c])}</option>)}
          </select>
          <textarea required value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={4000} placeholder={t("What happened, when, and what you expect")} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm" />
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-brand-navy hover:border-brand-amber">
            <Paperclip className="size-4" aria-hidden /> {t("Attachments (optional)")}
            <input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4,video/quicktime,video/webm" className="sr-only" onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
          </label>
          {(files.length > 0 || uploading > 0) && (
            <ul className="flex flex-wrap gap-1.5">
              {files.map((f) => (
                <li key={f.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pe-1 ps-2.5 text-xs text-slate-700">
                  <bdi className="max-w-36 truncate">{f.filename}</bdi>
                  <button type="button" aria-label={t("Remove {name}", { name: f.filename })} onClick={() => setFiles(files.filter((x) => x.id !== f.id))} className="rounded-full p-0.5 hover:bg-slate-200"><X className="size-3" aria-hidden /></button>
                </li>
              ))}
              {uploading > 0 && <li className="inline-flex items-center gap-1 text-xs text-slate-500"><Loader2 className="size-3 animate-spin" aria-hidden />{t("Uploading…")}</li>}
            </ul>
          )}
          {error && <p className="text-xs text-red-700">{t(error)}</p>}
          <button type="button" disabled={busy || text.trim().length < 10} onClick={() => void submit()} className="h-10 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white disabled:opacity-50">{t("Submit complaint")}</button>
        </div>
      )}
    </section>
  );
}

function Reply({ complaint: c, onSent }: { complaint: Complaint; onSent: () => void }) {
  const t = useT();
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<ImplFile[]>([]);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!body.trim()) return;
    setBusy(true);
    try {
      await respondToComplaint(c.id, body.trim(), files.map((f) => f.id));
      setBody("");
      setFiles([]);
      onSent();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 space-y-2">
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={4000} placeholder={t("Your response")} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm" />
      <button type="button" disabled={busy || !body.trim()} onClick={() => void send()} className="h-9 rounded-lg bg-brand-navy px-3 text-xs font-semibold text-white disabled:opacity-50">{t("Send")}</button>
    </div>
  );
}
