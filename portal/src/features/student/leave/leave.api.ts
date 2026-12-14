import { api } from '@/lib/api';

export const studentLeaveApi = {
  list: (email: string, signal?: AbortSignal) => api.leave.student(email, signal),
  apply: (data: {
    user_id: string;
    reason: string;
    start_date: string;
    end_date: string;
    category?: string;
    document_url?: string;
    document_name?: string;
    save_as_draft?: boolean;
  }) => api.leave.apply(data),
  update: (
    leaveId: string,
    data: {
      reason?: string;
      start_date?: string;
      end_date?: string;
      category?: string;
      document_url?: string;
      document_name?: string;
      submit?: boolean;
    }
  ) => api.leave.update(leaveId, data),
  previewSessions: (startDate: string, endDate: string) => api.leave.previewSessions(startDate, endDate),
  uploadDocument: (formData: FormData) => api.leave.uploadDocument(formData),
  withdraw: (leaveId: string) => api.leave.withdraw(leaveId),
};
