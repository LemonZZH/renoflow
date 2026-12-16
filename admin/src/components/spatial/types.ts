import type * as THREE from 'three';
import type {
  Detail,
  SpatialPhase,
  SpatialPin,
  SpatialPinCategory,
  SpatialPinSeverity,
  SpatialPlan,
  SpatialRoom,
  SpatialRoomType,
} from '@/services/api';

export type SpatialTwinTheme = 'staff' | 'customer';
export type LayerFilter = 'all' | 'mep' | 'waterproof' | 'carpentry' | 'done';
export type CameraPreset = 'iso' | 'top' | 'reset';
export type FloorStyle = 'oak' | 'porcelain' | 'microcement' | 'deck';
export type WallSide = 'north' | 'south' | 'west' | 'east';

export type ModelId =
  | 'sofa'
  | 'armchair'
  | 'coffee_table'
  | 'tv_cabinet'
  | 'tv'
  | 'dining_table'
  | 'dining_chair'
  | 'floor_lamp'
  | 'plant'
  | 'kitchen_cabinet'
  | 'kitchen_stove'
  | 'kitchen_sink'
  | 'fridge'
  | 'bathroom_sink'
  | 'toilet'
  | 'bathtub'
  | 'bed_double'
  | 'nightstand'
  | 'desk'
  | 'desk_chair'
  | 'bookcase'
  | 'washer'
  | 'plant_small';

export interface NormalizedGlbAsset {
  root: THREE.Group;
  size: THREE.Vector3;
}

export interface PlacementSpec {
  modelId: ModelId;
  x: number;
  z: number;
  y?: number;
  width: number;
  rotY?: number;
  /** Optional key so a later model (like TV or centerpiece) can stack on top of this one. */
  stackKey?: string;
  /** Place flush atop a previously placed item identified by stackKey. */
  stackOn?: string;
  /** Slight vertical tweak when stacking. */
  stackOffsetY?: number;
  /** Fallback box dimensions [w, h, d] if the .glb cannot be fetched. */
  fallbackSize?: [number, number, number];
}

export interface SpatialPlanBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface SpatialPlanMetrics extends SpatialPlanBounds {
  cx: number;
  cz: number;
  spanX: number;
  spanZ: number;
  radius: number;
}

export interface EdgeAnalysis {
  isOuter: boolean;
  neighbor: SpatialRoom | null;
  /** Center of shared segment along the wall axis in room-local coords. */
  sharedCenterLocal: number;
  sharedLength: number;
}

export interface FloatingPinRef {
  mesh: THREE.Object3D;
  baseY: number;
  phase: number;
}

export interface Disposable {
  dispose: () => void;
}

export const FLOOR_SLAB_HEIGHT = 0.14;
export const FLOOR_TOP_Y = FLOOR_SLAB_HEIGHT;

export const PHASE_META: Record<
  SpatialPhase,
  {
    label: string;
    short: string;
    staffFloor: number;
    staffHex: string;
    customerFloor: number;
    customerHex: string;
    tagColor: string;
  }
> = {
  demolition: {
    label: '拆改砌筑',
    short: '拆改',
    staffFloor: 0x64748b,
    staffHex: '#64748B',
    customerFloor: 0xb6896b,
    customerHex: '#B6896B',
    tagColor: 'default',
  },
  mep: {
    label: '水电布管',
    short: '水电',
    staffFloor: 0x3b82f6,
    staffHex: '#2563EB',
    customerFloor: 0xc26d3d,
    customerHex: '#C26D3D',
    tagColor: 'blue',
  },
  waterproof: {
    label: '防水隐蔽',
    short: '防水',
    staffFloor: 0x06b6d4,
    staffHex: '#0891B2',
    customerFloor: 0x3b7a6b,
    customerHex: '#3B7A6B',
    tagColor: 'cyan',
  },
  carpentry: {
    label: '泥木安装',
    short: '泥木',
    staffFloor: 0xf59e0b,
    staffHex: '#D97706',
    customerFloor: 0xc87d28,
    customerHex: '#C87D28',
    tagColor: 'orange',
  },
  finishing: {
    label: '油漆软装',
    short: '收尾',
    staffFloor: 0x818cf8,
    staffHex: '#4F46E5',
    customerFloor: 0xa8582c,
    customerHex: '#A8582C',
    tagColor: 'purple',
  },
  done: {
    label: '完工验收',
    short: '完工',
    staffFloor: 0x10b981,
    staffHex: '#059669',
    customerFloor: 0x2e6f5e,
    customerHex: '#2E6F5E',
    tagColor: 'green',
  },
};

export const ROOM_TYPE_LABELS: Record<SpatialRoomType, string> = {
  living: '客餐厅',
  kitchen: '厨房',
  bathroom: '卫浴',
  bedroom: '卧室',
  study: '书房/次卧',
  balcony: '阳台',
};

export const PIN_META: Record<
  SpatialPinCategory,
  { label: string; hex: string; color: string }
> = {
  checkpoint: { label: '验收节点', hex: '#059669', color: 'green' },
  risk: { label: '风险提示', hex: '#DC2626', color: 'red' },
  change: { label: '变更确认', hex: '#D97706', color: 'orange' },
  material: { label: '主材规格', hex: '#2563EB', color: 'blue' },
};

export const PIN_CATEGORY_OPTIONS: {
  label: string;
  value: SpatialPinCategory;
}[] = [
  { label: '验收节点', value: 'checkpoint' },
  { label: '施工风险', value: 'risk' },
  { label: '待定变更', value: 'change' },
  { label: '主材规格', value: 'material' },
];

export const PIN_SEVERITY_OPTIONS: {
  label: string;
  value: SpatialPinSeverity;
}[] = [
  { label: '普通提示', value: 'info' },
  { label: '需重点关注', value: 'warning' },
  { label: '高危紧急', value: 'critical' },
];

export const LAYER_OPTIONS: { label: string; value: LayerFilter }[] = [
  { label: '全览', value: 'all' },
  { label: '拆改水电', value: 'mep' },
  { label: '防水隐蔽', value: 'waterproof' },
  { label: '泥木安装', value: 'carpentry' },
  { label: '完工状态', value: 'done' },
];

export const PHASE_OPTIONS: { label: string; value: SpatialPhase }[] = [
  { label: '拆改砌筑', value: 'demolition' },
  { label: '水电布管', value: 'mep' },
  { label: '防水隐蔽', value: 'waterproof' },
  { label: '泥木安装', value: 'carpentry' },
  { label: '油漆软装', value: 'finishing' },
  { label: '完工验收', value: 'done' },
];

export function matchesLayer(
  phase: SpatialPhase,
  layer: LayerFilter,
): boolean {
  if (layer === 'all') return true;
  if (layer === 'mep') return phase === 'demolition' || phase === 'mep';
  if (layer === 'waterproof') return phase === 'waterproof';
  if (layer === 'carpentry')
    return phase === 'carpentry' || phase === 'finishing';
  return phase === 'done';
}

export function getFloorStyleForRoom(roomType: SpatialRoomType): FloorStyle {
  if (roomType === 'kitchen') return 'porcelain';
  if (roomType === 'bathroom') return 'microcement';
  if (roomType === 'balcony') return 'deck';
  return 'oak';
}

export function computePlanMetrics(rooms: SpatialRoom[]): SpatialPlanMetrics {
  if (!rooms.length) {
    return {
      cx: 0,
      cz: 0,
      minX: -5.2,
      maxX: 5.2,
      minZ: -4.0,
      maxZ: 5.2,
      spanX: 11.6,
      spanZ: 10.6,
      radius: 11.2,
    };
  }
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const r of rooms) {
    minX = Math.min(minX, r.x - r.width / 2);
    maxX = Math.max(maxX, r.x + r.width / 2);
    minZ = Math.min(minZ, r.z - r.depth / 2);
    maxZ = Math.max(maxZ, r.z + r.depth / 2);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const spanX = Math.max(6, maxX - minX + 1.2);
  const spanZ = Math.max(6, maxZ - minZ + 1.2);
  const radius = Math.max(spanX, spanZ);
  return { cx, cz, minX, maxX, minZ, maxZ, spanX, spanZ, radius };
}

export function formatBudgetYuan(yuan?: number): string {
  if (yuan == null || !Number.isFinite(yuan) || yuan <= 0) return '';
  if (yuan >= 10000) {
    const wan = yuan / 10000;
    const formatted = Number.isInteger(wan)
      ? wan.toFixed(0)
      : wan.toFixed(1).replace(/\.0$/, '');
    return `¥${formatted}万`;
  }
  return `¥${Math.round(yuan).toLocaleString('zh-CN')}`;
}

/**
 * Pick a clean, non-overlapping world coordinate (x, y, z) inside the room
 * footprint for a newly added 3D pin.
 */
export function computeNewPinCoords(room: SpatialRoom): {
  x: number;
  y: number;
  z: number;
} {
  const maxOffX = Math.max(0.25, room.width / 2 - 0.55);
  const maxOffZ = Math.max(0.25, room.depth / 2 - 0.55);
  const slots: [number, number][] = [
    [0.24, -0.2],
    [-0.24, 0.2],
    [0.24, 0.22],
    [-0.24, -0.22],
    [0, 0.26],
    [0, -0.26],
    [0, 0],
  ];
  const existing = room.pins || [];

  for (const [fx, fz] of slots) {
    const candX = Number(
      (room.x + Math.max(-maxOffX, Math.min(maxOffX, room.width * fx))).toFixed(
        2,
      ),
    );
    const candZ = Number(
      (room.z + Math.max(-maxOffZ, Math.min(maxOffZ, room.depth * fz))).toFixed(
        2,
      ),
    );
    const tooClose = existing.some(
      (p) => Math.hypot((p.x || 0) - candX, (p.z || 0) - candZ) < 0.55,
    );
    if (!tooClose) {
      return {
        x: candX,
        y: room.room_type === 'balcony' ? 1.2 : 1.3,
        z: candZ,
      };
    }
  }

  const angle = existing.length * 1.15;
  const rx = Math.min(maxOffX, 0.5 + (existing.length % 3) * 0.22);
  const rz = Math.min(maxOffZ, 0.4 + (existing.length % 2) * 0.2);
  return {
    x: Number((room.x + Math.cos(angle) * rx).toFixed(2)),
    y: room.room_type === 'balcony' ? 1.2 : 1.3,
    z: Number((room.z + Math.sin(angle) * rz).toFixed(2)),
  };
}

export function createSpatialPin(
  room: SpatialRoom,
  input: {
    label: string;
    category: SpatialPinCategory;
    severity: SpatialPinSeverity;
    detail: string;
  },
): SpatialPin {
  const coords = computeNewPinCoords(room);
  return {
    id: `pin-${room.id}-${Date.now().toString(36)}`,
    label: input.label.trim(),
    category: input.category,
    severity: input.severity,
    x: coords.x,
    y: coords.y,
    z: coords.z,
    detail: input.detail.trim() || '现场已新增标记，待对应负责人跟进确认。',
  };
}

export function normalizeSpatialPlan(
  projectId: string,
  remote: SpatialPlan | null | undefined,
  detail?: Detail,
): SpatialPlan {
  if (remote && Array.isArray(remote.rooms) && remote.rooms.length > 0) {
    return {
      ...remote,
      rooms: remote.rooms.map((r) => ({
        ...r,
        pins: Array.isArray(r.pins) ? r.pins : [],
        progress_pct: Number.isFinite(r.progress_pct) ? r.progress_pct : 0,
        material_note: r.material_note || '',
      })),
    };
  }
  return buildFallbackSpatialPlan(projectId, detail);
}

export function buildFallbackSpatialPlan(
  projectId: string,
  detail?: Detail,
): SpatialPlan {
  const tasks = (detail?.tasks || []).filter((t) => t.status !== 'cancelled');
  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const basePct = tasks.length
    ? Math.max(25, Math.round((doneCount / tasks.length) * 100))
    : 62;
  const pendingChange = detail?.changes?.find(
    (c) => c.status === 'awaiting_customer' || c.status === 'requested',
  );
  const styleText =
    detail?.lead?.profile_json?.style ||
    detail?.lead?.profile_json?.装修风格 ||
    '原木奶油风';

  // Aligned with server/app/services/spatial.py non-overlapping architectural blueprint
  const rooms: SpatialRoom[] = [
    {
      id: 'living-dining',
      name: '客厅/餐厅',
      room_type: 'living',
      x: 1.8,
      z: 1.6,
      width: 6.8,
      depth: 4.0,
      height: 2.8,
      area_sqm: 27.2,
      budget_estimate_yuan: 68000,
      phase: basePct >= 80 ? 'finishing' : 'carpentry',
      progress_pct: Math.min(95, basePct + 12),
      material_note: '原木人字拼地板 · 柔光奶油艺术漆 · 无主灯线性灯带',
      color_hint: '#E6DAC8',
      pins: [
        {
          id: 'pin-living-light',
          label: '无主灯磁吸轨道定位',
          category: 'checkpoint',
          severity: 'info',
          x: 0.4,
          y: 1.3,
          z: 1.2,
          detail: '吊顶龙骨与磁吸轨道预埋槽已完成复核，色温 3500K。',
        },
      ],
    },
    {
      id: 'kitchen',
      name: '厨房',
      room_type: 'kitchen',
      x: 3.3,
      z: -2.2,
      width: 3.8,
      depth: 3.6,
      height: 2.8,
      area_sqm: 13.7,
      budget_estimate_yuan: 48000,
      phase: pendingChange ? 'carpentry' : 'mep',
      progress_pct: Math.min(85, Math.max(45, basePct)),
      material_note: 'L 型定制橱柜 · 岩板台面 · 13 套嵌入式洗碗机预留',
      color_hint: '#D8CFC2',
      pins: [
        {
          id: 'pin-kitchen-change',
          label: pendingChange ? pendingChange.title : '岩板台面花色确认',
          category: 'change',
          severity: 'warning',
          x: 3.9,
          y: 1.25,
          z: -2.7,
          detail:
            pendingChange?.impact ||
            '岩板台面升级需确认色板与倒角工艺，避免影响橱柜复尺排期。',
        },
      ],
    },
    {
      id: 'bathroom-master',
      name: '主卫',
      room_type: 'bathroom',
      x: 0.2,
      z: -2.2,
      width: 2.4,
      depth: 3.6,
      height: 2.8,
      area_sqm: 8.6,
      budget_estimate_yuan: 32000,
      phase: 'waterproof',
      progress_pct: 58,
      material_note: '柔光微水泥砖 · 淋浴区 1.8m 柔性防水 · 壁龛预埋',
      color_hint: '#C8D6D0',
      pins: [
        {
          id: 'pin-bath-wp',
          label: '48h 闭水试验验收',
          category: 'risk',
          severity: 'critical',
          x: 0.2,
          y: 1.2,
          z: -1.9,
          detail:
            '淋浴区刷高 1800mm，需完成 48 小时闭水试验并由楼下物业联合签字。',
        },
      ],
    },
    {
      id: 'bedroom-master',
      name: '主卧',
      room_type: 'bedroom',
      x: -3.1,
      z: -2.2,
      width: 4.2,
      depth: 3.6,
      height: 2.8,
      area_sqm: 15.1,
      budget_estimate_yuan: 38000,
      phase: basePct >= 70 ? 'done' : 'finishing',
      progress_pct: Math.min(100, basePct + 20),
      material_note: '实木多层地板 · 静音磁吸门 · 到顶隐形拉手衣柜',
      color_hint: '#EAE0D2',
      pins: [
        {
          id: 'pin-master-wardrobe',
          label: '定制衣柜复尺通过',
          category: 'material',
          severity: 'info',
          x: -3.9,
          y: 1.25,
          z: -2.6,
          detail: 'ENF 级环保板材已锁定批次，预计下周进场安装。',
        },
      ],
    },
    {
      id: 'study-guest',
      name: '次卧/书房',
      room_type: 'study',
      x: -3.4,
      z: 1.6,
      width: 3.6,
      depth: 4.0,
      height: 2.8,
      area_sqm: 14.4,
      budget_estimate_yuan: 26000,
      phase: 'mep',
      progress_pct: 42,
      material_note: '双人悬浮书桌 · 书柜嵌入式灯带 · 六类屏蔽网线双口',
      color_hint: '#DDE3EB',
      pins: [
        {
          id: 'pin-study-net',
          label: '弱电双网口点位',
          category: 'checkpoint',
          severity: 'info',
          x: -3.0,
          y: 1.2,
          z: 2.0,
          detail: '书桌下方预留五孔插座 4 组及千兆双网口。',
        },
      ],
    },
    {
      id: 'balcony',
      name: '生活阳台',
      room_type: 'balcony',
      x: 1.8,
      z: 4.4,
      width: 6.8,
      depth: 1.6,
      height: 2.8,
      area_sqm: 10.9,
      budget_estimate_yuan: 18000,
      phase: 'carpentry',
      progress_pct: 68,
      material_note: '洗烘一体叠放柜 · 断桥铝系统窗 · 隐形防风晾衣架',
      color_hint: '#DCE7DE',
      pins: [
        {
          id: 'pin-balcony-power',
          label: '洗烘双水电与地漏',
          category: 'material',
          severity: 'info',
          x: 3.3,
          y: 1.2,
          z: 4.4,
          detail: '预留独立 16A 插座与防臭双通地漏。',
        },
      ],
    },
  ];

  const totalArea = Number(
    rooms.reduce((sum, r) => sum + r.area_sqm, 0).toFixed(1),
  );
  const avgProgress = Math.round(
    rooms.reduce((sum, r) => sum + r.progress_pct, 0) / rooms.length,
  );
  return {
    project_id: projectId,
    version: 1,
    source: 'auto_generated',
    unit: 'm',
    total_area_sqm: totalArea,
    style: styleText,
    rooms,
    summary: {
      overall_progress_pct: avgProgress,
      room_count: rooms.length,
      pin_count: rooms.reduce((sum, r) => sum + r.pins.length, 0),
    },
  };
}
