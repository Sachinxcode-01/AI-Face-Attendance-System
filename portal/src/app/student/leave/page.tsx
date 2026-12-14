import { Suspense } from 'react';
import { StudentLeaveListView } from '@/features/student/leave/components/StudentLeaveListView';

export default function StudentLeavePage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-gray-400">Loading leave requests…</div>}>
      <StudentLeaveListView />
    </Suspense>
  );
}
