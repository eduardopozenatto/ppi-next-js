import { Suspense } from "react";
import { AdminGate } from "@/components/layout/AdminGate";
import { ManageCalendarEditor } from "../../approvals/ManageCalendarEditor";

export default function ManageCalendarPage() {
  return <AdminGate><Suspense><ManageCalendarEditor /></Suspense></AdminGate>;
}
