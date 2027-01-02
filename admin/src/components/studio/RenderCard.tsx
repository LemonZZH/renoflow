import {
  CheckCircleOutlined,
  CompassOutlined,
  CopyOutlined,
  EditOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { Alert, Button, Segmented, Space, Tag } from 'antd';
import { useState } from 'react';
import {
  date,
  label,
  type RoomRender,
  renderImageUrl,
  type SpatialPlan,
  type SpatialRoom,
} from '@/services/api';
import { CATALOG_CATEGORY_LABELS } from '../spatial/types';
import AuthImage from './AuthImage';
import BeforeAfterCompare from './BeforeAfterCompare';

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

export interface RenderCardProps {
  render: RoomRender;
  plan: SpatialPlan;
  roomMatch?: SpatialRoom;
  token: string;
  isStaff: boolean;
  isBusy: boolean;
  copyText: (text: string, labelName: string) => Promise<void>;
  setPanoramaRender: (r: RoomRender | null) => void;
  handlePublish: (r: RoomRender) => Promise<void>;
  handleAudit?: (r: RoomRender) => Promise<void>;
  handleCustomerApprove: (r: RoomRender) => Promise<void>;
  setFeedbackModal: (v: { renderId: string; roomName: string } | null) => void;
  setFeedbackText: (v: string) => void;
}

export default function RenderCard({
  render,
  plan,
  roomMatch,
  token,
  isStaff,
  isBusy,
  copyText,
  setPanoramaRender,
  handlePublish,
  handleAudit,
  handleCustomerApprove,
  setFeedbackModal,
  setFeedbackText,
}: RenderCardProps) {
  const showRenderImg = Boolean(
    render.has_image ||
      render.image_url ||
      render.source === 'ai_generated' ||
      render.source === 'uploaded_render',
  );
  const showSnapshotImg = Boolean(render.has_snapshot || render.snapshot_url);
  const canCompare = showRenderImg && showSnapshotImg;
  const [previewMode, setPreviewMode] = useState<'render' | 'compare'>(
    'render',
  );
  const isPromptOnly = render.source === 'prompt_ready';
  const isImageToImage = render.spec_json?.generation_mode === 'image_to_image';
  const isPanorama = render.projection_mode === 'equirectangular_360';
  const styleRefLabel = getStyleReferenceLabel(render.spec_json);
  const geoLockStatus =
    typeof render.spec_json?.geometry_lock_status === 'string'
      ? render.spec_json.geometry_lock_status
      : null;
  const latestAudit =
    render.spec_json?.latest_audit &&
    typeof render.spec_json.latest_audit === 'object'
      ? (render.spec_json.latest_audit as {
          overall_score?: number;
          geometry_score?: number;
          bom_coverage_score?: number;
          craft_compliance_score?: number;
          audit_status?: string;
          notes?: string;
          redline_violations?: string[];
        })
      : null;

  return (
    <article className={`studio-render-card status-${render.status}`}>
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
          {geoLockStatus === 'unverified_t2i_fallback' ? (
            <Tag color="warning">文生图回退·未锁定 3D 几何</Tag>
          ) : isImageToImage || geoLockStatus === 'snapshot_edits_locked' ? (
            <Tag color="geekblue">图生图 3D 构图锁定</Tag>
          ) : render.source === 'ai_generated' ? (
            <Tag color="blue">文生图</Tag>
          ) : null}
          {styleRefLabel && <Tag color="gold">参照：{styleRefLabel}</Tag>}
          <Tag color={STATUS_TAG_COLORS[render.status] || 'default'}>
            {label(render.status)}
          </Tag>
        </Space>
      </div>

      {canCompare && (
        <div className="studio-compare-toggle-row">
          <Segmented
            size="small"
            aria-label="切换效果图或 3D 底图卷帘对比"
            value={previewMode}
            onChange={(v) => setPreviewMode(v as 'render' | 'compare')}
            options={[
              { label: '实景效果图', value: 'render' },
              { label: '3D 底图 ↔ 实景对比', value: 'compare' },
            ]}
          />
        </div>
      )}

      {canCompare && previewMode === 'compare' ? (
        <BeforeAfterCompare
          beforeSrc={
            render.snapshot_url || renderImageUrl(render.id, 'snapshot')
          }
          afterSrc={render.image_url || renderImageUrl(render.id)}
          token={token}
          height={260}
        />
      ) : showRenderImg ? (
        <AuthImage
          src={render.image_url || renderImageUrl(render.id)}
          token={token}
          alt={`${render.room_name}效果图`}
          height={260}
        />
      ) : showSnapshotImg ? (
        <div className="studio-snapshot-preview-box">
          <AuthImage
            src={render.snapshot_url || renderImageUrl(render.id, 'snapshot')}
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
            <span>基于「{render.room_name}」硬软装 SKU 与户型比例编译</span>
          </div>
        </div>
      )}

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
                  onClick={() => void copyText(render.prompt_zh, '中文 Prompt')}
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

      {isStaff && latestAudit && (
        <div className={`render-audit-strip status-${latestAudit.audit_status || 'pass'}`}>
          <div className="render-audit-head">
            <Space size={6} wrap>
              <SafetyCertificateOutlined />
              <strong>Render-to-BOM 一致性质检</strong>
              <Tag
                color={
                  latestAudit.audit_status === 'pass'
                    ? 'success'
                    : latestAudit.audit_status === 'warning'
                      ? 'warning'
                      : 'error'
                }
              >
                综合 {latestAudit.overall_score ?? '--'} 分
              </Tag>
            </Space>
            <span className="render-audit-scores tabular-nums">
              几何 {latestAudit.geometry_score ?? '--'} · 清单{' '}
              {latestAudit.bom_coverage_score ?? '--'} · 工艺{' '}
              {latestAudit.craft_compliance_score ?? '--'}
            </span>
          </div>
          {latestAudit.notes && <p>{latestAudit.notes}</p>}
        </div>
      )}

      {render.customer_feedback && (
        <Alert
          style={{ marginTop: 10 }}
          type={render.status === 'approved' ? 'success' : 'warning'}
          showIcon
          title={
            render.status === 'approved' ? '业主已满意确认' : '业主修改建议'
          }
          description={render.customer_feedback}
        />
      )}

      <div className="studio-render-card-actions">
        {isStaff ? (
          <Space wrap>
            {showRenderImg && (
              <Button
                size="small"
                data-testid={
                  isPanorama ? 'open-panorama-360-btn' : 'open-immersive-btn'
                }
                icon={<CompassOutlined aria-hidden="true" />}
                onClick={() => setPanoramaRender(render)}
              >
                {isPanorama ? '360° 全景查看' : '广角沉浸查看'}
              </Button>
            )}
            {handleAudit && (
              <Button
                size="small"
                loading={isBusy}
                icon={<SafetyCertificateOutlined aria-hidden="true" />}
                onClick={() => void handleAudit(render)}
              >
                {latestAudit ? '复检一致性' : 'AI 一致性质检'}
              </Button>
            )}
            {render.status !== 'published' && render.status !== 'approved' && (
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
                  isPanorama ? 'open-panorama-360-btn' : 'open-immersive-btn'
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
}
