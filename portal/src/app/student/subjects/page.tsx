import { Suspense } from 'react';
import { StudentSubjectsView } from '@/features/student/subjects/components/StudentSubjectsView';

export default function StudentSubjectsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-gray-400">Loading registered subjects…</div>}>
      <StudentSubjectsView />
    </Suspense>
  );
}
