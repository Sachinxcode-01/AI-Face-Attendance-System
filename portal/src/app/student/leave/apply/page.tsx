import { Suspense } from 'react';
import { StudentLeaveApplyView } from '@/features/student/leave/components/StudentLeaveApplyView';

export default function StudentLeaveApplyPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-gray-400">Loading leave application…</div>}>
      <StudentLeaveApplyView />
    </Suspense>
  );
}
