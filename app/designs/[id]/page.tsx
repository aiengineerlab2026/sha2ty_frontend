import { Suspense } from "react";
import { LoadingModel } from "@/components/three/LoadingModel";
import { DesignEditor } from "@/components/designs/DesignEditor";

type Params = Promise<{ id: string }>;
type Search = Promise<{ model?: string }>;

// cacheComponents: `params` is runtime data, so it is read inside the Suspense boundary.
// The editor is keyed by the model too: the page is kept between visits, and every new design has the same id ("new"),
// so without it the next model opened in the last one's editor.
// /designs/new?model=<catalogue id>: choosing a listing saves a draft, then the editor opens on it.
export default function DesignPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  return (
    <Suspense fallback={<LoadingModel className="min-h-dvh" />}>
      <Design params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Design({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [{ id }, { model }] = await Promise.all([params, searchParams]);
  return <DesignEditor key={`${id} ${model ?? ""}`} id={id} model={model} />;
}
