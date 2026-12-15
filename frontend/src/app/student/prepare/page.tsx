import { Suspense } from "react";
import { StudentPreparationPage } from "@/components/preparation/StudentPreparationPage";

export default function StudentPrepareRoute() {
  return (
    <Suspense fallback={<main className="preparation-page"><p className="preparation-inline-status">Loading preparation workflow…</p></main>}>
      <StudentPreparationPage />
    </Suspense>
  );
}
