import {
  AimOutlined,
  BorderOutlined,
  CameraOutlined,
  CompassOutlined,
  ExperimentOutlined,
  EyeOutlined,
  HomeOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { App, Button, Segmented, Space, Tag, Tooltip } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as THREE from 'three';
import {
  type Detail,
  getSpatialPlan,
  type SpatialPlan,
  type SpatialRoom,
  type SpatialValidationReport,
  updateSpatialPlan,
  validateSpatialPlan,
} from '@/services/api';
import Floorplan2D from './spatial/Floorplan2D';
import RoomInspector from './spatial/RoomInspector';
import {
  buildSpatialSceneContent,
  computePresetCamera,
  computeRoomFocusCamera,
  createStudioEngine,
  type StudioEngineHandle,
} from './spatial/sceneBuilder';
import {
  buildFallbackSpatialPlan,
  type CameraPreset,
  CONCEALED_SYSTEM_META,
  computePlanMetrics,
  getValidationBadge,
  type FloatingPinRef,
  LAYER_OPTIONS,
  type LayerFilter,
  normalizeSpatialPlan,
  PHASE_META,
  type SpatialTwinTheme,
  VIEW_LAYER_OPTIONS,
  type ViewLayerMode,
} from './spatial/types';

export interface SpatialSnapshotPayload {
  roomId: string;
  roomName: string;
  snapshotDataUrl: string;
}

export interface SpatialTwin3DProps {
  projectId: string;
  projectName?: string;
  theme?: SpatialTwinTheme;
  editable?: boolean;
  token?: string;
  detail?: Detail;
  onSaved?: (plan: SpatialPlan) => void;
  onCaptureForRender?: (payload: SpatialSnapshotPayload) => void;
}

export default function SpatialTwin3D({
  projectId,
  projectName,
  theme = 'staff',
  editable = false,
  token = '',
  detail,
  onSaved,
  onCaptureForRender,
}: SpatialTwin3DProps) {
  const { message } = App.useApp();
  const isStaff = theme === 'staff';
  const [plan, setPlan] = useState<SpatialPlan>(() =>
    buildFallbackSpatialPlan(projectId, detail),
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [selectedRoomId, setSelectedRoomId] = useState('living-dining');
  const [layerFilter, setLayerFilter] = useState<LayerFilter>('all');
  const [viewLayer, setViewLayer] = useState<ViewLayerMode>('surface');
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [webglFailed, setWebglFailed] = useState(false);
  const [glbStatus, setGlbStatus] = useState<'loading' | 'ready' | 'fallback'>(
    'loading',
  );
  const [cameraSignal, setCameraSignal] = useState<{
    preset: CameraPreset;
    seq: number;
  }>({ preset: 'iso', seq: 0 });
  const [engineEpoch, setEngineEpoch] = useState(0);
  const [validation, setValidation] = useState<SpatialValidationReport | null>(
    null,
  );
  const [validating, setValidating] = useState(false);
  const [validationOpen, setValidationOpen] = useState(false);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<StudioEngineHandle | null>(null);
  const contentRootRef = useRef<THREE.Group | null>(null);
  const interactiveMeshesRef = useRef<THREE.Object3D[]>([]);
  const pinMeshesRef = useRef<FloatingPinRef[]>([]);
  const targetCameraPosRef = useRef<THREE.Vector3 | null>(null);
  const targetLookAtRef = useRef<THREE.Vector3 | null>(null);

  const planMetrics = useMemo(
    () => computePlanMetrics(plan.rooms),
    [plan.rooms],
  );
  const planMetricsRef = useRef(planMetrics);
  planMetricsRef.current = planMetrics;

  const selectRoomWithFocus = useCallback(
    (roomId: string) => {
      setSelectedRoomId(roomId);
      const room = plan.rooms.find((r) => r.id === roomId);
      if (!room) return;
      const target = computeRoomFocusCamera(room);
      targetLookAtRef.current = target.lookAt;
      targetCameraPosRef.current = target.position;
    },
    [plan.rooms],
  );
  const selectRoomWithFocusRef = useRef(selectRoomWithFocus);
  selectRoomWithFocusRef.current = selectRoomWithFocus;

  const runValidate = useCallback(
    async (target: SpatialPlan, silent = true) => {
      if (!token) return null;
      setValidating(true);
      try {
        const report = await validateSpatialPlan(projectId, token, {
          style: target.style,
          total_area_sqm: target.total_area_sqm,
          unit: target.unit || 'm',
          rooms: target.rooms,
        });
        setValidation(report);
        if (!silent) {
          message.success(
            report.total_issues > 0
              ? `空间校核完成：${report.total_issues} 项待处理。`
              : '空间校核完成：全部规则通过。',
          );
        }
        return report;
      } catch (err) {
        if (!silent) {
          message.error(
            err instanceof Error ? err.message : '空间校核失败，请稍后重试。',
          );
        }
        return null;
      } finally {
        setValidating(false);
      }
    },
    [projectId, token, message],
  );

  const loadPlan = useCallback(async () => {
    setLoading(true);
    try {
      const remote = token ? await getSpatialPlan(token, projectId) : null;
      const next = normalizeSpatialPlan(projectId, remote, detail);
      setPlan(next);
      setSelectedRoomId((prev) =>
        next.rooms.some((r) => r.id === prev) ? prev : next.rooms[0]?.id || '',
      );
      setDirty(false);
      if (next.validation) setValidation(next.validation);
      else if (remote) void runValidate(next);
      else setValidation(null);
    } catch {
      const fb = buildFallbackSpatialPlan(projectId, detail);
      setPlan(fb);
      setSelectedRoomId((prev) =>
        fb.rooms.some((r) => r.id === prev) ? prev : fb.rooms[0]?.id || '',
      );
      setDirty(false);
    } finally {
      setLoading(false);
    }
  }, [projectId, token, detail, runValidate]);

  useEffect(() => {
    void loadPlan();
  }, [loadPlan]);

  useEffect(() => {
    if (!cameraSignal.seq) return;
    const target = computePresetCamera(cameraSignal.preset, planMetrics);
    targetCameraPosRef.current = target.position;
    targetLookAtRef.current = target.lookAt;
  }, [cameraSignal, planMetrics]);

  // Persistent WebGL Studio Engine
  useEffect(() => {
    if (viewMode !== '3d' || webglFailed) return;
    const container = mountRef.current;
    if (!container) return;

    const engine = createStudioEngine({
      container,
      isStaff,
      initialMetrics: planMetricsRef.current,
      interactiveMeshesRef,
      pinMeshesRef,
      targetCameraPosRef,
      targetLookAtRef,
      onSelectRoom: (roomId) => selectRoomWithFocusRef.current(roomId),
      onWebglFailed: () => {
        setWebglFailed(true);
        setViewMode('2d');
      },
    });
    if (!engine) return;

    engineRef.current = engine;
    contentRootRef.current = engine.contentRoot;
    setEngineEpoch((e) => e + 1);
    return () => {
      engine.dispose();
      engineRef.current = null;
      contentRootRef.current = null;
    };
  }, [viewMode, webglFailed, isStaff]);

  // Populate Cutaway Dollhouse, Concealed X-Ray & CC0 .glb Furniture
  useEffect(() => {
    if (viewMode !== '3d' || webglFailed || !contentRootRef.current) return;
    return buildSpatialSceneContent({
      contentRoot: contentRootRef.current,
      plan,
      planMetrics,
      isStaff,
      layerFilter,
      viewLayer,
      selectedRoomId,
      interactiveMeshesRef,
      pinMeshesRef,
      onGlbStatus: setGlbStatus,
    });
  }, [
    plan,
    planMetrics,
    isStaff,
    layerFilter,
    viewLayer,
    selectedRoomId,
    viewMode,
    webglFailed,
    engineEpoch,
  ]);

  const selectedRoom = useMemo(
    () =>
      plan.rooms.find((r) => r.id === selectedRoomId) || plan.rooms[0] || null,
    [plan.rooms, selectedRoomId],
  );
  const overallProgress = useMemo(() => {
    if (!plan.rooms.length) return 0;
    return Math.round(
      plan.rooms.reduce((sum, r) => sum + (r.progress_pct || 0), 0) /
        plan.rooms.length,
    );
  }, [plan.rooms]);
  const totalPins = useMemo(
    () => plan.rooms.reduce((sum, r) => sum + (r.pins?.length || 0), 0),
    [plan.rooms],
  );

  const updateSelectedRoom = (patchFields: Partial<SpatialRoom>) => {
    if (!selectedRoom) return;
    setPlan((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) =>
        r.id === selectedRoom.id ? { ...r, ...patchFields } : r,
      ),
    }));
    setDirty(true);
  };

  const handleSave = async () => {
    if (!token) {
      message.warning('当前会话缺少凭证，无法保存空间沙盘。');
      return;
    }
    setSaving(true);
    try {
      const saved = await updateSpatialPlan(token, projectId, {
        style: plan.style,
        total_area_sqm: plan.total_area_sqm,
        unit: plan.unit || 'm',
        rooms: plan.rooms,
      });
      setPlan(saved);
      setDirty(false);
      if (saved.validation) setValidation(saved.validation);
      else void runValidate(saved);
      message.success('3D 空间沙盘已保存并同步至业主端。');
      onSaved?.(saved);
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '保存 3D 空间沙盘失败，请重试。',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRevalidate = async () => {
    if (!token) {
      message.warning('当前会话缺少凭证，无法校核空间。');
      return;
    }
    await runValidate(plan, false);
    setValidationOpen(true);
  };

  const validationBadge = validation ? getValidationBadge(validation) : null;
  const roomIssueCount = (roomId: string) =>
    validation?.issues.filter((i) => i.room_id === roomId).length || 0;
  const selectedRoomIssues = useMemo(
    () =>
      validation?.issues.filter((i) => i.room_id === selectedRoomId) || [],
    [validation, selectedRoomId],
  );

  const triggerCamera = (preset: CameraPreset) =>
    setCameraSignal((s) => ({ preset, seq: s.seq + 1 }));

  const handleCaptureSnapshot = () => {
    if (!onCaptureForRender || !selectedRoom) return;
    const dataUrl = engineRef.current?.captureSnapshot() || '';
    if (!dataUrl) {
      message.warning(
        '当前未处于 3D 视图或无法抓取画布，将直接跳转至效果图工作室。',
      );
    } else {
      message.success(`已锁定「${selectedRoom.name}」3D 视角构图，正在打开效果图工作室。`);
    }
    onCaptureForRender({
      roomId: selectedRoom.id,
      roomName: selectedRoom.name,
      snapshotDataUrl: dataUrl,
    });
  };

  return (
    <div
      className={`spatial-twin-shell ${isStaff ? 'is-staff' : 'is-customer'}`}
      data-testid="spatial-twin-3d"
    >
      <div className="spatial-twin-header">
        <div className="spatial-twin-title">
          <span className="spatial-twin-emblem" aria-hidden="true">
            <HomeOutlined />
          </span>
          <div>
            <div className="spatial-twin-title-row">
              <h3>
                {isStaff ? '3D 空间装修孪生沙盘' : '我的家 · 3D 实景装修沙盘'}
              </h3>
              <Tag color={isStaff ? 'blue' : 'orange'}>
                {plan.style || '定制方案'}
              </Tag>
              <Tag>{plan.total_area_sqm} ㎡</Tag>
              <Tag color={isStaff ? 'cyan' : 'green'}>
                综合进度 {overallProgress}%
              </Tag>
            </div>
            <p>
              {projectName ? `${projectName} · ` : ''}
              {isStaff
                ? '拖拽旋转 / 滚轮缩放 / 点击房间聚焦并更新施工阶段同步业主端'
                : '拖拽旋转沉浸查看每个房间实景软装布局、施工阶段与待确认点位'}
            </p>
          </div>
        </div>
        <Space size={6} wrap className="spatial-twin-actions">
          {(validation || (editable && isStaff)) && (
            <button
              type="button"
              className={`spatial-validation-pill is-${validationBadge?.tone || 'idle'}`}
              data-testid="spatial-validation-pill"
              aria-expanded={validationOpen}
              aria-controls="spatial-validation-panel"
              onClick={() => {
                if (validation) setValidationOpen((o) => !o);
                else void handleRevalidate();
              }}
            >
              {validationBadge?.tone === 'pass' ? (
                <SafetyCertificateOutlined aria-hidden="true" />
              ) : (
                <WarningOutlined aria-hidden="true" />
              )}
              <span>
                空间校核 {validation ? `${validation.score} 分` : '未校核'}
              </span>
              {validationBadge && <b>{validationBadge.label}</b>}
            </button>
          )}
          <Segmented
            size="small"
            aria-label="切换 3D 或 2D 视图"
            value={viewMode}
            onChange={(val) => {
              if (val === '3d' && webglFailed) {
                message.info('当前浏览器未启用 WebGL，已保持 2D 交互平面图。');
                return;
              }
              setViewMode(val as '3d' | '2d');
            }}
            options={[
              { label: '3D 沙盘', value: '3d', disabled: webglFailed },
              { label: '2D 平面', value: '2d' },
            ]}
          />
          {viewMode === '3d' && !webglFailed && (
            <>
              <Button
                size="small"
                icon={<CompassOutlined aria-hidden="true" />}
                onClick={() => triggerCamera('iso')}
              >
                等轴测 3D
              </Button>
              <Button
                size="small"
                icon={<BorderOutlined aria-hidden="true" />}
                onClick={() => triggerCamera('top')}
              >
                顶视平面
              </Button>
              <Button
                size="small"
                icon={<AimOutlined aria-hidden="true" />}
                onClick={() => triggerCamera('reset')}
              >
                重置视角
              </Button>
              {onCaptureForRender && selectedRoom && (
                <Button
                  size="small"
                  type="primary"
                  icon={<CameraOutlined aria-hidden="true" />}
                  onClick={handleCaptureSnapshot}
                >
                  锁定 3D 视角生成效果图
                </Button>
              )}
            </>
          )}
          <Tooltip title="重新同步空间数据">
            <Button
              size="small"
              aria-label="刷新空间沙盘"
              icon={<ReloadOutlined aria-hidden="true" />}
              loading={loading}
              onClick={() => void loadPlan()}
            />
          </Tooltip>
        </Space>
      </div>

      <div className="spatial-twin-toolbar">
        <div className="spatial-toolbar-controls">
          <div className="spatial-layer-filter">
            <span className="spatial-toolbar-label">
              <ExperimentOutlined aria-hidden="true" /> 透视图层
            </span>
            <Segmented
              size="small"
              aria-label="明面实景与隐蔽工程透视图层切换"
              value={viewLayer}
              onChange={(v) => setViewLayer(v as ViewLayerMode)}
              options={VIEW_LAYER_OPTIONS}
            />
          </div>
          <div className="spatial-layer-filter">
            <span className="spatial-toolbar-label">
              <EyeOutlined aria-hidden="true" /> 施工阶段
            </span>
            <Segmented
              size="small"
              aria-label="施工阶段图层筛选"
              value={layerFilter}
              onChange={(v) => setLayerFilter(v as LayerFilter)}
              options={LAYER_OPTIONS}
            />
          </div>
        </div>
        <div
          className="spatial-room-pills"
          role="tablist"
          aria-label="快速定位房间"
        >
          {plan.rooms.map((room) => {
            const pInfo = PHASE_META[room.phase] || PHASE_META.mep;
            const active = room.id === selectedRoom?.id;
            return (
              <button
                key={room.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`spatial-room-pill ${active ? 'is-active' : ''}`}
                onClick={() => selectRoomWithFocus(room.id)}
              >
                <i
                  style={{
                    background: isStaff ? pInfo.staffHex : pInfo.customerHex,
                  }}
                />
                <span>{room.name}</span>
                {room.pins.length > 0 && <b>{room.pins.length}</b>}
                {roomIssueCount(room.id) > 0 && (
                  <span
                    className="spatial-room-pill-alert"
                    title={`${roomIssueCount(room.id)} 项空间校核问题`}
                  >
                    !
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {validationOpen && validation && (
        <section
          id="spatial-validation-panel"
          className="spatial-validation-panel"
          data-testid="spatial-validation-panel"
          aria-label="空间动线与碰撞校核"
        >
          <div className="spatial-validation-head">
            <div>
              <strong>3D 空间动线 / 碰撞 / 规范校核</strong>
              <span>
                已检 {validation.rules_checked} 条规则 · {validation.error_count}{' '}
                处冲突 · {validation.warning_count} 处提醒
              </span>
            </div>
            {editable && isStaff && (
              <Button
                size="small"
                icon={<ReloadOutlined aria-hidden="true" />}
                loading={validating}
                onClick={() => void handleRevalidate()}
              >
                重新校核
              </Button>
            )}
          </div>
          {validation.issues.length === 0 ? (
            <p className="spatial-validation-empty">
              全部规则通过，主通道与家具间距、开门/插座避让均满足要求。
            </p>
          ) : (
            <ul className="spatial-validation-list">
              {validation.issues.map((issue) => (
                <li key={issue.id}>
                  <button
                    type="button"
                    className={`spatial-validation-issue is-${issue.severity}`}
                    onClick={() => issue.room_id && selectRoomWithFocus(issue.room_id)}
                  >
                    <Tag
                      color={issue.severity === 'error' ? 'red' : 'orange'}
                     
                    >
                      {issue.severity === 'error' ? '冲突' : '提醒'}
                    </Tag>
                    <span className="spatial-validation-issue-body">
                      <b>
                        {issue.room_name || issue.room_id} · {issue.title}
                      </b>
                      {issue.detail && <em>{issue.detail}</em>}
                      {issue.suggestion && <i>建议：{issue.suggestion}</i>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="spatial-twin-body">
        <div className="spatial-viewport-card">
          {viewMode === '3d' && !webglFailed ? (
            <div
              ref={mountRef}
              className="spatial-canvas-host"
              aria-label="Three.js 3D 装修空间画布"
            />
          ) : (
            <Floorplan2D
              plan={plan}
              theme={theme}
              layerFilter={layerFilter}
              selectedRoomId={selectedRoom?.id || ''}
              onSelectRoom={setSelectedRoomId}
            />
          )}
          {viewMode === '3d' && !webglFailed && (
            <div className="spatial-viewport-badge" aria-live="polite">
              <span
                className={`spatial-viewport-dot ${glbStatus === 'ready' ? 'is-ready' : ''}`}
              />
              {viewLayer === 'concealed'
                ? '隐蔽工程 X-Ray 透视 · 水电 / 防水 / 燃气 / 固定柜'
                : viewLayer === 'all'
                  ? '全图层透视 · 实景软装 + 隐蔽管线叠加'
                  : glbStatus === 'loading'
                    ? '正在加载 PBR 实景家具模型…'
                    : glbStatus === 'ready'
                      ? 'PBR 实景家具 · 拖拽旋转 · 点击房间聚焦'
                      : '几何兼容模式 · 拖拽旋转 · 点击房间聚焦'}
            </div>
          )}
          <div className="spatial-viewport-legend">
            {viewLayer !== 'surface'
              ? Object.entries(CONCEALED_SYSTEM_META).map(([key, meta]) => (
                  <span key={key} className="spatial-legend-item">
                    <i style={{ background: meta.hex }} />
                    {meta.short}
                  </span>
                ))
              : Object.entries(PHASE_META).map(([key, meta]) => (
                  <span key={key} className="spatial-legend-item">
                    <i
                      style={{
                        background: isStaff ? meta.staffHex : meta.customerHex,
                      }}
                    />
                    {meta.short}
                  </span>
                ))}
            <span className="spatial-legend-sep">·</span>
            <span className="spatial-legend-meta">
              {webglFailed
                ? '2D 交互平面（兼容模式）'
                : viewMode === '3d'
                  ? `WebGL PBR 3D · ${plan.rooms.length} 空间 · ${totalPins} 点位`
                  : `2D 建筑平面 · ${plan.rooms.length} 空间 · ${totalPins} 点位`}
            </span>
          </div>
        </div>

        <RoomInspector
          selectedRoom={selectedRoom}
          isStaff={isStaff}
          editable={editable}
          token={token}
          dirty={dirty}
          saving={saving}
          viewLayer={viewLayer}
          onChangeViewLayer={setViewLayer}
          validationIssues={selectedRoomIssues}
          onUpdateRoom={updateSelectedRoom}
          onSave={() => void handleSave()}
        />
      </div>
    </div>
  );
}
