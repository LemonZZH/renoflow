import {
  AlertOutlined,
  CheckCircleOutlined,
  CloseOutlined,
  DeleteOutlined,
  ExclamationCircleOutlined,
  PlusOutlined,
  SaveOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import {
  Badge,
  Button,
  Input,
  Progress,
  Select,
  Slider,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useEffect, useState } from 'react';
import type {
  SpatialPin,
  SpatialPinCategory,
  SpatialPinSeverity,
  SpatialRoom,
} from '@/services/api';
import {
  createSpatialPin,
  formatBudgetYuan,
  PHASE_META,
  PHASE_OPTIONS,
  PIN_CATEGORY_OPTIONS,
  PIN_META,
  PIN_SEVERITY_OPTIONS,
  ROOM_TYPE_LABELS,
} from './types';

export interface RoomInspectorProps {
  selectedRoom: SpatialRoom | null;
  isStaff: boolean;
  editable: boolean;
  dirty: boolean;
  saving: boolean;
  onUpdateRoom: (patchFields: Partial<SpatialRoom>) => void;
  onSave: () => void;
}

function renderPinIcon(pin: SpatialPin) {
  if (pin.category === 'risk') return <AlertOutlined aria-hidden="true" />;
  if (pin.category === 'change') return <SwapOutlined aria-hidden="true" />;
  if (pin.category === 'checkpoint')
    return <CheckCircleOutlined aria-hidden="true" />;
  return <ExclamationCircleOutlined aria-hidden="true" />;
}

export default function RoomInspector({
  selectedRoom,
  isStaff,
  editable,
  dirty,
  saving,
  onUpdateRoom,
  onSave,
}: RoomInspectorProps) {
  const canEdit = editable && isStaff;
  const [addingPin, setAddingPin] = useState(false);
  const [pinLabel, setPinLabel] = useState('');
  const [pinCategory, setPinCategory] =
    useState<SpatialPinCategory>('checkpoint');
  const [pinSeverity, setPinSeverity] = useState<SpatialPinSeverity>('info');
  const [pinDetail, setPinDetail] = useState('');

  // Reset inline pin form when switching rooms
  const selectedRoomId = selectedRoom?.id;
  useEffect(() => {
    setAddingPin(false);
    setPinLabel('');
    setPinCategory('checkpoint');
    setPinSeverity('info');
    setPinDetail('');
  }, [selectedRoomId]);

  if (!selectedRoom) {
    return (
      <aside className="spatial-inspector-card" aria-label="空间详情检查器" />
    );
  }

  const phaseInfo = PHASE_META[selectedRoom.phase] || PHASE_META.mep;
  const budgetText = formatBudgetYuan(selectedRoom.budget_estimate_yuan);

  const handleAddPin = () => {
    if (!pinLabel.trim()) return;
    const nextPin = createSpatialPin(selectedRoom, {
      label: pinLabel,
      category: pinCategory,
      severity: pinSeverity,
      detail: pinDetail,
    });
    onUpdateRoom({ pins: [...selectedRoom.pins, nextPin] });
    setPinLabel('');
    setPinDetail('');
    setPinCategory('checkpoint');
    setPinSeverity('info');
    setAddingPin(false);
  };

  const handleRemovePin = (pinId: string) => {
    onUpdateRoom({
      pins: selectedRoom.pins.filter((p) => p.id !== pinId),
    });
  };

  return (
    <aside className="spatial-inspector-card" aria-label="空间详情检查器">
      <div className="spatial-inspector-head">
        <div>
          <span className="spatial-inspector-type">
            {ROOM_TYPE_LABELS[selectedRoom.room_type] || selectedRoom.room_type}{' '}
            · {selectedRoom.width.toFixed(1)}×{selectedRoom.depth.toFixed(1)}m
          </span>
          <h4>{selectedRoom.name}</h4>
        </div>
        <Tag color={phaseInfo.tagColor}>{phaseInfo.label}</Tag>
      </div>

      <div className="spatial-inspector-metrics">
        <div>
          <span>套内参考面积</span>
          <strong>
            {selectedRoom.area_sqm} <small>㎡</small>
          </strong>
        </div>
        <div>
          <span>当前工序完成度</span>
          <strong>
            {selectedRoom.progress_pct}
            <small>%</small>
          </strong>
        </div>
        {budgetText && (
          <div style={{ gridColumn: '1 / -1' }}>
            <span>参考预算</span>
            <strong>{budgetText}</strong>
          </div>
        )}
      </div>

      <Progress
        percent={selectedRoom.progress_pct}
        showInfo={false}
        strokeColor={
          isStaff
            ? { '0%': '#1E3A5F', '100%': '#2563EB' }
            : { '0%': '#C26D3D', '100%': '#2E6F5E' }
        }
        trailColor={isStaff ? '#E2E8F0' : '#EFE8DC'}
      />

      {canEdit ? (
        <div className="spatial-inspector-editor">
          <div className="spatial-editor-field">
            <label htmlFor={`phase-${selectedRoom.id}`}>施工阶段</label>
            <Select
              id={`phase-${selectedRoom.id}`}
              size="small"
              virtual={false}
              style={{ width: '100%' }}
              value={selectedRoom.phase}
              options={PHASE_OPTIONS}
              onChange={(phase) =>
                onUpdateRoom({
                  phase,
                  progress_pct:
                    phase === 'done'
                      ? 100
                      : selectedRoom.progress_pct === 100
                        ? 75
                        : selectedRoom.progress_pct,
                })
              }
            />
          </div>
          <div className="spatial-editor-field">
            <div className="spatial-editor-field-row">
              <label htmlFor={`pct-${selectedRoom.id}`}>空间进度</label>
              <span>{selectedRoom.progress_pct}%</span>
            </div>
            <Slider
              id={`pct-${selectedRoom.id}`}
              min={0}
              max={100}
              step={5}
              value={selectedRoom.progress_pct}
              onChange={(v) => onUpdateRoom({ progress_pct: v })}
            />
          </div>
          <div className="spatial-editor-field">
            <label htmlFor={`note-${selectedRoom.id}`}>主材与工艺说明</label>
            <Input.TextArea
              id={`note-${selectedRoom.id}`}
              rows={2}
              value={selectedRoom.material_note}
              onChange={(e) => onUpdateRoom({ material_note: e.target.value })}
            />
          </div>
          <div className="spatial-editor-save-bar">
            <Button
              type="primary"
              size="small"
              block
              icon={<SaveOutlined aria-hidden="true" />}
              loading={saving}
              disabled={!dirty}
              onClick={onSave}
            >
              {dirty ? '保存空间状态并同步业主' : '当前已是最新状态'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="spatial-material-box">
          <span>主材与工艺说明</span>
          <p>
            {selectedRoom.material_note ||
              '主材与工艺细节待设计师核对后更新。'}
          </p>
        </div>
      )}

      <div className="spatial-pins-section">
        <div className="spatial-pins-header">
          <Space size={6}>
            <span>空间标记与待确认事项</span>
            <Badge
              count={selectedRoom.pins.length}
              color={isStaff ? '#2563EB' : '#C26D3D'}
              showZero
            />
          </Space>
          {canEdit && (
            <Button
              size="small"
              type={addingPin ? 'default' : 'link'}
              icon={
                addingPin ? (
                  <CloseOutlined aria-hidden="true" />
                ) : (
                  <PlusOutlined aria-hidden="true" />
                )
              }
              onClick={() => setAddingPin((prev) => !prev)}
            >
              {addingPin ? '收起' : '新增点位'}
            </Button>
          )}
        </div>

        {canEdit && addingPin && (
          <div className="spatial-inspector-editor">
            <div className="spatial-editor-field">
              <label htmlFor={`pin-label-${selectedRoom.id}`}>点位标题</label>
              <Input
                id={`pin-label-${selectedRoom.id}`}
                size="small"
                maxLength={40}
                placeholder="例如：烟道止逆阀密封复核"
                value={pinLabel}
                onChange={(e) => setPinLabel(e.target.value)}
              />
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 8,
              }}
            >
              <div className="spatial-editor-field">
                <label htmlFor={`pin-cat-${selectedRoom.id}`}>类型</label>
                <Select
                  id={`pin-cat-${selectedRoom.id}`}
                  size="small"
                  virtual={false}
                  value={pinCategory}
                  options={PIN_CATEGORY_OPTIONS}
                  onChange={setPinCategory}
                />
              </div>
              <div className="spatial-editor-field">
                <label htmlFor={`pin-sev-${selectedRoom.id}`}>严重级别</label>
                <Select
                  id={`pin-sev-${selectedRoom.id}`}
                  size="small"
                  virtual={false}
                  value={pinSeverity}
                  options={PIN_SEVERITY_OPTIONS}
                  onChange={setPinSeverity}
                />
              </div>
            </div>
            <div className="spatial-editor-field">
              <label htmlFor={`pin-detail-${selectedRoom.id}`}>说明备注</label>
              <Input.TextArea
                id={`pin-detail-${selectedRoom.id}`}
                rows={2}
                maxLength={200}
                placeholder="补充验收标准、风险点或待确认变更说明"
                value={pinDetail}
                onChange={(e) => setPinDetail(e.target.value)}
              />
            </div>
            <Space style={{ justifyContent: 'flex-end', width: '100%' }}>
              <Button size="small" onClick={() => setAddingPin(false)}>
                取消
              </Button>
              <Button
                type="primary"
                size="small"
                disabled={!pinLabel.trim()}
                onClick={handleAddPin}
              >
                添加 3D 点位
              </Button>
            </Space>
          </div>
        )}

        {selectedRoom.pins.length ? (
          <div className="spatial-pins-list">
            {selectedRoom.pins.map((pin) => {
              const pm = PIN_META[pin.category] || PIN_META.checkpoint;
              return (
                <div
                  key={pin.id}
                  className={`spatial-pin-item severity-${pin.severity}`}
                >
                  <div className="spatial-pin-item-head">
                    <span
                      className="spatial-pin-icon"
                      style={{ color: pm.hex }}
                    >
                      {renderPinIcon(pin)}
                    </span>
                    <strong>{pin.label}</strong>
                    <Tag color={pm.color}>{pm.label}</Tag>
                    {canEdit && (
                      <Tooltip title="标记已解决并移除该 3D 点位">
                        <Button
                          type="text"
                          danger
                          size="small"
                          aria-label={`移除点位 ${pin.label}`}
                          icon={<DeleteOutlined aria-hidden="true" />}
                          onClick={() => handleRemovePin(pin.id)}
                        />
                      </Tooltip>
                    )}
                  </div>
                  <p>{pin.detail}</p>
                </div>
              );
            })}
          </div>
        ) : (
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            该空间当前无风险或待定变更点位。
          </Typography.Text>
        )}
      </div>
    </aside>
  );
}
