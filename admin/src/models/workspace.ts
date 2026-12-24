import { useModel } from '@umijs/max';
import { useCallback, useEffect, useState } from 'react';
import {
  type Audit,
  api,
  type Detail,
  type Draft,
  type Lead,
  type Project,
} from '@/services/api';
export default function useWorkspace() {
  const { initialState } = useModel('@@initialState');
  const [data, setData] = useState({
    leads: [] as Lead[],
    projects: [] as Project[],
    drafts: [] as Draft[],
    audits: [] as Audit[],
    details: [] as Detail[],
  });
  const [loading, setLoading] = useState(false),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((v) => v + 1), []);
  useEffect(() => {
    let active = true;
    const user = initialState?.currentUser,
      token = initialState?.token;
    if (
      !token ||
      !user ||
      !['company_admin', 'project_manager', 'designer', 'staff'].includes(
        user.role,
      )
    ) {
      setData({ leads: [], projects: [], drafts: [], audits: [], details: [] });
      return;
    }
    setLoading(true);
    setError('');
    (async () => {
      try {
        const [leads, projects, drafts, audits] = await Promise.all([
          api<Lead[]>('/leads', token),
          api<Project[]>('/projects', token),
          api<Draft[]>('/marketing-drafts', token),
          api<Audit[]>('/audit-events', token),
        ]);
        const rows = await Promise.allSettled(
          projects.map((p) => api<Detail>('/projects/' + p.id, token)),
        );
        if (active) {
          setData({
            leads,
            projects,
            drafts,
            audits,
            details: rows.flatMap((r) =>
              r.status === 'fulfilled' ? [r.value] : [],
            ),
          });
          if (rows.some((r) => r.status === 'rejected'))
            setError('部分项目暂未读取成功，请刷新重试。');
        }
      } catch (e) {
        if (active) setError((e as Error).message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [initialState?.token, initialState?.currentUser?.role, revision]);
  return { ...data, loading, error, refresh, revision };
}
