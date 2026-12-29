/**
 * Floorplan Image / Sketch -> Editable 2D/3D Spatial Plan Importer Modal
 *
 * Inspired by Omrigotlieb/floor-plan-3d & Planner 5D smart uploads.
 */
import { CloudUploadOutlined, CompassOutlined } from '@ant-design/icons';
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
import { useState } from 'react';
import {
  type FloorplanImportResult,
  importFloorplanImage,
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
  onApplyImported: (payload: {
    rooms: SpatialRoom[];
    style: string;
    total_area_sqm: number;
    validation?: SpatialValidationReport;
  }) => void;
}

export default function FloorplanImportModal({
  open,
  projectId,
  token,
  defaultAreaSqm = 108,
  defaultStyle = '现代原木简约',
  onClose,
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
      message.success(`已提取 ${res.rooms.length} 个功能空间（约 ${res.total_area_sqm}㎡）。`);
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
      style: result.style,
      total_area_sqm: result.total_area_sqm,
      validation: result.validation,
    });
    message.success('已将解析后的户型载入 2D/3D 空间沙盘（可 Ctrl/⌘+Z 撤销）。');
    resetAndClose();
  };

  return (
    <Modal
      title="上传户型图 / 草图生成 2D/3D 空间"
      open={open}
      onCancel={resetAndClose}
      width={620}
      footer={
        <Space>
          <Button onClick={resetAndClose}>取消</Button>
          {result && (
            <Button
              type="primary"
              data-testid="apply-imported-floorplan-btn"
              icon={<CompassOutlined aria-hidden="true" />}
              onClick={handleConfirmApply}
            >
              载入到 2D/3D 沙盘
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
              onChange={(v) => setTargetArea(Number(v) || 100)}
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
          {previewUrl ? (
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
                支持 JPG / PNG / WebP（≤12MB），自动识别房间拓扑与尺寸比例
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
          解析户型图并预览空间拓扑
        </Button>

        {result && (
          <div
            className="spatial-import-result"
            data-testid="floorplan-import-result"
          >
            <Alert
              type="info"
              showIcon
              title={
                <Space size={6} wrap>
                  <span>{result.template_name}</span>
                  <Tag color={result.extraction_mode === 'vision_vlm' ? 'green' : 'blue'}>
                    {result.extraction_mode === 'vision_vlm'
                      ? 'VLM 视觉识别'
                      : '图幅比例拓扑降级'}
                  </Tag>
                  <Tag>
                    {result.image_width}×{result.image_height}px
                  </Tag>
                  <Tag color="geekblue">总计 {result.total_area_sqm} ㎡</Tag>
                </Space>
              }
              description={result.notice}
            />
            <div className="spatial-import-room-list">
              {result.rooms.map((room) => (
                <div key={room.id} className="spatial-import-room-chip">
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
