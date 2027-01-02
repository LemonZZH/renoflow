import {
  ArrowRightOutlined,
  CompassOutlined,
  FileTextOutlined,
  HighlightOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { PageContainer, ProCard } from '@ant-design/pro-components';
import { history, useModel, useParams } from '@umijs/max';
import { Alert, Button, Select, Skeleton, Space, Spin, Tag } from 'antd';
import { lazy, Suspense, useEffect, useState } from 'react';
import {
  Blank,
  LoadError,
  Loading,
  Status,
  useJob,
  useRecord,
} from '@/components/common';
import { DraftEditor, ReportEditor } from '@/components/Editors';
import IntakeModal from '@/components/IntakeModal';
import {
  Materials,
  ProjectOverview,
  TaskPanel,
} from '@/components/ProjectPanels';
import type { SpatialSnapshotPayload } from '@/components/SpatialTwin3D';
import HandoverDossierModal from '@/components/studio/HandoverDossierModal';
import {
  type Detail,
  type Draft,
  label,
  post,
  type Update,
} from '@/services/api';

const SpatialTwin3D = lazy(() => import('@/components/SpatialTwin3D'));
const SmartProposalPanel = lazy(
  () => import('@/components/studio/SmartProposalPanel'),
);
const RenderStudioPanel = lazy(
  () => import('@/components/studio/RenderStudioPanel'),
);
const SiteInspectionPanel = lazy(
  () => import('@/components/studio/SiteInspectionPanel'),
);

function SpatialTwinFallback() {
  return (
    <div
      className="spatial-twin-shell is-staff"
      style={{ padding: 24, minHeight: 520 }}
      aria-busy="true"
    >
      <Space style={{ marginBottom: 18 }}>
        <Spin size="small" />
        <span style={{ fontWeight: 600, color: 'var(--ink)' }}>
          正在按需加载 Three.js 3D 空间沙盘引擎…
        </span>
      </Space>
      <Skeleton active paragraph={{ rows: 9 }} />
    </div>
  );
}

function StudioPanelFallback({ text }: { text: string }) {
  return (
    <ProCard variant="outlined" style={{ minHeight: 360 }} aria-busy="true">
      <Space style={{ marginBottom: 16 }}>
        <Spin size="small" />
        <span style={{ fontWeight: 600, color: 'var(--ink)' }}>{text}</span>
      </Space>
      <Skeleton active paragraph={{ rows: 6 }} />
    </ProCard>
  );
}

const tabs = [
  { key: 'overview', tab: '项目概览' },
  { key: 'spatial', tab: '3D 空间沙盘' },
  { key: 'proposals', tab: '智能方案与转译' },
  { key: 'renders', tab: '效果图方案' },
  { key: 'inspections', tab: '工地巡检' },
  { key: 'materials', tab: '沟通与资料' },
  { key: 'tasks', tab: '任务与变更' },
  { key: 'reports', tab: '客户汇报' },
  { key: 'marketing', tab: '营销草稿' },
];
export default function ProjectWorkspace() {
  const { id, section = 'overview' } = useParams();
  const { initialState } = useModel('@@initialState');
  const { data: d, error, reload } = useRecord<Detail>('/projects/' + id);
  const { run, busy } = useJob();
  const [selectedReport, setReport] = useState(''),
    [selectedDraft, setDraft] = useState(''),
    [pendingRenderCapture, setPendingRenderCapture] =
      useState<SpatialSnapshotPayload | null>(null),
    [dossierOpen, setDossierOpen] = useState(false);
  const go = (part: string) => history.push('/projects/' + id + '/' + part);
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [id, section]);
  if (!tabs.some((t) => t.key === section))
    return (
      <ProCard>
        <Blank
          text="这个项目分区不存在。"
          action={<Button onClick={() => go('overview')}>返回项目概览</Button>}
        />
      </ProCard>
    );
  if (!d)
    return error ? <LoadError error={error} reload={reload} /> : <Loading />;
  const report = d.updates.find((u) => u.id === selectedReport) || d.updates[0];
  const draft =
    d.marketing_drafts.find((u) => u.id === selectedDraft) ||
    d.marketing_drafts[0];
  return (
    <PageContainer
      title={d.project.name}
      subTitle={d.project.address || '地址待双方确认'}
      className={`project-workspace ${section === 'spatial' ? 'is-spatial-section' : ''}`}
      header={{
        onBack: () => history.push('/projects'),
        breadcrumb: {},
      }}
      extra={[
        <Status key="status" value={d.project.status} />,
        <Button
          key="handover-dossier"
          data-testid="open-handover-dossier-btn"
          icon={<FileTextOutlined aria-hidden="true" />}
          onClick={() => setDossierOpen(true)}
        >
          交付与隐蔽维保手册
        </Button>,
        section !== 'spatial' && (
          <Button
            key="spatial-jump"
            icon={<CompassOutlined aria-hidden="true" />}
            onClick={() => go('spatial')}
          >
            3D 空间沙盘
          </Button>
        ),
        <IntakeModal
          key="intake"
          projectId={id}
          onDone={() => {
            reload();
            go('materials');
          }}
          trigger={
            <Button type="primary" icon={<PlusOutlined aria-hidden="true" />}>
              导入项目沟通
            </Button>
          }
        />,
      ]}
      tabList={tabs}
      tabActiveKey={section}
      onTabChange={go}
      content={
        <div className="project-meta">
          <span>
            客户 <b>{d.lead.customer_name}</b>
          </span>
          <span>
            联系方式 <b>{d.lead.contact || '待补充'}</b>
          </span>
          <span>
            营销授权{' '}
            <b>{d.lead.marketing_consent ? '客户已授权' : '尚未授权'}</b>
          </span>
          <Tag>项目 #{d.project.id.slice(0, 8)}</Tag>
        </div>
      }
    >
      {error && <LoadError error={error} reload={reload} />}
      <div className="mobile-section-switch">
        <span>项目分区</span>
        <Select
          aria-label="项目分区"
          value={section}
          virtual={false}
          onChange={go}
          options={tabs.map((t) => ({ value: t.key, label: t.tab }))}
        />
      </div>
      <div hidden={section !== 'overview'}>
        <ProjectOverview d={d} go={go} />
      </div>
      {section === 'spatial' && (
        <Suspense fallback={<SpatialTwinFallback />}>
          <SpatialTwin3D
            projectId={id || d.project.id}
            projectName={d.project.name}
            theme="staff"
            editable
            token={initialState?.token || ''}
            detail={d}
            onSaved={() => reload()}
            onCaptureForRender={(payload) => {
              setPendingRenderCapture(payload);
              go('renders');
            }}
          />
        </Suspense>
      )}
      {section === 'proposals' && (
        <Suspense
          fallback={<StudioPanelFallback text="正在加载知识库方案与灵感转译工作台…" />}
        >
          <SmartProposalPanel
            projectId={id || d.project.id}
            token={initialState?.token || ''}
            theme="staff"
            userRole={initialState?.currentUser?.role || 'designer'}
            onAppliedToSpatial={() => reload()}
          />
        </Suspense>
      )}
      {section === 'renders' && (
        <Suspense
          fallback={<StudioPanelFallback text="正在加载空间效果图工作室…" />}
        >
          <RenderStudioPanel
            projectId={id || d.project.id}
            token={initialState?.token || ''}
            theme="staff"
            detail={d}
            initialRoomId={pendingRenderCapture?.roomId}
            initialSnapshotDataUrl={pendingRenderCapture?.snapshotDataUrl}
            onClearSnapshot={() => setPendingRenderCapture(null)}
            onJumpToSpatial={() => go('spatial')}
          />
        </Suspense>
      )}
      {section === 'inspections' && (
        <Suspense
          fallback={<StudioPanelFallback text="正在加载每日工地巡检与 AI 质检面板…" />}
        >
          <SiteInspectionPanel
            projectId={id || d.project.id}
            token={initialState?.token || ''}
            theme="staff"
            detail={d}
            onSpatialSynced={() => reload()}
          />
        </Suspense>
      )}
      <div hidden={section !== 'materials'}>
        <Materials d={d} reload={reload} />
      </div>
      <div hidden={section !== 'tasks'}>
        <TaskPanel d={d} reload={reload} />
      </div>
      <div hidden={section !== 'reports'}>
        <div className="section-toolbar">
          <div>
            <h2>给客户一份清晰的进展</h2>
            <p>基于已确认事实与任务状态生成，编辑核对后再发布。</p>
          </div>
          <Button
            type="primary"
            loading={busy}
            icon={<FileTextOutlined aria-hidden="true" />}
            onClick={() =>
              run(async () => {
                const u = await post<Update>(
                  '/projects/' + id + '/client-updates',
                  initialState?.token || '',
                );
                setReport(u.id);
                reload();
              }, '汇报草稿已生成。')
            }
          >
            生成汇报
          </Button>
        </div>
        <div className="document-workspace">
          <ProCard
            variant="outlined"
            className="document-index"
            title="汇报记录"
          >
            {d.updates.map((u, i) => (
              <Button
                type="text"
                key={u.id}
                className={
                  'document-index-item' + (u.id === report?.id ? ' active' : '')
                }
                aria-current={u.id === report?.id ? 'true' : undefined}
                onClick={() => setReport(u.id)}
              >
                <FileTextOutlined aria-hidden="true" />
                <span className="document-index-copy">
                  <strong>项目进度汇报 {d.updates.length - i}</strong>
                  <small>{u.body.slice(0, 32)}</small>
                </span>
                <Status value={u.status} />
              </Button>
            ))}
            {!d.updates.length && <Blank text="暂无汇报" />}
          </ProCard>
          <ProCard variant="outlined" className="document-content">
            {d.updates.map((u) => (
              <div hidden={u.id !== report?.id} key={u.id}>
                <ReportEditor report={u} onSaved={reload} />
              </div>
            ))}
            {!report && <Blank text="生成一份汇报草稿，从已确认事实开始。" />}
          </ProCard>
        </div>
      </div>
      <div hidden={section !== 'marketing'}>
        <Alert
          type={d.lead.marketing_consent ? 'success' : 'warning'}
          showIcon
          title={
            d.lead.marketing_consent
              ? '客户已授权营销用途'
              : '客户尚未授权营销用途'
          }
          description={
            d.lead.marketing_consent
              ? '仅使用已确认事实；撤回授权会清除已有草稿，发布前仍需人工核查。'
              : '企业不能替客户授权。客户可在需求结果或项目页面自行操作，项目服务不受影响。'
          }
        />
        <div className="section-toolbar">
          <div>
            <h2>把真实项目，整理成好内容</h2>
            <p>选择内容方向，生成后可继续编辑、预览和复制。</p>
          </div>
          <Space wrap>
            {['moments', 'case_study', 'follow_up'].map((kind) => (
              <Button
                key={kind}
                disabled={!d.lead.marketing_consent}
                loading={busy}
                icon={<HighlightOutlined aria-hidden="true" />}
                onClick={() =>
                  run(async () => {
                    const generated = await post<Draft>(
                      '/projects/' + id + '/marketing-drafts',
                      initialState?.token || '',
                      { draft_type: kind },
                    );
                    setDraft(generated.id);
                    reload();
                  }, '营销草稿已生成。')
                }
              >
                生成{label(kind)}
              </Button>
            ))}
          </Space>
        </div>
        <div className="document-workspace">
          <ProCard
            variant="outlined"
            className="document-index"
            title="内容草稿"
          >
            {d.marketing_drafts.map((item) => (
              <Button
                type="text"
                key={item.id}
                className={
                  'document-index-item' +
                  (draft?.id === item.id ? ' active' : '')
                }
                aria-current={draft?.id === item.id ? 'true' : undefined}
                onClick={() => setDraft(item.id)}
              >
                <HighlightOutlined aria-hidden="true" />
                <span className="document-index-copy">
                  <strong>{item.title}</strong>
                  <small>{label(item.draft_type)}</small>
                </span>
                <ArrowRightOutlined aria-hidden="true" />
              </Button>
            ))}
            {!draft && <Blank text="暂无草稿" />}
          </ProCard>
          <ProCard variant="outlined" className="document-content">
            {d.marketing_drafts.map((item) => (
              <div key={item.id} hidden={item.id !== draft?.id}>
                <DraftEditor draft={item} onSaved={reload} />
              </div>
            ))}
            {!draft && (
              <Blank
                text={
                  d.lead.marketing_consent
                    ? '从上方选择一种内容，生成可编辑草稿。'
                    : '客户授权后，才能生成营销草稿。'
                }
              />
            )}
          </ProCard>
        </div>
      </div>
      <HandoverDossierModal
        open={dossierOpen}
        onClose={() => setDossierOpen(false)}
        projectId={d.project.id}
        token={initialState?.token || ''}
        theme="staff"
      />
    </PageContainer>
  );
}
