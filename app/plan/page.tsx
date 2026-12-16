import { PlanGate } from "@/components/plan/PlanGate";

/** `linked`: opened on a room from its link (?plan=), known on the server too, so the page never renders the
 * start screen (create a room) first and then swaps it for the room. Keyed by the room: the page is kept between visits,
 * and another room must not open showing the last one. */
export default async function PlanPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { plan } = await searchParams;
  return <PlanGate key={String(plan ?? "")} linked={Boolean(plan)} />;
}
