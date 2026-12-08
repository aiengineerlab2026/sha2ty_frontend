"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useT } from "@/lib/i18n";
import { decideProposal, type Proposal } from "@/lib/tasks";
import { DesignSpecView } from "../DesignSpecView";

/** Changes vendors proposed to the model: the customer accepts or rejects a pending one while bidding is open. */
export function Proposals({ proposals, mine, open, busy, name, act }: { proposals: Proposal[]; mine: boolean; open: boolean; busy: boolean; name: (vendorId: string) => string; act: (work: () => Promise<unknown>) => Promise<boolean> }) {
  const t = useT();
  const [shown, setShown] = useState<string | null>(null); // the one opened in 3D
  if (!proposals.length) return null;
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-bold text-brand-navy">
        {mine ? t("Proposed changes") : t("Your proposals")}
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-600">{proposals.length}</span>
      </h2>
      <ol className="space-y-3">
        {proposals.map((p) => (
          <li key={p.id}>
            <ProposalCard proposal={p} vendorName={mine ? name(p.vendor_id) : t("Your proposal")} open={shown === p.id} onToggle={() => setShown((v) => (v === p.id ? null : p.id))}>
              {mine && open && p.status === "pending" && (
                <>
                  <button type="button" disabled={busy} onClick={() => window.confirm(t("Accept this change? It becomes your design's latest version and what every vendor bids on.")) && void act(() => decideProposal(p.id, true))} className="rounded-lg bg-brand-amber px-3 py-1 font-semibold text-brand-navy disabled:opacity-60">{t("Accept change")}</button>
                  <button type="button" disabled={busy} onClick={() => void act(() => decideProposal(p.id, false))} className="rounded-lg border border-slate-200 px-3 py-1 font-semibold text-slate-600 disabled:opacity-60">{t("Reject")}</button>
                </>
              )}
            </ProposalCard>
          </li>
        ))}
      </ol>
    </section>
  );
}

const PROPOSAL_TONE: Record<Proposal["status"], string> = {
  pending: "bg-amber-50 text-amber-800",
  accepted: "bg-emerald-50 text-emerald-700",
  rejected: "bg-slate-100 text-slate-500",
};
const PROPOSAL_STATUS: Record<Proposal["status"], string> = { pending: "Waiting for the customer", accepted: "Accepted", rejected: "Rejected" };

/** One proposed change: who, why, its status, and the proposed model in full (3D, size, materials) on demand. */
function ProposalCard({ proposal, vendorName, open, onToggle, children }: { proposal: Proposal; vendorName: string; open: boolean; onToggle: () => void; children?: ReactNode }) {
  const t = useT();
  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-start gap-3">
        {proposal.thumbnail_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={proposal.thumbnail_url} alt="" className="size-16 shrink-0 rounded-lg border border-slate-200 bg-slate-50 object-contain" />
        )}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <Link href={`/vendors/${proposal.vendor_id}`} className="font-semibold text-brand-navy hover:underline">{vendorName}</Link>
            <span className={`rounded-full px-2 py-0.5 text-xs ${PROPOSAL_TONE[proposal.status]}`}>{t(PROPOSAL_STATUS[proposal.status])}</span>
            <span className="text-xs text-slate-400">{new Date(proposal.created_at).toLocaleDateString()}</span>
          </p>
          {proposal.note && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{proposal.note}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button type="button" onClick={onToggle} aria-expanded={open} className="rounded-lg border border-slate-200 px-3 py-1 font-semibold text-brand-navy hover:bg-slate-50">
          {open ? t("Hide the proposed model") : t("View the proposed model")}
        </button>
        {children}
      </div>
      {open && <DesignSpecView spec={proposal.spec} download />}
    </div>
  );
}
