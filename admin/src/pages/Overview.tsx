import {
  ArrowRightOutlined,
  ArrowUpOutlined,
  BookOutlined,
  ClockCircleOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  NodeIndexOutlined,
  ProjectOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { PageContainer, ProCard, ProTable } from '@ant-design/pro-components';
import { history, Link, useModel } from '@umijs/max';
import { App, Avatar, Button, Progress, Statistic, Tag } from 'antd';
import { useState } from 'react';
import { Blank, LoadError, SectionTitle, Status } from '@/components/common';
import IntakeModal from '@/components/IntakeModal';
import { date, type Lead, seedShowcaseProject } from '@/services/api';
const SHOWCASE_TOAST =
  '已就绪：108㎡ 旗舰样板项目（含 3D 沙盘、4 空间效果图与 3 条巡检记录）';
export default function Overview() {
  const w = useModel('workspace');
  const { initialState } = useModel('@@initialState');
  const { message } = App.useApp();
  const [seeding, setSeeding] = useState(false);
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
  const counts = ['todo', 'doing', 'done'].map((status) => ({
    status,
    count: tasks.filter((t) => t.status === status).length,
  }));
  return (
    <PageContainer
      title="工作概览"
      extra={[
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
            RenoFlow Pro Studio · 企业协作与 AI 运营工作台
          </span>
          <span className="pulse-date">
            {new Intl.DateTimeFormat('zh-CN', { dateStyle: 'full' }).format(
              new Date(),
            )}
            {' · '}任务完成率{' '}
            <b>
              {active.length ? Math.round((done / active.length) * 100) : 0}%
            </b>
            {' · '}待核对线索 <b>{fresh.length}</b> 条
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
            进入项目空间 <ArrowRightOutlined aria-hidden="true" />
          </Link>
        </div>
      </div>
      <div className="metric-grid">
        {[
          {
            title: '客户线索',
            value: w.leads.length,
            note: `${fresh.length} 条等待整理与核对`,
            icon: <TeamOutlined aria-hidden="true" />,
            href: '/leads',
            tone: 'tone-blue',
          },
          {
            title: '装修项目',
            value: w.projects.length,
            note: '需求、资料和行动集中跟进',
            icon: <ProjectOutlined aria-hidden="true" />,
            href: '/projects',
            tone: 'tone-indigo',
          },
          {
            title: '待客户确认',
            value: waiting,
            note: '重要变更由客户本人决定',
            icon: <ClockCircleOutlined aria-hidden="true" />,
            href: '/projects',
            tone: 'tone-amber',
          },
          {
            title: '营销草稿',
            value: w.drafts.length,
            note: '已取得授权的内容灵感',
            icon: <FileTextOutlined aria-hidden="true" />,
            href: '/marketing',
            tone: 'tone-emerald',
          },
        ].map((x) => (
          <Link className={`metric-card ${x.tone}`} to={x.href} key={x.title}>
            <div className="metric-top">
              <span className="metric-icon">{x.icon}</span>
              <ArrowUpOutlined aria-hidden="true" className="metric-arrow" />
            </div>
            <Statistic title={x.title} value={x.value} loading={w.loading} />
            <span className="metric-note">{x.note}</span>
          </Link>
        ))}
      </div>
      <div className="overview-middle">
        <ProCard variant="outlined" className="task-distribution">
          <SectionTitle
            title="项目任务进展"
            extra={<Tag>当前工作区</Tag>}
          />
          <div className="distribution-body">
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
            <div className="completion-circle">
              <Progress
                type="dashboard"
                percent={
                  active.length ? Math.round((done / active.length) * 100) : 0
                }
                strokeColor={{ '0%': '#1E3A5F', '100%': '#2563EB' }}
                trailColor="#E2E8F0"
                size={154}
                format={(n) => (
                  <div>
                    <strong>{n}%</strong>
                    <small>已完成任务</small>
                  </div>
                )}
              />
            </div>
          </div>
        </ProCard>
        <ProCard variant="outlined" className="attention-center">
          <SectionTitle title="待办中心" />
          <Link to="/leads" className="attention-row">
            <span className="attention-glyph">
              <TeamOutlined aria-hidden="true" />
            </span>
            <span>
              <strong>核对客户需求</strong>
            </span>
            <b>{fresh.length}</b>
            <ArrowRightOutlined aria-hidden="true" />
          </Link>
          <Link to="/projects" className="attention-row">
            <span className="attention-glyph">
              <ProjectOutlined aria-hidden="true" />
            </span>
            <span>
              <strong>跟进项目变更</strong>
            </span>
            <b>{waiting}</b>
            <ArrowRightOutlined aria-hidden="true" />
          </Link>
          <Link to="/marketing" className="attention-row">
            <span className="attention-glyph">
              <FileTextOutlined aria-hidden="true" />
            </span>
            <span>
              <strong>审核营销草稿</strong>
            </span>
            <b>{w.drafts.length}</b>
            <ArrowRightOutlined aria-hidden="true" />
          </Link>
        </ProCard>
      </div>
      <ProCard variant="outlined" className="recent-leads">
        <SectionTitle
          title="最近客户需求"
          extra={
            <Link to="/leads">
              全部线索 <ArrowRightOutlined aria-hidden="true" />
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
              render: (_, l) => (
                <Link to={'/leads/' + l.id} className="person-cell">
                  <Avatar shape="square">{l.customer_name[0]}</Avatar>
                  <span>
                    <strong>{l.customer_name}</strong>
                    <small>{l.contact || '暂未填写联系方式'}</small>
                  </span>
                </Link>
              ),
            },
            {
              title: '需求画像',
              render: (_, l) =>
                Object.values(l.profile_json).join(' · ') || '等待核对原始资料',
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
              render: (_, l) => (
                <Link to={'/leads/' + l.id}>
                  查看 <ArrowRightOutlined aria-hidden="true" />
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
    </PageContainer>
  );
}
