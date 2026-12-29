import {
  AlertOutlined,
  AppstoreAddOutlined,
  CheckCircleOutlined,
  CloseOutlined,
  DeleteOutlined,
  ExclamationCircleOutlined,
  ExperimentOutlined,
  MinusOutlined,
  PlusOutlined,
  SaveOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import {
  Badge,
  Button,
  Input,
  InputNumber,
  Progress,
  Segmented,
  Select,
  Slider,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useEffect, useState } from 'react';
import { COLORS } from '@/theme/tokens';
import type {
  ConcealedSystem,
  ConcealedSystemStatus,
  ConcealedSystemType,
  SpatialPin,
  SpatialPinCategory,
  SpatialPinSeverity,
  SpatialRoom,
  SpatialValidationIssue,
} from '@/services/api';
import CatalogPickerDrawer from './CatalogPickerDrawer';
import {
  CONCEALED_STATUS_META,
  CONCEALED_STATUS_OPTIONS,
  CONCEALED_SYSTEM_META,
  computeFloorMaterialCost,
  computeRoomBudgetEstimate,
  createSpatialPin,
  FLOOR_MATERIAL_PRESETS,
  type FloorMaterialPreset,
  formatBudgetYuan,
  PHASE_META,
  PHASE_OPTIONS,
  PIN_CATEGORY_OPTIONS,
  PIN_META,
  PIN_SEVERITY_OPTIONS,
  ROOM_TYPE_LABELS,
  type ViewLayerMode,
} from './types';

export interface RoomInspectorProps {
  selectedRoom: SpatialRoom | null;
  isStaff: boolean;
  editable: boolean;
  token?: string;
  dirty: boolean;
  saving: boolean;
  viewLayer?: ViewLayerMode;
  validationIssues?: SpatialValidationIssue[];
  roomCount?: number;
  onChangeViewLayer?: (mode: ViewLayerMode) => void;
  onUpdateRoom: (patchFields: Partial<SpatialRoom>) => void;
  onAddRoom?: (name: string, roomType: SpatialRoom['room_type']) => void;
  onDeleteRoom?: (roomId: string) => void;
  onSave: () => void;
}

type InspectorTab = 'progress' | 'catalog' | 'concealed';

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
  token = '',
  dirty,
  saving,
  viewLayer = 'surface',
  validationIssues = [],
  roomCount = 1,
  onChangeViewLayer,
  onUpdateRoom,
  onAddRoom,
  onDeleteRoom,
  onSave,
}: RoomInspectorProps) {
  const canEdit = editable && isStaff;
  const [activeTab, setActiveTab] = useState<InspectorTab>('progress');
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [addingRoom, setAddingRoom] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomType, setNewRoomType] =
    useState<SpatialRoom['room_type']>('study');

  const [addingPin, setAddingPin] = useState(false);
  const [pinLabel, setPinLabel] = useState('');
  const [pinCategory, setPinCategory] =
    useState<SpatialPinCategory>('checkpoint');
  const [pinSeverity, setPinSeverity] = useState<SpatialPinSeverity>('info');
  const [pinDetail, setPinDetail] = useState('');

  const [addingConcealed, setAddingConcealed] = useState(false);
  const [sysType, setSysType] = useState<ConcealedSystemType>('electrical');
  const [sysLabel, setSysLabel] = useState('');
  const [sysSpec, setSysSpec] = useState('');

  // Reset inline forms when switching rooms
  const selectedRoomId = selectedRoom?.id;
  useEffect(() => {
    setAddingPin(false);
    setPinLabel('');
    setPinCategory('checkpoint');
    setPinSeverity('info');
    setPinDetail('');
    setAddingConcealed(false);
    setSysLabel('');
    setSysSpec('');
  }, [selectedRoomId]);

  if (!selectedRoom) {
    return (
      <aside className="spatial-inspector-card" aria-label="空间详情检查器" />
    );
  }

  const phaseInfo = PHASE_META[selectedRoom.phase] || PHASE_META.mep;
  const computedBudget = computeRoomBudgetEstimate(selectedRoom);
  const budgetText = formatBudgetYuan(
    selectedRoom.budget_estimate_yuan || computedBudget,
  );
  const catalogItems = selectedRoom.catalog_items || [];
  const concealedSystems = selectedRoom.concealed_systems || [];
  const hardFinish = selectedRoom.hard_finish;
  const floorEstimate = computeFloorMaterialCost(selectedRoom);

  const catalogSubtotal = catalogItems.reduce(
    (sum, it) => sum + (it.unit_price_yuan || 0) * Math.max(1, it.quantity || 1),
    0,
  );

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

  const handleUpdateCatalogQty = (itemId: string, delta: number) => {
    const nextItems = catalogItems
      .map((it) =>
        it.id === itemId
          ? { ...it, quantity: Math.min(4, (it.quantity || 1) + delta) }
          : it,
      )
      .filter((it) => (it.quantity || 1) > 0);
    const nextRoom: SpatialRoom = { ...selectedRoom, catalog_items: nextItems };
    onUpdateRoom({
      catalog_items: nextItems,
      budget_estimate_yuan: computeRoomBudgetEstimate(nextRoom),
    });
  };

  const handleRemoveCatalogItem = (itemId: string) => {
    const nextItems = catalogItems.filter((it) => it.id !== itemId);
    const nextRoom: SpatialRoom = { ...selectedRoom, catalog_items: nextItems };
    onUpdateRoom({
      catalog_items: nextItems,
      budget_estimate_yuan: computeRoomBudgetEstimate(nextRoom),
    });
  };

  const handleConcealedStatusChange = (
    sysId: string,
    status: ConcealedSystemStatus,
  ) => {
    const nextSystems = concealedSystems.map((s) =>
      s.id === sysId ? { ...s, status } : s,
    );
    onUpdateRoom({ concealed_systems: nextSystems });
  };

  const handleAddConcealed = () => {
    if (!sysLabel.trim()) return;
    const nextSys: ConcealedSystem = {
      id: `cs-${selectedRoom.id}-${Date.now().toString(36)}`,
      system_type: sysType,
      label: sysLabel.trim(),
      spec:
        sysSpec.trim() ||
        CONCEALED_SYSTEM_META[sysType]?.desc ||
        '按国标工艺标准施工验收',
      status: 'planned',
    };
    onUpdateRoom({ concealed_systems: [...concealedSystems, nextSys] });
    setSysLabel('');
    setSysSpec('');
    setAddingConcealed(false);
  };

  const handleRemoveConcealed = (sysId: string) => {
    onUpdateRoom({
      concealed_systems: concealedSystems.filter((s) => s.id !== sysId),
    });
  };

  const handleSelectFloorPreset = (preset: FloorMaterialPreset) => {
    const nextHard = {
      ...(selectedRoom.hard_finish || {}),
      floor_material: preset.label,
      unit_price_per_sqm:
        selectedRoom.hard_finish?.unit_price_per_sqm ||
        preset.unitPriceSqm + 950,
    };
    const nextRoom: SpatialRoom = { ...selectedRoom, hard_finish: nextHard };
    onUpdateRoom({
      hard_finish: nextHard,
      budget_estimate_yuan: computeRoomBudgetEstimate(nextRoom),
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
            <span>房间参考预算（含硬装+选配 SKU）</span>
            <strong>{budgetText}</strong>
          </div>
        )}
      </div>

      <Progress
        percent={selectedRoom.progress_pct}
        showInfo={false}
        strokeColor={COLORS.success}
        trailColor={COLORS.borderHairline}
      />

      {validationIssues.length > 0 && (
        <div
          className="spatial-inspector-validation"
          data-testid="room-validation-alerts"
          role="status"
        >
          <strong>
            <AlertOutlined aria-hidden="true" /> 空间校核 ·{' '}
            {validationIssues.length} 项
          </strong>
          {validationIssues.map((issue) => (
            <div
              key={issue.id}
              className={`spatial-inspector-validation-item is-${issue.severity}`}
            >
              <b>{issue.title}</b>
              {issue.detail && <span>{issue.detail}</span>}
              {issue.suggestion && <em>建议：{issue.suggestion}</em>}
            </div>
          ))}
        </div>
      )}

      {canEdit && dirty && (
        <div className="spatial-editor-save-bar">
          <Button
            type="primary"
            size="small"
            block
            icon={<SaveOutlined aria-hidden="true" />}
            loading={saving}
            onClick={onSave}
          >
            保存空间配置并同步业主端
          </Button>
        </div>
      )}

      <Segmented
        block
        size="small"
        value={activeTab}
        onChange={(v) => setActiveTab(v as InspectorTab)}
        options={[
          { label: `施工点位 (${selectedRoom.pins.length})`, value: 'progress' },
          { label: `硬软装 (${catalogItems.length})`, value: 'catalog' },
          { label: `隐蔽工程 (${concealedSystems.length})`, value: 'concealed' },
        ]}
      />

      {activeTab === 'progress' && (
        <>
          {canEdit ? (
            <div className="spatial-inspector-editor">
              <div className="spatial-editor-field">
                <div className="spatial-editor-field-row">
                  <label htmlFor={`dim-w-${selectedRoom.id}`}>
                    空间几何尺寸（mm）
                  </label>
                  <Space size={4}>
                    {onAddRoom && (
                      <Button
                        size="small"
                        type="link"
                        style={{ padding: 0, height: 'auto' }}
                        icon={<PlusOutlined aria-hidden="true" />}
                        onClick={() => setAddingRoom((v) => !v)}
                      >
                        新增空间
                      </Button>
                    )}
                    {onDeleteRoom && roomCount > 1 && (
                      <Button
                        size="small"
                        type="link"
                        danger
                        style={{ padding: 0, height: 'auto' }}
                        onClick={() => onDeleteRoom(selectedRoom.id)}
                      >
                        删除
                      </Button>
                    )}
                  </Space>
                </div>
                <div className="spatial-dim-mm-grid">
                  <div>
                    <small>开间宽 (mm)</small>
                    <InputNumber
                      id={`dim-w-${selectedRoom.id}`}
                      size="small"
                      min={1400}
                      max={12000}
                      step={100}
                      value={Math.round(selectedRoom.width * 1000)}
                      onChange={(mm) => {
                        const w = Number(((Number(mm) || 3000) / 1000).toFixed(2));
                        const area = Number((w * selectedRoom.depth).toFixed(1));
                        const nextRoom = {
                          ...selectedRoom,
                          width: w,
                          area_sqm: area,
                        };
                        onUpdateRoom({
                          width: w,
                          area_sqm: area,
                          budget_estimate_yuan:
                            computeRoomBudgetEstimate(nextRoom),
                        });
                      }}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <small>进深长 (mm)</small>
                    <InputNumber
                      id={`dim-d-${selectedRoom.id}`}
                      size="small"
                      min={1400}
                      max={12000}
                      step={100}
                      value={Math.round(selectedRoom.depth * 1000)}
                      onChange={(mm) => {
                        const d = Number(((Number(mm) || 3000) / 1000).toFixed(2));
                        const area = Number((selectedRoom.width * d).toFixed(1));
                        const nextRoom = {
                          ...selectedRoom,
                          depth: d,
                          area_sqm: area,
                        };
                        onUpdateRoom({
                          depth: d,
                          area_sqm: area,
                          budget_estimate_yuan:
                            computeRoomBudgetEstimate(nextRoom),
                        });
                      }}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>
                {addingRoom && onAddRoom && (
                  <div className="spatial-add-room-inline">
                    <Input
                      size="small"
                      aria-label="新增空间名称"
                      placeholder="空间名称（如：衣帽间 / 玄关）"
                      value={newRoomName}
                      onChange={(e) => setNewRoomName(e.target.value)}
                    />
                    <Space size={6} style={{ marginTop: 6 }}>
                      <Select
                        size="small"
                        virtual={false}
                        value={newRoomType}
                        onChange={(v) => setNewRoomType(v)}
                        style={{ width: 112 }}
                        options={Object.entries(ROOM_TYPE_LABELS).map(
                          ([value, label]) => ({ value, label }),
                        )}
                      />
                      <Button
                        size="small"
                        type="primary"
                        onClick={() => {
                          const label =
                            newRoomName.trim() ||
                            ROOM_TYPE_LABELS[newRoomType] ||
                            '自定义空间';
                          onAddRoom(label, newRoomType);
                          setNewRoomName('');
                          setAddingRoom(false);
                        }}
                      >
                        添加
                      </Button>
                      <Button size="small" onClick={() => setAddingRoom(false)}>
                        取消
                      </Button>
                    </Space>
                  </div>
                )}
              </div>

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
                  onChange={(e) =>
                    onUpdateRoom({ material_note: e.target.value })
                  }
                />
              </div>
              {!dirty && (
                <div className="spatial-editor-save-bar">
                  <Button
                    size="small"
                    block
                    icon={<SaveOutlined aria-hidden="true" />}
                    disabled
                  >
                    当前已是最新同步状态
                  </Button>
                </div>
              )}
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
                  color={COLORS.vermilion}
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
                    aria-label="点位标题"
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
                    <label htmlFor={`pin-sev-${selectedRoom.id}`}>
                      严重级别
                    </label>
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
                  <label htmlFor={`pin-detail-${selectedRoom.id}`}>
                    说明备注
                  </label>
                  <Input.TextArea
                    id={`pin-detail-${selectedRoom.id}`}
                    aria-label="说明备注"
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
        </>
      )}

      {activeTab === 'catalog' && (
        <div className="spatial-catalog-section">
          {canEdit && (
            <Button
              type="primary"
              size="small"
              block
              icon={<AppstoreAddOutlined aria-hidden="true" />}
              onClick={() => setCatalogOpen(true)}
            >
              从产品库选配家具 / 家电 / 硬装
            </Button>
          )}

          <div className="spatial-material-box">
            <div className="spatial-inspector-subhead">
              <span>硬装地面材质与 5% 损耗估算</span>
              {hardFinish?.style_palette && (
                <Tag>{hardFinish.style_palette}</Tag>
              )}
            </div>
            {canEdit && (
              <div
                className="spatial-floor-swatch-grid"
                role="radiogroup"
                aria-label="选择房间地面材质"
              >
                {FLOOR_MATERIAL_PRESETS.map((preset) => {
                  const isCurrent = floorEstimate.style === preset.style;
                  return (
                    <button
                      key={preset.style}
                      type="button"
                      role="radio"
                      aria-checked={isCurrent}
                      className={`spatial-floor-swatch ${isCurrent ? 'is-active' : ''}`}
                      onClick={() => handleSelectFloorPreset(preset)}
                    >
                      <i style={{ background: preset.swatchHex }} />
                      <span>{preset.short}</span>
                      <small>¥{preset.unitPriceSqm}/㎡</small>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="spatial-floor-cost-line">
              <span>
                {floorEstimate.label}（含 5% 损耗 {floorEstimate.billedAreaSqm} ㎡）
              </span>
              <strong>
                ¥{floorEstimate.totalYuan.toLocaleString('zh-CN')}
              </strong>
            </div>
            {hardFinish &&
            (hardFinish.wall_finish || hardFinish.ceiling_type) ? (
              <ul className="spatial-hard-finish-list">
                {hardFinish.wall_finish && (
                  <li>
                    <b>墙面</b>：{hardFinish.wall_finish}
                  </li>
                )}
                {hardFinish.ceiling_type && (
                  <li>
                    <b>吊顶</b>：{hardFinish.ceiling_type}
                  </li>
                )}
              </ul>
            ) : null}
          </div>

          <div className="spatial-pins-section">
            <div className="spatial-pins-header">
              <span>已选软装 / 家电 / 定制柜</span>
              <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                小计 ¥{catalogSubtotal.toLocaleString('zh-CN')}
              </Typography.Text>
            </div>
            {catalogItems.length ? (
              <div className="spatial-pins-list">
                {catalogItems.map((it) => (
                  <div key={it.id} className="spatial-catalog-item">
                    <div className="spatial-catalog-item-main">
                      <strong>{it.name}</strong>
                      <small>
                        ¥{(it.unit_price_yuan || 0).toLocaleString('zh-CN')} ×{' '}
                        {it.quantity || 1}
                        {it.width_m ? ` · 宽 ${it.width_m.toFixed(2)}m` : ''}
                      </small>
                    </div>
                    {canEdit ? (
                      <Space size={2}>
                        <Button
                          size="small"
                          type="text"
                          aria-label={`减少 ${it.name} 数量`}
                          icon={<MinusOutlined aria-hidden="true" />}
                          onClick={() => handleUpdateCatalogQty(it.id, -1)}
                        />
                        <Button
                          size="small"
                          type="text"
                          aria-label={`增加 ${it.name} 数量`}
                          icon={<PlusOutlined aria-hidden="true" />}
                          onClick={() => handleUpdateCatalogQty(it.id, 1)}
                        />
                        <Button
                          size="small"
                          type="text"
                          danger
                          aria-label={`移除 ${it.name}`}
                          icon={<DeleteOutlined aria-hidden="true" />}
                          onClick={() => handleRemoveCatalogItem(it.id)}
                        />
                      </Space>
                    ) : (
                      <Tag color={isStaff ? 'geekblue' : 'orange'}>
                        ×{it.quantity || 1}
                      </Tag>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                尚未添加家具/家电 SKU，点击上方按钮从产品库快速配置并实时联动 3D。
              </Typography.Text>
            )}
          </div>
        </div>
      )}

      {activeTab === 'concealed' && (
        <div className="spatial-concealed-section">
          {viewLayer === 'surface' && onChangeViewLayer && (
            <Button
              size="small"
              block
              type="dashed"
              icon={<ExperimentOutlined aria-hidden="true" />}
              onClick={() => onChangeViewLayer('concealed')}
            >
              开启 3D 隐蔽工程 X-Ray 透视查看管线
            </Button>
          )}

          <div className="spatial-pins-header">
            <span>隐蔽工程数字档案</span>
            {canEdit && (
              <Button
                size="small"
                type={addingConcealed ? 'default' : 'link'}
                icon={
                  addingConcealed ? (
                    <CloseOutlined aria-hidden="true" />
                  ) : (
                    <PlusOutlined aria-hidden="true" />
                  )
                }
                onClick={() => setAddingConcealed((p) => !p)}
              >
                {addingConcealed ? '收起' : '新增隐蔽项'}
              </Button>
            )}
          </div>

          {canEdit && addingConcealed && (
            <div className="spatial-inspector-editor">
              <div className="spatial-editor-field">
                <label htmlFor={`cs-type-${selectedRoom.id}`}>系统类型</label>
                <Select
                  id={`cs-type-${selectedRoom.id}`}
                  size="small"
                  virtual={false}
                  value={sysType}
                  onChange={setSysType}
                  options={Object.entries(CONCEALED_SYSTEM_META).map(
                    ([k, v]) => ({ label: v.label, value: k }),
                  )}
                />
              </div>
              <div className="spatial-editor-field">
                <label htmlFor={`cs-label-${selectedRoom.id}`}>项目名称</label>
                <Input
                  id={`cs-label-${selectedRoom.id}`}
                  aria-label="项目名称"
                  size="small"
                  placeholder="例如：阳台洗烘区独立冷水管"
                  value={sysLabel}
                  onChange={(e) => setSysLabel(e.target.value)}
                />
              </div>
              <div className="spatial-editor-field">
                <label htmlFor={`cs-spec-${selectedRoom.id}`}>工艺规范</label>
                <Input.TextArea
                  id={`cs-spec-${selectedRoom.id}`}
                  aria-label="工艺规范"
                  rows={2}
                  placeholder="填写打压参数、线径规范或复尺要求"
                  value={sysSpec}
                  onChange={(e) => setSysSpec(e.target.value)}
                />
              </div>
              <Space style={{ justifyContent: 'flex-end', width: '100%' }}>
                <Button size="small" onClick={() => setAddingConcealed(false)}>
                  取消
                </Button>
                <Button
                  size="small"
                  type="primary"
                  disabled={!sysLabel.trim()}
                  onClick={handleAddConcealed}
                >
                  添加到房间
                </Button>
              </Space>
            </div>
          )}

          {concealedSystems.length ? (
            <div className="spatial-pins-list">
              {concealedSystems.map((sys) => {
                const meta =
                  CONCEALED_SYSTEM_META[sys.system_type] ||
                  CONCEALED_SYSTEM_META.electrical;
                const stMeta =
                  CONCEALED_STATUS_META[sys.status] ||
                  CONCEALED_STATUS_META.planned;
                return (
                  <div
                    key={sys.id}
                    className={`spatial-concealed-item status-${sys.status}`}
                  >
                    <div className="spatial-concealed-head">
                      <span
                        className="spatial-concealed-dot"
                        style={{ background: meta.hex }}
                      />
                      <strong>{sys.label}</strong>
                      <Tag color={meta.tagColor}>{meta.short}</Tag>
                      {canEdit && (
                        <Button
                          type="text"
                          danger
                          size="small"
                          aria-label={`删除隐蔽项 ${sys.label}`}
                          icon={<DeleteOutlined aria-hidden="true" />}
                          onClick={() => handleRemoveConcealed(sys.id)}
                        />
                      )}
                    </div>
                    <p>{sys.spec}</p>
                    {sys.checkpoint_note && (
                      <small className="spatial-concealed-note">
                        核验备注：{sys.checkpoint_note}
                      </small>
                    )}
                    <div className="spatial-concealed-status-row">
                      <span>验收状态</span>
                      {canEdit ? (
                        <Select
                          size="small"
                          virtual={false}
                          style={{ width: 118 }}
                          value={sys.status}
                          options={CONCEALED_STATUS_OPTIONS}
                          onChange={(nextStatus) =>
                            handleConcealedStatusChange(sys.id, nextStatus)
                          }
                        />
                      ) : (
                        <Tag color={stMeta.tagColor}>{stMeta.label}</Tag>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              该空间暂未登记隐蔽工程条目。
            </Typography.Text>
          )}
        </div>
      )}

      {canEdit && (
        <CatalogPickerDrawer
          open={catalogOpen}
          token={token}
          room={selectedRoom}
          onClose={() => setCatalogOpen(false)}
          onUpdateRoom={onUpdateRoom}
        />
      )}
    </aside>
  );
}
