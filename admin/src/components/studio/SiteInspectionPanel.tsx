import {
  AlertOutlined,
  CameraOutlined,
  CheckCircleOutlined,
  CrownOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  FileImageOutlined,
  ReloadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  ScanOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { ProCard } from '@ant-design/pro-components';
import {
  Alert,
  App,
  Badge,
  Button,
  Checkbox,
  Empty,
  Input,
  Segmented,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
  Upload,
} from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  type Asset,
  assetDownloadUrl,
  type ConcealedSystemStatus,
  type ConcealedSystemType,
  createSiteInspection,
  type Detail,
  date,
  getProjectInspections,
  getServicePackage,
  getSpatialPlan,
  label,
  patchSiteInspection,
  post,
  type ServicePackage,
  type ServiceTier,
  type SiteInspection,
  type SiteInspectionChecklistItem,
  type SiteInspectionConcealedFinding,
  type SiteInspectionDefect,
  type SpatialPhase,
  type SpatialPlan,
  updateServicePackage,
} from '@/services/api';
import {
  buildFallbackSpatialPlan,
  CONCEALED_STATUS_META,
  CONCEALED_SYSTEM_META,
  normalizeSpatialPlan,
  PHASE_META,
  PHASE_OPTIONS,
} from '../spatial/types';
import AuthImage from './AuthImage';
import VoiceInputButton, { appendTranscribedText } from './VoiceInputButton';

export interface SiteInspectionPanelProps {
  projectId: string;
  token: string;
  theme?: 'staff' | 'customer';
  detail?: Detail;
  onSpatialSynced?: () => void;
}

const PASS_STATUS_COLORS: Record<string, string> = {
  pass: 'success',
  warning: 'warning',
  fail: 'error',
  pending: 'default',
};

const TIER_DEFAULT_FEATURES: Record<ServiceTier, string[]> = {
  standard: [
    '关键节点完工播报',
    '变更与主材确认留痕',
    '3D 空间沙盘进度同步',
  ],
  vip_patrol: [
    '每日工地实拍打卡直播',
    'AI 多模态视觉质检排雷',
    '隐蔽工程（水电/防水/燃气）永久数字建档',
    '异常风险自动标记至 3D 沙盘',
  ],
};

function normalizeChecklistItem(
  item: SiteInspectionChecklistItem | string,
): SiteInspectionChecklistItem {
  if (typeof item === 'string') {
    return { item, status: 'pass' };
  }
  return item;
}

function normalizeDefect(
  defect: SiteInspectionDefect | string,
): SiteInspectionDefect {
  if (typeof defect === 'string') {
    return { title: defect, severity: 'warning' };
  }
  return defect;
}

function normalizeConcealedFinding(
  finding: SiteInspectionConcealedFinding | string,
): { systemLabel: string; statusLabel: string; statusColor: string; note: string } {
  if (typeof finding === 'string') {
    return {
      systemLabel: '隐蔽核验',
      statusLabel: '记录',
      statusColor: 'default',
      note: finding,
    };
  }
  const sysMeta =
    CONCEALED_SYSTEM_META[finding.system_type as ConcealedSystemType];
  const stMeta =
    CONCEALED_STATUS_META[finding.status as ConcealedSystemStatus];
  return {
    systemLabel: sysMeta?.label || label(finding.system_type),
    statusLabel: stMeta?.label || label(finding.status),
    statusColor: stMeta?.tagColor || 'default',
    note: finding.note || '',
  };
}

export default function SiteInspectionPanel({
  projectId,
  token,
  theme = 'staff',
  detail,
  onSpatialSynced,
}: SiteInspectionPanelProps) {
  const { message } = App.useApp();
  const isStaff = theme === 'staff';

  const [plan, setPlan] = useState<SpatialPlan>(() =>
    buildFallbackSpatialPlan(projectId, detail),
  );
  const [pkg, setPkg] = useState<ServicePackage>({
    project_id: projectId,
    service_tier: detail?.project?.service_tier || 'standard',
  });
  const [inspections, setInspections] = useState<SiteInspection[]>([]);
  const [loading, setLoading] = useState(true);
  const [tierBusy, setTierBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState('');
  const [customerView, setCustomerView] = useState<'feed' | 'archive'>('feed');

  // Staff check-in form state
  const [roomId, setRoomId] = useState('bathroom-master');
  const [phase, setPhase] = useState<SpatialPhase>('waterproof');
  const [notes, setNotes] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('');
  const [runAiVision, setRunAiVision] = useState(true);
  const [syncSpatial, setSyncSpatial] = useState(true);
  const [publishToCustomer, setPublishToCustomer] = useState(true);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    };
  }, [photoPreviewUrl]);

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [remotePlan, remotePkg, remoteList] = await Promise.all([
        getSpatialPlan(token, projectId).catch(() => null),
        getServicePackage(token, projectId).catch(() => null),
        getProjectInspections(token, projectId).catch(() => []),
      ]);
      const normalized = normalizeSpatialPlan(projectId, remotePlan, detail);
      setPlan(normalized);
      if (remotePkg) setPkg(remotePkg);
      setInspections(Array.isArray(remoteList) ? remoteList : []);
      if (normalized.rooms.length && !normalized.rooms.some((r) => r.id === roomId)) {
        setRoomId(normalized.rooms[0].id);
        setPhase(normalized.rooms[0].phase);
      }
    } finally {
      setLoading(false);
    }
  }, [token, projectId, detail, roomId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRoomSelect = (nextRoomId: string) => {
    setRoomId(nextRoomId);
    const matched = plan.rooms.find((r) => r.id === nextRoomId);
    if (matched) setPhase(matched.phase);
  };

  const handleTierSwitch = async (nextTier: ServiceTier) => {
    if (nextTier === pkg.service_tier) return;
    setTierBusy(true);
    try {
      const updated = await updateServicePackage(token, projectId, {
        service_tier: nextTier,
      });
      setPkg(updated);
      message.success(
        nextTier === 'vip_patrol'
          ? '已升级为「VIP 每日云监理」服务档位，业主端同步展示专属权益。'
          : '已切换为「标准节点播报」服务档位。',
      );
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '切换服务套餐失败，请重试。',
      );
    } finally {
      setTierBusy(false);
    }
  };

  const handleSubmitInspection = async () => {
    if (!roomId) {
      message.warning('请先选择巡检房间。');
      return;
    }
    if (!notes.trim() && !photoFile) {
      message.warning('请填写现场巡检说明或上传施工实拍照片。');
      return;
    }
    setSubmitting(true);
    try {
      let assetId: string | undefined;
      if (photoFile) {
        const body = new FormData();
        body.set('file', photoFile);
        body.set('processing_consent', 'true');
        body.set('original_filename', photoFile.name);
        const uploadedAsset = await post<Asset>('/assets', token, body);
        assetId = uploadedAsset.id;
      }
      const created = await createSiteInspection(token, projectId, {
        room_id: roomId,
        phase,
        asset_id: assetId || null,
        notes:
          notes.trim() ||
          `现场 ${PHASE_OPTIONS.find((p) => p.value === phase)?.label || phase} 巡检实拍打卡。`,
        run_ai_vision: runAiVision,
        publish_to_customer: publishToCustomer,
        sync_spatial_plan: syncSpatial,
      });
      setInspections((prev) => [created, ...prev]);
      setNotes('');
      setPhotoFile(null);
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
        setPhotoPreviewUrl('');
      }
      if (syncSpatial) {
        onSpatialSynced?.();
      }
      message.success(
        runAiVision
          ? '每日巡检打卡完成，已完成 AI 视觉质检分析！'
          : '每日巡检打卡已记录。',
      );
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '提交工地巡检失败，请重试。',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePublish = async (
    inspection: SiteInspection,
    published: boolean,
  ) => {
    setTogglingId(inspection.id);
    try {
      const updated = await patchSiteInspection(token, inspection.id, {
        published_to_customer: published,
      });
      setInspections((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      message.success(
        published ? '该条巡检记录已实时同步至业主端。' : '已设为仅企业内部可见。',
      );
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '更新发布状态失败，请重试。',
      );
    } finally {
      setTogglingId('');
    }
  };

  const isVip = pkg.service_tier === 'vip_patrol';
  const tierFeatures =
    pkg.features && pkg.features.length > 0
      ? pkg.features
      : TIER_DEFAULT_FEATURES[pkg.service_tier] ||
        TIER_DEFAULT_FEATURES.standard;

  const concealedStats = useMemo(() => {
    let total = 0;
    let verified = 0;
    let issues = 0;
    for (const r of plan.rooms) {
      for (const cs of r.concealed_systems || []) {
        total += 1;
        if (cs.status === 'verified') verified += 1;
        if (cs.status === 'issue') issues += 1;
      }
    }
    return { total, verified, issues };
  }, [plan.rooms]);

  return (
    <div
      className={`studio-panel-shell ${isStaff ? 'is-staff' : 'is-customer'}`}
      data-testid="site-inspection-panel"
    >
      {/* Service Tier Banner */}
      <div
        className={`studio-tier-banner ${isVip ? 'is-vip' : 'is-standard'}`}
      >
        <div className="studio-tier-main">
          <span className="studio-tier-emblem" aria-hidden="true">
            {isVip ? <CrownOutlined /> : <SafetyCertificateOutlined />}
          </span>
          <div>
            <div className="studio-tier-title-row">
              <strong>
                {isVip
                  ? 'VIP 每日云监理已开启'
                  : '标准节点交付播报'}
              </strong>
              <Tag color={isVip ? 'gold' : 'default'}>
                {label(pkg.service_tier)}
              </Tag>
              <Tag color="cyan">
                隐蔽建档 {concealedStats.verified}/{concealedStats.total} 已验
              </Tag>
              {pkg.inspection_cadence && (
                <Tag color="blue">{pkg.inspection_cadence}</Tag>
              )}
            </div>
            <div className="studio-tier-features">
              {tierFeatures.map((feat) => (
                <span key={feat}>
                  <CheckCircleOutlined aria-hidden="true" /> {feat}
                </span>
              ))}
            </div>
          </div>
        </div>
        <Space wrap>
          {isStaff ? (
            <Segmented
              size="small"
              disabled={tierBusy}
              value={pkg.service_tier}
              onChange={(v) => void handleTierSwitch(v as ServiceTier)}
              options={[
                { label: '标准节点播报', value: 'standard' },
                { label: 'VIP 每日云监理', value: 'vip_patrol' },
              ]}
            />
          ) : (
            <Tag color={isVip ? 'gold' : 'orange'}>
              {isVip ? '专属尊享权益生效中' : '标准交付保障'}
            </Tag>
          )}
          <Button
            size="small"
            icon={<ReloadOutlined aria-hidden="true" />}
            loading={loading}
            onClick={() => void loadData()}
          >
            刷新
          </Button>
        </Space>
      </div>

      {/* Staff Daily Check-In + AI Vision QA Form */}
      {isStaff && (
        <ProCard
          variant="outlined"
          className="studio-inspection-form-card"
          title={
            <Space>
              <ScanOutlined style={{ color: '#2563EB' }} />
              <span>每日工地巡检打卡 · AI 视觉识图主动质检</span>
            </Space>
          }
          extra={
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              拍照上传 → AI 识图查隐患 → 一键联动 3D 进度与业主直播
            </Typography.Text>
          }
        >
          <div className="studio-inspection-form-grid">
            <div className="studio-form-row">
              <label htmlFor="insp-room">巡检房间</label>
              <Select
                id="insp-room"
                virtual={false}
                value={roomId}
                onChange={handleRoomSelect}
                options={plan.rooms.map((r) => ({
                  value: r.id,
                  label: `${r.name}（当前 ${PHASE_META[r.phase]?.short || r.phase} · ${r.progress_pct}%）`,
                }))}
              />
            </div>

            <div className="studio-form-row">
              <label htmlFor="insp-phase">施工工序阶段</label>
              <Select
                id="insp-phase"
                virtual={false}
                value={phase}
                onChange={setPhase}
                options={PHASE_OPTIONS}
              />
            </div>

            <div className="studio-form-row" style={{ gridColumn: '1 / -1' }}>
              <div className="studio-form-label-row">
                <label htmlFor="insp-notes">现场巡检记录与实测数据</label>
                <VoiceInputButton
                  token={token}
                  disabled={submitting}
                  prompt="工地现场巡检记录，水电布管、防水闭水试验、泥木安装、实测数据"
                  onTranscribed={(text) =>
                    setNotes((prev) => appendTranscribedText(prev, text))
                  }
                />
              </div>
              <Input.TextArea
                id="insp-notes"
                rows={2}
                maxLength={1000}
                placeholder="例如：主卫闭水试验满 24h，楼下顶面无渗水痕迹；PPR 热水管打压 0.8MPa 稳压无压降…"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className="studio-form-row" style={{ gridColumn: '1 / -1' }}>
              <label>上传施工现场实拍照片（可选，支持 AI 视觉质检）</label>
              <div className="studio-photo-upload-row">
                <Upload
                  accept=".jpg,.jpeg,.png,.webp"
                  showUploadList={false}
                  beforeUpload={(file) => {
                    if (file.size > 20 * 1024 * 1024) {
                      message.error('照片不能超过 20MB。');
                      return Upload.LIST_IGNORE;
                    }
                    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
                    setPhotoFile(file);
                    setPhotoPreviewUrl(URL.createObjectURL(file));
                    return false;
                  }}
                >
                  <Button icon={<UploadOutlined aria-hidden="true" />}>
                    {photoFile ? '更换现场照片' : '选择施工实拍照片'}
                  </Button>
                </Upload>
                {photoFile && (
                  <Space size={8}>
                    {photoPreviewUrl && (
                      <img
                        src={photoPreviewUrl}
                        alt="待上传现场实拍"
                        className="studio-upload-thumb"
                      />
                    )}
                    <Tag icon={<FileImageOutlined />} color="blue">
                      {photoFile.name}
                    </Tag>
                    <Button
                      size="small"
                      type="link"
                      danger
                      onClick={() => {
                        setPhotoFile(null);
                        if (photoPreviewUrl) {
                          URL.revokeObjectURL(photoPreviewUrl);
                          setPhotoPreviewUrl('');
                        }
                      }}
                    >
                      移除
                    </Button>
                  </Space>
                )}
              </div>
            </div>
          </div>

          <div className="studio-inspection-switches">
            <Checkbox
              checked={runAiVision}
              onChange={(e) => setRunAiVision(e.target.checked)}
            >
              <strong>启用 AI 视觉识图质检</strong>
              <small>（自动判定工序进度、识别布管/防水隐患）</small>
            </Checkbox>
            <Checkbox
              checked={syncSpatial}
              onChange={(e) => setSyncSpatial(e.target.checked)}
            >
              <strong>同步更新 3D 空间进度与风险点</strong>
            </Checkbox>
            <Checkbox
              checked={publishToCustomer}
              onChange={(e) => setPublishToCustomer(e.target.checked)}
            >
              <strong>实时同步给业主</strong>
            </Checkbox>
          </div>

          <div className="studio-inspection-submit-bar">
            <Button
              type="primary"
              icon={<CameraOutlined aria-hidden="true" />}
              loading={submitting}
              onClick={() => void handleSubmitInspection()}
            >
              提交今日巡检打卡并运行 AI 质检
            </Button>
          </div>
        </ProCard>
      )}

      {/* Customer view toggle: Daily Live Feed vs Concealed Works Archive */}
      {!isStaff && (
        <div className="studio-customer-insp-toolbar">
          <div>
            <h3>每日工地巡检直播 &amp; 隐蔽工程数字档案</h3>
            <p>
              工地每日实拍、AI 质检结论与墙内水电防水隐蔽记录长期留存，入住后维保可随时查阅。
            </p>
          </div>
          <Segmented
            value={customerView}
            onChange={(v) => setCustomerView(v as 'feed' | 'archive')}
            options={[
              {
                label: `每日巡检直播 (${inspections.length})`,
                value: 'feed',
              },
              {
                label: `隐蔽工程数字档案 (${concealedStats.total})`,
                value: 'archive',
              },
            ]}
          />
        </div>
      )}

      {/* Customer Concealed Works Digital Archive View */}
      {!isStaff && customerView === 'archive' ? (
        <div className="studio-concealed-archive-grid">
          {plan.rooms.map((room) => (
            <ProCard
              key={room.id}
              variant="outlined"
              className="studio-archive-room-card"
              title={
                <Space>
                  <span>{room.name}</span>
                  <Tag>{room.area_sqm} ㎡</Tag>
                </Space>
              }
              extra={
                <Tag color={PHASE_META[room.phase]?.tagColor}>
                  {PHASE_META[room.phase]?.label || room.phase}
                </Tag>
              }
            >
              {(room.concealed_systems || []).length ? (
                <div className="spatial-pins-list">
                  {(room.concealed_systems || []).map((cs) => {
                    const meta =
                      CONCEALED_SYSTEM_META[cs.system_type] ||
                      CONCEALED_SYSTEM_META.electrical;
                    const st =
                      CONCEALED_STATUS_META[cs.status] ||
                      CONCEALED_STATUS_META.planned;
                    return (
                      <div
                        key={cs.id}
                        className={`spatial-concealed-item status-${cs.status}`}
                      >
                        <div className="spatial-concealed-head">
                          <span
                            className="spatial-concealed-dot"
                            style={{ background: meta.hex }}
                          />
                          <strong>{cs.label}</strong>
                          <Tag color={st.tagColor}>{st.label}</Tag>
                        </div>
                        <p>{cs.spec}</p>
                        {cs.checkpoint_note && (
                          <small className="spatial-concealed-note">
                            核验记录：{cs.checkpoint_note}
                          </small>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  该空间暂无登记隐蔽管线。
                </Typography.Text>
              )}
            </ProCard>
          ))}
        </div>
      ) : (
        /* Reverse Chronological Site Inspection Timeline */
        <Spin spinning={loading}>
          {inspections.length === 0 ? (
            <ProCard variant="outlined" className="studio-empty-card">
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  isStaff
                    ? '尚未录入工地每日巡检记录，请在上方选择房间并提交首条现场打卡与 AI 视觉质检。'
                    : '工长和项目管家发布每日工地巡检实拍后，会实时同步展示在这里。'
                }
              />
            </ProCard>
          ) : (
            <div className="studio-inspection-timeline">
              {inspections.map((insp) => {
                const ai = insp.ai_vision_json;
                const phaseInfo =
                  PHASE_META[insp.phase as SpatialPhase] || PHASE_META.mep;
                const checklist = (ai?.checklist_items || []).map(
                  normalizeChecklistItem,
                );
                const defects = (ai?.detected_defects || []).map(
                  normalizeDefect,
                );
                const concealedFindings = ai?.concealed_findings || [];

                return (
                  <article
                    key={insp.id}
                    className={`studio-inspection-card pass-${insp.pass_status}`}
                  >
                    <div className="studio-inspection-card-head">
                      <div>
                        <Space size={6} wrap>
                          <Tag color={phaseInfo.tagColor}>
                            {phaseInfo.label}
                          </Tag>
                          <strong>{insp.room_name}</strong>
                          <Tag
                            color={
                              PASS_STATUS_COLORS[insp.pass_status] || 'default'
                            }
                          >
                            {label(insp.pass_status)}
                          </Tag>
                          {insp.asset_filename && (
                            <Tag icon={<FileImageOutlined />} color="blue">
                              实拍：{insp.asset_filename}
                            </Tag>
                          )}
                        </Space>
                        <div className="studio-inspection-meta">
                          <span>
                            巡检人：{insp.inspector_name || '项目工程管家'}
                          </span>
                          <span>时间：{date(insp.created_at)}</span>
                        </div>
                      </div>

                      {isStaff ? (
                        <Space size={8}>
                          <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                            <EyeOutlined aria-hidden="true" /> 同步业主
                          </span>
                          <Switch
                            size="small"
                            loading={togglingId === insp.id}
                            checked={insp.published_to_customer}
                            onChange={(checked) =>
                              void handleTogglePublish(insp, checked)
                            }
                          />
                        </Space>
                      ) : (
                        <Badge status="success" text="工地实拍已同步" />
                      )}
                    </div>

                    {insp.notes && (
                      <p className="studio-inspection-notes">{insp.notes}</p>
                    )}

                    {insp.asset_id && (
                      <div style={{ maxWidth: 420 }}>
                        <AuthImage
                          src={assetDownloadUrl(insp.asset_id)}
                          token={token}
                          alt={`${insp.room_name}工地实拍`}
                          height={210}
                          placeholderText="现场实拍加载中…"
                        />
                      </div>
                    )}

                    {/* AI Vision Inspection Conclusion Card */}
                    {ai && (
                      <div className="studio-ai-qa-card">
                        <div className="studio-ai-qa-head">
                          <Space size={6} wrap>
                            <RobotOutlined
                              style={{
                                color: isStaff ? '#2563EB' : '#C26D3D',
                              }}
                            />
                            <strong>AI 施工视觉质检结论</strong>
                            <Tag
                              color={
                                ai.ai_mode === 'vision_vlm' ? 'purple' : 'cyan'
                              }
                            >
                              {ai.ai_mode === 'vision_vlm'
                                ? `多模态 VLM 实拍识别${ai.model ? ` · ${ai.model}` : ''}`
                                : '工艺规范核验清单（VLM 未启用）'}
                            </Tag>
                            {typeof ai.estimated_progress_pct === 'number' && (
                              <Tag color="blue">
                                估算空间进度 {ai.estimated_progress_pct}%
                              </Tag>
                            )}
                          </Space>
                        </div>

                        {ai.notice && (
                          <Typography.Text
                            type="secondary"
                            style={{ fontSize: 12 }}
                          >
                            {ai.notice}
                          </Typography.Text>
                        )}

                        {ai.summary && (
                          <p className="studio-ai-qa-summary">{ai.summary}</p>
                        )}

                        {defects.length > 0 && (
                          <div className="studio-ai-defects">
                            {defects.map((def, idx) => (
                              <Alert
                                key={`${insp.id}-def-${idx}`}
                                type={
                                  def.severity === 'critical'
                                    ? 'error'
                                    : 'warning'
                                }
                                showIcon
                                icon={
                                  def.severity === 'critical' ? (
                                    <AlertOutlined />
                                  ) : (
                                    <ExclamationCircleOutlined />
                                  )
                                }
                                title={def.title || '现场整改提醒'}
                                description={
                                  [def.detail, def.suggestion]
                                    .filter(Boolean)
                                    .join(' · 建议：') || undefined
                                }
                              />
                            ))}
                          </div>
                        )}

                        {checklist.length > 0 && (
                          <div className="studio-ai-checklist">
                            <span className="studio-spec-label">
                              逐项质检核验清单
                            </span>
                            <div className="studio-ai-checklist-grid">
                              {checklist.map((ck, idx) => (
                                <div
                                  key={`${insp.id}-ck-${idx}`}
                                  className="studio-ai-check-row"
                                >
                                  <Tag
                                    color={
                                      PASS_STATUS_COLORS[ck.status] || 'default'
                                    }
                                  >
                                    {label(ck.status)}
                                  </Tag>
                                  <span>
                                    {ck.item}
                                    {ck.note ? `（${ck.note}）` : ''}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {concealedFindings.length > 0 && (
                          <div className="studio-ai-concealed-findings">
                            <span className="studio-spec-label">
                              隐蔽工程核验要点
                            </span>
                            <ul>
                              {concealedFindings.map((finding, idx) => {
                                const norm = normalizeConcealedFinding(finding);
                                return (
                                  <li key={`${insp.id}-cf-${idx}`}>
                                    <Space size={6} wrap>
                                      <strong>{norm.systemLabel}</strong>
                                      <Tag color={norm.statusColor}>
                                        {norm.statusLabel}
                                      </Tag>
                                      <span>{norm.note}</span>
                                    </Space>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </Spin>
      )}
    </div>
  );
}
