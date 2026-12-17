import {
  ArrowRightOutlined,
  ArrowUpOutlined,
  CalendarOutlined,
  ExperimentOutlined,
  FolderOpenOutlined,
  HomeOutlined,
} from '@ant-design/icons';
import { PageContainer, ProCard } from '@ant-design/pro-components';
import { history, Link, useModel } from '@umijs/max';
import { App, Button, Input, Progress } from 'antd';
import { useState } from 'react';
import { Blank, LoadError, Status } from '@/components/common';
import { date, seedShowcaseProject } from '@/services/api';
const SHOWCASE_TOAST =
  '已就绪：108㎡ 旗舰样板项目（含 3D 沙盘、4 空间效果图与 3 条巡检记录）';
export default function Projects() {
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
  const showcaseButton = (primary: boolean) => (
    <Button
      key="showcase"
      type={primary ? 'primary' : 'default'}
      icon={<ExperimentOutlined aria-hidden="true" />}
      loading={seeding}
      onClick={loadShowcase}
    >
      加载 108㎡ 旗舰样板间
    </Button>
  );
  const [query, setQuery] = useState('');
  const filtered = w.projects.filter((p) =>
    (p.name + ' ' + p.address).includes(query),
  );
  return (
    <PageContainer
      title="装修项目"
      extra={[
        showcaseButton(false),
        <Link to="/leads" key="leads">
          <Button type="primary" icon={<ArrowRightOutlined aria-hidden="true" />} iconPlacement="end">
            从客户线索创建项目
          </Button>
        </Link>,
      ]}
    >
      {w.error && <LoadError error={w.error} reload={w.refresh} />}
      <div className="project-list-heading">
        <span>
          <FolderOpenOutlined aria-hidden="true" /> 全部项目{' '}
          <b>{w.projects.length}</b>
        </span>
        <Input.Search
          aria-label="搜索项目"
          placeholder="搜索项目名称或地址"
          allowClear
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="project-card-grid">
        {filtered.map((p, i) => {
          const d = w.details.find((x) => x.project.id === p.id);
          const tasks = d?.tasks.filter((t) => t.status !== 'cancelled') || [];
          const done = tasks.filter((t) => t.status === 'done').length;
          return (
            <Link
              to={'/projects/' + p.id + '/overview'}
              key={p.id}
              className="project-tile"
            >
              <div className={'project-tile-top tone-' + (i % 3)}>
                <span className="project-number">
                  PROJECT / {p.id.slice(0, 4).toUpperCase()}
                </span>
                <div className="plan-mark">
                  <HomeOutlined aria-hidden="true" />
                </div>
                <ArrowUpOutlined aria-hidden="true" />
              </div>
              <div className="project-tile-body">
                <div className="tile-status">
                  <Status value={p.status} />
                  <small>
                    {d?.changes.filter((c) => c.status === 'awaiting_customer')
                      .length || 0}{' '}
                    项待确认
                  </small>
                </div>
                <h2>{p.name}</h2>
                <p>{p.address || '地址待双方确认'}</p>
                <div className="tile-progress">
                  <span>已完成任务</span>
                  <strong>
                    {done} / {tasks.length}
                  </strong>
                </div>
                <Progress
                  percent={
                    tasks.length ? Math.round((done / tasks.length) * 100) : 0
                  }
                  showInfo={false}
                  size="small"
                />
                <footer>
                  <span>
                    <CalendarOutlined aria-hidden="true" /> {date(p.created_at)}
                  </span>
                  <span>进入项目 ↗</span>
                </footer>
              </div>
            </Link>
          );
        })}
      </div>
      {!filtered.length && (
        <ProCard variant="outlined">
          <Blank
            text={
              query
                ? '没有匹配的项目，试试其他名称或地址。'
                : '还没有项目，将核对后的线索转为项目即可开始。'
            }
            action={
              !query ? (
                <>
                  {showcaseButton(true)}{' '}
                  <Link to="/leads">
                    <Button>前往客户线索</Button>
                  </Link>
                </>
              ) : undefined
            }
          />
        </ProCard>
      )}
    </PageContainer>
  );
}
