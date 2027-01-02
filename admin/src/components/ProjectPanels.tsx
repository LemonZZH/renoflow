import {
  ArrowRightOutlined,
  CheckCircleOutlined,
  DownloadOutlined,
  FileTextOutlined,
  PlusOutlined,
  RobotOutlined,
} from '@ant-design/icons';
import {
  DrawerForm,
  ModalForm,
  ProCard,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
  ProTable,
} from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import { Alert, Avatar, Button, Progress, Select, Tag, Typography } from 'antd';
import { useId } from 'react';
import { COLORS } from '@/theme/tokens';
import {
  type Change,
  type Detail,
  date,
  label,
  patch,
  post,
  type Task,
} from '@/services/api';
import ConstructionGantt from './studio/ConstructionGantt';
import AnalysisReview from './AnalysisReview';
import { Blank, downloadAsset, SectionTitle, Status, useJob } from './common';
export function ProjectOverview({
  d,
  go,
}: {
  d: Detail;
  go: (section: string) => void;
}) {
  const active = d.tasks.filter((t) => t.status !== 'cancelled'),
    done = active.filter((t) => t.status === 'done').length;
  const pending = d.analyses.filter((a) => a.status !== 'approved').length;
  const waiting = d.changes.filter(
    (c) => c.status === 'awaiting_customer',
  ).length;
  const risks = d.analyses
    .filter((a) => a.status === 'approved')
    .flatMap((a) => a.result_json.risks || []);
  return (
    <>
      <div className="project-overview-grid">
        <ProCard variant="outlined" className="project-health">
          <SectionTitle title="项目任务进展" sub="已确认任务的实际完成状态" />
          <div className="project-health-content">
            <Progress
              type="circle"
              percent={
                active.length ? Math.round((done / active.length) * 100) : 0
              }
              size={158}
              strokeColor={COLORS.success}
              trailColor={COLORS.borderHairline}
              format={(v) => (
                <div>
                  <strong>{v}%</strong>
                  <small>已完成任务</small>
                </div>
              )}
            />
            <div className="health-numbers">
              <div>
                <b>{done}</b>
                <span>已完成</span>
              </div>
              <div>
                <b>{active.length - done}</b>
                <span>待推进</span>
              </div>
              <small>
                共 {active.length} 项，不含已取消任务
                <br />
                不代表施工完成比例
              </small>
            </div>
          </div>
        </ProCard>
        <ProCard variant="outlined" className="project-brief">
          <SectionTitle
            title="项目关注事项"
            sub="把需要回应的事，放在同一个视野。"
          />
          <Button
            type="text"
            className="project-brief-action"
            onClick={() => go('materials')}
          >
            <FileTextOutlined aria-hidden="true" />
            <span className="project-brief-label">待核对资料</span>
            <strong>{pending}</strong>
            <ArrowRightOutlined aria-hidden="true" />
          </Button>
          <Button
            type="text"
            className="project-brief-action"
            onClick={() => go('tasks')}
          >
            <CheckCircleOutlined aria-hidden="true" />
            <span className="project-brief-label">待客户确认</span>
            <strong>{waiting}</strong>
            <ArrowRightOutlined aria-hidden="true" />
          </Button>
          <Button
            type="text"
            className="project-brief-action"
            onClick={() => go('reports')}
          >
            <FileTextOutlined aria-hidden="true" />
            <span className="project-brief-label">已发布汇报</span>
            <strong>
              {d.updates.filter((u) => u.status === 'published').length}
            </strong>
            <ArrowRightOutlined aria-hidden="true" />
          </Button>
        </ProCard>
      </div>
      <div className="project-overview-grid">
        <ProCard variant="outlined">
          <SectionTitle
            title="接下来推进"
            extra={
              <Button type="link" onClick={() => go('tasks')}>
                全部任务
              </Button>
            }
          />
          {active
            .filter((t) => t.status !== 'done')
            .slice(0, 3)
            .map((t) => (
              <div className="next-action" key={t.id}>
                <span className="task-check" />
                <div>
                  <strong>{t.title}</strong>
                  <small>
                    {t.owner_role || '待分配'} · {t.due_date || '日期待安排'}
                  </small>
                </div>
                <Status value={t.status} />
              </div>
            ))}
          {!active.some((t) => t.status !== 'done') && (
            <Blank
              text={
                active.length
                  ? '当前任务已完成，留意新的项目沟通。'
                  : '先核对资料，生成下一步待办。'
              }
            />
          )}
        </ProCard>
        <ProCard variant="outlined">
          <SectionTitle
            title="已核对的风险"
            extra={
              <Button type="link" onClick={() => go('materials')}>
                核对资料
              </Button>
            }
          />
          {risks.map((r, i) => (
            <Alert
              key={r.description + i}
              type="warning"
              showIcon
              title={r.description}
            />
          ))}
          {!risks.length && (
            <Blank text="暂无已核对风险，待核对信息请到资料区查看。" />
          )}
        </ProCard>
      </div>
      <ProCard variant="outlined">
        <SectionTitle
          title="最近沟通"
          extra={
            <Button type="link" onClick={() => go('materials')}>
              查看原始资料
            </Button>
          }
        />
        {d.intakes.slice(0, 2).map((i) => (
          <div className="communication-line" key={i.id}>
            <FileTextOutlined aria-hidden="true" />
            <div>
              <span>{date(i.created_at)}</span>
              <p>{i.text || '附件资料'}</p>
            </div>
            <Tag>{i.asset_ids.length} 个附件</Tag>
          </div>
        ))}
      </ProCard>
    </>
  );
}
export function Materials({ d, reload }: { d: Detail; reload: () => void }) {
  const { initialState } = useModel('@@initialState');
  const token = initialState?.token || '';
  const { run, busy } = useJob();
  return (
    <div className="review-workspace">
      <div className="source-column">
        <ProCard
          variant="outlined"
          title="项目沟通与资料"
          className="project-intakes"
        >
          {d.intakes.map((i) => (
            <article className="source-intake" key={i.id}>
              <div className="source-label">
                <span>原始沟通</span>
                <time>{date(i.created_at)}</time>
              </div>
              <p className="source-text">{i.text || '附件资料'}</p>
              {d.assets
                .filter((a) => i.asset_ids.includes(a.id))
                .map((a) => (
                  <div className="asset-row" key={a.id}>
                    <FileTextOutlined aria-hidden="true" />
                    <div>
                      <strong>{a.filename}</strong>
                      {a.parse_note && <small>{a.parse_note}</small>}
                    </div>
                    <Button
                      type="text"
                      aria-label={'下载' + a.filename}
                      icon={<DownloadOutlined aria-hidden="true" />}
                      onClick={() =>
                        run(() => downloadAsset(a.id, a.filename, token))
                      }
                    />
                  </div>
                ))}
              <Button
                icon={<RobotOutlined aria-hidden="true" />}
                loading={busy}
                onClick={() =>
                  run(async () => {
                    await post('/intakes/' + i.id + '/analyze', token);
                    reload();
                  }, '沟通已整理，等待人工确认。')
                }
              >
                整理这条沟通 / 重试
              </Button>
            </article>
          ))}
        </ProCard>
      </div>
      <div className="review-column">
        {d.analyses.map((a) => (
          <AnalysisReview key={a.id} analysis={a} onSaved={reload} />
        ))}
        {!d.analyses.length && (
          <ProCard variant="outlined">
            <Blank text="导入沟通后，可在这里整理并核对。" />
          </ProCard>
        )}
      </div>
    </div>
  );
}
function TaskEdit({ task, onSaved }: { task: Task; onSaved: () => void }) {
  const formId = useId();
  const { initialState } = useModel('@@initialState');
  const { run, busy } = useJob();
  return (
    <DrawerForm
      name={'task-' + formId}
      title="编辑任务安排"
      drawerProps={{ size: 460 }}
      trigger={<Button type="link">编辑安排</Button>}
      initialValues={task}
      submitter={{
        searchConfig: { submitText: '保存安排' },
        submitButtonProps: { loading: busy },
      }}
      onFinish={(v) =>
        run(async () => {
          await patch('/tasks/' + task.id, initialState?.token || '', {
            owner_role: v.owner_role || null,
            due_date: v.due_date || null,
            status: v.status,
          });
          onSaved();
        }, '任务安排已保存。')
      }
    >
      <Alert type="info" showIcon title={task.title} />
      <ProFormText
        name="owner_role"
        label="负责人"
        fieldProps={{ maxLength: 80 }}
      />
      <ProFormText
        name="due_date"
        label="任务日期"
        fieldProps={{ type: 'date' }}
      />
      <ProFormSelect
        name="status"
        label="任务状态"
        options={['todo', 'doing', 'done', 'cancelled'].map((value) => ({
          value,
          label: label(value),
        }))}
      />
    </DrawerForm>
  );
}
function ChangeReview({
  change,
  onSaved,
}: {
  change: Change;
  onSaved: () => void;
}) {
  const { initialState } = useModel('@@initialState');
  const { run, busy } = useJob();
  return (
    <DrawerForm
      name={'change-' + change.id}
      title="核对变更影响"
      drawerProps={{ size: 500 }}
      trigger={<Button>核对并提交客户</Button>}
      initialValues={change}
      submitter={{
        searchConfig: { submitText: '提交客户确认' },
        submitButtonProps: { loading: busy },
      }}
      onFinish={(v) =>
        run(async () => {
          await patch(
            '/change-requests/' + change.id,
            initialState?.token || '',
            {
              status: 'awaiting_customer',
              description: v.description,
              impact: v.impact,
            },
          );
          onSaved();
        }, '变更已提交客户本人确认。')
      }
    >
      <Alert
        type="warning"
        showIcon
        title={change.title}
        description="最终确认由客户完成，系统不会自动调整报价或工期。"
      />
      <ProFormTextArea
        name="description"
        label="变更说明"
        fieldProps={{ rows: 4, maxLength: 3000 }}
      />
      <ProFormTextArea
        name="impact"
        label="核对费用及工期影响"
        rules={[
          {
            required: true,
            message: '请说明费用和工期影响，未知部分请明确待核对。',
          },
        ]}
        fieldProps={{ rows: 4, maxLength: 1000 }}
      />
    </DrawerForm>
  );
}
export function TaskPanel({ d, reload }: { d: Detail; reload: () => void }) {
  const { initialState } = useModel('@@initialState');
  const { run, busy } = useJob();
  return (
    <>
      <ConstructionGantt tasks={d.tasks} />
      <div className="desktop-task-table">
        <ProTable<Task>
          rowKey="id"
          headerTitle="项目待办"
          search={false}
          options={false}
          dataSource={d.tasks}
          pagination={false}
          scroll={{ x: 750 }}
          columns={[
            {
              title: '任务',
              dataIndex: 'title',
              render: (_, t) => (
                <div className="task-title-cell">
                  <span className={'task-check ' + t.status} />
                  <strong>{t.title}</strong>
                </div>
              ),
            },
            {
              title: '负责人',
              dataIndex: 'owner_role',
              render: (_, t) => (
                <span className="assignee">
                  <Avatar size={24}>{t.owner_role?.[0] || '待'}</Avatar>
                  {t.owner_role || '待分配'}
                </span>
              ),
            },
            {
              title: '日期',
              dataIndex: 'due_date',
              render: (_, t) => t.due_date || '待安排',
            },
            {
              title: '状态',
              dataIndex: 'status',
              render: (_, t) => (
                <Select
                  virtual={false}
                  aria-label={'状态：' + t.title}
                  value={t.status === 'in_progress' ? 'doing' : t.status}
                  disabled={busy}
                  style={{ width: 116 }}
                  options={['todo', 'doing', 'done', 'cancelled'].map(
                    (value) => ({ value, label: label(value) }),
                  )}
                  onChange={(status) =>
                    run(async () => {
                      await patch('/tasks/' + t.id, initialState?.token || '', {
                        status,
                      });
                      reload();
                    })
                  }
                />
              ),
            },
            {
              title: '操作',
              valueType: 'option',
              render: (_, t) => <TaskEdit task={t} onSaved={reload} />,
            },
          ]}
          locale={{
            emptyText: <Blank text="人工确认资料后，正式待办会出现在这里。" />,
          }}
        />
      </div>
      <div className="mobile-task-list">
        <div className="section-title">
          <h2>项目待办</h2>
          <Tag>{d.tasks.length} 项</Tag>
        </div>
        {d.tasks.map((t) => (
          <article className="mobile-task-card" key={t.id}>
            <div className="task-title-cell">
              <span className={'task-check ' + t.status} />
              <strong>{t.title}</strong>
            </div>
            <p>
              {t.owner_role || '待分配'} · {t.due_date || '日期待安排'}
            </p>
            <footer>
              <Select
                virtual={false}
                aria-label={'状态：' + t.title}
                value={t.status === 'in_progress' ? 'doing' : t.status}
                disabled={busy}
                style={{ width: 116 }}
                options={['todo', 'doing', 'done', 'cancelled'].map(
                  (value) => ({ value, label: label(value) }),
                )}
                onChange={(status) =>
                  run(async () => {
                    await patch('/tasks/' + t.id, initialState?.token || '', {
                      status,
                    });
                    reload();
                  })
                }
              />
              <TaskEdit task={t} onSaved={reload} />
            </footer>
          </article>
        ))}
        {!d.tasks.length && (
          <Blank text="人工确认资料后，正式待办会出现在这里。" />
        )}
      </div>
      <ProCard variant="outlined" className="change-section">
        <SectionTitle
          title="变更与确认"
          sub="先核对影响，再由客户本人决定。"
          extra={
            <ModalForm
              name={'change-create-' + d.project.id}
              title="提出变更申请"
              trigger={
                <Button icon={<PlusOutlined aria-hidden="true" />}>
                  提交变更申请
                </Button>
              }
              onFinish={(v) =>
                run(async () => {
                  await post(
                    '/projects/' + d.project.id + '/change-requests',
                    initialState?.token || '',
                    v,
                  );
                  reload();
                }, '变更草稿已保存。')
              }
            >
              <ProFormText
                name="title"
                label="变更标题"
                rules={[{ required: true }]}
                fieldProps={{ maxLength: 240 }}
              />
              <ProFormTextArea
                name="description"
                label="变更说明"
                fieldProps={{ rows: 4, maxLength: 3000 }}
              />
              <ProFormTextArea
                name="impact"
                label="费用与工期影响"
                fieldProps={{ maxLength: 1000 }}
              />
            </ModalForm>
          }
        />
        <div className="change-grid">
          {d.changes.map((c) => (
            <article className="change-request" key={c.id}>
              <div className="change-request-heading">
                <span className="overline">CHANGE REQUEST</span>
                <Status value={c.status} />
              </div>
              <h3>{c.title}</h3>
              <p>{c.description || '暂无补充说明。'}</p>
              <div className="change-impact">
                <small>费用 / 工期影响</small>
                <p>{c.impact || '待双方核对'}</p>
              </div>
              {['draft', 'requested'].includes(c.status) && (
                <ChangeReview change={c} onSaved={reload} />
              )}{' '}
              {c.status === 'awaiting_customer' && (
                <Typography.Text type="secondary">
                  已提交，等待客户本人确认。
                </Typography.Text>
              )}
            </article>
          ))}
        </div>
        {!d.changes.length && <Blank text="暂无变更申请。" />}
      </ProCard>
    </>
  );
}
