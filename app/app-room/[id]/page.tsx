import { Suspense } from "react";
import { AppRoom } from "@/components/collections/AppRoom";

type Params = Promise<{ id: string }>;

/** The mobile app's 3D room (opened in its browser view): a collection's furnished room, full screen, nothing else. */
export default function AppRoomPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={null}>
      <Room params={params} />
    </Suspense>
  );
}

async function Room({ params }: { params: Params }) {
  const { id } = await params;
  return <AppRoom key={id} id={id} />;
}
