"use client";
import { useApi } from "@/components/ui";

/** The report-card parts for a class and subject: the subject's own parts first, then the grading systems'. */
export function usePartsFor(classId: string, subjectId: string) {
  const { data: schemes } = useApi<{ id: string; name: string; grading_components: { id: string; name: string }[] }[]>("/api/school/grading");
  const { data: own } = useApi<{ subject: string; class_name: string; own_parts: { id: string; name: string }[] | null }>(
    classId && subjectId ? `/api/results/subject-parts?class_group_id=${classId}&subject_id=${subjectId}` : null, [classId, subjectId]);
  const data = [
    ...(own?.own_parts ?? []).map(c => ({ id: c.id, name: `${own?.subject} (${own?.class_name}): ${c.name}` })),
    ...(schemes ?? []).flatMap(sc => sc.grading_components.map(c => ({ id: c.id, name: `${sc.name}: ${c.name}` })))
  ];
  return { data };
}
