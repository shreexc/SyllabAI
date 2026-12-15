import { Suspense } from "react";
import { TeacherPreparationPage } from "@/components/preparation/TeacherPreparationPage";

export default function TeacherPrepareRoute() {
  return (
    <Suspense fallback={<main className="preparation-page"><p className="preparation-inline-status">Loading preparation workflow…</p></main>}>
      <TeacherPreparationPage />
    </Suspense>
  );
}
