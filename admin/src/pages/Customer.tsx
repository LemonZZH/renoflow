import {
  CheckCircleFilled,
  ExclamationCircleOutlined,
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
  ProForm,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { history, Link, useModel, useParams } from '@umijs/max';
import {
  Alert,
  App,
  Button,
  ConfigProvider,
  Drawer,
  Layout,
  Progress,
  Segmented,
  Skeleton,
  Space,
  Spin,
  Tag,
} from 'antd';
import { lazy, Suspense, useEffect, useState } from 'react';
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
import HandoverDossierModal from '@/components/studio/HandoverDossierModal';
import VoiceInputButton, {
  appendTranscribedText,
} from '@/components/studio/VoiceInputButton';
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

const SpatialTwin3D = lazy(() => import('@/components/SpatialTwin3D'));
const RenderStudioPanel = lazy(
  () => import('@/components/studio/RenderStudioPanel'),
);
const SiteInspectionPanel = lazy(
  () => import('@/components/studio/SiteInspectionPanel'),
);

function CustomerSpatialFallback() {
  return (
    <div
      className="spatial-twin-shell is-customer"
      style={{ padding: 24, minHeight: 500 }}
      aria-busy="true"
    >
      <Space style={{ marginBottom: 18 }}>
        <Spin size="small" />
        <span style={{ fontWeight: 600, color: '#2C241E' }}>
          正在加载您的 3D 新家实景沙盘…
        </span>
      </Space>
      <Skeleton active paragraph={{ rows: 8 }} />
    </div>
  );
}

function CustomerStudioFallback({ text }: { text: string }) {
  return (
    <div
      className="studio-panel-shell is-customer"
      style={{ padding: 22, minHeight: 260 }}
      aria-busy="true"
    >
      <Space style={{ marginBottom: 14 }}>
        <Spin size="small" />
        <span style={{ fontWeight: 600, color: '#2C241E' }}>{text}</span>
      </Space>
      <Skeleton active paragraph={{ rows: 4 }} />
    </div>
  );
}
import { changeMode, logout } from '@/services/session';
import Forbidden from './Forbidden';

const CUSTOMER_PORTAL_THEME = {
  token: {
    colorPrimary: '#9E4A2B',
    colorPrimaryHover: '#843D22',
    colorPrimaryActive: '#6F321B',
    colorInfo: '#9E4A2B',
    colorLink: '#9E4A2B',
    colorLinkHover: '#843D22',
    colorSuccess: '#2F6B4E',
    colorWarning: '#9E6319',
    colorError: '#A83226',
    colorText: '#1A1816',
    colorTextSecondary: '#5C574F',
    colorTextTertiary: '#7A746A',
    colorBgLayout: '#F7F5F0',
    colorBgContainer: '#FFFFFF',
    colorBorder: '#DFD9CD',
    colorBorderSecondary: '#EAE4D9',
    borderRadius: 8,
    borderRadiusLG: 12,
  },
  components: {
    Button: {
      primaryShadow: 'none',
      defaultShadow: 'none',
      fontWeight: 500,
    },
    Card: {
      borderRadiusLG: 12,
    },
    Segmented: {
      trackBg: '#EFECE5',
      itemSelectedBg: '#FFFFFF',
      itemSelectedColor: '#9E4A2B',
    },
  },
};

const JOURNEY_STAGES = [
  { key: 'intake', title: '需求提交', desc: '记录居住想法与户型偏好' },
  { key: 'plan', title: '方案核对', desc: '确认预算、风格与排期' },
  { key: 'deliver', title: '施工交付', desc: '实时追踪各房间节点与变更' },
  { key: 'handover', title: '竣工验收', desc: '整体验收与暖居交付' },
] as const;

function JourneyStepper({ activeStep }: { activeStep: number }) {
  return (
    <div
      className="rf-journey-stepper"
      role="list"
      aria-label="新家装修四阶段旅程"
    >
      {JOURNEY_STAGES.map((stage, idx) => {
        const state =
          idx < activeStep
            ? 'is-done'
            : idx === activeStep
              ? 'is-current'
              : 'is-upcoming';
        return (
          <div key={stage.key} className={`rf-journey-step ${state}`} role="listitem">
            <div className="rf-journey-marker">
              {idx < activeStep ? (
                <CheckCircleFilled aria-hidden="true" />
              ) : (
                <span>{idx + 1}</span>
              )}
            </div>
            <div className="rf-journey-copy">
              <strong>{stage.title}</strong>
              <small>{stage.desc}</small>
            </div>
          </div>
        );
      })}
    </div>
  );
}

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

  const homeStage = projects.length > 0 ? 2 : intakes.length > 0 ? 1 : 0;

  return (
    <ConfigProvider theme={CUSTOMER_PORTAL_THEME}>
      <Layout className="customer-shell rf-customer-portal">
        <Layout.Header className="customer-header">
          <div className="rf-customer-header-left">
            <Link to="/customer" className="brand rf-customer-brand">
              <span className="brand-symbol">
                <HomeOutlined aria-hidden="true" />
              </span>
              <strong>
                RenoFlow 我的家<small>业主装修交付门户</small>
              </strong>
            </Link>
            <nav className="rf-customer-nav" aria-label="业主导航">
              <Link
                to="/customer"
                className={`rf-customer-nav-pill ${!id ? 'is-active' : ''}`}
              >
                我的装修
              </Link>
              {projects[0] && (
                <Link
                  to={'/customer/projects/' + projects[0].id}
                  className={`rf-customer-nav-pill ${id === projects[0].id ? 'is-active' : ''}`}
                >
                  新家沙盘与进度
                </Link>
              )}
            </nav>
          </div>
          <Space wrap size={8}>
            <span className="customer-name">
              你好，{initialState?.currentUser?.name}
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
                  <h1>
                    {initialState?.currentUser?.name
                      ? `${initialState.currentUser.name}，家的进展都在这里。`
                      : '家的进展，都在这里。'}
                  </h1>
                  <p>
                    记录新家的每一份灵感与期待，实时查看 3D
                    空间施工进展，并由您亲手确认每一个重要决定。
                  </p>
                </div>
                <IntakeModal
                  customer
                  onDone={(i) => {
                    reload();
                    setSelected(i.id);
                  }}
                />
              </div>

              <JourneyStepper activeStep={homeStage} />

              <section>
                <div className="section-title">
                  <div>
                    <h2>我的装修项目</h2>
                    <p>仅展示属于您本人账号的新家工程档案。</p>
                  </div>
                  <span className="rf-editorial-count">
                    {projects.length} 套在建新家
                  </span>
                </div>
                <div
                  className={`customer-project-grid ${projects.length === 1 ? 'is-single' : ''}`}
                >
                  {projects.map((p) => (
                    <Link
                      key={p.id}
                      to={'/customer/projects/' + p.id}
                      className="customer-project-card"
                    >
                      <div className="customer-project-card-main">
                        <div className="customer-project-card-top">
                          <span className="project-number">
                            新家档案 #{p.id.slice(0, 4)}
                          </span>
                          <Status value={p.status} />
                        </div>
                        <h2>{p.name}</h2>
                        <p>{p.address || '新家地址待与设计团队确认'}</p>
                      </div>
                      <footer>进入 3D 沙盘与进度清单 →</footer>
                    </Link>
                  ))}
                </div>
                {!projects.length && (
                  <ProCard variant="outlined">
                    <Blank text="提交装修想法后，专属设计师与项目管家会与您核对并建立新家项目。" />
                  </ProCard>
                )}
              </section>

              <section className="customer-intakes">
                <div className="section-title">
                  <div>
                    <h2>我提交的需求</h2>
                    <p>已提交的想法与户型附件随时可查，AI 梳理中断可一键重试。</p>
                  </div>
                  <Button onClick={reload}>刷新需求</Button>
                </div>
                {intakes.map((i) => (
                  <ProCard
                    variant="outlined"
                    key={i.id}
                    className="intake-receipt"
                  >
                    <span className="overline">
                      需求回执 #{i.id.slice(0, 8)}
                    </span>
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
                    <Blank text="还没有需求记录，点击右上角「提交装修需求」告诉我们您理想中的家。" />
                  </ProCard>
                )}
              </section>

              <ProCard variant="outlined" className="customer-privacy">
                <SafetyCertificateOutlined aria-hidden="true" />
                <div>
                  <h2>您的新家资料，始终由您掌控。</h2>
                  <p>
                    我们仅处理您主动填写和上传的内容，不会读取微信聊天记录。工程服务与案例分享授权完全分离，您可随时撤回授权或一键清除本人资料。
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
          RenoFlow 我的家：AI 辅助梳理，经专业管家核对与您确认后生效。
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
    </ConfigProvider>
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
        description="AI 梳理结果会由专属设计师核对后转化为正式方案，保障每项细节准确落地。"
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
            ? '您已授权使用脱敏的已确认资料作为家装案例参考，可随时撤回。撤回后将清除现有草稿。'
            : '尚未开启案例授权，您的装修服务不受任何影响。'}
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
  const [dossierOpen, setDossierOpen] = useState(false);
  const [changeForm] = ProForm.useForm();
  if (!d)
    return error ? <LoadError error={error} reload={reload} /> : <Loading />;
  const tasks = d.tasks.filter((t) => t.status !== 'cancelled'),
    done = tasks.filter((t) => t.status === 'done').length,
    pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0,
    waiting = d.changes.filter((c) => c.status === 'awaiting_customer').length;

  const projectStage =
    pct === 100 && tasks.length > 0
      ? 3
      : tasks.length > 0 || d.updates.length > 0
        ? 2
        : 1;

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
          <h1>{d.project.name}</h1>
          <p>
            {d.project.address || '新家地址待与设计团队确认'} · 档案 #
            {d.project.id.slice(0, 4)}
          </p>
        </div>
        <Space wrap>
          <Status value={d.project.status} />
          <Button
            data-testid="open-handover-dossier-btn"
            icon={<SafetyCertificateOutlined aria-hidden="true" />}
            onClick={() => setDossierOpen(true)}
          >
            交付与隐蔽维保手册
          </Button>
          <Button onClick={reload}>刷新进展</Button>
        </Space>
      </div>

      <JourneyStepper activeStep={projectStage} />

      {waiting > 0 && (
        <div className="rf-customer-change-banner" role="alert">
          <div className="rf-change-banner-left">
            <span className="rf-change-banner-icon" aria-hidden="true">
              <ExclamationCircleOutlined />
            </span>
            <div>
              <strong>待您确认变更（共 {waiting} 项需要您的决定）</strong>
              <p>
                施工团队已提交费用与工期影响说明，请您在右侧「变更与确认」核对后签字确认或退回。
              </p>
            </div>
          </div>
          <Button
            type="primary"
            onClick={() => {
              document
                .getElementById('customer-changes-section')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          >
            立即核对变更
          </Button>
        </div>
      )}

      <div className="customer-snapshot">
        <div>
          <span>工程事项完成度</span>
          <strong>
            {pct}
            <small>%</small>
          </strong>
          <Progress
            percent={pct}
            showInfo={false}
            strokeColor="#C26D3D"
            trailColor="#EFE8DC"
          />
          <p>
            已完成 {done} / {tasks.length} 项计划节点，可在下方 3D 沙盘查看各房间施工细节
          </p>
        </div>
        <div>
          <b>{tasks.length - done}</b>
          <span>进行中与待办</span>
        </div>
        <div className={waiting > 0 ? 'rf-snapshot-highlight' : undefined}>
          <b>{waiting}</b>
          <span>待您确认变更</span>
        </div>
        <div>
          <b>{d.updates.length}</b>
          <span>管家进度汇报</span>
        </div>
      </div>

      {/* Interactive 3D Renovation Spatial Twin (Warm Sunlit Homeowner Theme) */}
      <section className="rf-customer-spatial-section">
        <Suspense fallback={<CustomerSpatialFallback />}>
          <SpatialTwin3D
            projectId={id}
            projectName={d.project.name}
            theme="customer"
            editable={false}
            token={token}
            detail={d}
          />
        </Suspense>
      </section>

      {/* Warm Residential Room Renderings & Confirmation */}
      <section
        className="rf-customer-studio-section"
        id="customer-renders-section"
      >
        <Suspense
          fallback={
            <CustomerStudioFallback text="正在加载您的空间效果图与方案确认…" />
          }
        >
          <RenderStudioPanel
            projectId={id}
            token={token}
            theme="customer"
            detail={d}
          />
        </Suspense>
      </section>

      {/* Daily Site Inspection Live Feed & Concealed Works Digital Archive */}
      <section
        className="rf-customer-studio-section"
        id="customer-inspections-section"
      >
        <Suspense
          fallback={
            <CustomerStudioFallback text="正在加载每日工地巡检直播与隐蔽工程数字档案…" />
          }
        >
          <SiteInspectionPanel
            projectId={id}
            token={token}
            theme="customer"
            detail={d}
          />
        </Suspense>
      </section>

      <div className="customer-detail-grid">
        <div className="rf-customer-col">
          <ProCard variant="outlined" title="管家进度汇报">
            {d.updates.map((u) => (
              <ReportEditor customer key={u.id} report={u} onSaved={reload} />
            ))}
            {!d.updates.length && (
              <Blank text="项目管家整理发布阶段汇报后，会第一时间呈现在这里。" />
            )}
          </ProCard>
          <ProCard
            variant="outlined"
            title="新家施工清单"
            extra={<Tag color="green">{d.tasks.length} 项</Tag>}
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
              .filter(
                (t) =>
                  filter === 'all' ||
                  (filter === 'doing'
                    ? t.status === 'doing' || t.status === 'in_progress'
                    : t.status === filter),
              )
              .map((t) => (
                <div className="next-action" key={t.id}>
                  <span className={'task-check ' + t.status} />
                  <div>
                    <strong>{t.title}</strong>
                    <small>
                      {t.owner_role || '待安排负责管家'} ·{' '}
                      {t.due_date || '计划日期待定'}
                    </small>
                  </div>
                  <Status value={t.status} />
                </div>
              ))}
            {!d.tasks.some(
              (t) =>
                filter === 'all' ||
                (filter === 'doing'
                  ? t.status === 'doing' || t.status === 'in_progress'
                  : t.status === filter),
            ) && (
              <Blank text="当前筛选下暂无计划事项。" />
            )}
          </ProCard>
        </div>

        <div className="rf-customer-col" id="customer-changes-section">
          <ProCard
            variant="outlined"
            title="变更与确认"
            extra={
              <ModalForm
                form={changeForm}
                title="提出变更申请"
                trigger={
                  <Button
                    type="primary"
                    ghost
                    icon={<PlusOutlined aria-hidden="true" />}
                  >
                    提出变更
                  </Button>
                }
                onFinish={async (v) => {
                  const ok = await run(async () => {
                    await post(
                      '/projects/' + id + '/change-requests',
                      token,
                      v,
                    );
                    reload();
                  }, '变更申请已保存。');
                  if (ok) changeForm.resetFields();
                  return ok;
                }}
              >
                <ProFormText
                  name="title"
                  label="变更标题"
                  rules={[{ required: true }]}
                />
                <div className="rf-textarea-with-voice">
                  <div className="rf-textarea-voice-bar">
                    <span className="rf-textarea-voice-label">变更说明</span>
                    <VoiceInputButton
                      token={token}
                      disabled={busy}
                      prompt="家装业主变更申请说明，增项减项、主材型号调整、施工细节沟通"
                      onTranscribed={(text) => {
                        const current = String(
                          changeForm.getFieldValue('description') || '',
                        );
                        changeForm.setFieldValue(
                          'description',
                          appendTranscribedText(current, text),
                        );
                      }}
                    />
                  </div>
                  <ProFormTextArea
                    name="description"
                    fieldProps={{
                      'aria-label': '变更说明',
                      rows: 4,
                      placeholder: '请描述需要调整的内容、材料偏好或期望效果…',
                    }}
                  />
                </div>
              </ModalForm>
            }
          >
            {d.changes.map((c) => (
              <article
                className={`change-request ${c.status === 'awaiting_customer' ? 'is-awaiting' : ''}`}
                key={c.id}
              >
                <div className="change-request-heading">
                  <h3>{c.title}</h3>
                  <Status value={c.status} />
                </div>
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
                            c.impact || '请与团队核对费用和工期影响后确认。',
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
            {!d.changes.length && <Blank text="目前没有变更申请，一切按原方案平稳推进。" />}
          </ProCard>

          <ProCard variant="outlined" title="补充新家想法">
            <p className="muted" style={{ marginBottom: 12 }}>
              随时补充现场照片、喜欢的参考图或调整意见，专属管家会第一时间跟进。
            </p>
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

          <ProCard variant="outlined" title="隐私与案例授权">
            <p className="muted" style={{ marginBottom: 12 }}>
              {d.lead.marketing_consent
                ? '您已授权使用脱敏已确认资料整理案例分享，可随时撤回。'
                : '尚未开启案例授权，您的装修服务不受任何影响。'}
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
      <HandoverDossierModal
        open={dossierOpen}
        onClose={() => setDossierOpen(false)}
        projectId={d.project.id}
        token={token}
        theme="customer"
      />
    </>
  );
}
