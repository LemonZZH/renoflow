import type * as THREE from 'three';
import type {
  CatalogCategory,
  CatalogItem,
  ConcealedSystemStatus,
  ConcealedSystemType,
  Detail,
  SpatialPhase,
  SpatialPin,
  SpatialPinCategory,
  SpatialPinSeverity,
  SpatialPlan,
  SpatialRoom,
  SpatialRoomType,
  SpatialValidationReport,
} from '@/services/api';

export type SpatialTwinTheme = 'staff' | 'customer';

export type ValidationTone = 'pass' | 'warning' | 'error';
export function getValidationBadge(report: SpatialValidationReport): {
  tone: ValidationTone;
  label: string;
} {
  const errors = report.error_count || 0;
  const warnings = report.warning_count || 0;
  if (errors > 0) return { tone: 'error', label: `${errors} 处冲突` };
  if (warnings > 0) return { tone: 'warning', label: `${warnings} 处提醒` };
  return { tone: 'pass', label: '通过' };
}
export type LayerFilter = 'all' | 'mep' | 'waterproof' | 'carpentry' | 'done';
export type ViewLayerMode = 'surface' | 'concealed' | 'all';
export type WallMode = 'cutaway' | 'full';
export type SpatialInteractionMode = 'orbit' | 'arrange' | 'walk';
export type CameraPreset = 'iso' | 'top' | 'reset';
export type FloorStyle =
  | 'oak'
  | 'porcelain'
  | 'marble'
  | 'terrazzo'
  | 'microcement'
  | 'deck';

export interface FloorMaterialPreset {
  style: FloorStyle;
  label: string;
  short: string;
  unitPriceSqm: number;
  swatchHex: string;
}

export const FLOOR_MATERIAL_PRESETS: FloorMaterialPreset[] = [
  {
    style: 'oak',
    label: '原木橡木地板',
    short: '橡木地板',
    unitPriceSqm: 320,
    swatchHex: '#D6B691',
  },
  {
    style: 'porcelain',
    label: '哑光大板瓷砖',
    short: '哑光瓷砖',
    unitPriceSqm: 240,
    swatchHex: '#E4E0D8',
  },
  {
    style: 'marble',
    label: '爵士白大理石砖',
    short: '大理石',
    unitPriceSqm: 420,
    swatchHex: '#F2F2F4',
  },
  {
    style: 'terrazzo',
    label: '微粒水磨石砖',
    short: '水磨石',
    unitPriceSqm: 290,
    swatchHex: '#DCD8D2',
  },
  {
    style: 'microcement',
    label: '素面防水微水泥',
    short: '微水泥',
    unitPriceSqm: 360,
    swatchHex: '#CFD6D2',
  },
  {
    style: 'deck',
    label: '户外防腐木地板',
    short: '防腐木',
    unitPriceSqm: 260,
    swatchHex: '#C5B39E',
  },
];
export type WallSide = 'north' | 'south' | 'west' | 'east';

/** Canonical sorted key identifying the shared interior partition wall between two adjacent rooms. */
export function wallPairKey(roomIdA: string, roomIdB: string): string {
  return roomIdA <= roomIdB
    ? `pair:${roomIdA}|${roomIdB}`
    : `pair:${roomIdB}|${roomIdA}`;
}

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

export const VALID_MODEL_IDS: ReadonlySet<ModelId> = new Set<ModelId>([
  'sofa',
  'armchair',
  'coffee_table',
  'tv_cabinet',
  'tv',
  'dining_table',
  'dining_chair',
  'floor_lamp',
  'plant',
  'kitchen_cabinet',
  'kitchen_stove',
  'kitchen_sink',
  'fridge',
  'bathroom_sink',
  'toilet',
  'bathtub',
  'bed_double',
  'nightstand',
  'desk',
  'desk_chair',
  'bookcase',
  'washer',
  'plant_small',
]);

export function toModelId(raw: string | null | undefined): ModelId {
  if (raw && VALID_MODEL_IDS.has(raw as ModelId)) {
    return raw as ModelId;
  }
  return 'kitchen_cabinet';
}

export interface NormalizedGlbAsset {
  root: THREE.Group;
  size: THREE.Vector3;
}

export interface PlacementSpec {
  modelId: ModelId;
  /** Optional catalog_items[].id so 2D/3D drag & rotate persists back to room.catalog_items */
  catalogItemId?: string;
  /** Optional display name for 2D/3D selection HUD */
  itemName?: string;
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
export const FLOOR_STORY_HEIGHT = 3.15;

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

export const VIEW_LAYER_OPTIONS: { label: string; value: ViewLayerMode }[] = [
  { label: '明面实景', value: 'surface' },
  { label: '隐蔽工程透视', value: 'concealed' },
  { label: '全图层', value: 'all' },
];

export const CONCEALED_SYSTEM_META: Record<
  ConcealedSystemType,
  {
    label: string;
    short: string;
    hex: string;
    colorNum: number;
    tagColor: string;
    desc: string;
  }
> = {
  water_supply: {
    label: '冷热给水管路',
    short: '给水',
    hex: '#2563EB',
    colorNum: 0x2563eb,
    tagColor: 'blue',
    desc: 'PPR 冷热双管左热右冷 · 0.8MPa 打压验收',
  },
  drainage: {
    label: '排水与二次排水',
    short: '排水',
    hex: '#0D9488',
    colorNum: 0x0d9488,
    tagColor: 'cyan',
    desc: '沉箱二次排水与防臭存水弯地漏管路',
  },
  electrical: {
    label: '强弱电管线',
    short: '强弱电',
    hex: '#F59E0B',
    colorNum: 0xf59e0b,
    tagColor: 'orange',
    desc: '阻燃穿线管 · 强弱电间距 ≥300mm 锡箔屏蔽',
  },
  waterproofing: {
    label: '湿区防水涂层',
    short: '防水',
    hex: '#06B6D4',
    colorNum: 0x06b6d4,
    tagColor: 'geekblue',
    desc: '淋浴区 1.8m 柔性防水 + 48h 闭水试验',
  },
  gas: {
    label: '天然气明装管',
    short: '燃气',
    hex: '#EAB308',
    colorNum: 0xeab308,
    tagColor: 'gold',
    desc: '严禁暗埋明装红线 + 燃气报警切断阀',
  },
  fixed_cabinetry: {
    label: '固定定制柜预留',
    short: '固定柜',
    hex: '#8B5CF6',
    colorNum: 0x8b5cf6,
    tagColor: 'purple',
    desc: '全屋定制柜体复尺锁位与散热/开关预留',
  },
};

export const CONCEALED_STATUS_META: Record<
  ConcealedSystemStatus,
  { label: string; tagColor: string }
> = {
  planned: { label: '规划预留', tagColor: 'default' },
  in_progress: { label: '施工中', tagColor: 'processing' },
  verified: { label: '验收通过', tagColor: 'success' },
  issue: { label: '待整改', tagColor: 'error' },
};

export const CONCEALED_STATUS_OPTIONS: {
  label: string;
  value: ConcealedSystemStatus;
}[] = [
  { label: '规划预留', value: 'planned' },
  { label: '施工中', value: 'in_progress' },
  { label: '验收通过', value: 'verified' },
  { label: '待整改', value: 'issue' },
];

export const CATALOG_CATEGORY_LABELS: Record<CatalogCategory, string> = {
  hard_finish: '硬装材质套装',
  furniture: '家具软装',
  appliance: '家用电器',
  fixed_cabinetry: '固定定制柜',
};

export const CATALOG_FALLBACK_ITEMS: CatalogItem[] = [
  {
    sku_id: 'fridge-double',
    name: '双开门零嵌冰箱',
    category: 'appliance',
    glb_model: 'fridge',
    variant: 'double-door',
    room_types: ['kitchen'],
    unit_price_yuan: 8999,
    width_m: 0.91,
    depth_m: 0.65,
    height_m: 1.9,
    description: '底部前置散热零嵌入式双开门冰箱，两侧仅需预留 5mm 缝隙',
  },
  {
    sku_id: 'fridge-single',
    name: '单开门精致冰箱',
    category: 'appliance',
    glb_model: 'fridge',
    variant: 'single-door',
    room_types: ['kitchen'],
    unit_price_yuan: 4299,
    width_m: 0.6,
    depth_m: 0.62,
    height_m: 1.82,
    description: '奶油白复古单开门风冷无霜冰箱，适合紧凑小户型厨房',
  },
  {
    sku_id: 'washer-tower',
    name: '滚筒洗烘一体塔',
    category: 'appliance',
    glb_model: 'washer',
    variant: 'stacked-tower',
    room_types: ['balcony', 'bathroom'],
    unit_price_yuan: 9800,
    width_m: 0.6,
    depth_m: 0.62,
    height_m: 1.68,
    description: '10kg 热泵洗烘一体叠放套装，适配阳台定制洗烘柜',
  },
  {
    sku_id: 'gas-stove-set',
    name: '燃气灶烟机套装',
    category: 'appliance',
    glb_model: 'kitchen_stove',
    room_types: ['kitchen'],
    unit_price_yuan: 5600,
    width_m: 0.84,
    depth_m: 0.6,
    height_m: 0.9,
    description: '超薄近吸油烟机 + 5.2kW 猛火燃气灶烟灶联动',
  },
  {
    sku_id: 'dishwasher-builtin',
    name: '嵌入式洗碗机（13套）',
    category: 'appliance',
    glb_model: 'kitchen_cabinet',
    room_types: ['kitchen'],
    unit_price_yuan: 5200,
    width_m: 0.6,
    depth_m: 0.58,
    height_m: 0.8,
    description: '13 套全嵌入式热风烘干洗碗机，可装橱柜同色门板',
  },
  {
    sku_id: 'smart-toilet',
    name: '智能一体马桶',
    category: 'appliance',
    glb_model: 'toilet',
    room_types: ['bathroom'],
    unit_price_yuan: 4600,
    width_m: 0.42,
    depth_m: 0.68,
    height_m: 0.52,
    description: '无水压限制泡沫盾智能一体马桶，离座自动冲水',
  },
  {
    sku_id: 'bathtub-set',
    name: '恒温花洒浴缸套组',
    category: 'appliance',
    glb_model: 'bathtub',
    room_types: ['bathroom'],
    unit_price_yuan: 6800,
    width_m: 1.65,
    depth_m: 0.78,
    height_m: 0.58,
    description: '亚克力保温浴缸搭配暗装恒温花洒龙头套装',
  },
  {
    sku_id: 'sofa-3seat',
    name: '三人布艺沙发',
    category: 'furniture',
    glb_model: 'sofa',
    variant: '3-seat-cream',
    room_types: ['living'],
    unit_price_yuan: 6800,
    width_m: 2.2,
    depth_m: 0.92,
    height_m: 0.82,
    description: '科技猫抓布奶油色三人直排沙发，高回弹羽绒坐垫',
  },
  {
    sku_id: 'sofa-single',
    name: '单人休闲沙发',
    category: 'furniture',
    glb_model: 'armchair',
    variant: 'single-lounge',
    room_types: ['living', 'bedroom', 'balcony', 'study'],
    unit_price_yuan: 2400,
    width_m: 0.86,
    depth_m: 0.82,
    height_m: 0.8,
    description: '焦糖暖色羊羔绒单人休闲椅，点亮客厅或阳台阅读角',
  },
  {
    sku_id: 'rocking-chair',
    name: '实木布艺摇椅',
    category: 'furniture',
    glb_model: 'armchair',
    variant: 'rocking-chair',
    room_types: ['living', 'balcony', 'bedroom'],
    unit_price_yuan: 1850,
    width_m: 0.78,
    depth_m: 0.88,
    height_m: 0.84,
    description: '白蜡木弧形防倾倒底座实木摇椅，搭配可拆洗棉麻软垫',
  },
  {
    sku_id: 'coffee-table-slate',
    name: '岩板玻璃茶几',
    category: 'furniture',
    glb_model: 'coffee_table',
    room_types: ['living'],
    unit_price_yuan: 2200,
    width_m: 1.2,
    depth_m: 0.65,
    height_m: 0.42,
    description: '哑光雪山白岩板圆角茶几，兼顾安全防磕碰与易洁',
  },
  {
    sku_id: 'tv-cabinet-oak',
    name: '实木电视柜',
    category: 'furniture',
    glb_model: 'tv_cabinet',
    room_types: ['living'],
    unit_price_yuan: 3400,
    width_m: 1.85,
    depth_m: 0.45,
    height_m: 0.52,
    description: '北美白橡木落地/悬浮双用电视柜，预留隐蔽走线槽',
  },
  {
    sku_id: 'tv-65inch',
    name: '4K 智能电视（65吋）',
    category: 'furniture',
    glb_model: 'tv',
    room_types: ['living', 'bedroom'],
    unit_price_yuan: 4500,
    width_m: 1.44,
    depth_m: 0.12,
    height_m: 0.84,
    description: '65 英寸 MiniLED 超薄贴墙 4K 艺术电视',
  },
  {
    sku_id: 'dining-table-oak',
    name: '实木餐桌',
    category: 'furniture',
    glb_model: 'dining_table',
    room_types: ['living'],
    unit_price_yuan: 4200,
    width_m: 1.6,
    depth_m: 0.85,
    height_m: 0.75,
    description: '1.6m 白橡木直拼大板餐桌，圆润倒角适合 4-6 人聚餐',
  },
  {
    sku_id: 'dining-chair-oak',
    name: '实木餐椅',
    category: 'furniture',
    glb_model: 'dining_chair',
    room_types: ['living'],
    unit_price_yuan: 680,
    width_m: 0.48,
    depth_m: 0.5,
    height_m: 0.84,
    description: '白橡木温莎/温润靠背软包餐椅',
  },
  {
    sku_id: 'bed-180',
    name: '1.8m 双人主床',
    category: 'furniture',
    glb_model: 'bed_double',
    room_types: ['bedroom'],
    unit_price_yuan: 5600,
    width_m: 1.9,
    depth_m: 2.15,
    height_m: 0.98,
    description: '1.8×2.0m 软包靠背双人床，齐边设计省空间',
  },
  {
    sku_id: 'nightstand-oak',
    name: '悬浮床头柜',
    category: 'furniture',
    glb_model: 'nightstand',
    room_types: ['bedroom'],
    unit_price_yuan: 850,
    width_m: 0.48,
    depth_m: 0.4,
    height_m: 0.48,
    description: '圆角双抽实木床头柜，扫地机器人可自由通行',
  },
  {
    sku_id: 'floor-lamp-arc',
    name: '极简落地灯',
    category: 'furniture',
    glb_model: 'floor_lamp',
    room_types: ['living', 'bedroom', 'study'],
    unit_price_yuan: 980,
    width_m: 0.36,
    depth_m: 0.36,
    height_m: 1.68,
    description: '3000K 暖光护眼极简钓鱼落地灯',
  },
  {
    sku_id: 'study-desk',
    name: '实木书桌',
    category: 'furniture',
    glb_model: 'desk',
    room_types: ['study', 'bedroom'],
    unit_price_yuan: 2800,
    width_m: 1.5,
    depth_m: 0.72,
    height_m: 0.75,
    description: '1.5m 白橡木双人悬浮/实木工作书桌，带隐蔽理线槽',
  },
  {
    sku_id: 'ergo-chair',
    name: '人体工学椅',
    category: 'furniture',
    glb_model: 'desk_chair',
    room_types: ['study'],
    unit_price_yuan: 1900,
    width_m: 0.64,
    depth_m: 0.62,
    height_m: 1.12,
    description: '自适应撑腰网布人体工学办公椅',
  },
  {
    sku_id: 'plant-fiddle',
    name: '琴叶榕大型绿植',
    category: 'furniture',
    glb_model: 'plant',
    room_types: ['living', 'bedroom', 'balcony', 'study'],
    unit_price_yuan: 460,
    width_m: 0.48,
    depth_m: 0.48,
    height_m: 1.35,
    description: '1.35m 落地琴叶榕配哑光陶瓷盆，柔和空间动线转角',
  },
  {
    sku_id: 'plant-desk',
    name: '桌面龟背竹盆栽',
    category: 'furniture',
    glb_model: 'plant_small',
    room_types: ['living', 'kitchen', 'study', 'balcony'],
    unit_price_yuan: 160,
    width_m: 0.24,
    depth_m: 0.24,
    height_m: 0.34,
    description: '小巧龟背竹桌面绿植摆件，点缀餐桌与书桌氛围',
  },
  {
    sku_id: 'cab-kitchen-l',
    name: 'L型厨房地柜+吊柜',
    category: 'fixed_cabinetry',
    glb_model: 'kitchen_cabinet',
    room_types: ['kitchen'],
    unit_price_yuan: 16800,
    width_m: 0.84,
    depth_m: 0.6,
    height_m: 0.88,
    description: 'ENF 级多层实木柜体 + 岩板台面 + 静音阻尼五金',
  },
  {
    sku_id: 'cab-kitchen-sink',
    name: '厨房石英石水槽柜',
    category: 'fixed_cabinetry',
    glb_model: 'kitchen_sink',
    room_types: ['kitchen'],
    unit_price_yuan: 4200,
    width_m: 0.84,
    depth_m: 0.6,
    height_m: 0.9,
    description: '台下盆大单槽 + 抽拉龙头 + 净水器/垃圾处理器预留位',
  },
  {
    sku_id: 'cab-wardrobe-full',
    name: '主卧通顶定制衣柜',
    category: 'fixed_cabinetry',
    glb_model: 'bookcase',
    room_types: ['bedroom'],
    unit_price_yuan: 14500,
    width_m: 2.0,
    depth_m: 0.58,
    height_m: 2.6,
    description: '一门到顶免拉手定制衣柜，内嵌感应灯带与分区挂衣区',
  },
  {
    sku_id: 'cab-bookcase-full',
    name: '书房通顶书柜',
    category: 'fixed_cabinetry',
    glb_model: 'bookcase',
    room_types: ['study'],
    unit_price_yuan: 9800,
    width_m: 1.6,
    depth_m: 0.4,
    height_m: 2.5,
    description: '半开放玻璃展示门 + 下方封闭储物抽屉通顶书柜',
  },
  {
    sku_id: 'cab-vanity',
    name: '浴室悬浮镜柜台盆',
    category: 'fixed_cabinetry',
    glb_model: 'bathroom_sink',
    room_types: ['bathroom'],
    unit_price_yuan: 4900,
    width_m: 0.9,
    depth_m: 0.52,
    height_m: 0.88,
    description: '防潮橡木悬浮浴室柜 + 除雾 LED 智能镜柜',
  },
  {
    sku_id: 'hf-cream-wood',
    name: '现代原木奶油套装',
    category: 'hard_finish',
    room_types: ['living', 'bedroom', 'study'],
    unit_price_per_sqm: 1380,
    floor_material: '浅原木鱼骨拼实木复合地板',
    wall_finish: '暖杏奶油柔光艺术漆',
    ceiling_type: '极简无主灯双眼皮边吊 + 3500K 磁吸轨道',
    style_palette: '原木奶油风',
    description: '温暖治愈的原木与奶白配色，适配客餐厅与卧室',
  },
  {
    sku_id: 'hf-italian-minimal',
    name: '意式极简柔光砖套装',
    category: 'hard_finish',
    room_types: ['living', 'kitchen', 'balcony'],
    unit_price_per_sqm: 1560,
    floor_material: '750×1500 哑光柔光灰岩大砖通铺',
    wall_finish: '微水泥质感灰调乳胶漆 + 隐形踢脚线',
    ceiling_type: '全平吊顶嵌线性洗墙灯槽',
    style_palette: '意式极简风',
    description: '利落高级的建筑感大板通铺与线性光影',
  },
  {
    sku_id: 'hf-nordic-oak',
    name: '北欧橡木温暖套装',
    category: 'hard_finish',
    room_types: ['living', 'bedroom', 'study', 'balcony'],
    unit_price_per_sqm: 1220,
    floor_material: '北美白橡木三层实木地板',
    wall_finish: '珍珠白环保低 VOC 哑光乳胶漆',
    ceiling_type: '石膏线轻边吊 + 局部射灯点缀',
    style_palette: '北欧自然风',
    description: '高性价比明亮自然木质调，适合书房与次卧',
  },
  {
    sku_id: 'hf-wet-microcement',
    name: '厨卫微水泥防水套装',
    category: 'hard_finish',
    room_types: ['kitchen', 'bathroom', 'balcony'],
    unit_price_per_sqm: 1480,
    floor_material: '防滑柔光微水泥质感通体瓷砖',
    wall_finish: '墙地对缝 600×1200 浅灰防污瓷砖',
    ceiling_type: '蜂窝大板防潮铝扣吊顶 + 线性暖风浴霸',
    style_palette: '静谧湿区极简',
    description: '防滑易洁、抗油污耐潮湿，专供厨房/卫生间/阳台',
  },
];

export function computeRoomBudgetEstimate(room: SpatialRoom): number {
  const perSqm = room.hard_finish?.unit_price_per_sqm || 1350;
  const hardBase = Math.round((room.area_sqm || 10) * perSqm);
  const itemsTotal = (room.catalog_items || []).reduce(
    (sum, it) => sum + (it.unit_price_yuan || 0) * Math.max(1, it.quantity || 1),
    0,
  );
  if (itemsTotal > 0 || room.hard_finish?.unit_price_per_sqm) {
    return hardBase + itemsTotal;
  }
  return room.budget_estimate_yuan || hardBase;
}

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

export function resolveFloorStyleForRoom(room: SpatialRoom): FloorStyle {
  const raw = (room.hard_finish?.floor_material || '').toLowerCase();
  if (raw) {
    if (raw.includes('大理石') || raw.includes('marble')) return 'marble';
    if (raw.includes('水磨石') || raw.includes('terrazzo')) return 'terrazzo';
    if (raw.includes('微水泥') || raw.includes('microcement'))
      return 'microcement';
    if (raw.includes('防腐木') || raw.includes('deck')) return 'deck';
    if (
      raw.includes('瓷砖') ||
      raw.includes('地砖') ||
      raw.includes('柔光砖') ||
      raw.includes('岩板') ||
      raw.includes('porcelain')
    )
      return 'porcelain';
    if (
      raw.includes('木') ||
      raw.includes('地板') ||
      raw.includes('oak') ||
      raw.includes('人字拼')
    )
      return 'oak';
  }
  return getFloorStyleForRoom(room.room_type);
}

export function computeFloorMaterialCost(room: SpatialRoom): {
  style: FloorStyle;
  label: string;
  areaSqm: number;
  billedAreaSqm: number;
  unitPriceSqm: number;
  totalYuan: number;
} {
  const style = resolveFloorStyleForRoom(room);
  const preset =
    FLOOR_MATERIAL_PRESETS.find((p) => p.style === style) ||
    FLOOR_MATERIAL_PRESETS[0];
  const areaSqm = Number((room.area_sqm || room.width * room.depth).toFixed(2));
  const billedAreaSqm = Number((areaSqm * 1.05).toFixed(2));
  const totalYuan = Math.round(billedAreaSqm * preset.unitPriceSqm);
  return {
    style,
    label: room.hard_finish?.floor_material || preset.label,
    areaSqm,
    billedAreaSqm,
    unitPriceSqm: preset.unitPriceSqm,
    totalYuan,
  };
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
    const fallback = buildFallbackSpatialPlan(projectId, detail);
    const fbById = new Map(fallback.rooms.map((r) => [r.id, r]));
    return {
      ...remote,
      template_id: remote.template_id || 'flat-108-3br',
      floors_count:
        remote.floors_count ||
        Math.max(1, ...remote.rooms.map((r) => r.floor_level || 1)),
      doors: Array.isArray(remote.doors) ? remote.doors : [],
      demolished_walls: Array.isArray(remote.demolished_walls)
        ? remote.demolished_walls
        : [],
      schemes: Array.isArray(remote.schemes) ? remote.schemes : [],
      rooms: remote.rooms.map((r) => {
        const fbRoom = fbById.get(r.id);
        return {
          ...r,
          floor_level: r.floor_level || 1,
          has_stairs: Boolean(r.has_stairs),
          pins: Array.isArray(r.pins) ? r.pins : [],
          progress_pct: Number.isFinite(r.progress_pct) ? r.progress_pct : 0,
          material_note: r.material_note || '',
          hard_finish:
            r.hard_finish && Object.keys(r.hard_finish).length > 0
              ? r.hard_finish
              : fbRoom?.hard_finish,
          catalog_items: Array.isArray(r.catalog_items)
            ? r.catalog_items
            : fbRoom?.catalog_items || [],
          concealed_systems: Array.isArray(r.concealed_systems)
            ? r.concealed_systems
            : fbRoom?.concealed_systems || [],
        };
      }),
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
      material_note: '原木人字拼地板、柔光奶油艺术漆、无主灯线性灯带',
      color_hint: '#E6DAC8',
      hard_finish: {
        sku_id: 'hf-cream-wood',
        name: '现代原木奶油套装',
        floor_material: '浅原木鱼骨拼实木复合地板',
        wall_finish: '暖杏奶油柔光艺术漆',
        ceiling_type: '极简无主灯双眼皮边吊 + 3500K 磁吸轨道',
        style_palette: styleText,
        unit_price_per_sqm: 1380,
      },
      catalog_items: [
        {
          id: 'ci-living-sofa',
          sku_id: 'sofa-3seat',
          name: '三人布艺沙发',
          category: 'furniture',
          glb_model: 'sofa',
          quantity: 1,
          unit_price_yuan: 6800,
          width_m: 2.15,
        },
        {
          id: 'ci-living-chair',
          sku_id: 'rocking-chair',
          name: '实木布艺摇椅',
          category: 'furniture',
          glb_model: 'armchair',
          variant: 'rocking-chair',
          quantity: 1,
          unit_price_yuan: 1850,
          width_m: 0.84,
        },
        {
          id: 'ci-living-coffee',
          sku_id: 'coffee-table-slate',
          name: '岩板玻璃茶几',
          category: 'furniture',
          glb_model: 'coffee_table',
          quantity: 1,
          unit_price_yuan: 2200,
          width_m: 1.18,
        },
        {
          id: 'ci-living-tvcab',
          sku_id: 'tv-cabinet-oak',
          name: '实木电视柜',
          category: 'furniture',
          glb_model: 'tv_cabinet',
          quantity: 1,
          unit_price_yuan: 3400,
          width_m: 1.78,
        },
        {
          id: 'ci-living-tv',
          sku_id: 'tv-65inch',
          name: '4K 智能电视（65吋）',
          category: 'furniture',
          glb_model: 'tv',
          quantity: 1,
          unit_price_yuan: 4500,
          width_m: 1.28,
        },
        {
          id: 'ci-living-dining',
          sku_id: 'dining-table-oak',
          name: '实木餐桌',
          category: 'furniture',
          glb_model: 'dining_table',
          quantity: 1,
          unit_price_yuan: 4200,
          width_m: 1.52,
        },
        {
          id: 'ci-living-plant',
          sku_id: 'plant-fiddle',
          name: '琴叶榕大型绿植',
          category: 'furniture',
          glb_model: 'plant',
          quantity: 1,
          unit_price_yuan: 460,
          width_m: 0.46,
        },
      ],
      concealed_systems: [
        {
          id: 'cs-living-elec',
          system_type: 'electrical',
          label: '强弱电管线与磁吸轨道预埋',
          spec: '强弱电间距 ≥300mm，交叉处锡箔屏蔽，无主灯 24V 变压器检修口预留',
          status: 'verified',
          checkpoint_note: '回路通断与绝缘电阻测试通过',
        },
      ],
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
      material_note: 'L 型定制橱柜、岩板台面、13 套嵌入式洗碗机预留',
      color_hint: '#D8CFC2',
      hard_finish: {
        sku_id: 'hf-wet-microcement',
        name: '厨卫微水泥防水套装',
        floor_material: '防滑柔光微水泥质感通体瓷砖',
        wall_finish: '墙地对缝 600×1200 浅灰防污瓷砖',
        ceiling_type: '蜂窝大板防潮铝扣吊顶',
        style_palette: styleText,
        unit_price_per_sqm: 1480,
      },
      catalog_items: [
        {
          id: 'ci-kitchen-fridge',
          sku_id: 'fridge-double',
          name: '双开门零嵌冰箱',
          category: 'appliance',
          glb_model: 'fridge',
          variant: 'double-door',
          quantity: 1,
          unit_price_yuan: 8999,
          width_m: 0.84,
        },
        {
          id: 'ci-kitchen-sink',
          sku_id: 'cab-kitchen-sink',
          name: '厨房石英石水槽柜',
          category: 'fixed_cabinetry',
          glb_model: 'kitchen_sink',
          quantity: 1,
          unit_price_yuan: 4200,
          width_m: 0.84,
        },
        {
          id: 'ci-kitchen-stove',
          sku_id: 'gas-stove-set',
          name: '燃气灶烟机套装',
          category: 'appliance',
          glb_model: 'kitchen_stove',
          quantity: 1,
          unit_price_yuan: 5600,
          width_m: 0.84,
        },
        {
          id: 'ci-kitchen-cab',
          sku_id: 'cab-kitchen-l',
          name: 'L型厨房地柜+吊柜',
          category: 'fixed_cabinetry',
          glb_model: 'kitchen_cabinet',
          quantity: 1,
          unit_price_yuan: 16800,
          width_m: 0.84,
        },
      ],
      concealed_systems: [
        {
          id: 'cs-kitchen-gas',
          system_type: 'gas',
          label: '天然气明装立管与报警阀',
          spec: '严禁暗埋封堵，金属波纹管 ≤2m，燃气泄漏报警切断阀预留电源',
          status: 'verified',
          checkpoint_note: '已按燃气公司规范明装留检修口',
        },
        {
          id: 'cs-kitchen-water',
          system_type: 'water_supply',
          label: '厨房冷热给水与净水预留',
          spec: 'PPR 热水管左热右冷，0.8MPa 稳压 30 分钟压降 <0.05MPa',
          status: 'verified',
        },
        {
          id: 'cs-kitchen-elec',
          system_type: 'electrical',
          label: '厨房 4mm² 独立大功率专线',
          spec: '冰箱单独不断电回路，蒸烤箱/洗碗机独立 4mm² 回路',
          status: 'in_progress',
        },
        {
          id: 'cs-kitchen-cab',
          system_type: 'fixed_cabinetry',
          label: 'L 型定制橱柜复尺锁位',
          spec: '预留 13 套嵌入式洗碗机 600mm 净空及双开门冰箱散热缝',
          status: 'planned',
        },
      ],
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
      material_note: '柔光微水泥砖、淋浴区 1.8m 柔性防水、壁龛预埋',
      color_hint: '#C8D6D0',
      hard_finish: {
        sku_id: 'hf-wet-microcement',
        name: '厨卫微水泥防水套装',
        floor_material: '防滑柔光微水泥质感通体瓷砖',
        wall_finish: '1.8m 柔性防水 + 哑光微水泥墙砖',
        ceiling_type: '蜂窝大板吊顶 + 线性暖风浴霸',
        style_palette: styleText,
        unit_price_per_sqm: 1480,
      },
      catalog_items: [
        {
          id: 'ci-bath-tub',
          sku_id: 'bathtub-set',
          name: '恒温花洒浴缸套组',
          category: 'appliance',
          glb_model: 'bathtub',
          quantity: 1,
          unit_price_yuan: 6800,
          width_m: 1.65,
        },
        {
          id: 'ci-bath-vanity',
          sku_id: 'cab-vanity',
          name: '浴室悬浮镜柜台盆',
          category: 'fixed_cabinetry',
          glb_model: 'bathroom_sink',
          quantity: 1,
          unit_price_yuan: 4900,
          width_m: 0.86,
        },
        {
          id: 'ci-bath-toilet',
          sku_id: 'smart-toilet',
          name: '智能一体马桶',
          category: 'appliance',
          glb_model: 'toilet',
          quantity: 1,
          unit_price_yuan: 4600,
          width_m: 0.5,
        },
      ],
      concealed_systems: [
        {
          id: 'cs-bath-wp',
          system_type: 'waterproofing',
          label: '淋浴区 1.8m 防水与 48h 闭水',
          spec: '墙刚地柔双遍涂刷，门槛石止水墩全覆盖，48 小时闭水验收',
          status: 'in_progress',
          checkpoint_note: '闭水试验进行中，需楼下联合签字',
        },
        {
          id: 'cs-bath-water',
          system_type: 'water_supply',
          label: '卫浴冷热暗装给水',
          spec: '花洒混水阀中心距 150mm 水平误差 ≤2mm，左热右冷',
          status: 'verified',
        },
        {
          id: 'cs-bath-drain',
          system_type: 'drainage',
          label: '沉箱二次排水与防臭地漏',
          spec: '110mm 主排污 + 50mm 干湿区独立存水弯地漏 + 二次排水口',
          status: 'verified',
        },
        {
          id: 'cs-bath-elec',
          system_type: 'electrical',
          label: '防溅盒插座与等电位联结',
          spec: '智能马桶与镜柜预留防溅盒，卫生间局部等电位可靠接地',
          status: 'verified',
        },
      ],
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
      material_note: '实木多层地板、静音磁吸门、到顶隐形拉手衣柜',
      color_hint: '#EAE0D2',
      hard_finish: {
        sku_id: 'hf-cream-wood',
        name: '现代原木奶油套装',
        floor_material: '浅原木鱼骨拼实木复合地板',
        wall_finish: '暖杏奶油柔光艺术漆',
        ceiling_type: '窗帘盒暗藏电动轨道 + 极简边吊',
        style_palette: styleText,
        unit_price_per_sqm: 1380,
      },
      catalog_items: [
        {
          id: 'ci-bed-main',
          sku_id: 'bed-180',
          name: '1.8m 双人主床',
          category: 'furniture',
          glb_model: 'bed_double',
          quantity: 1,
          unit_price_yuan: 5600,
          width_m: 1.86,
        },
        {
          id: 'ci-bed-ns',
          sku_id: 'nightstand-oak',
          name: '悬浮床头柜',
          category: 'furniture',
          glb_model: 'nightstand',
          quantity: 2,
          unit_price_yuan: 850,
          width_m: 0.46,
        },
        {
          id: 'ci-bed-wardrobe',
          sku_id: 'cab-wardrobe-full',
          name: '主卧通顶定制衣柜',
          category: 'fixed_cabinetry',
          glb_model: 'bookcase',
          quantity: 1,
          unit_price_yuan: 14500,
          width_m: 1.9,
        },
      ],
      concealed_systems: [
        {
          id: 'cs-bed-elec',
          system_type: 'electrical',
          label: '床头双控与电动窗帘电源',
          spec: '双侧床头离地 650mm 五孔+USB 插座，窗帘盒右侧预留 10A 插座',
          status: 'verified',
        },
        {
          id: 'cs-bed-cab',
          system_type: 'fixed_cabinetry',
          label: '通顶衣柜垂直度与灯带预埋',
          spec: '墙面垂平误差 ≤3mm，预留 24V 感应灯带引线',
          status: 'verified',
        },
      ],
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
      material_note: '双人悬浮书桌、书柜嵌入式灯带、六类屏蔽网线双口',
      color_hint: '#DDE3EB',
      hard_finish: {
        sku_id: 'hf-nordic-oak',
        name: '北欧橡木温暖套装',
        floor_material: '北美白橡木三层实木地板',
        wall_finish: '珍珠白环保低 VOC 哑光乳胶漆',
        ceiling_type: '极简平顶 + 护眼洗墙灯槽',
        style_palette: styleText,
        unit_price_per_sqm: 1220,
      },
      catalog_items: [
        {
          id: 'ci-study-desk',
          sku_id: 'study-desk',
          name: '实木书桌',
          category: 'furniture',
          glb_model: 'desk',
          quantity: 1,
          unit_price_yuan: 2800,
          width_m: 1.48,
        },
        {
          id: 'ci-study-chair',
          sku_id: 'ergo-chair',
          name: '人体工学椅',
          category: 'furniture',
          glb_model: 'desk_chair',
          quantity: 1,
          unit_price_yuan: 1900,
          width_m: 0.62,
        },
        {
          id: 'ci-study-bookcase',
          sku_id: 'cab-bookcase-full',
          name: '书房通顶书柜',
          category: 'fixed_cabinetry',
          glb_model: 'bookcase',
          quantity: 1,
          unit_price_yuan: 9800,
          width_m: 1.6,
        },
      ],
      concealed_systems: [
        {
          id: 'cs-study-elec',
          system_type: 'electrical',
          label: '六类屏蔽网线与桌面理线暗管',
          spec: '双千兆网口直通弱电箱，书桌下方预留 4 组五孔插座',
          status: 'in_progress',
        },
        {
          id: 'cs-study-cab',
          system_type: 'fixed_cabinetry',
          label: '通顶书柜预留位',
          spec: '避让空调回风口，预留玻璃展示柜层板灯带电源',
          status: 'planned',
        },
      ],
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
      material_note: '洗烘一体叠放柜、断桥铝系统窗、隐形防风晾衣架',
      color_hint: '#DCE7DE',
      hard_finish: {
        sku_id: 'hf-wet-microcement',
        name: '厨卫微水泥防水套装',
        floor_material: '防腐防滑柔光阳台砖',
        wall_finish: '耐候防水浅米色墙砖',
        ceiling_type: '蜂窝铝板吊顶内嵌隐形晾衣架',
        style_palette: styleText,
        unit_price_per_sqm: 1320,
      },
      catalog_items: [
        {
          id: 'ci-balcony-washer',
          sku_id: 'washer-tower',
          name: '滚筒洗烘一体塔',
          category: 'appliance',
          glb_model: 'washer',
          quantity: 1,
          unit_price_yuan: 9800,
          width_m: 0.72,
        },
        {
          id: 'ci-balcony-chair',
          sku_id: 'sofa-single',
          name: '单人休闲沙发',
          category: 'furniture',
          glb_model: 'armchair',
          quantity: 1,
          unit_price_yuan: 2400,
          width_m: 0.78,
        },
        {
          id: 'ci-balcony-plant',
          sku_id: 'plant-fiddle',
          name: '琴叶榕大型绿植',
          category: 'furniture',
          glb_model: 'plant',
          quantity: 1,
          unit_price_yuan: 460,
          width_m: 0.44,
        },
      ],
      concealed_systems: [
        {
          id: 'cs-balcony-water',
          system_type: 'water_supply',
          label: '洗衣机给水与拖把池角阀',
          spec: '预留独立洗衣机专用止水龙头，防回流',
          status: 'verified',
        },
        {
          id: 'cs-balcony-drain',
          system_type: 'drainage',
          label: '洗衣机双通防臭地漏',
          spec: 'DN50 专用洗衣机排水管直通地漏，防返水溢泡',
          status: 'verified',
        },
        {
          id: 'cs-balcony-wp',
          system_type: 'waterproofing',
          label: '阳台地面与墙根 300mm 防水',
          spec: '窗台与洗烘区周边上返 300mm 柔性防水防渗',
          status: 'verified',
        },
      ],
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
    demolished_walls: [],
    schemes: [],
    summary: {
      overall_progress_pct: avgProgress,
      room_count: rooms.length,
      pin_count: rooms.reduce((sum, r) => sum + r.pins.length, 0),
    },
  };
}
