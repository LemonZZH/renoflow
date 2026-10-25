import { history, useModel } from '@umijs/max';
import { App } from 'antd';
import { useEffect } from 'react';
import { api, type User } from '@/services/api';
export default function SessionEvents({
  children,
}: {
  children: React.ReactNode;
}) {
  const { initialState, setInitialState } = useModel('@@initialState');
  const { message } = App.useApp();
  useEffect(() => {
    const expire = (event: Event) => {
      const token = (event as CustomEvent).detail;
      if (token && token !== initialState?.token) return;
      localStorage.removeItem('renoflow_' + initialState?.mode);
      setInitialState({ mode: initialState?.mode || 'admin' });
      if (history.location.pathname !== '/login') {
        message.warning('登录已失效，请重新进入演示。');
        history.replace(
          '/login?mode=' +
            initialState?.mode +
            '&redirect=' +
            encodeURIComponent(history.location.pathname),
        );
      }
    };
    const refresh = async () => {
      if (!initialState?.token) return;
      try {
        const currentUser = await api<User>('/auth/me', initialState.token);
        if (currentUser.role !== initialState.currentUser?.role)
          setInitialState((s) => ({ ...s!, currentUser }));
      } catch {}
    };
    window.addEventListener('renoflow:session-expired', expire);
    window.addEventListener('renoflow:refresh-identity', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('renoflow:session-expired', expire);
      window.removeEventListener('renoflow:refresh-identity', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [initialState?.token, initialState?.currentUser?.role]);
  return children;
}
