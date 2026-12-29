import {
  CloudUploadOutlined,
  RobotOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { ProCard } from '@ant-design/pro-components';
import {
  Button,
  Input,
  Segmented,
  Select,
  Space,
  Tag,
  Typography,
  Upload,
} from 'antd';
import {
  date,
  label,
  type RenderProjectionMode,
  type RoomRender,
  type SpatialPlan,
  type SpatialRoom,
} from '@/services/api';
import { COLORS } from '@/theme/tokens';
import { computeRoomBudgetEstimate, formatBudgetYuan } from '../spatial/types';

export interface RenderGeneratorConsoleProps {
  plan: SpatialPlan;
  selectedRoom: SpatialRoom;
  initialSnapshotDataUrl?: string;
  referenceRenderId?: string;
  referenceRenderCandidates: RoomRender[];
  projectionMode: RenderProjectionMode;
  extraNotes: string;
  generating: boolean;
  uploading: boolean;
  setReferenceRenderId: (v: string | undefined) => void;
  setProjectionMode: (v: RenderProjectionMode) => void;
  setExtraNotes: (v: string) => void;
  handleGenerate: () => Promise<void>;
  handleUploadRender: (file: File) => Promise<boolean>;
  onClearSnapshot?: () => void;
}

export default function RenderGeneratorConsole({
  plan,
  selectedRoom,
  initialSnapshotDataUrl,
  referenceRenderId,
  referenceRenderCandidates,
  projectionMode,
  extraNotes,
  generating,
  uploading,
  setReferenceRenderId,
  setProjectionMode,
  setExtraNotes,
  handleGenerate,
  handleUploadRender,
  onClearSnapshot,
}: RenderGeneratorConsoleProps) {
  return (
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
                  .join('、')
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
            隐蔽工程预留（{(selectedRoom.concealed_systems || []).length} 项）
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
            <img src={initialSnapshotDataUrl} alt="已锁定的 3D 构图底图" />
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
          ）时将直接输出写实效果图；未配置时自动编译精准中英文建筑摄影 Prompt 与
          3D 底图，支持一键复制至专业生图工具并回传精修成图。
        </Typography.Paragraph>
      </ProCard>
    </div>
  );
}
