import { Suspense } from "react";
import { CollectionDetailPage } from "@/components/collections/CollectionDetailPage";

type Params = Promise<{ id: string }>;

// cacheComponents: `params` is runtime data, so it is read inside the Suspense boundary.
export default function CollectionPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={null}>
      <Collection params={params} />
    </Suspense>
  );
}

async function Collection({ params }: { params: Params }) {
  const { id } = await params;
  return <CollectionDetailPage key={id} id={id} />;
}
