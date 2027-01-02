import {
  BookOutlined,
  ExperimentOutlined,
  NodeIndexOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { PageContainer, ProCard, ProTable } from '@ant-design/pro-components';
import { history, Link, useModel } from '@umijs/max';
import { App, Avatar, Button, Statistic } from 'antd';
import { useEffect, useState } from 'react';
import { Blank, LoadError, SectionTitle, Status } from '@/components/common';
import IntakeModal from '@/components/IntakeModal';
import PricingPolicyDrawer from '@/components/studio/PricingPolicyDrawer';
import { date, type Lead, seedShowcaseProject } from '@/services/api';
const SHOWCASE_TOAST =
  '已就绪：108㎡ 旗舰样板项目（含 3D 沙盘、6 份效果图含 360° 全景与 3 条巡检记录）';
export default function Overview() {
  const w = useModel('workspace');
  const { initialState } = useModel('@@initialState');
  const { message } = App.useApp();
  const [seeding, setSeeding] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);
  useEffect(() => {
    void w.ensureDetails();
    void w.ensureDrafts();
  }, [w.ensureDetails, w.ensureDrafts]);
  async function loadShowcase() {
    const token = initialState?.token;
    if (!token) return;
    setSeeding(true);
    try {
      const res = await seedShowcaseProject(token);
      message.success(SHOWCASE_TOAST);
      w.refresh();
      history.push(`/projects/${res.project_id}/spatial`);
    } catch (e) {
      message.error((e as Error).message || '加载样板间失败，请稍后重试。');
    } finally {
      setSeeding(false);
    }
  }
  const tasks = w.details.flatMap((d) => d.tasks),
    active = tasks.filter((t) => t.status !== 'cancelled'),
    done = active.filter((t) => t.status === 'done').length;
  const waiting = w.details.reduce(
    (n, d) =>
      n + d.changes.filter((c) => c.status === 'awaiting_customer').length,
    0,
  );
  const fresh = w.leads.filter((l) => l.status === 'new');
  const matchesTaskStatus = (taskStatus: string, bucket: string) =>
    bucket === 'doing'
      ? taskStatus === 'doing' || taskStatus === 'in_progress'
      : taskStatus === bucket;
  const counts = ['todo', 'doing', 'done'].map((status) => ({
    status,
    count: active.filter((t) => matchesTaskStatus(t.status, status)).length,
  }));
  const completionPct = active.length
    ? Math.round((done / active.length) * 100)
    : 0;
  const todoCount = counts.find((c) => c.status === 'todo')?.count ?? 0;
  const doingCount = counts.find((c) => c.status === 'doing')?.count ?? 0;
  const doneCount = counts.find((c) => c.status === 'done')?.count ?? 0;
  return (
    <PageContainer
      title="工作概览"
      extra={[
        <Button
          key="pricing-policy"
          data-testid="overview-pricing-policy-btn"
          icon={<SafetyCertificateOutlined aria-hidden="true" />}
          onClick={() => setPolicyOpen(true)}
        >
          报价风控与工艺矩阵
        </Button>,
        <Button
          key="showcase"
          icon={<ExperimentOutlined aria-hidden="true" />}
          loading={seeding}
          onClick={loadShowcase}
        >
          加载 108㎡ 旗舰样板间
        </Button>,
        <IntakeModal key="intake" />,
      ]}
      className="overview-page"
    >
      {w.error && <LoadError error={w.error} reload={w.refresh} />}
      <div className="workspace-pulse">
        <div className="pulse-left">
          <span className="pulse-status">
            <i />
            RenoFlow Pro Studio 工作台
          </span>
          <span className="pulse-date">
            {new Intl.DateTimeFormat('zh-CN', { dateStyle: 'full' }).format(
              new Date(),
            )}
            {'，'}任务完成率{' '}
            <b>
              {active.length ? Math.round((done / active.length) * 100) : 0}%
            </b>
            {'，'}待核对线索 <b>{fresh.length}</b> 条
          </span>
        </div>
        <div className="pulse-links">
          <Link to="/leads">
            <TeamOutlined aria-hidden="true" /> 客户线索
          </Link>
          <Link to="/knowledge">
            <BookOutlined aria-hidden="true" /> 知识库 RAG
          </Link>
          <Link to="/audit">
            <NodeIndexOutlined aria-hidden="true" /> 链路观测
          </Link>
          <Link to="/projects" className="pulse-primary-link">
            进入项目空间
          </Link>
        </div>
      </div>
      <div className="metric-grid" role="region" aria-label="核心运营指标">
        {[
          {
            title: '客户线索',
            value: w.leads.length,
            note: `${fresh.length} 条等待整理与核对`,
            href: '/leads',
            emphasis: fresh.length > 0 ? 'is-active' : '',
          },
          {
            title: '装修项目',
            value: w.projects.length,
            note: '需求、资料和行动集中跟进',
            href: '/projects',
            emphasis: w.projects.length > 0 ? 'is-active' : '',
          },
          {
            title: '待客户确认',
            value: waiting,
            note: '重要变更由客户本人决定',
            href: '/projects',
            emphasis: waiting > 0 ? 'is-attention' : '',
          },
          {
            title: '营销草稿',
            value: w.drafts.length,
            note: '已取得授权的内容灵感',
            href: '/marketing',
            emphasis: w.drafts.length > 0 ? 'is-active' : '',
          },
        ].map((x) => (
          <Link
            className={`metric-card ${x.emphasis} ${x.value === 0 ? 'is-zero' : ''}`}
            to={x.href}
            key={x.title}
          >
            <Statistic title={x.title} value={x.value} loading={w.loading} />
            <span className="metric-note">{x.note}</span>
          </Link>
        ))}
      </div>
      <div className="overview-middle">
        <ProCard variant="outlined" className="task-distribution">
          <SectionTitle
            title="项目任务进展"
            extra={
              <span className="rf-editorial-count">
                {doneCount} / {active.length} 项已完成
              </span>
            }
          />
          <div className="distribution-body">
            <div className="completion-summary">
              <strong>
                {completionPct}
                <span>%</span>
              </strong>
              <small>有效任务总体完成率</small>
              <div
                className="distribution-stacked-bar"
                role="img"
                aria-label={`已完成 ${doneCount} 项，进行中 ${doingCount} 项，待处理 ${todoCount} 项`}
              >
                <span
                  className="seg-done"
                  style={{
                    width: active.length
                      ? `${(doneCount / active.length) * 100}%`
                      : '0%',
                  }}
                />
                <span
                  className="seg-doing"
                  style={{
                    width: active.length
                      ? `${(doingCount / active.length) * 100}%`
                      : '0%',
                  }}
                />
                <span
                  className="seg-todo"
                  style={{
                    width: active.length
                      ? `${(todoCount / active.length) * 100}%`
                      : '0%',
                  }}
                />
              </div>
            </div>
            <div className="distribution-chart">
              {counts.map((x) => (
                <div key={x.status} className={'distribution-row ' + x.status}>
                  <span>
                    {x.status === 'todo'
                      ? '待处理'
                      : x.status === 'doing'
                        ? '进行中'
                        : '已完成'}
                  </span>
                  <div className="distribution-track">
                    <i
                      style={{
                        width:
                          (active.length
                            ? (x.count / active.length) * 100
                            : 0) + '%',
                      }}
                    />
                  </div>
                  <strong>{x.count}</strong>
                </div>
              ))}
            </div>
          </div>
        </ProCard>
        <ProCard variant="outlined" className="attention-center">
          <SectionTitle title="待办中心" />
          <Link to="/leads" className="attention-row">
            <strong>核对客户需求</strong>
            <b>{fresh.length}</b>
          </Link>
          <Link to="/projects" className="attention-row">
            <strong>跟进项目变更</strong>
            <b>{waiting}</b>
          </Link>
          <Link to="/marketing" className="attention-row">
            <strong>审核营销草稿</strong>
            <b>{w.drafts.length}</b>
          </Link>
        </ProCard>
      </div>
      <ProCard variant="outlined" className="recent-leads">
        <SectionTitle
          title="最近客户需求"
          extra={
            <Link to="/leads">
              全部线索
            </Link>
          }
        />
        <ProTable<Lead>
          rowKey="id"
          search={false}
          options={false}
          pagination={false}
          toolBarRender={false}
          loading={w.loading}
          dataSource={w.leads.slice(0, 5)}
          scroll={{ x: 650 }}
          columns={[
            {
              title: '客户',
              dataIndex: 'customer_name',
              render: (_, l) => {
                const initial =
                  Array.from((l.customer_name || '客').trim())[0] || '客';
                return (
                  <Link to={'/leads/' + l.id} className="person-cell">
                    <Avatar shape="square">{initial}</Avatar>
                    <span>
                      <strong title={l.customer_name}>{l.customer_name}</strong>
                      <small title={l.contact || ''}>
                        {l.contact || '暂未填写联系方式'}
                      </small>
                    </span>
                  </Link>
                );
              },
            },
            {
              title: '需求画像',
              render: (_, l) => {
                const summary =
                  Object.values(l.profile_json).filter(Boolean).join(' / ') ||
                  '等待核对原始资料';
                return (
                  <span className="lead-profile-cell" title={summary}>
                    {summary}
                  </span>
                );
              },
            },
            {
              title: '状态',
              dataIndex: 'status',
              render: (_, l) => <Status value={l.status} />,
            },
            {
              title: '创建时间',
              dataIndex: 'created_at',
              render: (_, l) => date(l.created_at),
            },
            {
              title: '',
              valueType: 'option',
              width: 76,
              render: (_, l) => (
                <Link to={'/leads/' + l.id} className="rf-nowrap-link">
                  查看
                </Link>
              ),
            },
          ]}
          locale={{
            emptyText: (
              <Blank
                text="还没有线索，从登记需求开始。"
                action={<IntakeModal />}
              />
            ),
          }}
        />
      </ProCard>
      <PricingPolicyDrawer
        open={policyOpen}
        onClose={() => setPolicyOpen(false)}
        token={initialState?.token || ''}
      />
    </PageContainer>
  );
}
