import { Suspense } from 'react';
import { StudentCalculatorView } from '@/features/student/calculator/components/StudentCalculatorView';

export default function StudentCalculatorPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-gray-400">Loading attendance planner…</div>}>
      <StudentCalculatorView />
    </Suspense>
  );
}
