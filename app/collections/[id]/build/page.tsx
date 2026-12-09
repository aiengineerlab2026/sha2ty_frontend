import { Suspense } from "react";
import { CollectionBuild } from "@/components/collections/CollectionBuild";

type Params = Promise<{ id: string }>;
type Search = Promise<{ job?: string }>;

// /collections/<id>/build?job=<job id>: review the furniture found in photos, then follow its generation.
export default function BuildPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  return (
    <Suspense fallback={null}>
      <Build params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Build({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [{ id }, { job }] = await Promise.all([params, searchParams]);
  return <CollectionBuild key={`${id}:${job}`} id={id} jobId={job ?? ""} />;
}
