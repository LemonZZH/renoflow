import { useModel } from '@umijs/max';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type Audit,
  api,
  type Detail,
  type Draft,
  type Lead,
  listProjectDetails,
  type Project,
} from '@/services/api';

const STAFF_ROLES = new Set([
  'company_admin',
  'project_manager',
  'designer',
  'staff',
]);

type SliceKey = 'details' | 'drafts' | 'audits';

export interface WorkspaceState {
  leads: Lead[];
  projects: Project[];
  drafts: Draft[];
  audits: Audit[];
  details: Detail[];
  loading: boolean;
  error: string;
  refresh: () => void;
  revision: number;
  ensureDetails: () => Promise<void>;
  ensureDrafts: () => Promise<void>;
  ensureAudits: () => Promise<void>;
}

export default function useWorkspace(): WorkspaceState {
  const { initialState } = useModel('@@initialState');
  const [data, setData] = useState({
    leads: [] as Lead[],
    projects: [] as Project[],
    drafts: [] as Draft[],
    audits: [] as Audit[],
    details: [] as Detail[],
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  const loadedRevRef = useRef<Record<SliceKey, number>>({
    details: -1,
    drafts: -1,
    audits: -1,
  });
  const inflightRef = useRef<Record<SliceKey, boolean>>({
    details: false,
    drafts: false,
    audits: false,
  });

  const user = initialState?.currentUser;
  const token = initialState?.token;
  const isStaff = Boolean(token && user && STAFF_ROLES.has(user.role));

  const refresh = useCallback(() => {
    loadedRevRef.current = { details: -1, drafts: -1, audits: -1 };
    setRevision((v) => v + 1);
  }, []);

  // Load only lightweight base lists (/leads & /projects) eagerly;
  // heavy slices (details / drafts / audits) load on demand per route.
  useEffect(() => {
    let active = true;
    loadedRevRef.current = { details: -1, drafts: -1, audits: -1 };
    inflightRef.current = { details: false, drafts: false, audits: false };

    if (!isStaff || !token) {
      setData({ leads: [], projects: [], drafts: [], audits: [], details: [] });
      return;
    }

    setLoading(true);
    setError('');
    (async () => {
      try {
        const [leads, projects] = await Promise.all([
          api<Lead[]>('/leads', token),
          api<Project[]>('/projects', token),
        ]);
        if (active) {
          setData((prev) => ({
            ...prev,
            leads,
            projects,
          }));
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
  }, [isStaff, token, revision]);

  const ensureDetails = useCallback(async () => {
    if (!isStaff || !token) return;
    if (loadedRevRef.current.details === revision || inflightRef.current.details) {
      return;
    }
    inflightRef.current.details = true;
    try {
      const details = await listProjectDetails(token);
      loadedRevRef.current.details = revision;
      setData((prev) => ({ ...prev, details }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inflightRef.current.details = false;
    }
  }, [isStaff, token, revision]);

  const ensureDrafts = useCallback(async () => {
    if (!isStaff || !token) return;
    if (loadedRevRef.current.drafts === revision || inflightRef.current.drafts) {
      return;
    }
    inflightRef.current.drafts = true;
    try {
      const drafts = await api<Draft[]>('/marketing-drafts', token);
      loadedRevRef.current.drafts = revision;
      setData((prev) => ({ ...prev, drafts }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inflightRef.current.drafts = false;
    }
  }, [isStaff, token, revision]);

  const ensureAudits = useCallback(async () => {
    if (!isStaff || !token) return;
    if (loadedRevRef.current.audits === revision || inflightRef.current.audits) {
      return;
    }
    inflightRef.current.audits = true;
    try {
      const audits = await api<Audit[]>('/audit-events', token);
      loadedRevRef.current.audits = revision;
      setData((prev) => ({ ...prev, audits }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inflightRef.current.audits = false;
    }
  }, [isStaff, token, revision]);

  return {
    ...data,
    loading,
    error,
    refresh,
    revision,
    ensureDetails,
    ensureDrafts,
    ensureAudits,
  };
}
