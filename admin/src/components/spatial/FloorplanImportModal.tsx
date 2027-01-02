/**
 * Floorplan Image / Sketch -> Editable 2D/3D Spatial Plan Importer Modal
 *
 * Includes 4-layer anti-error verification before applying:
 * 1. Side-by-side comparison: original uploaded image vs extracted 2D blueprint SVG (with real doors).
 * 2. Automatic geometry correction audit log (area scale calibration, wall snap, overlap fix, auto doors).
 * 3. 8-rule architectural sanity check (`ROOM_PROPORTION_SANITY` + `DOOR_CLEARANCE` + 6 core rules).
 * 4. One-click fallback to the calibrated 6-template residential library if the sketch is too noisy.
 */
import {
  CheckCircleOutlined,
  CloudUploadOutlined,
  CompassOutlined,
  LayoutOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App,
  Button,
  Input,
  InputNumber,
  Modal,
  Space,
  Tag,
  Upload,
} from 'antd';
import { useMemo, useState } from 'react';
import {
  type FloorplanImportResult,
  importFloorplanImage,
  type SpatialDoor,
  type SpatialRoom,
  type SpatialValidationReport,
} from '@/services/api';

export interface FloorplanImportModalProps {
  open: boolean;
  projectId: string;
  token: string;
  defaultAreaSqm?: number;
  defaultStyle?: string;
  onClose: () => void;
  onOpenTemplates?: () => void;
  onApplyImported: (payload: {
    rooms: SpatialRoom[];
    doors?: SpatialDoor[];
    style: string;
    total_area_sqm: number;
    validation?: SpatialValidationReport;
  }) => void;
}

const ROOM_FILL: Record<string, string> = {
  living: '#F4EDE4',
  kitchen: '#EBF0EE',
  bathroom: '#E8F0F4',
  bedroom: '#F3ECE4',
  study: '#EFECE6',
  balcony: '#EAF1EC',
};

function ImportedBlueprintPreview({
  rooms,
  doors,
  issueRoomIds,
}: {
  rooms: SpatialRoom[];
  doors: SpatialDoor[];
  issueRoomIds: Set<string>;
}) {
  const layout = useMemo(() => {
    if (!rooms.length) return null;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const r of rooms) {
      minX = Math.min(minX, r.x - r.width / 2);
      maxX = Math.max(maxX, r.x + r.width / 2);
      minZ = Math.min(minZ, r.z - r.depth / 2);
      maxZ = Math.max(maxZ, r.z + r.depth / 2);
    }
    const pad = 1.1;
    const spanX = Math.max(4, maxX - minX + pad * 2);
    const spanZ = Math.max(4, maxZ - minZ + pad * 2);
    const scale = 32;
    const w = Math.round(spanX * scale);
    const h = Math.round(spanZ * scale);
    const ox = -minX + pad;
    const oz = -minZ + pad;
    return {
      viewBox: `0 0 ${w} ${h}`,
      toX: (x: number) => (x + ox) * scale,
      toZ: (z: number) => (z + oz) * scale,
      scale,
    };
  }, [rooms]);

  if (!layout) return null;

  return (
    <svg
      viewBox={layout.viewBox}
      className="spatial-import-svg"
      role="img"
      aria-label="识别后的 2D 户型拓扑预览"
      preserveAspectRatio="xMidYMid meet"
    >
      {rooms.map((room) => {
        const rx = layout.toX(room.x - room.width / 2);
        const rz = layout.toZ(room.z - room.depth / 2);
        const rw = room.width * layout.scale;
        const rd = room.depth * layout.scale;
        const flagged = issueRoomIds.has(room.id);
        return (
          <g key={room.id}>
            <rect
              x={rx}
              y={rz}
              width={rw}
              height={rd}
              fill={flagged ? '#FFF2F0' : ROOM_FILL[room.room_type] || '#F5F5F7'}
              stroke={flagged ? '#DC2626' : '#1D1D1F'}
              strokeWidth={flagged ? 2.4 : 1.8}
              rx={2}
            />
            <text
              x={rx + rw / 2}
              y={rz + rd / 2 - 4}
              textAnchor="middle"
              fontSize={10.5}
              fontWeight={600}
              fill={flagged ? '#B91C1C' : '#1D1D1F'}
            >
              {room.name}
            </text>
            <text
              x={rx + rw / 2}
              y={rz + rd / 2 + 10}
              textAnchor="middle"
              fontSize={9}
              fill="#6E6E73"
            >
              {room.area_sqm}㎡
            </text>
          </g>
        );
      })}
      {doors.map((d) => {
        const cx = layout.toX(d.x);
        const cz = layout.toZ(d.z);
        const len = Math.max(14, d.width_m * layout.scale);
        const isEntry = d.kind === 'entry';
        const isSliding = d.kind === 'sliding';
        const swing = d.swing_dir ?? 1;
        const color = isEntry ? '#0071E3' : isSliding ? '#0284C7' : '#B45309';
        if (d.wall_axis === 'x') {
          return (
            <g key={d.id}>
              <line
                x1={cx - len / 2}
                y1={cz}
                x2={cx + len / 2}
                y2={cz}
                stroke="#FFFFFF"
                strokeWidth={4.5}
              />
              <line
                x1={cx - len / 2}
                y1={cz}
                x2={cx + len / 2}
                y2={cz}
                stroke={color}
                strokeWidth={isSliding ? 2.4 : 2}
                strokeDasharray={isSliding ? '4 2' : undefined}
              />
              {!isSliding && (
                <path
                  d={`M ${cx - len / 2} ${cz} A ${len * 0.65} ${len * 0.65} 0 0 ${swing >= 0 ? 1 : 0} ${cx + len * 0.15} ${cz + (swing >= 0 ? len * 0.55 : -len * 0.55)}`}
                  fill="none"
                  stroke={color}
                  strokeWidth={1.1}
                  strokeDasharray="2 2"
                />
              )}
            </g>
          );
        }
        return (
          <g key={d.id}>
            <line
              x1={cx}
              y1={cz - len / 2}
              x2={cx}
              y2={cz + len / 2}
              stroke="#FFFFFF"
              strokeWidth={4.5}
            />
            <line
              x1={cx}
              y1={cz - len / 2}
              x2={cx}
              y2={cz + len / 2}
              stroke={color}
              strokeWidth={isSliding ? 2.4 : 2}
              strokeDasharray={isSliding ? '4 2' : undefined}
            />
            {!isSliding && (
              <path
                d={`M ${cx} ${cz - len / 2} A ${len * 0.65} ${len * 0.65} 0 0 ${swing >= 0 ? 0 : 1} ${cx + (swing >= 0 ? len * 0.55 : -len * 0.55)} ${cz + len * 0.15}`}
                fill="none"
                stroke={color}
                strokeWidth={1.1}
                strokeDasharray="2 2"
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}

export default function FloorplanImportModal({
  open,
  projectId,
  token,
  defaultAreaSqm = 95,
  defaultStyle = '现代原木简约',
  onClose,
  onOpenTemplates,
  onApplyImported,
}: FloorplanImportModalProps) {
  const { message } = App.useApp();
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [targetArea, setTargetArea] = useState<number>(defaultAreaSqm);
  const [style, setStyle] = useState<string>(defaultStyle);
  const [parsing, setParsing] = useState(false);
  const [result, setResult] = useState<FloorplanImportResult | null>(null);

  const resetAndClose = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setPreviewUrl('');
    setResult(null);
    onClose();
  };

  const handleParse = async () => {
    if (!file) {
      message.warning('请先选择一张 JPG / PNG / WebP 户型图或手绘草图。');
      return;
    }
    if (!token) {
      message.warning('当前会话缺少凭证，无法解析户型图。');
      return;
    }
    setParsing(true);
    try {
      const fd = new FormData();
      fd.set('file', file);
      if (targetArea > 0) fd.set('target_area_sqm', String(targetArea));
      if (style.trim()) fd.set('style', style.trim());
      fd.set('apply', 'false');
      const res = await importFloorplanImage(token, projectId, fd);
      setResult(res);
      message.success(
        `已提取 ${res.rooms.length} 空间与 ${res.doors?.length || 0} 扇门洞（套内 ${res.total_area_sqm}㎡）。`,
      );
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '户型图解析失败，请确认图片格式。',
      );
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmApply = () => {
    if (!result) return;
    onApplyImported({
      rooms: result.rooms,
      doors: result.doors || [],
      style: result.style,
      total_area_sqm: result.total_area_sqm,
      validation: result.validation,
    });
    message.success('已将校验后的户型（含门洞）载入 2D/3D 空间沙盘。');
    resetAndClose();
  };

  const issueRoomIds = useMemo(
    () =>
      new Set(
        (result?.validation?.issues || []).map((iss) => iss.room_id),
      ),
    [result],
  );
  const val = result?.validation;
  const hasErrors = (val?.error_count || 0) > 0;
  const hasWarnings = (val?.warning_count || 0) > 0;

  return (
    <Modal
      title={
        <Space size={8}>
          <span>上传户型图 / 草图生成 2D/3D 空间</span>
          <Tag color="blue">4 层防错纠偏 + 8 规则体检</Tag>
        </Space>
      }
      open={open}
      onCancel={resetAndClose}
      width={result ? 860 : 640}
      destroyOnHidden
      footer={
        <Space>
          {onOpenTemplates && (
            <Button
              icon={<LayoutOutlined aria-hidden="true" />}
              onClick={() => {
                resetAndClose();
                onOpenTemplates();
              }}
            >
              改用标准真实户型库
            </Button>
          )}
          <Button onClick={resetAndClose}>取消</Button>
          {result && (
            <Button
              type="primary"
              danger={hasErrors}
              data-testid="apply-imported-floorplan-btn"
              icon={<CompassOutlined aria-hidden="true" />}
              onClick={handleConfirmApply}
            >
              {hasErrors ? '忽略告警仍载入沙盘' : '确认无误并载入 2D/3D 沙盘'}
            </Button>
          )}
        </Space>
      }
    >
      <div className="spatial-import-modal-body">
        <div className="spatial-import-controls">
          <div>
            <label htmlFor="floorplan-target-area">目标套内面积（㎡）</label>
            <InputNumber
              id="floorplan-target-area"
              min={25}
              max={600}
              step={5}
              value={targetArea}
              onChange={(v) => setTargetArea(Number(v) || 95)}
              style={{ width: '100%' }}
            />
          </div>
          <div>
            <label htmlFor="floorplan-style">预设硬装风格</label>
            <Input
              id="floorplan-style"
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              placeholder="例如：现代原木简约"
            />
          </div>
        </div>

        <Upload.Dragger
          accept=".jpg,.jpeg,.png,.webp"
          maxCount={1}
          showUploadList={false}
          beforeUpload={(picked) => {
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            setFile(picked);
            setPreviewUrl(URL.createObjectURL(picked));
            setResult(null);
            return false;
          }}
        >
          {previewUrl && result ? (
            <div className="spatial-import-compact-file">
              <CloudUploadOutlined aria-hidden="true" />
              <span>已上传：{file?.name}（点击此处更换户型图重新解析）</span>
            </div>
          ) : previewUrl ? (
            <div className="spatial-import-preview">
              <img src={previewUrl} alt="待解析户型图预览" />
              <span>{file?.name}（点击重新选择）</span>
            </div>
          ) : (
            <div style={{ padding: '12px 0' }}>
              <CloudUploadOutlined style={{ fontSize: 28, opacity: 0.6 }} />
              <p style={{ margin: '8px 0 2px', fontWeight: 600 }}>
                点击或拖拽户型图 / 手绘草图到此区域
              </p>
              <p style={{ margin: 0, fontSize: 12, opacity: 0.65 }}>
                支持 JPG / PNG / WebP（≤12MB），自动共墙吸附、补全门洞并做 8 规则比例体检
              </p>
            </div>
          )}
        </Upload.Dragger>

        <Button
          type="primary"
          block
          data-testid="parse-floorplan-btn"
          loading={parsing}
          disabled={!file}
          onClick={() => void handleParse()}
        >
          解析户型图并对比 2D 拓扑校核
        </Button>

        {result && (
          <div
            className="spatial-import-result"
            data-testid="floorplan-import-result"
          >
            <Alert
              type={hasErrors ? 'error' : hasWarnings ? 'warning' : 'success'}
              showIcon
              icon={
                hasErrors || hasWarnings ? (
                  <WarningOutlined />
                ) : (
                  <SafetyCertificateOutlined />
                )
              }
              title={
                <Space size={6} wrap>
                  <span>{result.template_name}</span>
                  <Tag
                    color={
                      result.extraction_mode === 'vision_vlm' ? 'green' : 'blue'
                    }
                  >
                    {result.extraction_mode === 'vision_vlm'
                      ? 'VLM 视觉识别'
                      : '真实比例模板降级'}
                  </Tag>
                  <Tag>
                    {result.rooms.length} 空间 / {result.doors?.length || 0} 门洞
                  </Tag>
                  <Tag color="geekblue">套内 {result.total_area_sqm} ㎡</Tag>
                  {val && (
                    <Tag
                      color={
                        hasErrors ? 'error' : hasWarnings ? 'warning' : 'success'
                      }
                    >
                      8 规则校核 {val.score} 分
                    </Tag>
                  )}
                </Space>
              }
              description={result.notice}
            />

            <div className="spatial-import-compare">
              <div className="spatial-import-compare-pane">
                <div className="spatial-import-pane-head">
                  <span>原上传户型图</span>
                  <small>
                    {result.image_width}×{result.image_height}px
                  </small>
                </div>
                <div className="spatial-import-pane-body">
                  {previewUrl ? (
                    <img src={previewUrl} alt="原户型图" />
                  ) : (
                    <span>无原图预览</span>
                  )}
                </div>
              </div>
              <div className="spatial-import-compare-pane">
                <div className="spatial-import-pane-head">
                  <span>识别与纠偏后 2D 拓扑（含门洞）</span>
                  <small>蓝/橙线为入户与室内门</small>
                </div>
                <div className="spatial-import-pane-body">
                  <ImportedBlueprintPreview
                    rooms={result.rooms}
                    doors={result.doors || []}
                    issueRoomIds={issueRoomIds}
                  />
                </div>
              </div>
            </div>

            {Boolean(result.corrections?.length) && (
              <div className="spatial-import-corrections">
                {result.corrections?.map((note) => (
                  <div key={note} className="spatial-import-correction-item">
                    <CheckCircleOutlined
                      style={{ color: '#0071E3', flexShrink: 0 }}
                      aria-hidden="true"
                    />
                    <span>{note}</span>
                  </div>
                ))}
              </div>
            )}

            {Boolean(val?.issues?.length) && (
              <Alert
                type={hasErrors ? 'error' : 'warning'}
                showIcon
                title={`发现 ${val?.issues?.length} 项空间或比例风险（请核对后载入或改用标准户型库）`}
                description={
                  <ul className="spatial-import-issue-list">
                    {val?.issues?.slice(0, 5).map((iss) => (
                      <li key={iss.id}>
                        <strong>{iss.title}：</strong>
                        {iss.detail}
                      </li>
                    ))}
                  </ul>
                }
              />
            )}

            <div className="spatial-import-room-list">
              {result.rooms.map((room) => (
                <div
                  key={room.id}
                  className={`spatial-import-room-chip ${issueRoomIds.has(room.id) ? 'is-flagged' : ''}`}
                >
                  <strong>{room.name}</strong>
                  <span>
                    {Math.round(room.width * 1000)}×
                    {Math.round(room.depth * 1000)}mm，{room.area_sqm}㎡
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
