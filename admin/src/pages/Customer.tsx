import {
  ArrowRightOutlined,
  HomeOutlined,
  LogoutOutlined,
  PlusOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import {
  ModalForm,
  ProCard,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { history, Link, useModel, useParams } from '@umijs/max';
import {
  Alert,
  App,
  Button,
  Drawer,
  Layout,
  Progress,
  Segmented,
  Space,
  Tag,
} from 'antd';
import { useEffect, useState } from 'react';
import {
  Blank,
  LoadError,
  Loading,
  Status,
  useJob,
  useRecord,
} from '@/components/common';
import { ReportEditor } from '@/components/Editors';
import IntakeModal from '@/components/IntakeModal';
import {
  type Analysis,
  analyzeIntakeStream,
  type Asset,
  api,
  type Detail,
  type Intake,
  type Lead,
  type Project,
  patch,
  post,
} from '@/services/api';
import { changeMode, logout } from '@/services/session';
import Forbidden from './Forbidden';
export default function Customer() {
  const { initialState } = useModel('@@initialState');
  return initialState?.currentUser?.role === 'customer' ? (
    <CustomerSpace />
  ) : (
    <Forbidden customer />
  );
}
function CustomerSpace() {
  const { id } = useParams();
  const { initialState } = useModel('@@initialState');
  const { modal } = App.useApp();
  const token = initialState?.token || '';
  const [projects, setProjects] = useState<Project[]>([]),
    [intakes, setIntakes] = useState<Intake[]>([]),
    [version, setVersion] = useState(0),
    [selected, setSelected] = useState(''),
    [error, setError] = useState('');
  const { run, busy } = useJob();
  const reload = () => setVersion((v) => v + 1);
  useEffect(() => {
    let live = true;
    Promise.all([
      api<Project[]>('/projects', token),
      api<Intake[]>('/me/intakes', token),
    ])
      .then(([p, i]) => {
        if (live) {
          setProjects(p);
          setIntakes(i);
          setError('');
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [token, version]);
  return (
    <Layout className="customer-shell">
      <Layout.Header className="customer-header">
        <Link to="/customer" className="brand">
          <span className="brand-symbol">
            <HomeOutlined aria-hidden="true" />
          </span>
          <strong>
            RenoFlow<small>我的家</small>
          </strong>
        </Link>
        <Space wrap>
          <span className="customer-name">
            {initialState?.currentUser?.name}
          </span>
          <Button
            icon={<SwapOutlined aria-hidden="true" />}
            onClick={() => changeMode('admin')}
          >
            公司工作台
          </Button>
          <Button
            type="text"
            aria-label="退出客户演示"
            icon={<LogoutOutlined aria-hidden="true" />}
            onClick={() => logout('customer')}
          />
        </Space>
      </Layout.Header>
      <Layout.Content className="customer-content">
        {error && <LoadError error={error} reload={reload} />}{' '}
        {id ? (
          <CustomerProject id={id} />
        ) : (
          <>
            <div className="customer-greeting">
              <div>
                <span className="overline">YOUR HOME, IN PROGRESS</span>
                <h1>家的进展，都在这里。</h1>
                <p>你的想法与每一次重要决定，都有记录。</p>
              </div>
              <IntakeModal
                customer
                onDone={(i) => {
                  reload();
                  setSelected(i.id);
                }}
              />
            </div>
            <section>
              <div className="section-title">
                <div>
                  <h2>我的装修项目</h2>
                  <p>仅显示属于当前客户身份的项目。</p>
                </div>
                <Tag>{projects.length} 个项目</Tag>
              </div>
              <div className="customer-project-grid">
                {projects.map((p) => (
                  <Link
                    key={p.id}
                    to={'/customer/projects/' + p.id}
                    className="customer-project-card"
                  >
                    <span className="project-number">
                      MY HOME / {p.id.slice(0, 4)}
                    </span>
                    <HomeOutlined aria-hidden="true" className="home-outline" />
                    <Status value={p.status} />
                    <h2>{p.name}</h2>
                    <p>{p.address || '地址待双方确认'}</p>
                    <footer>
                      查看进展与确认事项{' '}
                      <ArrowRightOutlined aria-hidden="true" />
                    </footer>
                  </Link>
                ))}
              </div>
              {!projects.length && (
                <ProCard variant="outlined">
                  <Blank text="提交需求后，公司会联系你并创建装修项目。" />
                </ProCard>
              )}
            </section>
            <section className="customer-intakes">
              <div className="section-title">
                <div>
                  <h2>我提交的需求</h2>
                  <p>已提交的资料可以再次查看，AI 整理失败可安全重试。</p>
                </div>
                <Button onClick={reload}>刷新需求</Button>
              </div>
              {intakes.map((i) => (
                <ProCard
                  variant="outlined"
                  key={i.id}
                  className="intake-receipt"
                >
                  <span className="overline">INTAKE / {i.id.slice(0, 8)}</span>
                  <p>{i.text || '附件需求'}</p>
                  <Space wrap>
                    <Button onClick={() => setSelected(i.id)}>
                      查看结果与授权
                    </Button>
                    <Button
                      icon={<RobotOutlined aria-hidden="true" />}
                      loading={busy}
                      onClick={() =>
                        run(async () => {
                          await analyzeIntakeStream(i.id, token);
                          setSelected(i.id);
                          reload();
                        }, '资料已整理，等待工作人员核对。')
                      }
                    >
                      AI 整理 / 重试
                    </Button>
                  </Space>
                </ProCard>
              ))}
              {!intakes.length && (
                <ProCard variant="outlined">
                  <Blank text="暂无需求，先告诉我们你的想法。" />
                </ProCard>
              )}
            </section>
            <ProCard variant="outlined" className="customer-privacy">
              <SafetyCertificateOutlined aria-hidden="true" />
              <div>
                <h2>你的资料，由你掌握。</h2>
                <p>
                  仅处理主动填写、粘贴和选择的资料，不读取微信聊天记录。项目服务与营销授权分离；部署方启用真实模型后，资料可能发送至配置的
                  AI 服务。
                </p>
                <Button
                  danger
                  loading={busy}
                  onClick={() =>
                    modal.confirm({
                      title: '永久删除本人提交的全部资料？',
                      content:
                        '会删除当前身份的需求、附件和相关项目、任务、报告与营销草稿，无法恢复。只保留不含正文的操作审计。',
                      okText: '确认删除全部资料',
                      cancelText: '取消',
                      okButtonProps: { danger: true },
                      onOk: () =>
                        run(async () => {
                          await api('/me/data', token, 'DELETE');
                          setSelected('');
                          reload();
                        }, '本人资料已删除。'),
                    })
                  }
                >
                  删除我提交的全部资料
                </Button>
              </div>
            </ProCard>
          </>
        )}
      </Layout.Content>
      <Layout.Footer className="customer-footer">
        RenoFlow AI Studio · AI 辅助整理，人工核对后生效。
        <br />
        支持微信小程序微信登录与独立隔离沙箱体验。
      </Layout.Footer>
      <Drawer
        title="需求结果与授权"
        open={!!selected}
        onClose={() => setSelected('')}
        size={600}
        destroyOnHidden
      >
        {selected && <Receipt id={selected} key={selected + '-' + version} />}
      </Drawer>
    </Layout>
  );
}
function Receipt({ id }: { id: string }) {
  const { initialState } = useModel('@@initialState');
  const token = initialState?.token || '';
  const {
    data: d,
    error,
    reload,
  } = useRecord<{
    intake: Intake;
    lead: Lead;
    analyses: Analysis[];
    assets: Asset[];
  }>('/intakes/' + id);
  const { run, busy } = useJob();
  if (!d)
    return error ? <LoadError error={error} reload={reload} /> : <Loading />;
  return (
    <div className="receipt-detail">
      <Alert
        type="info"
        showIcon
        title="需求已保存"
        description="AI 输出等待工作人员核对，Mock 是演示规则，不识别图片内容。"
      />
      {d.analyses.map((a) => (
        <ProCard variant="outlined" key={a.id}>
          <Status value={a.status} />
          <h3>需求整理结果</h3>
          <p>
            {a.result_json.summary || a.error || '可重试整理或等待人工补录。'}
          </p>
          {a.error && <Alert type="warning" title={a.error} />}
          <h4>待确认问题</h4>
          {a.result_json.questions?.map((q) => (
            <p key={q}>• {q}</p>
          ))}
        </ProCard>
      ))}
      <Button
        icon={<RobotOutlined aria-hidden="true" />}
        loading={busy}
        onClick={() =>
          run(async () => {
            await analyzeIntakeStream(id, token);
            reload();
          })
        }
      >
        AI 整理 / 重试
      </Button>
      {d.assets.map((a) => (
        <Alert
          key={a.id}
          type="warning"
          title={a.filename}
          description={a.parse_note || '文字解析完成，仍需核对原文。'}
        />
      ))}
      <ProCard variant="outlined" title="独立营销授权">
        <p>
          {d.lead.marketing_consent
            ? '你已授权使用脱敏的已确认资料生成营销草稿，可随时撤回。撤回后将清除现有草稿。'
            : '尚未授权营销，项目服务不受影响。'}
        </p>
        <Button
          icon={<SafetyCertificateOutlined aria-hidden="true" />}
          loading={busy ? { delay: 150 } : false}
          onClick={() =>
            run(async () => {
              await patch('/leads/' + d.lead.id + '/consent', token, {
                marketing_consent: !d.lead.marketing_consent,
              });
              reload();
            }, '营销授权已更新。')
          }
        >
          {d.lead.marketing_consent ? '撤回营销授权' : '授权营销草稿'}
        </Button>
      </ProCard>
    </div>
  );
}
function CustomerProject({ id }: { id: string }) {
  const { initialState } = useModel('@@initialState');
  const token = initialState?.token || '';
  const { modal } = App.useApp();
  const { data: d, error, reload } = useRecord<Detail>('/projects/' + id);
  const { run, busy } = useJob();
  const [filter, setFilter] = useState('all');
  if (!d)
    return error ? <LoadError error={error} reload={reload} /> : <Loading />;
  const tasks = d.tasks.filter((t) => t.status !== 'cancelled'),
    done = tasks.filter((t) => t.status === 'done').length,
    waiting = d.changes.filter((c) => c.status === 'awaiting_customer').length;
  return (
    <>
      <Button
        type="link"
        className="customer-back"
        onClick={() => history.push('/customer')}
      >
        ← 返回我的装修
      </Button>
      <div className="customer-project-heading">
        <div>
          <span className="overline">MY HOME / 项目空间</span>
          <h1>{d.project.name}</h1>
          <p>{d.project.address || '地址待双方确认'}</p>
        </div>
        <Button onClick={reload}>刷新进展</Button>
      </div>
      <div className="customer-snapshot">
        <div>
          <span>已完成任务</span>
          <strong>
            {tasks.length ? Math.round((done / tasks.length) * 100) : 0}
            <small>%</small>
          </strong>
          <Progress
            percent={tasks.length ? Math.round((done / tasks.length) * 100) : 0}
            showInfo={false}
            strokeColor={{ '0%': '#1E3A5F', '100%': '#2563EB' }}
            trailColor="#E2E8F0"
          />
          <p>
            {done} / {tasks.length} 项 · 不代表施工完成比例
          </p>
        </div>
        <div>
          <b>{tasks.length - done}</b>
          <span>剩余任务</span>
        </div>
        <div>
          <b>{waiting}</b>
          <span>待你确认</span>
        </div>
        <div>
          <b>{d.updates.length}</b>
          <span>已发布汇报</span>
        </div>
      </div>
      {waiting > 0 && (
        <Alert
          type="warning"
          showIcon
          title={'有 ' + waiting + ' 项变更等待你确认'}
          description="请核对描述、费用和工期影响后再决定。"
        />
      )}
      <div className="customer-detail-grid">
        <div>
          <ProCard variant="outlined" title="已发布进度汇报">
            {d.updates.map((u) => (
              <ReportEditor customer key={u.id} report={u} onSaved={reload} />
            ))}
            {!d.updates.length && (
              <Blank text="暂无已发布汇报，工作人员发布后可在此查看。" />
            )}
          </ProCard>
          <ProCard
            variant="outlined"
            title="项目待办"
            extra={<Tag>{d.tasks.length} 项</Tag>}
          >
            <Segmented
              value={filter}
              onChange={(v) => setFilter(String(v))}
              options={[
                { label: '全部', value: 'all' },
                { label: '进行中', value: 'doing' },
                { label: '已完成', value: 'done' },
              ]}
            />
            {d.tasks
              .filter((t) => filter === 'all' || t.status === filter)
              .map((t) => (
                <div className="next-action" key={t.id}>
                  <span className={'task-check ' + t.status} />
                  <div>
                    <strong>{t.title}</strong>
                    <small>
                      {t.owner_role || '待分配'} · {t.due_date || '日期待安排'}
                    </small>
                  </div>
                  <Status value={t.status} />
                </div>
              ))}
            {!d.tasks.some((t) => filter === 'all' || t.status === filter) && (
              <Blank text="当前分类下暂无任务。" />
            )}
          </ProCard>
        </div>
        <div>
          <ProCard
            variant="outlined"
            title="变更与确认"
            extra={
              <ModalForm
                title="提出变更申请"
                trigger={
                  <Button icon={<PlusOutlined aria-hidden="true" />}>
                    提出变更
                  </Button>
                }
                onFinish={(v) =>
                  run(async () => {
                    await post(
                      '/projects/' + id + '/change-requests',
                      token,
                      v,
                    );
                    reload();
                  }, '变更申请已保存。')
                }
              >
                <ProFormText
                  name="title"
                  label="变更标题"
                  rules={[{ required: true }]}
                />
                <ProFormTextArea
                  name="description"
                  label="变更说明"
                  fieldProps={{ rows: 4 }}
                />
              </ModalForm>
            }
          >
            {d.changes.map((c) => (
              <article className="change-request" key={c.id}>
                <Status value={c.status} />
                <h3>{c.title}</h3>
                <p>{c.description}</p>
                <Alert
                  type="info"
                  title="费用与工期影响"
                  description={c.impact || '待双方核对'}
                />
                {c.status === 'awaiting_customer' && (
                  <Space>
                    <Button
                      type="primary"
                      loading={busy}
                      onClick={() =>
                        modal.confirm({
                          title: '确认这项变更？',
                          content:
                            c.impact || '请与公司核对费用和工期影响后确认。',
                          okText: '确认变更',
                          cancelText: '再核对一下',
                          onOk: () =>
                            run(async () => {
                              await patch('/change-requests/' + c.id, token, {
                                status: 'confirmed',
                              });
                              reload();
                            }, '已确认变更。'),
                        })
                      }
                    >
                      确认变更
                    </Button>
                    <Button
                      loading={busy}
                      onClick={() =>
                        modal.confirm({
                          title: '拒绝这项变更？',
                          okText: '确认拒绝',
                          cancelText: '取消',
                          onOk: () =>
                            run(async () => {
                              await patch('/change-requests/' + c.id, token, {
                                status: 'rejected',
                              });
                              reload();
                            }, '已拒绝变更。'),
                        })
                      }
                    >
                      拒绝变更
                    </Button>
                  </Space>
                )}
              </article>
            ))}
            {!d.changes.length && <Blank text="暂无变更申请。" />}
          </ProCard>
          <ProCard variant="outlined" title="继续沟通">
            <p>补充文字、图片或聊天文件，工作人员会核对并跟进。</p>
            <IntakeModal
              customer
              projectId={id}
              onDone={reload}
              trigger={
                <Button icon={<PlusOutlined aria-hidden="true" />}>
                  补充文字 / 图片 / 文件
                </Button>
              }
            />
          </ProCard>
          <ProCard variant="outlined" title="资料与营销授权">
            <p>
              {d.lead.marketing_consent
                ? '已授权使用脱敏已确认资料生成营销草稿，可随时撤回。'
                : '尚未授权营销，项目服务不受影响。'}
            </p>
            <Button
              icon={<SafetyCertificateOutlined aria-hidden="true" />}
              loading={busy ? { delay: 150 } : false}
              onClick={() =>
                run(async () => {
                  await patch('/leads/' + d.lead.id + '/consent', token, {
                    marketing_consent: !d.lead.marketing_consent,
                  });
                  reload();
                }, '授权状态已更新。')
              }
            >
              {d.lead.marketing_consent ? '撤回营销授权' : '授权营销草稿'}
            </Button>
          </ProCard>
        </div>
      </div>
    </>
  );
}
