import { api } from '@/lib/api';

export const usersAdminApi = {
  list: (params: Record<string, string | number>) => api.admin.users(params),
  detail: (id: string) => api.admin.userDetail(id),
  create: (data: Record<string, unknown>) => api.admin.createUser(data),
  patchProfile: (id: string, data: Record<string, unknown>) => api.admin.patchUserProfile(id, data),
  invite: (id: string) => api.admin.inviteUser(id),
  suspend: (id: string, reason: string) => api.admin.suspendUser(id, reason),
  reactivate: (id: string, reason?: string, academicOverride?: Record<string, string>) =>
    api.admin.reactivateUser(id, reason, academicOverride),
  archive: (id: string, reason?: string) => api.admin.archiveUser(id, reason),
  restore: (id: string) => api.admin.restoreUser(id),
  remove: (id: string) => api.admin.deleteUser(id),
  transfer: (id: string, data: { department?: string; course?: string; semester?: string; section?: string; academic_year?: string; effective_date?: string; reason?: string }) =>
    api.admin.transferUser(id, data),
  recovery: (id: string) => api.admin.recoveryRequest(id),
  sessions: (id: string) => api.admin.userSessions(id),
  revokeSession: (id: string, sessionId?: string, reason?: string) =>
    api.admin.revokeUserSession(id, sessionId, reason),
  assignRole: (id: string, data: Record<string, unknown>) => api.admin.assignUserRole(id, data),
  revokeRole: (id: string, data: Record<string, unknown>) => api.admin.revokeUserRole(id, data),
  bulkStatus: (ids: string[], status: 'active' | 'suspended' | 'archived', reason?: string) =>
    api.admin.bulkStatus(ids, status, reason),
  bulkUpdate: (data: Record<string, unknown>) => api.admin.bulkUpdateUsers(data),
  bulkArchive: (ids: string[], reason?: string) => api.admin.bulkArchiveUsers(ids, reason),
  bulkRestore: (ids: string[], reason?: string) => api.admin.bulkRestoreUsers(ids, reason),
  importPreview: (data: { users?: any[]; csv_text?: string; column_map?: Record<string, string>; default_role?: string }) =>
    api.admin.importPreview(data),
  importConfirm: (data: { users?: any[]; csv_text?: string; column_map?: Record<string, string>; default_role?: string; send_invites?: boolean }) =>
    api.admin.importConfirm(data),
  downloadTemplate: (type = 'student') => api.admin.downloadImportTemplate(type),
  exportUsers: (params: Record<string, string>, format: 'csv' | 'excel' = 'csv') =>
    api.admin.exportUsers(params, format),
};
