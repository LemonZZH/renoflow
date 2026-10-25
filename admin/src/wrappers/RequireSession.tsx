import { history, Outlet, useLocation, useModel } from '@umijs/max';
import { useEffect } from 'react';
import SessionEvents from '@/components/SessionEvents';
import Forbidden from '@/pages/Forbidden';
export default function RequireSession() {
  const { initialState } = useModel('@@initialState');
  const location = useLocation();
  const user = initialState?.currentUser;
  useEffect(() => {
    if (!user)
      history.replace(
        '/login?redirect=' +
          encodeURIComponent(location.pathname + location.search),
      );
  }, [user, location.pathname]);
  if (!user) return null;
  const customerRoute = location.pathname.startsWith('/customer');
  const permitted = customerRoute
    ? user.role === 'customer'
    : ['company_admin', 'staff'].includes(user.role);
  return (
    <SessionEvents>
      {permitted ? <Outlet /> : <Forbidden customer={customerRoute} />}
    </SessionEvents>
  );
}
