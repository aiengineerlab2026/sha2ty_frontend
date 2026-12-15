import { Suspense } from "react";
import { AppModel } from "@/components/home/AppModel";

type Params = Promise<{ id: string }>;

/** The mobile app's 3D view of a catalogue model (opened in its browser view): the viewer, nothing else. */
export default function AppModelPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={null}>
      <Model params={params} />
    </Suspense>
  );
}

async function Model({ params }: { params: Params }) {
  const { id } = await params;
  return <AppModel key={id} id={id} />;
}
