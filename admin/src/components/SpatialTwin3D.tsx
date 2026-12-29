import {
  AimOutlined,
  BorderOutlined,
  CameraOutlined,
  CloudUploadOutlined,
  CompassOutlined,
  CodeSandboxOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  ExperimentOutlined,
  EyeOutlined,
  FileExcelOutlined,
  HomeOutlined,
  MoonOutlined,
  RedoOutlined,
  ReloadOutlined,
  RotateRightOutlined,
  SafetyCertificateOutlined,
  SunOutlined,
  UndoOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { App, Button, Segmented, Slider, Space, Tag, Tooltip } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as THREE from 'three';
import {
  type Detail,
  getSpatialPlan,
  type SpatialDesignScheme,
  type SpatialPlan,
  type SpatialRoom,
  type SpatialValidationReport,
  updateSpatialPlan,
  validateSpatialPlan,
} from '@/services/api';
import DesignSchemesBar from './spatial/DesignSchemesBar';
import Floorplan2D from './spatial/Floorplan2D';
import FloorplanImportModal from './spatial/FloorplanImportModal';
import RoomInspector from './spatial/RoomInspector';
import SpatialCopilotBar from './spatial/SpatialCopilotBar';
import { exportSpatialBoqCsv } from './spatial/boqExport';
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
  computeRoomBudgetEstimate,
  type FloatingPinRef,
  getValidationBadge,
  LAYER_OPTIONS,
  type LayerFilter,
  normalizeSpatialPlan,
  PHASE_META,
  type SpatialInteractionMode,
  type SpatialTwinTheme,
  VIEW_LAYER_OPTIONS,
  type ViewLayerMode,
  type WallMode,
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

function formatSunHour(hour: number): string {
  const h = Math.floor(hour);
  const m = Math.round((hour - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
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
  const [undoStack, setUndoStack] = useState<
    { rooms: SpatialRoom[]; demolished_walls: string[] }[]
  >([]);
  const [redoStack, setRedoStack] = useState<
    { rooms: SpatialRoom[]; demolished_walls: string[] }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [selectedRoomId, setSelectedRoomId] = useState('living-dining');
  const [selectedItem, setSelectedItem] = useState<{
    roomId: string;
    itemId: string;
    name: string;
  } | null>(null);
  const [layerFilter, setLayerFilter] = useState<LayerFilter>('all');
  const [viewLayer, setViewLayer] = useState<ViewLayerMode>('surface');
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [interactionMode, setInteractionMode] =
    useState<SpatialInteractionMode>('orbit');
  const [walkLocked, setWalkLocked] = useState(false);
  const [wallMode, setWallMode] = useState<WallMode>('cutaway');
  const [sunHour, setSunHour] = useState<number>(11);
  const [nightMode, setNightMode] = useState<boolean>(false);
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
  const [importModalOpen, setImportModalOpen] = useState(false);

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
  const planRoomsRef = useRef(plan.rooms);
  planRoomsRef.current = plan.rooms;
  const editableRef = useRef(editable);
  editableRef.current = editable;

  const commitRooms = useCallback((updater: (rooms: SpatialRoom[]) => SpatialRoom[]) => {
    setPlan((prev) => {
      setUndoStack((u) => [
        ...u.slice(-29),
        { rooms: prev.rooms, demolished_walls: prev.demolished_walls || [] },
      ]);
      setRedoStack([]);
      return { ...prev, rooms: updater(prev.rooms) };
    });
    setDirty(true);
  }, []);

  const handleToggleDemolishWall = useCallback(
    (pairKey: string, label: string) => {
      let nextRemoved = false;
      setPlan((prev) => {
        const cur = prev.demolished_walls || [];
        setUndoStack((u) => [
          ...u.slice(-29),
          { rooms: prev.rooms, demolished_walls: cur },
        ]);
        setRedoStack([]);
        const exists = cur.includes(pairKey);
        nextRemoved = !exists;
        const nextWalls = exists
          ? cur.filter((k) => k !== pairKey)
          : [...cur, pairKey];
        return { ...prev, demolished_walls: nextWalls };
      });
      setDirty(true);
      if (nextRemoved) {
        message.success(`已拆除「${label}」非承重隔墙，3D 空间已开放打通`);
      } else {
        message.info(`已恢复「${label}」室内隔墙`);
      }
    },
    [message],
  );

  const handleLoadBearingAttempt = useCallback(() => {
    message.warning('外墙为承重结构，受建筑规范保护严禁拆改');
  }, [message]);

  const handleApplyAiMutation = useCallback(
    (next: {
      rooms: SpatialRoom[];
      demolished_walls: string[];
      validation?: SpatialValidationReport;
    }) => {
      setPlan((prev) => {
        setUndoStack((u) => [
          ...u.slice(-29),
          { rooms: prev.rooms, demolished_walls: prev.demolished_walls || [] },
        ]);
        setRedoStack([]);
        const totalArea = Number(
          next.rooms.reduce((s, r) => s + (r.area_sqm || 0), 0).toFixed(1),
        );
        return {
          ...prev,
          total_area_sqm: totalArea,
          rooms: next.rooms,
          demolished_walls: next.demolished_walls,
        };
      });
      if (next.validation) setValidation(next.validation);
      setDirty(true);
    },
    [],
  );

  const handleExportGlb = async () => {
    if (viewMode !== '3d' || webglFailed || !engineRef.current) {
      message.info('请先切换至 3D 沙盘视图再导出标准 .GLB 3D 模型。');
      return;
    }
    try {
      const blob = await engineRef.current.exportGlb();
      const url = URL.createObjectURL(blob);
      const safeName = (projectName || 'renoflow-spatial').replace(
        /[^\w\u4e00-\u9fa5-]+/g,
        '_',
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeName}_3d_model.glb`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      message.success('已导出标准二进制 3D 模型 (.glb)，可导入 Blender / 剪映 / Quick Look。');
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '导出 .GLB 模型失败，请稍后重试。',
      );
    }
  };

  const handleExportBoq = () => {
    exportSpatialBoqCsv(plan, projectName);
    message.success('已导出标准化 BOQ 报价与工程量清单 (.csv，含 5% 地材损耗)。');
  };

  const totalEstimatedBudget = useMemo(
    () =>
      plan.rooms.reduce(
        (sum, r) =>
          sum + (r.budget_estimate_yuan || computeRoomBudgetEstimate(r)),
        0,
      ),
    [plan.rooms],
  );

  const handleSaveScheme = (name: string) => {
    const scheme: SpatialDesignScheme = {
      id: `scheme-${Date.now().toString(36)}`,
      name,
      style: plan.style,
      total_area_sqm: plan.total_area_sqm,
      estimated_budget_yuan: totalEstimatedBudget,
      validation_score: validation?.score ?? 100,
      demolished_walls: [...(plan.demolished_walls || [])],
      rooms: plan.rooms.map((r) => ({ ...r })),
      created_at: new Date().toISOString(),
    };
    setPlan((prev) => ({
      ...prev,
      schemes: [...(prev.schemes || []).slice(-7), scheme],
    }));
    setDirty(true);
    message.success(`已保存方案快照「${name}」（点击右侧保存将同步至服务端）。`);
  };

  const handleLoadScheme = (scheme: SpatialDesignScheme) => {
    handleApplyAiMutation({
      rooms: scheme.rooms,
      demolished_walls: scheme.demolished_walls,
    });
    setSelectedRoomId(scheme.rooms[0]?.id || '');
    message.success(`已切换至「${scheme.name}」（可按 Ctrl/⌘+Z 返回上一布局）。`);
  };

  const handleDeleteScheme = (schemeId: string) => {
    setPlan((prev) => ({
      ...prev,
      schemes: (prev.schemes || []).filter((sc) => sc.id !== schemeId),
    }));
    setDirty(true);
  };

  const handleAddRoom = (name: string, roomType: SpatialRoom['room_type']) => {
    const newId = `room-${Date.now().toString(36)}`;
    const width = roomType === 'bathroom' ? 2.4 : 3.2;
    const depth = roomType === 'balcony' ? 1.6 : 3.0;
    const x = Number((planMetrics.maxX + width / 2).toFixed(2));
    const z = Number(planMetrics.cz.toFixed(2));
    const area = Number((width * depth).toFixed(1));
    const newRoom: SpatialRoom = {
      id: newId,
      name,
      room_type: roomType,
      x,
      z,
      width,
      depth,
      height: 2.8,
      area_sqm: area,
      budget_estimate_yuan: Math.round(area * 1380),
      phase: 'demolition',
      progress_pct: 10,
      material_note: '新建自定义空间，可在硬软装页签配置地材与家具 SKU',
      color_hint: '#E8DFD3',
      hard_finish: {
        floor_material: '原木橡木地板',
        wall_finish: '暖白哑光乳胶漆',
        ceiling_type: '极简边吊',
        style_palette: plan.style,
        unit_price_per_sqm: 1380,
      },
      catalog_items: [],
      concealed_systems: [],
      pins: [],
    };
    commitRooms((rooms) => [...rooms, newRoom]);
    setSelectedRoomId(newId);
    message.success(`已新增空间「${name}」（${Math.round(width * 1000)}×${Math.round(depth * 1000)}mm）。`);
  };

  const handleDeleteRoom = (roomId: string) => {
    if (plan.rooms.length <= 1) return;
    const remaining = plan.rooms.filter((r) => r.id !== roomId);
    commitRooms(() => remaining);
    setSelectedRoomId(remaining[0]?.id || '');
    message.info('已移除该空间（可按 Ctrl/⌘+Z 撤销）。');
  };

  const handleUndo = useCallback(() => {
    setUndoStack((prevUndo) => {
      if (!prevUndo.length) return prevUndo;
      const last = prevUndo[prevUndo.length - 1];
      setPlan((cur) => {
        setRedoStack((r) => [
          ...r.slice(-29),
          { rooms: cur.rooms, demolished_walls: cur.demolished_walls || [] },
        ]);
        return {
          ...cur,
          rooms: last.rooms,
          demolished_walls: last.demolished_walls,
        };
      });
      setDirty(true);
      return prevUndo.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prevRedo) => {
      if (!prevRedo.length) return prevRedo;
      const next = prevRedo[prevRedo.length - 1];
      setPlan((cur) => {
        setUndoStack((u) => [
          ...u.slice(-29),
          { rooms: cur.rooms, demolished_walls: cur.demolished_walls || [] },
        ]);
        return {
          ...cur,
          rooms: next.rooms,
          demolished_walls: next.demolished_walls,
        };
      });
      setDirty(true);
      return prevRedo.slice(0, -1);
    });
  }, []);

  const handleMoveFurniture = useCallback(
    (move: { roomId: string; itemId: string; x: number; z: number }) => {
      commitRooms((rooms) =>
        rooms.map((room) =>
          room.id !== move.roomId
            ? room
            : {
                ...room,
                catalog_items: (room.catalog_items || []).map((item) =>
                  item.id === move.itemId
                    ? { ...item, x: move.x, z: move.z }
                    : item,
                ),
              },
        ),
      );
    },
    [commitRooms],
  );
  const handleMoveFurnitureRef = useRef(handleMoveFurniture);
  handleMoveFurnitureRef.current = handleMoveFurniture;

  const handleRotateFurniture = useCallback(
    (roomId: string, itemId: string, deltaRad = Math.PI / 2) => {
      commitRooms((rooms) =>
        rooms.map((room) =>
          room.id !== roomId
            ? room
            : {
                ...room,
                catalog_items: (room.catalog_items || []).map((item) =>
                  item.id === itemId
                    ? {
                        ...item,
                        rotation_y: Number(
                          (((item.rotation_y || 0) + deltaRad) % (Math.PI * 2)).toFixed(
                            4,
                          ),
                        ),
                      }
                    : item,
                ),
              },
        ),
      );
    },
    [commitRooms],
  );

  const handleDuplicateFurniture = useCallback(
    (roomId: string, itemId: string) => {
      let clonedId = '';
      let clonedName = '';
      commitRooms((rooms) =>
        rooms.map((room) => {
          if (room.id !== roomId) return room;
          const items = room.catalog_items || [];
          const src = items.find((i) => i.id === itemId);
          if (!src) return room;
          clonedId = `sku-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
          clonedName = src.name;
          const copy = {
            ...src,
            id: clonedId,
            quantity: 1,
            x: Number(((src.x || 0) + 0.35).toFixed(2)),
            z: Number(((src.z || 0) + 0.35).toFixed(2)),
          };
          return { ...room, catalog_items: [...items, copy] };
        }),
      );
      if (clonedId) {
        setSelectedItem({ roomId, itemId: clonedId, name: clonedName });
        message.success(`已复制「${clonedName}」`);
      }
    },
    [commitRooms, message],
  );

  const handleDeleteFurniture = useCallback(
    (roomId: string, itemId: string) => {
      commitRooms((rooms) =>
        rooms.map((room) =>
          room.id !== roomId
            ? room
            : {
                ...room,
                catalog_items: (room.catalog_items || []).filter(
                  (i) => i.id !== itemId,
                ),
              },
        ),
      );
      setSelectedItem(null);
      message.info('已移除选中家具（可按 Ctrl/⌘+Z 撤销）');
    },
    [commitRooms, message],
  );

  // Keyboard shortcuts: R rotate, Ctrl/Cmd+D duplicate, Delete/Backspace remove, Ctrl/Cmd+Z undo/redo
  useEffect(() => {
    if (!editable) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'd' &&
        selectedItem &&
        interactionMode !== 'walk'
      ) {
        e.preventDefault();
        handleDuplicateFurniture(selectedItem.roomId, selectedItem.itemId);
        return;
      }
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedItem &&
        interactionMode !== 'walk'
      ) {
        e.preventDefault();
        handleDeleteFurniture(selectedItem.roomId, selectedItem.itemId);
        return;
      }
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        e.key.toLowerCase() === 'r' &&
        selectedItem &&
        interactionMode !== 'walk'
      ) {
        e.preventDefault();
        handleRotateFurniture(
          selectedItem.roomId,
          selectedItem.itemId,
          e.shiftKey ? -Math.PI / 2 : Math.PI / 2,
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    editable,
    selectedItem,
    interactionMode,
    handleUndo,
    handleRedo,
    handleRotateFurniture,
    handleDuplicateFurniture,
    handleDeleteFurniture,
  ]);

  const selectRoomWithFocus = useCallback(
    (roomId: string) => {
      setSelectedRoomId(roomId);
      if (interactionMode === 'walk') return;
      const room = plan.rooms.find((r) => r.id === roomId);
      if (!room) return;
      const target = computeRoomFocusCamera(room);
      targetLookAtRef.current = target.lookAt;
      targetCameraPosRef.current = target.position;
    },
    [plan.rooms, interactionMode],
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
          demolished_walls: target.demolished_walls || [],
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
      setUndoStack([]);
      setRedoStack([]);
      setSelectedItem(null);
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
      setUndoStack([]);
      setRedoStack([]);
      setSelectedItem(null);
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
      planRoomsRef,
      editableRef,
      interactiveMeshesRef,
      pinMeshesRef,
      targetCameraPosRef,
      targetLookAtRef,
      onSelectRoom: (roomId) => selectRoomWithFocusRef.current(roomId),
      onSelectFurniture: (sel) => setSelectedItem(sel),
      onMoveFurniture: (move) => handleMoveFurnitureRef.current(move),
      onWalkLockChange: (locked) => setWalkLocked(locked),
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

  // Populate Cutaway/Full Walls, Concealed X-Ray & Procedural PBR Furniture
  useEffect(() => {
    if (viewMode !== '3d' || webglFailed || !contentRootRef.current) return;
    const cleanup = buildSpatialSceneContent({
      contentRoot: contentRootRef.current,
      plan,
      planMetrics,
      isStaff,
      layerFilter,
      viewLayer,
      wallMode,
      nightMode,
      selectedRoomId,
      interactiveMeshesRef,
      pinMeshesRef,
      onGlbStatus: setGlbStatus,
    });
    engineRef.current?.updateLighting(sunHour, nightMode);
    engineRef.current?.syncSelectionHighlight(selectedItem?.itemId || null);
    return cleanup;
  }, [
    plan,
    planMetrics,
    isStaff,
    layerFilter,
    viewLayer,
    wallMode,
    nightMode,
    selectedRoomId,
    viewMode,
    webglFailed,
    engineEpoch,
  ]);

  // Lightweight live lighting updates without rebuilding geometry
  useEffect(() => {
    if (viewMode !== '3d' || webglFailed) return;
    engineRef.current?.updateLighting(sunHour, nightMode);
  }, [sunHour, nightMode, viewMode, webglFailed, engineEpoch]);

  useEffect(() => {
    if (viewMode !== '3d' || webglFailed) return;
    engineRef.current?.syncSelectionHighlight(selectedItem?.itemId || null);
  }, [selectedItem, viewMode, webglFailed, engineEpoch]);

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

  const toggleInteractionMode = (next: SpatialInteractionMode) => {
    if (next === 'walk') {
      setWallMode('full');
      setSelectedItem(null);
      setInteractionMode('walk');
      engineRef.current?.setWalkMode(true, selectedRoom);
    } else {
      setInteractionMode('orbit');
      setWalkLocked(false);
      engineRef.current?.setWalkMode(false);
    }
  };

  const updateSelectedRoom = (patchFields: Partial<SpatialRoom>) => {
    if (!selectedRoom) return;
    commitRooms((rooms) =>
      rooms.map((r) =>
        r.id === selectedRoom.id ? { ...r, ...patchFields } : r,
      ),
    );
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
        total_area_sqm: Number(
          plan.rooms.reduce((s, r) => s + (r.area_sqm || 0), 0).toFixed(1),
        ),
        unit: plan.unit || 'm',
        rooms: plan.rooms,
        demolished_walls: plan.demolished_walls || [],
        schemes: plan.schemes || [],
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

  const triggerCamera = (preset: CameraPreset) => {
    if (interactionMode === 'walk') toggleInteractionMode('orbit');
    setCameraSignal((s) => ({ preset, seq: s.seq + 1 }));
  };

  const handleExportPng = () => {
    const safeName = (projectName || 'renoflow-spatial').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
    const downloadUrl = (url: string, suffix: string) => {
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeName}_${suffix}.png`;
      a.click();
    };
    if (viewMode === '3d' && !webglFailed) {
      const dataUrl = engineRef.current?.captureSnapshot();
      if (!dataUrl) {
        message.warning('暂时无法导出 3D 画布，请稍后重试。');
        return;
      }
      downloadUrl(dataUrl, nightMode ? '3d_night' : '3d');
      message.success('已导出 3D 空间沙盘高清 PNG 图纸。');
      return;
    }
    const svg = document.querySelector('.spatial-svg-canvas') as SVGSVGElement | null;
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1600;
      canvas.height = 1100;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = isStaff ? '#141416' : '#F6F6F7';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        downloadUrl(canvas.toDataURL('image/png'), '2d_floorplan');
        message.success('已导出 2D 建筑平面图高清 PNG。');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleCaptureSnapshot = () => {
    if (!onCaptureForRender || !selectedRoom) return;
    const dataUrl = engineRef.current?.captureSnapshot() || '';
    if (!dataUrl) {
      message.warning(
        '当前未处于 3D 视图或无法抓取画布，将直接跳转至效果图工作室。',
      );
    } else {
      message.success(
        `已锁定「${selectedRoom.name}」3D 视角构图，正在打开效果图工作室。`,
      );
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
              <Tag>{plan.style || '定制方案'}</Tag>
              <Tag>{plan.total_area_sqm} ㎡</Tag>
              <Tag color="green">综合进度 {overallProgress}%</Tag>
            </div>
            <p>
              {projectName ? `${projectName} · ` : ''}
              {isStaff
                ? 'PBR 实景家具、2D/3D 拖拽吸附、第一人称漫游与日照夜景（含隐蔽工程透视）'
                : '拖拽旋转或进入第一人称漫游查看新家采光、夜景灯光与各房间施工进展'}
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
            value={viewMode === '2d' ? '2d' : interactionMode}
            onChange={(val) => {
              if (val === '2d') {
                if (interactionMode === 'walk') toggleInteractionMode('orbit');
                setViewMode('2d');
                return;
              }
              if (webglFailed) {
                message.info('当前浏览器未启用 WebGL，已保持 2D 交互平面图。');
                return;
              }
              setViewMode('3d');
              toggleInteractionMode(val as SpatialInteractionMode);
            }}
            options={[
              { label: '3D 沙盘', value: 'orbit', disabled: webglFailed },
              { label: '漫游', value: 'walk', disabled: webglFailed },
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
          {editable && (
            <>
              <Tooltip title="撤销 (Ctrl/⌘+Z)">
                <Button
                  size="small"
                  aria-label="撤销空间修改"
                  icon={<UndoOutlined aria-hidden="true" />}
                  disabled={!undoStack.length}
                  onClick={handleUndo}
                />
              </Tooltip>
              <Tooltip title="重做 (Ctrl/⌘+Shift+Z)">
                <Button
                  size="small"
                  aria-label="重做空间修改"
                  icon={<RedoOutlined aria-hidden="true" />}
                  disabled={!redoStack.length}
                  onClick={handleRedo}
                />
              </Tooltip>
            </>
          )}
          {editable && isStaff && (
            <Tooltip title="上传 2D 户型图或手绘草图自动生成可编辑 2D/3D 空间">
              <Button
                size="small"
                data-testid="open-floorplan-import-btn"
                icon={<CloudUploadOutlined aria-hidden="true" />}
                onClick={() => setImportModalOpen(true)}
              >
                导入户型图
              </Button>
            </Tooltip>
          )}
          <Tooltip title="导出当前 2D/3D 图纸 PNG">
            <Button
              size="small"
              aria-label="导出空间图纸 PNG"
              icon={<DownloadOutlined aria-hidden="true" />}
              onClick={handleExportPng}
            />
          </Tooltip>
          {viewMode === '3d' && !webglFailed && (
            <Tooltip title="导出标准 3D 模型 (.glb)">
              <Button
                size="small"
                data-testid="export-glb-btn"
                aria-label="导出 3D GLB 模型"
                icon={<CodeSandboxOutlined aria-hidden="true" />}
                onClick={() => void handleExportGlb()}
              >
                GLB
              </Button>
            </Tooltip>
          )}
          <Tooltip title="导出标准化 BOQ 报价工程量清单 (CSV)">
            <Button
              size="small"
              data-testid="export-boq-btn"
              aria-label="导出 BOQ 报价清单 CSV"
              icon={<FileExcelOutlined aria-hidden="true" />}
              onClick={handleExportBoq}
            >
              BOQ
            </Button>
          </Tooltip>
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
          {viewMode === '3d' && !webglFailed && (
            <>
              <div className="spatial-layer-filter">
                <Segmented
                  size="small"
                  aria-label="墙体显示高度切换"
                  value={wallMode}
                  onChange={(v) => setWallMode(v as WallMode)}
                  options={[
                    { label: '剖切墙', value: 'cutaway' },
                    { label: '全高墙', value: 'full' },
                  ]}
                />
              </div>
              <div className="spatial-lighting-strip">
                <SunOutlined aria-hidden="true" />
                <span className="spatial-sun-time">{formatSunHour(sunHour)}</span>
                <Slider
                  min={6}
                  max={18}
                  step={0.5}
                  value={sunHour}
                  disabled={nightMode}
                  tooltip={{ formatter: (v) => formatSunHour(v ?? 11) }}
                  onChange={(v) => setSunHour(v)}
                  style={{ width: 88, margin: '0 6px' }}
                />
                <Button
                  size="small"
                  type={nightMode ? 'primary' : 'default'}
                  icon={
                    nightMode ? (
                      <MoonOutlined aria-hidden="true" />
                    ) : (
                      <SunOutlined aria-hidden="true" />
                    )
                  }
                  onClick={() => setNightMode((n) => !n)}
                >
                  {nightMode ? '夜景灯光' : '日间采光'}
                </Button>
              </div>
            </>
          )}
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

      {editable && isStaff && (
        <SpatialCopilotBar
          projectId={projectId}
          token={token}
          plan={plan}
          onApplyMutation={handleApplyAiMutation}
        />
      )}

      <DesignSchemesBar
        schemes={plan.schemes || []}
        currentBudgetYuan={totalEstimatedBudget}
        editable={editable && isStaff}
        onSaveScheme={handleSaveScheme}
        onLoadScheme={handleLoadScheme}
        onDeleteScheme={handleDeleteScheme}
      />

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
                    onClick={() =>
                      issue.room_id && selectRoomWithFocus(issue.room_id)
                    }
                  >
                    <Tag color={issue.severity === 'error' ? 'red' : 'orange'}>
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
              editable={editable}
              selectedItem={selectedItem}
              onSelectRoom={setSelectedRoomId}
              onSelectFurniture={setSelectedItem}
              onMoveFurniture={handleMoveFurniture}
              onRotateFurniture={handleRotateFurniture}
              onToggleDemolishWall={handleToggleDemolishWall}
              onLoadBearingAttempt={handleLoadBearingAttempt}
            />
          )}

          {/* First-Person Walkthrough Overlay */}
          {viewMode === '3d' &&
            !webglFailed &&
            interactionMode === 'walk' &&
            !walkLocked && (
              <div className="spatial-walk-overlay">
                <div className="spatial-walk-card">
                  <strong>第一人称实景漫游</strong>
                  <p>
                    点击下方开始，使用 <code>WASD</code> / 方向键行走，鼠标环视，
                    <code>Shift</code> 快走，<code>Esc</code> 随时暂停。
                  </p>
                  <Space size={8}>
                    <Button
                      type="primary"
                      onClick={() => engineRef.current?.lockWalkPointer()}
                    >
                      开始漫游
                    </Button>
                    <Button onClick={() => toggleInteractionMode('orbit')}>
                      返回 3D 轨道视角
                    </Button>
                  </Space>
                </div>
              </div>
            )}

          {/* Selected Furniture Quick Controls in 3D */}
          {viewMode === '3d' &&
            !webglFailed &&
            editable &&
            selectedItem &&
            interactionMode === 'orbit' && (
              <div className="spatial-selected-furn-bar">
                <span>
                  已选 <strong>{selectedItem.name}</strong> · 再次拖动调整位置
                </span>
                <Space size={6}>
                  <Button
                    size="small"
                    icon={<RotateRightOutlined aria-hidden="true" />}
                    onClick={() =>
                      handleRotateFurniture(
                        selectedItem.roomId,
                        selectedItem.itemId,
                        Math.PI / 2,
                      )
                    }
                  >
                    旋转 90° (R)
                  </Button>
                  <Tooltip title="复制家具 (Ctrl/⌘+D)">
                    <Button
                      size="small"
                      aria-label="复制选中家具"
                      icon={<CopyOutlined aria-hidden="true" />}
                      onClick={() =>
                        handleDuplicateFurniture(
                          selectedItem.roomId,
                          selectedItem.itemId,
                        )
                      }
                    />
                  </Tooltip>
                  <Tooltip title="删除家具 (Delete)">
                    <Button
                      size="small"
                      danger
                      aria-label="删除选中家具"
                      icon={<DeleteOutlined aria-hidden="true" />}
                      onClick={() =>
                        handleDeleteFurniture(
                          selectedItem.roomId,
                          selectedItem.itemId,
                        )
                      }
                    />
                  </Tooltip>
                  <Button size="small" onClick={() => setSelectedItem(null)}>
                    取消选中
                  </Button>
                </Space>
              </div>
            )}

          {viewMode === '3d' && !webglFailed && (
            <div className="spatial-viewport-badge" aria-live="polite">
              <span
                className={`spatial-viewport-dot ${glbStatus === 'ready' ? 'is-ready' : ''}`}
              />
              {interactionMode === 'walk'
                ? '第一人称漫游中：WASD 移动，鼠标环视，按 Esc 暂停'
                : viewLayer === 'concealed'
                  ? '隐蔽工程 X-Ray 透视：水电、防水、燃气与固定柜'
                  : viewLayer === 'all'
                    ? '全图层透视：实景软装与隐蔽管线叠加'
                    : glbStatus === 'ready'
                      ? editable
                        ? '精细 PBR 家具已就绪：单击家具选中后拖拽摆放，按 R 旋转'
                        : '精细 PBR 实景家具：拖拽旋转，或切换漫游与日照夜景'
                      : '正在初始化 3D 空间沙盘…'}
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
                  ? `PBR 3D · ${wallMode === 'full' ? '全高墙' : '剖切墙'} · ${nightMode ? '夜景' : formatSunHour(sunHour)} · ${plan.rooms.length} 空间 · ${totalPins} 点位${(plan.demolished_walls?.length || 0) > 0 ? ` · 拆改 ${plan.demolished_walls?.length} 面墙` : ''}`
                  : `2D 建筑平面 · ${plan.rooms.length} 空间 · ${totalPins} 点位${(plan.demolished_walls?.length || 0) > 0 ? ` · 拆改 ${plan.demolished_walls?.length} 面墙` : ''}`}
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
          roomCount={plan.rooms.length}
          onChangeViewLayer={setViewLayer}
          validationIssues={selectedRoomIssues}
          onUpdateRoom={updateSelectedRoom}
          onAddRoom={handleAddRoom}
          onDeleteRoom={handleDeleteRoom}
          onSave={() => void handleSave()}
        />
      </div>

      <FloorplanImportModal
        open={importModalOpen}
        projectId={projectId}
        token={token}
        defaultAreaSqm={plan.total_area_sqm || 108}
        defaultStyle={plan.style || '现代原木简约'}
        onClose={() => setImportModalOpen(false)}
        onApplyImported={(imported) => {
          handleApplyAiMutation({
            rooms: imported.rooms,
            demolished_walls: [],
            validation: imported.validation,
          });
          setPlan((prev) => ({
            ...prev,
            style: imported.style,
            total_area_sqm: imported.total_area_sqm,
          }));
          setSelectedRoomId(imported.rooms[0]?.id || '');
        }}
      />
    </div>
  );
}
