import { api, patch, post } from './core';

export type StaffRole =
  | 'company_admin'
  | 'project_manager'
  | 'designer'
  | 'staff';
export type User = {
  id: string;
  name: string;
  real_name?: string | null;
  job_title?: string | null;
  phone?: string | null;
  email?: string | null;
  role: string;
  organization_id: string;
};
export type Staff = User & {
  login_name: string | null;
  is_active: boolean;
  created_at: string;
  updated_at?: string | null;
};
export type UserPermissionItem = {
  key: string;
  label: string;
  allowed: boolean;
};
export type UserAccessScope = {
  viewer_role: string;
  viewer_role_label: string;
  can_view_real_name: boolean;
  contact_access: 'full' | 'masked' | 'hidden';
  can_view_audit_logs: boolean;
};
export type DirectoryUser = {
  id: string;
  name: string;
  real_name: string | null;
  role: string;
  role_label: string;
  job_title: string | null;
  phone: string | null;
  email: string | null;
  is_active: boolean;
  created_at: string | null;
  permissions: UserPermissionItem[];
  access_scope: UserAccessScope;
};
export type UserProfileAuditItem = {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  trace_id: string | null;
  created_at: string;
  detail: Record<string, unknown>;
};
export type UserProfileDetail = DirectoryUser & {
  recent_audits: UserProfileAuditItem[];
  audit_restricted_reason: string | null;
};
export type Session = { access_token: string; user: User };
export type DemoSession = Session & { sandbox_id: string };

export const listDirectory = (token: string, params?: { role?: string; q?: string }) => {
  const qs = new URLSearchParams();
  if (params?.role) qs.set('role', params.role);
  if (params?.q) qs.set('q', params.q);
  const query = qs.toString();
  return api<DirectoryUser[]>('/directory' + (query ? '?' + query : ''), token);
};
export const getUserProfile = (token: string, userId: string) =>
  api<UserProfileDetail>('/users/' + encodeURIComponent(userId) + '/profile', token);
export const listStaff = (token: string) => api<Staff[]>('/staff', token);
export const createStaff = (
  token: string,
  data: {
    login: string;
    password: string;
    name: string;
    real_name?: string;
    job_title?: string;
    phone?: string;
    email?: string;
    role?: StaffRole;
  },
) => post<Staff>('/staff', token, data);
export const changeStaffPassword = (
  token: string,
  id: string,
  data: { password: string },
) => patch<Staff>('/staff/' + id + '/password', token, data);
export const setStaffStatus = (token: string, id: string, is_active: boolean) =>
  patch<Staff>('/staff/' + id + '/status', token, { active: is_active });
