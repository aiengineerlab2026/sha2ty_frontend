import { API, apiFetch } from "@/lib/api";
import { supabase } from "@/lib/supabase/client";

/** The implementation workflow after a bid is accepted (backend supabase/implementation.sql, api/implementation.py).
 * Every change is a call to the backend, which runs the database's validated transition; nothing here decides. */

export type MilestoneNo = 1 | 2 | 3 | 4;
export type PaymentState = "not_required" | "awaiting" | "submitted" | "partial" | "confirmed" | "disputed" | "resolved";
export type Party = "customer" | "vendor";

export interface PaymentMethod {
  id: string;
  vendor_id?: string;
  kind: "bank_transfer" | "instapay" | "vodafone_cash";
  /** InstaPay's mobile, or the Vodafone Cash wallet number (vendor_branding_payments.sql). */
  label: string;
  bank_name: string | null;
  account_holder: string | null;
  account_number: string | null;
  iban: string | null;
  instapay_mobile: string | null;
  instapay_ipa: string | null;
  is_active?: boolean;
  is_preferred?: boolean;
  preferred?: boolean;
}

export interface Summary {
  milestone: MilestoneNo;
  status: "active" | "paused" | "completed" | "cancelled";
  progress: number;
  total: number;
  initial_amount: number;
  remaining_amount: number;
  confirmed: number;
  outstanding: number;
  initial_status: PaymentState;
  remaining_status: PaymentState;
  customer_next: string | null;
  vendor_next: string | null;
  open_complaints: number;
  revision: number;
  updated_at: string;
}

export interface ImplFile { id: string; uploader_role: Party | "admin"; filename: string; content_type: string; size_bytes: number; linked_type: string | null; linked_id: string | null; created_at: string; url: string }
export interface Payment { id: string; kind: "initial" | "remaining"; amount: number; method: PaymentMethod; reference: string; note: string; status: "submitted" | "confirmed" | "disputed" | "voided"; submitted_at: string; decided_role: "vendor" | "admin" | null; decision_note: string; decided_at: string | null }
export interface Record_ { id: string; kind?: string; note: string; created_at: string; progress?: number; delivery_date?: string | null; arrangements?: string; tracking?: string }
export interface ReviewAttempt { id: string; attempt: number; status: "awaiting_submission" | "pending" | "approved" | "corrections"; vendor_note: string; submitted_at: string | null; customer_note: string; decided_at: string | null; created_at: string }
export interface ComplaintResponse { id: string; author_role: Party | "admin"; body: string; status_change: ComplaintStatus | null; created_at: string; files?: ImplFile[] }
export type ComplaintStatus = "open" | "under_review" | "awaiting_response" | "resolved" | "closed";
export type ComplaintCategory = "payment" | "materials" | "delay" | "quality" | "delivery" | "other";
export interface Complaint {
  id: string;
  milestone: number;
  category: ComplaintCategory;
  description: string;
  raised_role: Party;
  status: ComplaintStatus;
  created_at: string;
  updated_at: string;
  responses: ComplaintResponse[];
  files?: ImplFile[];
  task?: { title: string; status?: string };
  task_id?: string;
}
export interface ImplEvent { id: number; actor_role: Party | "admin" | "system"; action: string; milestone: number | null; data: Record<string, unknown>; created_at: string }

export interface Agreement {
  task_id: string;
  bid_id: string;
  vendor_id: string;
  customer_id: string;
  currency: string;
  total: number;
  initial_amount: number;
  remaining_amount: number;
  material_provider: "vendor" | "customer" | "shared";
  material_days: number;
  implementation_days: number;
  delivery_days: number;
  design_version_id: string | null;
  bid_snapshot: Record<string, unknown> & { delivery_terms?: string; remaining_payment_terms?: string; warranty?: string; installation?: boolean | null; material?: string; fabric?: string; note?: string; initial_payment_type?: string; initial_payment_value?: number; quantity?: number; price?: number; price_basis?: string };
  payment_instructions: PaymentMethod[];
  accepted_at: string;
}

export interface Workflow {
  milestone: MilestoneNo;
  status: Summary["status"];
  initial_status: PaymentState;
  remaining_status: PaymentState;
  materials_ready_at: string | null;
  customer_materials_at: string | null;
  vendor_received_materials_at: string | null;
  execution_started_at: string | null;
  progress: number;
  delivery_date: string | null;
  delivery_arrangements: string;
  delivery_tracking: string;
  dispatched_at: string | null;
  delivered_at: string | null;
  received_at: string | null;
  completed_at: string | null;
  paused_reason: string | null;
  cancel_reason: string | null;
  revision: number;
}

export interface Implementation {
  role: Party | "admin";
  agreement: Agreement;
  workflow: Workflow;
  milestones: { n: MilestoneNo; kind: string; status: "upcoming" | "active" | "completed"; started_at: string | null; completed_at: string | null }[];
  payments: Payment[];
  materials: Record_[];
  progress: Record_[];
  reviews: ReviewAttempt[];
  deliveries: Record_[];
  complaints: Complaint[];
  events: ImplEvent[];
  files: ImplFile[];
  summary: Summary;
}

export type ActionPayload = Partial<{ amount: number; method_id: string; reference: string; note: string; files: string[]; payment_id: string; progress: number; delivery_date: string; arrangements: string; tracking: string; decision: "confirm" | "void" }>;

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(path, { ...init, headers: init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : undefined });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof json.detail === "string" ? json.detail : Array.isArray(json.detail) ? json.detail.map((d: { msg?: string }) => d.msg).join(" ") : `Request failed (${response.status}).`);
  return json as T;
}

/** A private file's signed link (absolute: the backend's origin). */
export const fileHref = (f: Pick<ImplFile, "url">) => (f.url.startsWith("http") ? f.url : `${API}${f.url}`);

export const loadImplementation = (taskId: string) => call<Implementation>(`/api/tasks/${taskId}/implementation`);

/** One milestone action. `key` makes a retry safe (the first answer comes back, nothing is done twice); `revision`
 * refuses it when the page is out of date. */
export const implAction = (taskId: string, action: string, payload: ActionPayload, key: string, revision?: number) =>
  call<{ summary: Summary }>(`/api/tasks/${taskId}/implementation/actions`, { method: "POST", body: JSON.stringify({ action, payload, key, revision }) });

export async function uploadEvidence(taskId: string, file: File): Promise<ImplFile> {
  const body = new FormData();
  body.append("file", file);
  return call<ImplFile>(`/api/tasks/${taskId}/implementation/files`, { method: "POST", body });
}

export const listTaskComplaints = (taskId: string) => call<{ complaints: Complaint[] }>(`/api/tasks/${taskId}/complaints`);

export const raiseComplaint = (taskId: string, category: ComplaintCategory, description: string, files: string[], key: string) =>
  call<{ complaint: string }>(`/api/tasks/${taskId}/complaints`, { method: "POST", body: JSON.stringify({ category, description, files, key }) });

export const respondToComplaint = (complaintId: string, body: string, files: string[]) =>
  call<{ status: ComplaintStatus }>(`/api/complaints/${complaintId}/responses`, { method: "POST", body: JSON.stringify({ body, files }) });

/** A fresh idempotency key for one click (kept while the form is retried). */
export const actionKey = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, "");

/** Lists: each request with an agreement the person is part of, with its summary. */
export async function mySummaries(): Promise<Record<string, Summary>> {
  const { data, error } = await supabase().rpc("my_implementation_summaries");
  if (error) return {}; // before implementation.sql: no workflow yet
  return Object.fromEntries(((data ?? []) as { task_id: string; summary: Summary }[]).map((r) => [r.task_id, r.summary]));
}

// ---- the vendor's payment methods (private; row-level security: their own only) ----

export async function myPaymentMethods(): Promise<PaymentMethod[]> {
  const { data, error } = await supabase().from("vendor_payment_methods").select("*").order("created_at");
  if (error) throw new Error(error.message);
  return (data ?? []) as PaymentMethod[];
}

/** Untranslated names of the payment kinds (callers translate). */
export const KIND_NAME = { bank_transfer: "Bank transfer", instapay: "InstaPay", vodafone_cash: "Vodafone Cash" } as const;

export type PaymentMethodInput = Pick<PaymentMethod, "kind" | "label" | "bank_name" | "account_holder" | "account_number" | "iban" | "instapay_mobile" | "instapay_ipa"> & { is_preferred?: boolean };

export async function savePaymentMethod(input: PaymentMethodInput, id?: string) {
  const row = { ...input, updated_at: new Date().toISOString() };
  const query = id ? supabase().from("vendor_payment_methods").update(row).eq("id", id) : supabase().from("vendor_payment_methods").insert(input);
  const { error } = await query;
  if (error) throw new Error(error.message.includes("check constraint") ? "Check the details: a bank account needs the bank, the holder and an account number or IBAN; InstaPay needs a mobile number or an address ending in @instapay; Vodafone Cash needs a Vodafone number (010…)." : error.message);
}

export async function setPaymentMethodState(id: string, patch: { is_active?: boolean; is_preferred?: boolean }) {
  const { error } = await supabase().from("vendor_payment_methods").update({ ...patch, ...(patch.is_active === false ? { is_preferred: false } : {}), updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(error.message);
}

// ---- notifications (the bell) ----

export interface AppNotification { id: string; task_id: string | null; kind: string; data: Record<string, unknown>; created_at: string; read_at: string | null; task?: { title: string } | null }

export async function myNotifications(): Promise<AppNotification[]> {
  const { data, error } = await supabase().from("user_notifications").select("*, task:freelance_tasks(title)").is("read_at", null).order("created_at", { ascending: false }).limit(30);
  if (error) return [];
  return (data ?? []) as AppNotification[];
}

export async function markNotificationsRead(ids: string[]) {
  if (!ids.length) return;
  await supabase().from("user_notifications").update({ read_at: new Date().toISOString() }).in("id", ids);
}

/** What a notification says, for its kind (strings translated by the caller). */
export const NOTIFICATION_TEXT: Record<string, string> = {
  bid_accepted: "Your bid was accepted",
  payment_submitted: "A payment was reported: confirm whether you received it",
  payment_confirmed: "The vendor confirmed your payment",
  payment_disputed: "The vendor did not find your payment",
  payment_resolved: "An admin settled a payment",
  materials_ready: "Materials are ready",
  materials_provided: "The customer provided the materials",
  materials_received: "The vendor received your materials",
  execution_can_start: "Initial payment and materials are done: start the work",
  execution_started: "The work started",
  progress: "New progress update",
  milestone_completed: "A milestone was completed",
  review_required: "The product is ready for your review",
  corrections_requested: "The customer asked for corrections",
  product_approved: "The customer approved the product",
  delivery_scheduled: "Delivery was scheduled",
  dispatched: "Your order is on its way",
  delivered: "The vendor marked your order delivered",
  delivery_confirmed: "The customer confirmed receiving the product",
  completed: "The request is completed",
  complaint_opened: "A complaint was raised",
  complaint_updated: "A complaint was updated",
  admin_pause: "An admin paused the request",
  admin_resume: "An admin resumed the request",
  admin_cancel: "An admin cancelled the agreement",
  admin_resolve_payments: "An admin settled the payments",
};

/** Where a request with an agreement stands, in a few words for lists, and what the person must do (null: nothing). */
export const MILESTONE_TITLE: Record<number, string> = { 1: "Initial payment and materials", 2: "Making", 3: "Product review", 4: "Delivery" };
export const NEXT_SHORT: Record<string, string> = {
  pay_initial: "Pay the initial payment", provide_materials: "Confirm the materials you provide", review_product: "Review the finished product",
  confirm_received: "Confirm receipt", pay_remaining: "Pay the remaining amount", confirm_payment: "Confirm a payment",
  prepare_materials: "Prepare the materials", materials_received: "Confirm receiving materials", start_execution: "Start the work",
  update_progress: "Post progress", submit_review: "Send the product for review", schedule_delivery: "Schedule delivery", dispatch: "Dispatch the product",
};
export function stage(s: Summary, as: Party): { label: string; action: string | null; waiting: string | null; percent: number } {
  const percent = s.status === "completed" ? 100 : Math.round((s.milestone - 1) * 25 + (s.milestone === 2 ? s.progress * 0.25 : 0));
  const label = s.status === "completed" ? "Completed" : s.status === "cancelled" ? "Cancelled" : s.status === "paused" ? "Paused by an admin" : MILESTONE_TITLE[s.milestone];
  const mine = as === "customer" ? s.customer_next : s.vendor_next;
  const theirs = as === "customer" ? s.vendor_next : s.customer_next;
  return { label, action: s.status === "active" && mine ? NEXT_SHORT[mine] ?? mine : null, waiting: s.status === "active" && !mine && theirs ? (as === "customer" ? "Waiting for the vendor" : "Waiting for the customer") : null, percent };
}
