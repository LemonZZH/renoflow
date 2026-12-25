import {
  CameraOutlined,
  CheckCircleOutlined,
  CloudUploadOutlined,
  CompassOutlined,
  CopyOutlined,
  EditOutlined,
  PictureOutlined,
  ReloadOutlined,
  RobotOutlined,
  SendOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { ProCard } from '@ant-design/pro-components';
import {
  Alert,
  App,
  Button,
  Empty,
  Input,
  Modal,
  Segmented,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
  Upload,
} from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { COLORS } from '@/theme/tokens';
import {
  type Detail,
  date,
  generateRoomRender,
  getProjectRenders,
  getSpatialPlan,
  label,
  patchRoomRender,
  type RenderProjectionMode,
  type RoomRender,
  renderImageUrl,
  type SpatialPlan,
  uploadRoomRender,
} from '@/services/api';
import {
  buildFallbackSpatialPlan,
  CATALOG_CATEGORY_LABELS,
  computeRoomBudgetEstimate,
  formatBudgetYuan,
  normalizeSpatialPlan,
} from '../spatial/types';
import AuthImage from './AuthImage';
import PanoramaViewerModal from './PanoramaViewerModal';

export interface RenderStudioPanelProps {
  projectId: string;
  token: string;
  theme?: 'staff' | 'customer';
  detail?: Detail;
  initialRoomId?: string;
  initialSnapshotDataUrl?: string;
  onClearSnapshot?: () => void;
  onJumpToSpatial?: () => void;
}

const STATUS_TAG_COLORS: Record<string, string> = {
  draft: 'default',
  published: 'processing',
  approved: 'success',
  revision_requested: 'warning',
};

const SOURCE_TAG_COLORS: Record<string, string> = {
  ai_generated: 'purple',
  prompt_ready: 'cyan',
  uploaded_render: 'blue',
};

const REFERENCE_STATUS_PRIORITY: Record<string, number> = {
  approved: 0,
  published: 1,
  draft: 2,
  revision_requested: 3,
};

function getStyleReferenceLabel(
  spec: Record<string, unknown> | undefined,
): string | null {
  const ref = spec?.style_reference;
  if (!ref) return null;
  if (typeof ref === 'string') return ref.trim() || null;
  if (typeof ref === 'object' && ref !== null) {
    const obj = ref as Record<string, unknown>;
    const name =
      (typeof obj.room_name === 'string' && obj.room_name.trim()) ||
      (typeof obj.reference_room_name === 'string' &&
        obj.reference_room_name.trim()) ||
      (typeof obj.room === 'string' && obj.room.trim()) ||
      (typeof obj.style === 'string' && obj.style.trim());
    if (name) return name;
    if (
      typeof obj.render_id === 'string' ||
      typeof obj.reference_render_id === 'string'
    ) {
      return '同项目参照房间';
    }
  }
  return null;
}

export default function RenderStudioPanel({
  projectId,
  token,
  theme = 'staff',
  detail,
  initialRoomId,
  initialSnapshotDataUrl,
  onClearSnapshot,
  onJumpToSpatial,
}: RenderStudioPanelProps) {
  const { message } = App.useApp();
  const isStaff = theme === 'staff';

  const [plan, setPlan] = useState<SpatialPlan>(() =>
    buildFallbackSpatialPlan(projectId, detail),
  );
  const [renders, setRenders] = useState<RoomRender[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busyRenderId, setBusyRenderId] = useState('');

  const [selectedRoomId, setSelectedRoomId] = useState<string>(
    initialRoomId || (isStaff ? 'living-dining' : 'all'),
  );
  const [extraNotes, setExtraNotes] = useState('');
  const [projectionMode, setProjectionMode] =
    useState<RenderProjectionMode>('equirectangular_360');
  const [panoramaRender, setPanoramaRender] = useState<RoomRender | null>(null);
  const [referenceRenderId, setReferenceRenderId] = useState<
    string | undefined
  >(undefined);
  const [feedbackModal, setFeedbackModal] = useState<{
    renderId: string;
    roomName: string;
  } | null>(null);
  const [feedbackText, setFeedbackText] = useState('');

  useEffect(() => {
    if (initialRoomId) {
      setSelectedRoomId(initialRoomId);
    }
  }, [initialRoomId]);

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [remotePlan, remoteRenders] = await Promise.all([
        getSpatialPlan(token, projectId).catch(() => null),
        getProjectRenders(token, projectId).catch(() => []),
      ]);
      const normalized = normalizeSpatialPlan(projectId, remotePlan, detail);
      setPlan(normalized);
      setRenders(Array.isArray(remoteRenders) ? remoteRenders : []);
      if (
        isStaff &&
        !initialRoomId &&
        !normalized.rooms.some((r) => r.id === selectedRoomId)
      ) {
        setSelectedRoomId(normalized.rooms[0]?.id || '');
      }
    } finally {
      setLoading(false);
    }
  }, [token, projectId, detail, isStaff, initialRoomId, selectedRoomId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedRoom = useMemo(() => {
    if (selectedRoomId === 'all') return null;
    return (
      plan.rooms.find((r) => r.id === selectedRoomId) || plan.rooms[0] || null
    );
  }, [plan.rooms, selectedRoomId]);

  const filteredRenders = useMemo(() => {
    if (selectedRoomId === 'all') return renders;
    return renders.filter((r) => r.room_id === selectedRoomId);
  }, [renders, selectedRoomId]);

  const roomRenderCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of renders) {
      map.set(r.room_id, (map.get(r.room_id) || 0) + 1);
    }
    return map;
  }, [renders]);

  const referenceRenderCandidates = useMemo(() => {
    if (!selectedRoom) return [];
    return renders
      .filter((r) => r.room_id !== selectedRoom.id)
      .sort((a, b) => {
        const pa = REFERENCE_STATUS_PRIORITY[a.status] ?? 9;
        const pb = REFERENCE_STATUS_PRIORITY[b.status] ?? 9;
        if (pa !== pb) return pa - pb;
        return b.created_at.localeCompare(a.created_at);
      });
  }, [renders, selectedRoom]);

  useEffect(() => {
    if (
      referenceRenderId &&
      !referenceRenderCandidates.some((r) => r.id === referenceRenderId)
    ) {
      setReferenceRenderId(undefined);
    }
  }, [referenceRenderId, referenceRenderCandidates]);

  const copyText = async (text: string, labelName: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success(`${labelName}已复制到剪贴板。`);
    } catch {
      message.warning('复制失败，请手动选中复制。');
    }
  };

  const handleGenerate = async () => {
    if (!selectedRoom) {
      message.warning('请先选择目标房间。');
      return;
    }
    setGenerating(true);
    try {
      const created = await generateRoomRender(token, projectId, {
        room_id: selectedRoom.id,
        snapshot_b64: initialSnapshotDataUrl || undefined,
        extra_notes: extraNotes.trim() || undefined,
        style: selectedRoom.hard_finish?.style_palette || plan.style,
        reference_render_id: referenceRenderId || undefined,
        projection_mode: projectionMode,
      });
      setRenders((prev) => [created, ...prev]);
      if (created.source === 'ai_generated') {
        message.success(`「${selectedRoom.name}」AI 高清效果图已生成！`);
      } else {
        message.info(
          `已为「${selectedRoom.name}」编译建筑摄影级中英文 Prompt 与构图参数（配置 AI_IMAGE_* 后可直出成图）。`,
        );
      }
      setExtraNotes('');
      onClearSnapshot?.();
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '生成效果图失败，请重试。',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleUploadRender = async (file: File) => {
    if (!selectedRoom) {
      message.warning('请先选择目标房间。');
      return false;
    }
    if (file.size > 20 * 1024 * 1024) {
      message.error('效果图单张不超过 20MB。');
      return false;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.set('file', file);
      formData.set('room_id', selectedRoom.id);
      formData.set(
        'style',
        selectedRoom.hard_finish?.style_palette || plan.style || '定制方案',
      );
      formData.set('projection_mode', projectionMode);
      if (extraNotes.trim()) {
        formData.set('notes', extraNotes.trim());
      }
      const uploaded = await uploadRoomRender(token, projectId, formData);
      setRenders((prev) => [uploaded, ...prev]);
      message.success(`设计师精修效果图已上传至「${selectedRoom.name}」。`);
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '上传效果图失败，请重试。',
      );
    } finally {
      setUploading(false);
    }
    return false;
  };

  const handlePublish = async (render: RoomRender) => {
    setBusyRenderId(render.id);
    try {
      const updated = await patchRoomRender(token, render.id, {
        status: 'published',
      });
      setRenders((prev) =>
        prev.map((r) => (r.id === updated.id ? updated : r)),
      );
      message.success(`「${render.room_name}」效果图已发布给业主确认。`);
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '发布效果图失败，请重试。',
      );
    } finally {
      setBusyRenderId('');
    }
  };

  const handleCustomerApprove = async (render: RoomRender) => {
    setBusyRenderId(render.id);
    try {
      const updated = await patchRoomRender(token, render.id, {
        status: 'approved',
        customer_feedback: '满意，按此硬软装方案深化落地。',
      });
      setRenders((prev) =>
        prev.map((r) => (r.id === updated.id ? updated : r)),
      );
      message.success(`已确认「${render.room_name}」空间效果图方案！`);
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '确认操作失败，请重试。',
      );
    } finally {
      setBusyRenderId('');
    }
  };

  const handleSubmitRevision = async () => {
    if (!feedbackModal) return;
    if (!feedbackText.trim()) {
      message.warning('请简要填写您希望调整的细节（例如颜色、灯光、家具样式）。');
      return;
    }
    setBusyRenderId(feedbackModal.renderId);
    try {
      const updated = await patchRoomRender(token, feedbackModal.renderId, {
        status: 'revision_requested',
        customer_feedback: feedbackText.trim(),
      });
      setRenders((prev) =>
        prev.map((r) => (r.id === updated.id ? updated : r)),
      );
      message.success('修改建议已同步给专属设计师。');
      setFeedbackModal(null);
      setFeedbackText('');
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '提交修改建议失败，请重试。',
      );
    } finally {
      setBusyRenderId('');
    }
  };

  const renderRoomPills = () => (
    <div
      className="spatial-room-pills studio-room-pills"
      role="tablist"
      aria-label="按空间筛选效果图"
    >
      {!isStaff && (
        <button
          type="button"
          role="tab"
          aria-selected={selectedRoomId === 'all'}
          className={`spatial-room-pill ${selectedRoomId === 'all' ? 'is-active' : ''}`}
          onClick={() => setSelectedRoomId('all')}
        >
          <span>全部空间</span>
          <b>{renders.length}</b>
        </button>
      )}
      {plan.rooms.map((room) => {
        const active = room.id === selectedRoomId;
        const count = roomRenderCounts.get(room.id) || 0;
        return (
          <button
            key={room.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={`spatial-room-pill ${active ? 'is-active' : ''}`}
            onClick={() => setSelectedRoomId(room.id)}
          >
            <span>{room.name}</span>
            {count > 0 && <b>{count}</b>}
          </button>
        );
      })}
    </div>
  );

  const hasRenderImage = (r: RoomRender) =>
    Boolean(
      r.has_image ||
        r.image_url ||
        r.source === 'ai_generated' ||
        r.source === 'uploaded_render',
    );
  const hasSnapshotImage = (r: RoomRender) =>
    Boolean(r.has_snapshot || r.snapshot_url);

  return (
    <div
      className={`studio-panel-shell ${isStaff ? 'is-staff' : 'is-customer'}`}
      data-testid="render-studio-panel"
    >
      <div className="studio-panel-header">
        <div>
          <Space size={8} wrap>
            <PictureOutlined
              style={{
                fontSize: 18,
                color: COLORS.vermilion,
              }}
            />
            <h3>
              {isStaff
                ? '3D 空间锁定 → 效果图方案工作室'
                : '空间效果图与方案确认'}
            </h3>
            <Tag color={isStaff ? 'blue' : 'orange'}>
              {renders.length} 份效果图方案
            </Tag>
          </Space>
          <p>
            {isStaff
              ? '自动读取各空间已锁定的硬装材质、家具/家电 SKU 与固定柜体，一键编译建筑摄影级 Prompt 生成效果图或上传精修图发布给业主确认。'
              : '查看各房间实景效果图与已选硬软装配置，满意后可一键确认或直接提出调整建议。'}
          </p>
        </div>
        <Space wrap>
          {isStaff && onJumpToSpatial && (
            <Button
              size="small"
              icon={<CameraOutlined aria-hidden="true" />}
              onClick={onJumpToSpatial}
            >
              返回 3D 沙盘锁定视角
            </Button>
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

      {renderRoomPills()}

      {/* Staff Room Spec + Generator Console */}
      {isStaff && selectedRoom && (
        <div className="studio-render-console">
          <ProCard
            variant="outlined"
            className="studio-room-spec-card"
            title={
              <Space>
                <span>「{selectedRoom.name}」锁定设计清单</span>
                <Tag color="blue">{selectedRoom.area_sqm} ㎡</Tag>
                <Tag color="cyan">
                  参考预算{' '}
                  {formatBudgetYuan(computeRoomBudgetEstimate(selectedRoom))}
                </Tag>
              </Space>
            }
          >
            <div className="studio-spec-block">
              <span className="studio-spec-label">硬装材质组合</span>
              <p>
                {selectedRoom.hard_finish
                  ? [
                      selectedRoom.hard_finish.floor_material,
                      selectedRoom.hard_finish.wall_finish,
                      selectedRoom.hard_finish.ceiling_type,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : selectedRoom.material_note || '未指定硬装方案'}
              </p>
            </div>

            <div className="studio-spec-block">
              <span className="studio-spec-label">
                已选家具 / 家电 / 固定柜 SKU（
                {(selectedRoom.catalog_items || []).length} 项）
              </span>
              <div className="studio-sku-tag-list">
                {(selectedRoom.catalog_items || []).length ? (
                  (selectedRoom.catalog_items || []).map((it) => (
                    <Tag
                      key={it.id}
                      color={
                        it.category === 'appliance'
                          ? 'cyan'
                          : it.category === 'fixed_cabinetry'
                            ? 'purple'
                            : 'geekblue'
                      }
                    >
                      {it.name} ×{it.quantity || 1}
                    </Tag>
                  ))
                ) : (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    可在「3D 空间沙盘 → 硬软装」中从产品库选配家具与家电。
                  </Typography.Text>
                )}
              </div>
            </div>

            <div className="studio-spec-block">
              <span className="studio-spec-label">
                隐蔽工程预留（
                {(selectedRoom.concealed_systems || []).length} 项）
              </span>
              <div className="studio-sku-tag-list">
                {(selectedRoom.concealed_systems || []).map((cs) => (
                  <Tag key={cs.id}>{cs.label}</Tag>
                ))}
              </div>
            </div>
          </ProCard>

          <ProCard
            variant="outlined"
            className="studio-generator-card"
            title={
              <Space>
                <ThunderboltOutlined style={{ color: COLORS.graphiteInk }} />
                <span>生成 / 上传房间效果图</span>
              </Space>
            }
          >
            {initialSnapshotDataUrl && (
              <div className="studio-attached-snapshot">
                <img
                  src={initialSnapshotDataUrl}
                  alt="已锁定的 3D 构图底图"
                />
                <div className="studio-attached-snapshot-meta">
                  <Tag color="blue">已附带 3D 锁定视角构图底图</Tag>
                  <Button
                    size="small"
                    type="link"
                    danger
                    onClick={() => onClearSnapshot?.()}
                  >
                    清除底图
                  </Button>
                </div>
              </div>
            )}

            <div className="studio-form-row">
              <label htmlFor="render-style-reference">
                风格一致性参照房间（选填）
              </label>
              <Select
                id="render-style-reference"
                virtual={false}
                allowClear
                value={referenceRenderId}
                onChange={(v) => setReferenceRenderId(v)}
                disabled={referenceRenderCandidates.length === 0}
                placeholder={
                  referenceRenderCandidates.length > 0
                    ? '选择其他房间已生成/已确认效果图，延续同套木色、墙色与灯光色温'
                    : '暂无其他房间效果图，先为客厅/主空间生成方案后即可跨房间参照'
                }
                options={referenceRenderCandidates.map((r) => ({
                  value: r.id,
                  label: `${r.room_name}（${r.style || plan.style}，${label(r.status)}，${date(r.created_at)}）`,
                }))}
              />
            </div>

            <div className="studio-form-row" style={{ marginTop: 10 }}>
              <label htmlFor="render-projection-mode">视角与投影模式</label>
              <Segmented
                id="render-projection-mode"
                value={projectionMode}
                onChange={(v) => setProjectionMode(v as RenderProjectionMode)}
                options={[
                  {
                    label: '360° 全景图（2:1 球面环视）',
                    value: 'equirectangular_360',
                  },
                  { label: '普通透视图（16:9 广角）', value: 'perspective' },
                ]}
              />
            </div>

            <div className="studio-form-row" style={{ marginTop: 10 }}>
              <label htmlFor="render-extra-notes">
                补充光影 / 机位 / 氛围提示（选填）
              </label>
              <Input.TextArea
                id="render-extra-notes"
                rows={2}
                placeholder="例如：午后 3 点自然斜射阳光，3500K 暖色洗墙灯带，低机位广角建筑室内摄影…"
                value={extraNotes}
                onChange={(e) => setExtraNotes(e.target.value)}
              />
            </div>

            <Space wrap size={10} style={{ marginTop: 12 }}>
              <Button
                type="primary"
                icon={<RobotOutlined aria-hidden="true" />}
                loading={generating}
                onClick={() => void handleGenerate()}
              >
                AI 编译并生成效果图
              </Button>
              <Upload
                accept=".png,.jpg,.jpeg,.webp"
                showUploadList={false}
                beforeUpload={(file) => {
                  void handleUploadRender(file);
                  return false;
                }}
              >
                <Button
                  icon={<CloudUploadOutlined aria-hidden="true" />}
                  loading={uploading}
                >
                  上传设计师精修效果图
                </Button>
              </Upload>
            </Space>
            <Typography.Paragraph
              type="secondary"
              style={{ fontSize: 12, margin: '10px 0 0' }}
            >
              当服务端配置 OpenAI 兼容生图模型（<code>AI_IMAGE_*</code>
              ）时将直接输出写实效果图；未配置时自动编译精准中英文建筑摄影
              Prompt 与 3D 底图，支持一键复制至专业生图工具并回传精修成图。
            </Typography.Paragraph>
          </ProCard>
        </div>
      )}

      {/* Renders Gallery */}
      <Spin spinning={loading}>
        {filteredRenders.length === 0 ? (
          <ProCard variant="outlined" className="studio-empty-card">
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                isStaff
                  ? `「${selectedRoom?.name || '当前空间'}」暂无效果图方案，点击上方按钮立即生成或上传设计师精修图。`
                  : '设计师正在结合您锁定的 3D 硬软装方案深化空间效果图，发布后会第一时间呈现在这里。'
              }
            />
          </ProCard>
        ) : (
          <div className="studio-renders-grid">
            {filteredRenders.map((render) => {
              const roomMatch = plan.rooms.find((r) => r.id === render.room_id);
              const showRenderImg = hasRenderImage(render);
              const showSnapshotImg = hasSnapshotImage(render);
              const isPromptOnly = render.source === 'prompt_ready';
              const isBusy = busyRenderId === render.id;
              const isImageToImage =
                render.spec_json?.generation_mode === 'image_to_image';
              const isPanorama =
                render.projection_mode === 'equirectangular_360';
              const styleRefLabel = getStyleReferenceLabel(render.spec_json);

              return (
                <article
                  key={render.id}
                  className={`studio-render-card status-${render.status}`}
                >
                  <div className="studio-render-card-head">
                    <div>
                      <h4>{render.room_name}</h4>
                      <small>
                        {render.style || plan.style}，{date(render.created_at)}
                        {render.model ? `，${render.model}` : ''}
                      </small>
                    </div>
                    <Space size={4} wrap>
                      {isPanorama && (
                        <Tag variant="outlined" color="geekblue">
                          360° 全景
                        </Tag>
                      )}
                      <Tag color={SOURCE_TAG_COLORS[render.source] || 'default'}>
                        {label(render.source)}
                      </Tag>
                      {isImageToImage ? (
                        <Tag color="geekblue">图生图 3D 构图锁定</Tag>
                      ) : render.source === 'ai_generated' ? (
                        <Tag color="blue">文生图</Tag>
                      ) : null}
                      {styleRefLabel && (
                        <Tag color="gold">参照：{styleRefLabel}</Tag>
                      )}
                      <Tag color={STATUS_TAG_COLORS[render.status] || 'default'}>
                        {label(render.status)}
                      </Tag>
                    </Space>
                  </div>

                  {/* Image Preview Area */}
                  {showRenderImg ? (
                    <AuthImage
                      src={render.image_url || renderImageUrl(render.id)}
                      token={token}
                      alt={`${render.room_name}效果图`}
                      height={260}
                    />
                  ) : showSnapshotImg ? (
                    <div className="studio-snapshot-preview-box">
                      <AuthImage
                        src={
                          render.snapshot_url ||
                          renderImageUrl(render.id, 'snapshot')
                        }
                        token={token}
                        alt={`${render.room_name} 3D 构图底图`}
                        height={220}
                      />
                      <span className="studio-snapshot-caption">
                        3D 空间锁定构图底图（等待生图模型出图或设计师上传精修稿）
                      </span>
                    </div>
                  ) : (
                    <div className="studio-prompt-visual-banner">
                      <RobotOutlined style={{ fontSize: 24 }} />
                      <div>
                        <strong>建筑摄影级渲染参数已就绪</strong>
                        <span>
                          基于「{render.room_name}」硬软装 SKU 与户型比例编译
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Honest prompt_ready notice & prompt copy box (Staff always sees prompts; Customer sees matched tags) */}
                  {isStaff && isPromptOnly && (
                    <Alert
                      type="info"
                      showIcon
                      style={{ marginTop: 10 }}
                      title="当前未配置 AI_IMAGE_* 生图模型，已编译完整建筑摄影级提示词"
                      description={
                        typeof render.spec_json?.generation_notice === 'string'
                          ? render.spec_json.generation_notice
                          : '可一键复制下方英文/中文 Prompt 到外部生图引擎，或点击上方「上传设计师精修效果图」回传高分成片。'
                      }
                    />
                  )}

                  {isStaff && (render.prompt_zh || render.prompt_en) && (
                    <div className="studio-prompt-box">
                      {render.prompt_zh && (
                        <div className="studio-prompt-block">
                          <div className="studio-prompt-head">
                            <span>中文渲染提示词</span>
                            <Button
                              size="small"
                              type="link"
                              icon={<CopyOutlined aria-hidden="true" />}
                              onClick={() =>
                                void copyText(render.prompt_zh, '中文 Prompt')
                              }
                            >
                              复制中文
                            </Button>
                          </div>
                          <p>{render.prompt_zh}</p>
                        </div>
                      )}
                      {render.prompt_en && (
                        <div className="studio-prompt-block">
                          <div className="studio-prompt-head">
                            <span>Architectural Photography Prompt (EN)</span>
                            <Button
                              size="small"
                              type="link"
                              icon={<CopyOutlined aria-hidden="true" />}
                              onClick={() =>
                                void copyText(render.prompt_en, '英文 Prompt')
                              }
                            >
                              复制英文 Prompt
                            </Button>
                          </div>
                          <code>{render.prompt_en}</code>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Matched Room Hard Finish & Catalog SKU Tags */}
                  {roomMatch && (
                    <div className="studio-render-matched-tags">
                      {roomMatch.hard_finish?.floor_material && (
                        <Tag color={isStaff ? 'default' : 'orange'}>
                          地面：{roomMatch.hard_finish.floor_material}
                        </Tag>
                      )}
                      {(roomMatch.catalog_items || []).slice(0, 6).map((it) => (
                        <Tag key={it.id}>
                          {CATALOG_CATEGORY_LABELS[
                            it.category as keyof typeof CATALOG_CATEGORY_LABELS
                          ]
                            ? `${it.name}`
                            : it.name}
                          {it.quantity > 1 ? ` ×${it.quantity}` : ''}
                        </Tag>
                      ))}
                    </div>
                  )}

                  {render.customer_feedback && (
                    <Alert
                      style={{ marginTop: 10 }}
                      type={
                        render.status === 'approved' ? 'success' : 'warning'
                      }
                      showIcon
                      title={
                        render.status === 'approved'
                          ? '业主已满意确认'
                          : '业主修改建议'
                      }
                      description={render.customer_feedback}
                    />
                  )}

                  {/* Footer Actions */}
                  <div className="studio-render-card-actions">
                    {isStaff ? (
                      <Space wrap>
                        {showRenderImg && (
                          <Button
                            size="small"
                            data-testid={
                              isPanorama
                                ? 'open-panorama-360-btn'
                                : 'open-immersive-btn'
                            }
                            icon={<CompassOutlined aria-hidden="true" />}
                            onClick={() => setPanoramaRender(render)}
                          >
                            {isPanorama ? '360° 全景查看' : '广角沉浸查看'}
                          </Button>
                        )}
                        {render.status !== 'published' &&
                          render.status !== 'approved' && (
                            <Button
                              type="primary"
                              size="small"
                              loading={isBusy}
                              icon={<SendOutlined aria-hidden="true" />}
                              onClick={() => void handlePublish(render)}
                            >
                              发布给业主确认
                            </Button>
                          )}
                        {render.status === 'published' && (
                          <Tag color="blue">已发布，等待业主确认</Tag>
                        )}
                        {render.status === 'approved' && (
                          <Tag color="green">业主已签认，可按此方案深化落地</Tag>
                        )}
                      </Space>
                    ) : (
                      <Space wrap>
                        {showRenderImg && (
                          <Button
                            size="small"
                            data-testid={
                              isPanorama
                                ? 'open-panorama-360-btn'
                                : 'open-immersive-btn'
                            }
                            icon={<CompassOutlined aria-hidden="true" />}
                            onClick={() => setPanoramaRender(render)}
                          >
                            {isPanorama ? '360° 全景漫游' : '广角沉浸查看'}
                          </Button>
                        )}
                        {render.status !== 'approved' ? (
                          <>
                            <Button
                              type="primary"
                              size="small"
                              loading={isBusy}
                              icon={<CheckCircleOutlined aria-hidden="true" />}
                              onClick={() => void handleCustomerApprove(render)}
                            >
                              满意确认方案
                            </Button>
                            <Button
                              size="small"
                              loading={isBusy}
                              icon={<EditOutlined aria-hidden="true" />}
                              onClick={() => {
                                setFeedbackModal({
                                  renderId: render.id,
                                  roomName: render.room_name,
                                });
                                setFeedbackText(render.customer_feedback || '');
                              }}
                            >
                              提出修改建议
                            </Button>
                          </>
                        ) : (
                          <Tag
                            color="success"
                            icon={<CheckCircleOutlined aria-hidden="true" />}
                          >
                            您已确认此空间方案
                          </Tag>
                        )}
                      </Space>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </Spin>

      <PanoramaViewerModal
        open={Boolean(panoramaRender)}
        render={panoramaRender}
        renders={renders}
        token={token}
        theme={theme}
        onClose={() => setPanoramaRender(null)}
        onSelectRender={(next) => setPanoramaRender(next)}
      />

      <Modal
        title={`为「${feedbackModal?.roomName || ''}」提出修改建议`}
        open={Boolean(feedbackModal)}
        onCancel={() => setFeedbackModal(null)}
        onOk={() => void handleSubmitRevision()}
        okText="提交给设计师"
        cancelText="取消"
        confirmLoading={Boolean(busyRenderId)}
      >
        <Typography.Paragraph type="secondary">
          请告诉我们您希望调整的色调、灯光、柜体布局或家具样式，专属设计师会基于您的意见快速迭代。
        </Typography.Paragraph>
        <Input.TextArea
          aria-label="修改意见"
          rows={4}
          maxLength={500}
          showCount
          placeholder="例如：希望客厅沙发换成浅米色三人位，茶几换成圆角实木款，灯光更暖一些…"
          value={feedbackText}
          onChange={(e) => setFeedbackText(e.target.value)}
        />
      </Modal>
    </div>
  );
}
