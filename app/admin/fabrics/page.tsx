import { AdminGate } from "@/components/admin/AdminConsole";
import { AdminFabrics } from "@/components/admin/AdminFabrics";

export default function Page() {
  return <AdminGate>{(call) => <AdminFabrics call={call} />}</AdminGate>;
}
