import { api, type Session, type User } from './api';
export type Mode = 'admin' | 'customer';
export type InitialState = {
  navCollapsed?: boolean;
  currentUser?: User;
  token?: string;
  mode: Mode;
};
export const modeForPath = (path: string): Mode =>
  path.startsWith('/customer') ? 'customer' : 'admin';
export function savedSession(mode: Mode): Session | undefined {
  try {
    return (
      JSON.parse(localStorage.getItem('renoflow_' + mode) || 'null') ||
      undefined
    );
  } catch {
    return undefined;
  }
}
export function safeRedirect(value: string | null, mode: Mode) {
  if (
    !value ||
    !value.startsWith('/') ||
    value.includes('\\') ||
    /[\x00-\x1f]/.test(value) ||
    value.startsWith('//') ||
    value.startsWith('/login')
  )
    return mode === 'customer' ? '/customer' : '/overview';
  return value;
}
export async function verify(mode: Mode): Promise<InitialState> {
  const navCollapsed = typeof window !== 'undefined' && window.innerWidth < 992;
  const token = savedSession(mode)?.access_token;
  if (!token) return { mode, navCollapsed };
  try {
    return {
      mode,
      token,
      navCollapsed,
      currentUser: await api<User>('/auth/me', token),
    };
  } catch {
    localStorage.removeItem('renoflow_' + mode);
    return { mode, navCollapsed };
  }
}
export function changeMode(mode: Mode) {
  window.location.assign(mode === 'customer' ? '/customer' : '/overview');
}
export function logout(mode: Mode) {
  localStorage.removeItem('renoflow_' + mode);
  window.location.assign('/login?mode=' + mode);
}
