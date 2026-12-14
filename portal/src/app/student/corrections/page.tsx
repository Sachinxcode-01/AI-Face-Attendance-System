import { Suspense } from 'react';
import { StudentCorrectionsView } from '@/features/student/corrections/components/StudentCorrectionsView';

export default function StudentCorrectionsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-gray-400">Loading correction requests…</div>}>
      <StudentCorrectionsView />
    </Suspense>
  );
}
