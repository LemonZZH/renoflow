import { ArrowRightOutlined, FolderOpenOutlined } from '@ant-design/icons';
import { Link, useModel } from '@umijs/max';
import { Alert, App, Button, Empty, Spin, Tag } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { api, label, type Project } from '@/services/api';
export function Status({ value }: { value: string }) {
  const color = [
    'approved',
    'done',
    'confirmed',
    'qualified',
    'published',
  ].includes(value)
    ? 'success'
    : ['needs_review', 'rejected'].includes(value)
      ? 'error'
      : ['completed', 'awaiting_customer', 'requested', 'new'].includes(value)
        ? 'warning'
        : undefined;
  return (
    <Tag variant="filled" color={color}>
      {label(value)}
    </Tag>
  );
}
export function Blank({
  text,
  action,
}: {
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <Empty description={text} image={Empty.PRESENTED_IMAGE_SIMPLE}>
      {action}
    </Empty>
  );
}
export function useJob() {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const { refresh } = useModel('workspace');
  const run = async (job: () => Promise<unknown>, success?: string) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      await job();
      refresh();
      if (success) message.success(success);
      return true;
    } catch (e) {
      message.error((e as Error).message);
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { run, busy };
}
export function useRecord<T>(path: string) {
  const { initialState } = useModel('@@initialState');
  const [data, setData] = useState<T>();
  const [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    setLoading(true);
    api<T>(path, initialState?.token)
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path, initialState?.token, version]);
  return { data, error, loading, reload: () => setVersion((v) => v + 1) };
}
export function LoadError({
  error,
  reload,
}: {
  error: string;
  reload: () => void;
}) {
  return (
    <Alert
      type="error"
      showIcon
      title="暂时未完成"
      description={error}
      action={<Button onClick={reload}>重试加载</Button>}
    />
  );
}
export const Loading = () => (
  <div className="page-loading">
    <Spin size="large" description="正在读取工作区…" />
  </div>
);
export function SectionTitle({
  title,
  sub,
  extra,
}: {
  title: string;
  sub?: string;
  extra?: React.ReactNode;
}) {
  return (
    <div className="section-title">
      <div>
        <h2>{title}</h2>
        {sub && <p>{sub}</p>}
      </div>
      {extra}
    </div>
  );
}
export function ProjectShortcut({ project }: { project: Project }) {
  const { setInitialState } = useModel('@@initialState');
  return (
    <Link
      to={'/projects/' + project.id + '/overview'}
      className="project-shortcut"
      onClick={() => {
        if (window.innerWidth < 992)
          setInitialState((s) => ({ ...s!, navCollapsed: true }));
      }}
    >
      <FolderOpenOutlined aria-hidden="true" />
      <span>{project.name}</span>
      <ArrowRightOutlined aria-hidden="true" />
    </Link>
  );
}
export async function downloadAsset(id: string, name: string, token: string) {
  const r = await fetch('/api/v1/assets/' + id + '/download', {
    headers: { Authorization: 'Bearer ' + token },
  });
  if (!r.ok) throw new Error('附件下载失败，请重试');
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
