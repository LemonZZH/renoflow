import {
  ExclamationCircleOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import {
  ModalForm,
  ProCard,
  ProForm,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { history, useModel } from '@umijs/max';
import { Alert, App, Button, Progress, Segmented, Space, Tag } from 'antd';
import { lazy, Suspense, useState } from 'react';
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
import { type Detail, patch, post } from '@/services/api';
import { COLORS } from '@/theme/tokens';
import {
  CustomerSpatialFallback,
  CustomerStudioFallback,
  JourneyStepper,
} from './CustomerPrimitives';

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

export default function CustomerProjectView({ id }: { id: string }) {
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
            strokeColor={COLORS.success}
            trailColor={COLORS.borderHairline}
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

      <section
        className="rf-customer-studio-section"
        id="customer-proposals-section"
      >
        <Suspense
          fallback={
            <CustomerStudioFallback text="正在加载您的专属落地与工艺平替方案…" />
          }
        >
          <SmartProposalPanel
            projectId={id}
            token={token}
            theme="customer"
            userRole="customer"
          />
        </Suspense>
      </section>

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
            ) && <Blank text="当前筛选下暂无计划事项。" />}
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
            {!d.changes.length && (
              <Blank text="目前没有变更申请，一切按原方案平稳推进。" />
            )}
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
