// Official Ant Design Pro access convention. Only server-verified auth/me roles are used.
import type { InitialState } from './services/session';
export default function access(state: InitialState | undefined) {
  return {
    canCompany:
      !!state?.currentUser &&
      ['company_admin', 'project_manager', 'designer', 'staff'].includes(
        state.currentUser.role,
      ),
    canManageStaff: state?.currentUser?.role === 'company_admin',
    canCustomer: state?.currentUser?.role === 'customer',
  };
}
