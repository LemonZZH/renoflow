import {
  AimOutlined,
  AlertOutlined,
  BorderOutlined,
  CheckCircleOutlined,
  CompassOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  HomeOutlined,
  ReloadOutlined,
  SaveOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import {
  App,
  Badge,
  Button,
  Input,
  Progress,
  Segmented,
  Select,
  Slider,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  type Detail,
  getSpatialPlan,
  type SpatialPhase,
  type SpatialPin,
  type SpatialPinCategory,
  type SpatialPlan,
  type SpatialRoom,
  type SpatialRoomType,
  updateSpatialPlan,
} from '@/services/api';

type LayerFilter = 'all' | 'mep' | 'waterproof' | 'carpentry' | 'done';
type CameraPreset = 'iso' | 'top' | 'reset';
type FloorStyle = 'oak' | 'porcelain' | 'microcement' | 'deck';

type ModelId =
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

interface NormalizedGlbAsset {
  root: THREE.Group;
  size: THREE.Vector3;
}

interface PlacementSpec {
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

const FLOOR_SLAB_HEIGHT = 0.14;
const FLOOR_TOP_Y = FLOOR_SLAB_HEIGHT;

const PHASE_META: Record<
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

const ROOM_TYPE_LABELS: Record<SpatialRoomType, string> = {
  living: '客餐厅',
  kitchen: '厨房',
  bathroom: '卫浴',
  bedroom: '卧室',
  study: '书房/次卧',
  balcony: '阳台',
};

const PIN_META: Record<
  SpatialPinCategory,
  { label: string; hex: string; color: string }
> = {
  checkpoint: { label: '验收节点', hex: '#059669', color: 'green' },
  risk: { label: '风险提示', hex: '#DC2626', color: 'red' },
  change: { label: '变更确认', hex: '#D97706', color: 'orange' },
  material: { label: '主材规格', hex: '#2563EB', color: 'blue' },
};

const LAYER_OPTIONS: { label: string; value: LayerFilter }[] = [
  { label: '全览', value: 'all' },
  { label: '拆改水电', value: 'mep' },
  { label: '防水隐蔽', value: 'waterproof' },
  { label: '泥木安装', value: 'carpentry' },
  { label: '完工状态', value: 'done' },
];

const PHASE_OPTIONS: { label: string; value: SpatialPhase }[] = [
  { label: '拆改砌筑', value: 'demolition' },
  { label: '水电布管', value: 'mep' },
  { label: '防水隐蔽', value: 'waterproof' },
  { label: '泥木安装', value: 'carpentry' },
  { label: '油漆软装', value: 'finishing' },
  { label: '完工验收', value: 'done' },
];

// ============================================================================
// Module-level GLB Asset Cache & Procedural PBR Texture Caches
// ============================================================================

const gltfLoader = new GLTFLoader();
const glbCache = new Map<string, Promise<NormalizedGlbAsset>>();
const floorTextureCache = new Map<string, THREE.CanvasTexture>();
const rugTextureCache = new Map<string, THREE.CanvasTexture>();

function loadNormalizedGlb(modelId: ModelId): Promise<NormalizedGlbAsset> {
  const existing = glbCache.get(modelId);
  if (existing) return existing;

  const promise = new Promise<NormalizedGlbAsset>((resolve, reject) => {
    gltfLoader.load(
      `/models/${modelId}.glb`,
      (gltf) => {
        const scene = gltf.scene;
        scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(scene);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        // Normalize pivot: centered horizontally (X/Z) and grounded flush on Y=0.
        const wrapper = new THREE.Group();
        scene.position.set(-center.x, -box.min.y, -center.z);
        wrapper.add(scene);
        wrapper.updateMatrixWorld(true);

        resolve({
          root: wrapper,
          size: new THREE.Vector3(
            Math.max(0.01, size.x),
            Math.max(0.01, size.y),
            Math.max(0.01, size.z),
          ),
        });
      },
      undefined,
      (err) => {
        glbCache.delete(modelId);
        reject(err);
      },
    );
  });

  glbCache.set(modelId, promise);
  return promise;
}

function tuneGlbMaterial(
  srcMat: THREE.Material,
  modelId: ModelId,
  isStaff: boolean,
  dimmed: boolean,
): THREE.Material {
  const mat = srcMat.clone();
  const name = (mat.name || '').toLowerCase();

  if (mat instanceof THREE.MeshStandardMaterial) {
    // Harmonize Kenney PBR values so RoomEnvironment reflections look architectural.
    if (name.includes('glass')) {
      mat.color.set(isStaff ? 0x93c5fd : 0xd8ece8);
      mat.transparent = true;
      mat.opacity = dimmed ? 0.1 : 0.36;
      mat.roughness = 0.08;
      mat.metalness = 0.16;
      mat.depthWrite = false;
    } else if (name.includes('lamp')) {
      mat.color.set(0xfff7e6);
      mat.emissive.set(0xffd28a);
      mat.emissiveIntensity = dimmed ? 0.08 : isStaff ? 0.65 : 0.5;
      mat.roughness = 0.45;
      mat.metalness = 0.0;
    } else if (name.includes('plant')) {
      mat.color.set(isStaff ? 0x3b8f6e : 0x42825e);
      mat.roughness = 0.72;
      mat.metalness = 0.02;
    } else if (name.includes('carpetwhite')) {
      const isCeramic =
        modelId === 'toilet' ||
        modelId === 'bathtub' ||
        modelId === 'bathroom_sink' ||
        modelId === 'kitchen_stove';
      mat.color.set(isCeramic ? 0xfafbfc : isStaff ? 0xe8edf4 : 0xfaf5ee);
      mat.roughness = isCeramic ? 0.2 : 0.86;
      mat.metalness = isCeramic ? 0.06 : 0.02;
    } else if (name.includes('carpet')) {
      if (modelId === 'sofa') {
        mat.color.set(isStaff ? 0x64748b : 0xd6c4b0);
      } else if (modelId === 'armchair') {
        mat.color.set(isStaff ? 0x4b6a94 : 0xc57b52);
      } else if (modelId === 'bed_double') {
        mat.color.set(isStaff ? 0x566c8a : 0xc99c7b);
      } else if (modelId === 'dining_chair' || modelId === 'desk_chair') {
        mat.color.set(isStaff ? 0x475569 : 0x8f7a68);
      } else {
        mat.color.set(isStaff ? 0x64748b : 0xd6c3ae);
      }
      mat.roughness = 0.88;
      mat.metalness = 0.02;
    } else if (name.includes('wooddark')) {
      mat.color.set(isStaff ? 0x695443 : 0x8a6142);
      mat.roughness = 0.58;
      mat.metalness = 0.04;
    } else if (name.includes('wood')) {
      mat.color.set(
        modelId === 'kitchen_cabinet' ||
          modelId === 'kitchen_sink' ||
          modelId === 'kitchen_stove'
          ? isStaff
            ? 0x9aa7b8
            : 0xdecbb5
          : isStaff
            ? 0x9e7d5f
            : 0xc99c72,
      );
      mat.roughness = 0.54;
      mat.metalness = 0.04;
    } else if (name.includes('metaldark')) {
      mat.color.set(modelId === 'tv' ? 0x111827 : 0x263142);
      mat.roughness = modelId === 'tv' ? 0.14 : 0.36;
      mat.metalness = modelId === 'tv' ? 0.35 : 0.72;
    } else if (name.includes('metallight')) {
      mat.color.set(isStaff ? 0xdbe4ef : 0xebeff4);
      mat.roughness = 0.26;
      mat.metalness = 0.62;
    } else if (name.includes('metalmedium')) {
      mat.color.set(isStaff ? 0x94a3b8 : 0xbcc5cf);
      mat.roughness = 0.32;
      mat.metalness = 0.68;
    } else if (name.includes('metal')) {
      mat.color.set(isStaff ? 0x9fb0c4 : 0xc0b6a9);
      mat.roughness = 0.3;
      mat.metalness = 0.65;
    } else {
      mat.roughness = Math.max(0.35, mat.roughness);
    }

    if (dimmed) {
      mat.transparent = true;
      mat.opacity = Math.min(mat.opacity, 0.2);
      mat.depthWrite = false;
    }
    mat.needsUpdate = true;
  } else if (dimmed) {
    mat.transparent = true;
    mat.opacity = 0.2;
    mat.depthWrite = false;
  }

  return mat;
}

function getFloorTexture(
  style: FloorStyle,
  isStaff: boolean,
): THREE.CanvasTexture {
  const key = `${style}-${isStaff ? 'staff' : 'customer'}`;
  const cached = floorTextureCache.get(key);
  if (cached) return cached;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    if (style === 'oak') {
      // Staggered warm Scandinavian oak / smoked architectural ash hardwood planks
      const palette = isStaff
        ? ['#475569', '#4D5C70', '#435164', '#526176', '#48566A']
        : ['#DFC4A4', '#D6B691', '#E5CCB0', '#CFAF89', '#DCBE9B'];
      ctx.fillStyle = isStaff ? '#344052' : '#B99874';
      ctx.fillRect(0, 0, size, size);

      const rows = 8;
      const plankH = size / rows;
      for (let r = 0; r < rows; r++) {
        const y = r * plankH;
        const offset = ((r * 173) % 256) - 128;
        const cols = 2;
        const plankW = size / cols;
        for (let c = -1; c <= cols; c++) {
          const x = c * plankW + offset;
          const color = palette[(r * 3 + c + 5) % palette.length];
          ctx.fillStyle = color;
          ctx.fillRect(x + 1, y + 1, plankW - 2, plankH - 2);

          // Subtle wood grain lines
          ctx.strokeStyle = isStaff
            ? 'rgba(15, 23, 42, 0.14)'
            : 'rgba(130, 88, 48, 0.11)';
          ctx.lineWidth = 1;
          for (let g = 0; g < 6; g++) {
            const gy = y + 6 + g * ((plankH - 12) / 5);
            ctx.beginPath();
            ctx.moveTo(x + 2, gy);
            ctx.bezierCurveTo(
              x + plankW * 0.35,
              gy + ((r + g) % 2 === 0 ? 2 : -2),
              x + plankW * 0.7,
              gy + ((r + g) % 2 === 0 ? -1.5 : 1.5),
              x + plankW - 2,
              gy,
            );
            ctx.stroke();
          }
        }
      }
    } else if (style === 'porcelain') {
      // Crisp 600x600 matte porcelain / terrazzo architectural tiles
      const tileBg = isStaff ? '#374559' : '#ECE6DC';
      const tileAlt = isStaff ? '#3B4A60' : '#E7E0D5';
      const grout = isStaff ? '#253142' : '#D5CBBD';
      ctx.fillStyle = grout;
      ctx.fillRect(0, 0, size, size);

      const grid = 4;
      const cell = size / grid;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? tileBg : tileAlt;
          ctx.fillRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);
        }
      }
      // Fine terrazzo mineral flecks
      for (let i = 0; i < 420; i++) {
        const fx = (i * 97) % size;
        const fy = (i * 193) % size;
        const fr = 0.8 + (i % 3) * 0.6;
        ctx.fillStyle =
          i % 3 === 0
            ? isStaff
              ? 'rgba(203, 213, 225, 0.12)'
              : 'rgba(148, 128, 108, 0.14)'
            : isStaff
              ? 'rgba(15, 23, 42, 0.14)'
              : 'rgba(255, 255, 255, 0.32)';
        ctx.beginPath();
        ctx.arc(fx, fy, fr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (style === 'microcement') {
      // Spa stone / soft microcement tiles for bathroom
      const base = isStaff ? '#2F4354' : '#DCE4DF';
      const alt = isStaff ? '#344A5D' : '#D5DFD9';
      const grout = isStaff ? '#1E2D3B' : '#C3CFC9';
      ctx.fillStyle = grout;
      ctx.fillRect(0, 0, size, size);
      const grid = 4;
      const cell = size / grid;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? base : alt;
          ctx.fillRect(c * cell + 1.5, r * cell + 1.5, cell - 3, cell - 3);
        }
      }
      for (let i = 0; i < 240; i++) {
        const fx = (i * 131) % size;
        const fy = (i * 227) % size;
        ctx.fillStyle = isStaff
          ? 'rgba(186, 230, 253, 0.06)'
          : 'rgba(255, 255, 255, 0.25)';
        ctx.fillRect(fx, fy, 4, 2);
      }
    } else {
      // Sunlit outdoor balcony deck slats
      const slatA = isStaff ? '#334155' : '#D2C2AE';
      const slatB = isStaff ? '#3A4A60' : '#CBB9A3';
      ctx.fillStyle = isStaff ? '#1E293B' : '#A99681';
      ctx.fillRect(0, 0, size, size);
      const slats = 12;
      const sh = size / slats;
      for (let i = 0; i < slats; i++) {
        ctx.fillStyle = i % 2 === 0 ? slatA : slatB;
        ctx.fillRect(0, i * sh + 2, size, sh - 4);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  floorTextureCache.set(key, texture);
  return texture;
}

function getRugTexture(
  variant: 'living' | 'bedroom' | 'study' | 'bath',
  isStaff: boolean,
): THREE.CanvasTexture {
  const key = `${variant}-${isStaff ? 'staff' : 'customer'}`;
  const cached = rugTextureCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const bgMap = {
      living: isStaff ? '#334155' : '#EFE7DB',
      bedroom: isStaff ? '#364152' : '#EFE4D7',
      study: isStaff ? '#2E3B4E' : '#E7E3DC',
      bath: isStaff ? '#2B4050' : '#E3EBE6',
    };
    const borderMap = {
      living: isStaff ? '#475569' : '#D5C3AE',
      bedroom: isStaff ? '#4E5D75' : '#D8BFA7',
      study: isStaff ? '#43536B' : '#CFC7BA',
      bath: isStaff ? '#3C596E' : '#B9CEC2',
    };
    ctx.fillStyle = bgMap[variant];
    ctx.fillRect(0, 0, 256, 256);

    // Subtle woven texture
    ctx.strokeStyle = isStaff
      ? 'rgba(226, 232, 240, 0.06)'
      : 'rgba(130, 102, 76, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 256; i += 6) {
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
    }

    // Minimalist architectural rug border
    ctx.strokeStyle = borderMap[variant];
    ctx.lineWidth = 8;
    ctx.strokeRect(14, 14, 228, 228);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  rugTextureCache.set(key, tex);
  return tex;
}

function createStudioBackdropTexture(isStaff: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 210, 40, 256, 256, 360);
    if (isStaff) {
      grad.addColorStop(0, '#1B2A44');
      grad.addColorStop(0.55, '#111C31');
      grad.addColorStop(1, '#0A1120');
    } else {
      grad.addColorStop(0, '#FBF7F0');
      grad.addColorStop(0.6, '#F4ECE0');
      grad.addColorStop(1, '#E9DEC9');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function matchesLayer(phase: SpatialPhase, layer: LayerFilter): boolean {
  if (layer === 'all') return true;
  if (layer === 'mep') return phase === 'demolition' || phase === 'mep';
  if (layer === 'waterproof') return phase === 'waterproof';
  if (layer === 'carpentry')
    return phase === 'carpentry' || phase === 'finishing';
  return phase === 'done';
}

function getFloorStyleForRoom(roomType: SpatialRoomType): FloorStyle {
  if (roomType === 'kitchen') return 'porcelain';
  if (roomType === 'bathroom') return 'microcement';
  if (roomType === 'balcony') return 'deck';
  return 'oak';
}

function buildFallbackSpatialPlan(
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

// ============================================================================
// HiDPI Floating Room Pill Sprite
// ============================================================================

function createLabelSprite(
  title: string,
  subtitle: string,
  accentHex: string,
  isStaff: boolean,
  isSelected: boolean,
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Soft floating card shadow
    ctx.save();
    ctx.shadowColor = isStaff
      ? 'rgba(2, 6, 23, 0.55)'
      : 'rgba(68, 44, 24, 0.22)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;

    ctx.fillStyle = isStaff
      ? isSelected
        ? 'rgba(15, 29, 54, 0.96)'
        : 'rgba(15, 23, 42, 0.84)'
      : isSelected
        ? 'rgba(194, 109, 61, 0.96)'
        : 'rgba(255, 253, 249, 0.94)';
    ctx.beginPath();
    ctx.roundRect(14, 12, canvas.width - 28, canvas.height - 28, 28);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = isSelected
      ? isStaff
        ? '#38BDF8'
        : '#FFFDF9'
      : isStaff
        ? 'rgba(148, 163, 184, 0.32)'
        : 'rgba(194, 109, 61, 0.24)';
    ctx.lineWidth = isSelected ? 4 : 2;
    ctx.beginPath();
    ctx.roundRect(14, 12, canvas.width - 28, canvas.height - 28, 28);
    ctx.stroke();

    // Accent status dot with halo
    ctx.fillStyle = isSelected && !isStaff ? '#FFFDF9' : accentHex;
    ctx.beginPath();
    ctx.arc(54, 62, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isStaff || isSelected ? '#FFFFFF' : '#2C241E';
    ctx.font =
      '700 34px "PingFang SC", "Noto Sans SC", -apple-system, sans-serif';
    ctx.fillText(title.slice(0, 10), 82, 57);

    ctx.fillStyle =
      isStaff || isSelected
        ? 'rgba(226, 232, 240, 0.9)'
        : 'rgba(107, 93, 82, 0.92)';
    ctx.font =
      '500 24px "JetBrains Mono", "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(subtitle.slice(0, 20), 82, 89);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.35, 0.63, 1);
  sprite.renderOrder = 20;
  return sprite;
}

// ============================================================================
// Architectural Cutaway Walls, Doorways, Recessed Windows & Glass Balustrades
// ============================================================================

type WallSide = 'north' | 'south' | 'west' | 'east';

interface EdgeAnalysis {
  isOuter: boolean;
  neighbor: SpatialRoom | null;
  /** Center of shared segment along the wall axis in room-local coords. */
  sharedCenterLocal: number;
  sharedLength: number;
}

function analyzeRoomEdge(
  room: SpatialRoom,
  side: WallSide,
  allRooms: SpatialRoom[],
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
): EdgeAnalysis {
  const halfW = room.width / 2;
  const halfD = room.depth / 2;
  const eps = 0.18;

  let isOuter = false;
  if (side === 'north') isOuter = Math.abs(room.z - halfD - bounds.minZ) < eps;
  if (side === 'south') isOuter = Math.abs(room.z + halfD - bounds.maxZ) < eps;
  if (side === 'west') isOuter = Math.abs(room.x - halfW - bounds.minX) < eps;
  if (side === 'east') isOuter = Math.abs(room.x + halfW - bounds.maxX) < eps;

  let bestNeighbor: SpatialRoom | null = null;
  let bestOverlap = 0;
  let bestCenterLocal = 0;

  for (const other of allRooms) {
    if (other.id === room.id) continue;
    const oHalfW = other.width / 2;
    const oHalfD = other.depth / 2;

    if (side === 'north' || side === 'south') {
      const targetZ = side === 'north' ? room.z - halfD : room.z + halfD;
      const otherZ = side === 'north' ? other.z + oHalfD : other.z - oHalfD;
      if (Math.abs(targetZ - otherZ) < eps) {
        const start = Math.max(room.x - halfW, other.x - oHalfW);
        const end = Math.min(room.x + halfW, other.x + oHalfW);
        const len = end - start;
        if (len > bestOverlap && len > 0.7) {
          bestOverlap = len;
          bestNeighbor = other;
          bestCenterLocal = (start + end) / 2 - room.x;
        }
      }
    } else {
      const targetX = side === 'west' ? room.x - halfW : room.x + halfW;
      const otherX = side === 'west' ? other.x + oHalfW : other.x - oHalfW;
      if (Math.abs(targetX - otherX) < eps) {
        const start = Math.max(room.z - halfD, other.z - oHalfD);
        const end = Math.min(room.z + halfD, other.z + oHalfD);
        const len = end - start;
        if (len > bestOverlap && len > 0.7) {
          bestOverlap = len;
          bestNeighbor = other;
          bestCenterLocal = (start + end) / 2 - room.z;
        }
      }
    }
  }

  return {
    isOuter: isOuter && !bestNeighbor,
    neighbor: bestNeighbor,
    sharedCenterLocal: bestCenterLocal,
    sharedLength: bestOverlap,
  };
}

function shouldHaveDoorway(
  roomType: SpatialRoomType,
  neighborType: SpatialRoomType,
): boolean {
  if (roomType === 'balcony' || neighborType === 'balcony') return false;
  if (
    (roomType === 'kitchen' && neighborType === 'bathroom') ||
    (roomType === 'bathroom' && neighborType === 'kitchen')
  ) {
    return false;
  }
  if (
    (roomType === 'bedroom' && neighborType === 'study') ||
    (roomType === 'study' && neighborType === 'bedroom')
  ) {
    return false;
  }
  return true;
}

function buildArchitecturalWalls(
  roomGroup: THREE.Group,
  room: SpatialRoom,
  allRooms: SpatialRoom[],
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  isStaff: boolean,
  isSelected: boolean,
  active: boolean,
  interactiveMeshes: THREE.Object3D[],
  disposables: { dispose: () => void }[],
): number {
  const wallT = 0.085;
  const backH = 2.12;
  const interiorH = 1.62;
  const frontCutH = 0.44;
  const balconyH = 0.96;

  const plasterColor = isStaff ? 0x2b3b54 : 0xf6f2ec;
  const baseboardColor = isStaff ? 0x1e293b : 0xe4dacb;
  const capColor = isSelected
    ? isStaff
      ? 0x38bdf8
      : 0xc26d3d
    : isStaff
      ? 0x475569
      : 0xd9cdbd;
  const frameColor = isStaff ? 0x1e293b : 0x5c4f43;

  const wallMat = new THREE.MeshStandardMaterial({
    color: plasterColor,
    roughness: isStaff ? 0.62 : 0.84,
    metalness: isStaff ? 0.1 : 0.02,
    transparent: !active,
    opacity: active ? 1 : 0.16,
  });
  const baseboardMat = new THREE.MeshStandardMaterial({
    color: baseboardColor,
    roughness: 0.68,
    metalness: 0.06,
    transparent: !active,
    opacity: active ? 1 : 0.16,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: capColor,
    roughness: 0.42,
    metalness: isSelected ? 0.25 : 0.08,
    emissive: isSelected
      ? new THREE.Color(isStaff ? 0x0284c7 : 0xc26d3d)
      : new THREE.Color(0x000000),
    emissiveIntensity: isSelected && active ? 0.28 : 0,
    transparent: !active,
    opacity: active ? 1 : 0.16,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: frameColor,
    roughness: 0.38,
    metalness: 0.55,
    transparent: !active,
    opacity: active ? 1 : 0.18,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: isStaff ? 0x7dd3fc : 0xdff2ec,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: active ? (isStaff ? 0.26 : 0.34) : 0.08,
    depthWrite: false,
  });
  disposables.push(wallMat, baseboardMat, capMat, frameMat, glassMat);

  const addBox = (
    w: number,
    h: number,
    d: number,
    px: number,
    py: number,
    pz: number,
    mat: THREE.Material,
    clickable = true,
    casts = true,
  ) => {
    if (w <= 0.02 || h <= 0.02 || d <= 0.02) return;
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    mesh.castShadow = active && casts;
    mesh.receiveShadow = true;
    mesh.userData = { roomId: room.id };
    roomGroup.add(mesh);
    if (clickable) interactiveMeshes.push(mesh);
    disposables.push(geo);
  };

  let maxRoomWallH = room.room_type === 'balcony' ? balconyH : interiorH;
  const sides: WallSide[] = ['north', 'south', 'west', 'east'];

  for (const side of sides) {
    const info = analyzeRoomEdge(room, side, allRooms, bounds);
    const horizontal = side === 'north' || side === 'south';
    const span = horizontal ? room.width : room.depth;
    const fixedCoord =
      side === 'north'
        ? -room.depth / 2 + wallT / 2
        : side === 'south'
          ? room.depth / 2 - wallT / 2
          : side === 'west'
            ? -room.width / 2 + wallT / 2
            : room.width / 2 - wallT / 2;

    const placeSegment = (
      segStart: number,
      segEnd: number,
      segBottomY: number,
      segH: number,
      mat: THREE.Material,
      thickness = wallT,
      inset = 0,
      clickable = true,
      casts = true,
    ) => {
      const len = segEnd - segStart;
      if (len <= 0.04) return;
      const mid = (segStart + segEnd) / 2;
      const dirIn = side === 'north' || side === 'west' ? 1 : -1;
      const posFixed = fixedCoord + dirIn * inset;
      if (horizontal) {
        addBox(
          len,
          segH,
          thickness,
          mid,
          segBottomY + segH / 2,
          posFixed,
          mat,
          clickable,
          casts,
        );
      } else {
        addBox(
          thickness,
          segH,
          len,
          posFixed,
          segBottomY + segH / 2,
          mid,
          mat,
          clickable,
          casts,
        );
      }
    };

    // Balcony edges: open side facing living, sunlit glass balustrade on exterior sides
    if (room.room_type === 'balcony') {
      if (info.neighbor && info.neighbor.room_type === 'living') {
        continue; // Patio doors rendered by living room
      }
      // Curb + glass railing + metal posts + top handrail
      const curbH = 0.24;
      const railH = 0.72;
      placeSegment(-span / 2, span / 2, FLOOR_TOP_Y, curbH, wallMat, wallT);
      placeSegment(
        -span / 2,
        span / 2,
        FLOOR_TOP_Y + curbH,
        0.025,
        capMat,
        wallT + 0.015,
      );
      placeSegment(
        -span / 2 + 0.04,
        span / 2 - 0.04,
        FLOOR_TOP_Y + curbH + 0.02,
        railH - 0.04,
        glassMat,
        0.024,
        0,
        false,
        false,
      );
      placeSegment(
        -span / 2,
        span / 2,
        FLOOR_TOP_Y + curbH + railH,
        0.04,
        frameMat,
        0.055,
      );
      // Slim vertical balusters
      const postCount = Math.max(2, Math.round(span / 1.4) + 1);
      for (let i = 0; i < postCount; i++) {
        const p = -span / 2 + 0.04 + ((span - 0.08) * i) / (postCount - 1);
        placeSegment(
          p - 0.02,
          p + 0.02,
          FLOOR_TOP_Y + curbH,
          railH,
          frameMat,
          0.045,
          0,
          false,
        );
      }
      continue;
    }

    // Living <-> Balcony panoramic sliding glass patio door
    if (info.neighbor && info.neighbor.room_type === 'balcony') {
      const doorH = 1.98;
      const openSpan = Math.min(span - 0.7, info.sharedLength - 0.5);
      const openStart = -openSpan / 2;
      const openEnd = openSpan / 2;
      // Side jamb piers
      placeSegment(-span / 2, openStart, FLOOR_TOP_Y, doorH, wallMat);
      placeSegment(openEnd, span / 2, FLOOR_TOP_Y, doorH, wallMat);
      placeSegment(-span / 2, openStart, FLOOR_TOP_Y + doorH, 0.03, capMat);
      placeSegment(openEnd, span / 2, FLOOR_TOP_Y + doorH, 0.03, capMat);
      // Top & bottom aluminum tracks
      placeSegment(
        openStart,
        openEnd,
        FLOOR_TOP_Y,
        0.05,
        frameMat,
        wallT * 0.9,
      );
      placeSegment(
        openStart,
        openEnd,
        FLOOR_TOP_Y + doorH - 0.05,
        0.055,
        frameMat,
        wallT * 0.9,
      );
      // 3-panel sliding glass patio door with vertical mullions
      placeSegment(
        openStart,
        openEnd,
        FLOOR_TOP_Y + 0.05,
        doorH - 0.1,
        glassMat,
        0.028,
        0,
        false,
        false,
      );
      const panels = 3;
      for (let i = 0; i <= panels; i++) {
        const mx = openStart + (openSpan * i) / panels;
        placeSegment(
          mx - 0.022,
          mx + 0.022,
          FLOOR_TOP_Y + 0.04,
          doorH - 0.08,
          frameMat,
          0.055,
          0,
          false,
        );
      }
      continue;
    }

    // Determine wall height for cutaway architectural dollhouse perspective (+X, +Y, +Z camera)
    const isBackWall =
      (side === 'north' || side === 'west') && info.isOuter;
    const isFrontCutaway =
      (side === 'south' || side === 'east') && !info.neighbor;
    const h = isBackWall ? backH : isFrontCutaway ? frontCutH : interiorH;
    maxRoomWallH = Math.max(maxRoomWallH, h);

    // Tall back exterior wall with architectural daylight window
    if (isBackWall && span >= 2.1) {
      const winW = Math.min(span * 0.48, room.room_type === 'bathroom' ? 1.05 : 1.75);
      const winStart = -winW / 2;
      const winEnd = winW / 2;
      const sillY = room.room_type === 'bathroom' ? 1.25 : 0.88;
      const winH = room.room_type === 'bathroom' ? 0.56 : 0.96;
      const headerY = sillY + winH;
      const headerH = h - headerY;

      // Left & right full pillars
      placeSegment(-span / 2, winStart, FLOOR_TOP_Y, h, wallMat);
      placeSegment(winEnd, span / 2, FLOOR_TOP_Y, h, wallMat);
      // Lower apron below window + header above window
      placeSegment(winStart, winEnd, FLOOR_TOP_Y, sillY, wallMat);
      if (headerH > 0.04) {
        placeSegment(winStart, winEnd, FLOOR_TOP_Y + headerY, headerH, wallMat);
      }
      // Crisp window frame, center mullion, interior sill, and frosted daylight glass
      placeSegment(
        winStart - 0.03,
        winEnd + 0.03,
        FLOOR_TOP_Y + sillY - 0.025,
        0.04,
        capMat,
        wallT + 0.04,
        0.015,
      );
      placeSegment(
        winStart,
        winEnd,
        FLOOR_TOP_Y + headerY - 0.03,
        0.035,
        frameMat,
        wallT * 0.85,
      );
      placeSegment(
        winStart,
        winStart + 0.035,
        FLOOR_TOP_Y + sillY,
        winH,
        frameMat,
        wallT * 0.85,
      );
      placeSegment(
        winEnd - 0.035,
        winEnd,
        FLOOR_TOP_Y + sillY,
        winH,
        frameMat,
        wallT * 0.85,
      );
      placeSegment(
        -0.016,
        0.016,
        FLOOR_TOP_Y + sillY,
        winH,
        frameMat,
        wallT * 0.65,
        0,
        false,
      );
      placeSegment(
        winStart + 0.03,
        winEnd - 0.03,
        FLOOR_TOP_Y + sillY + 0.02,
        winH - 0.04,
        glassMat,
        0.024,
        0,
        false,
        false,
      );
      // Baseboard & top wall cap
      placeSegment(
        -span / 2,
        span / 2,
        FLOOR_TOP_Y,
        0.085,
        baseboardMat,
        0.02,
        wallT / 2 + 0.008,
        false,
        false,
      );
      placeSegment(-span / 2, span / 2, FLOOR_TOP_Y + h, 0.032, capMat, wallT + 0.012);
      continue;
    }

    // Interior shared partition wall with clean doorway opening
    if (
      info.neighbor &&
      shouldHaveDoorway(room.room_type, info.neighbor.room_type) &&
      info.sharedLength >= 1.55
    ) {
      const doorW =
        room.room_type === 'kitchen' || info.neighbor.room_type === 'kitchen'
          ? 1.15
          : 0.9;
      const clampMargin = doorW / 2 + 0.22;
      const dc = Math.max(
        -span / 2 + clampMargin,
        Math.min(span / 2 - clampMargin, info.sharedCenterLocal),
      );
      const dStart = dc - doorW / 2;
      const dEnd = dc + doorW / 2;

      placeSegment(-span / 2, dStart, FLOOR_TOP_Y, h, wallMat);
      placeSegment(dEnd, span / 2, FLOOR_TOP_Y, h, wallMat);
      // Door jamb trim
      placeSegment(dStart - 0.03, dStart, FLOOR_TOP_Y, h, frameMat, wallT + 0.014, 0, false);
      placeSegment(dEnd, dEnd + 0.03, FLOOR_TOP_Y, h, frameMat, wallT + 0.014, 0, false);
      // Top wall caps on both segments
      placeSegment(-span / 2, dStart, FLOOR_TOP_Y + h, 0.03, capMat, wallT + 0.01);
      placeSegment(dEnd, span / 2, FLOOR_TOP_Y + h, 0.03, capMat, wallT + 0.01);
      // Baseboards
      placeSegment(
        -span / 2,
        dStart,
        FLOOR_TOP_Y,
        0.085,
        baseboardMat,
        0.02,
        wallT / 2 + 0.008,
        false,
        false,
      );
      placeSegment(
        dEnd,
        span / 2,
        FLOOR_TOP_Y,
        0.085,
        baseboardMat,
        0.02,
        wallT / 2 + 0.008,
        false,
        false,
      );
      continue;
    }

    // Standard solid wall or low front cutaway wall
    placeSegment(-span / 2, span / 2, FLOOR_TOP_Y, h, wallMat);
    placeSegment(-span / 2, span / 2, FLOOR_TOP_Y + h, 0.032, capMat, wallT + 0.012);
    if (h > 0.7) {
      placeSegment(
        -span / 2,
        span / 2,
        FLOOR_TOP_Y,
        0.085,
        baseboardMat,
        0.02,
        wallT / 2 + 0.008,
        false,
        false,
      );
    }
  }

  return maxRoomWallH;
}

// ============================================================================
// Architectural Built-in Accents (Woven Rugs, Shower Partition, Built-in Wardrobe)
// ============================================================================

function addArchitecturalAccents(
  roomGroup: THREE.Group,
  room: SpatialRoom,
  isStaff: boolean,
  active: boolean,
  interactiveMeshes: THREE.Object3D[],
  disposables: { dispose: () => void }[],
) {
  const innerW = Math.max(1.2, room.width - 0.32);
  const innerD = Math.max(1.0, room.depth - 0.32);

  const addRug = (
    w: number,
    d: number,
    px: number,
    pz: number,
    variant: 'living' | 'bedroom' | 'study' | 'bath',
  ) => {
    const tex = getRugTexture(variant, isStaff);
    const geo = new THREE.BoxGeometry(w, 0.016, d);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.94,
      metalness: 0.0,
      transparent: !active,
      opacity: active ? 1 : 0.18,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, FLOOR_TOP_Y + 0.008, pz);
    mesh.receiveShadow = true;
    mesh.userData = { roomId: room.id };
    roomGroup.add(mesh);
    interactiveMeshes.push(mesh);
    disposables.push(geo, mat);
  };

  if (room.room_type === 'living') {
    const hasDining = innerW >= 4.4;
    const loungeX = hasDining ? -innerW * 0.22 : 0;
    addRug(
      Math.min(3.0, innerW * (hasDining ? 0.46 : 0.72)),
      Math.min(2.35, innerD * 0.66),
      loungeX,
      0.04,
      'living',
    );
  } else if (room.room_type === 'bedroom') {
    addRug(
      Math.min(2.55, innerW * 0.68),
      Math.min(2.05, innerD * 0.64),
      0.22,
      0.16,
      'bedroom',
    );
    // Sleek floor-to-ceiling built-in wardrobe along west wall
    const wardW = 0.5;
    const wardD = Math.min(2.05, innerD * 0.66);
    const wardH = 1.92;
    const wardGeo = new THREE.BoxGeometry(wardW, wardH, wardD);
    const wardMat = new THREE.MeshStandardMaterial({
      color: isStaff ? 0x3b4d66 : 0xe9dfd1,
      roughness: 0.62,
      metalness: 0.04,
      transparent: !active,
      opacity: active ? 1 : 0.18,
    });
    const ward = new THREE.Mesh(wardGeo, wardMat);
    ward.position.set(-innerW / 2 + wardW / 2 + 0.04, FLOOR_TOP_Y + wardH / 2, 0.08);
    ward.castShadow = active;
    ward.receiveShadow = true;
    ward.userData = { roomId: room.id };
    roomGroup.add(ward);
    interactiveMeshes.push(ward);
    disposables.push(wardGeo, wardMat);

    // Subtle vertical door seam & recessed bronze pull strips on wardrobe
    const seamMat = new THREE.MeshStandardMaterial({
      color: isStaff ? 0x64748b : 0xb39476,
      roughness: 0.35,
      metalness: 0.5,
      transparent: !active,
      opacity: active ? 0.9 : 0.16,
    });
    disposables.push(seamMat);
    for (let i = -1; i <= 1; i++) {
      const pullGeo = new THREE.BoxGeometry(0.018, 0.56, 0.018);
      const pull = new THREE.Mesh(pullGeo, seamMat);
      pull.position.set(
        -innerW / 2 + wardW + 0.045,
        FLOOR_TOP_Y + 0.98,
        0.08 + i * (wardD * 0.28),
      );
      roomGroup.add(pull);
      disposables.push(pullGeo);
    }
  } else if (room.room_type === 'study') {
    addRug(
      Math.min(1.85, innerW * 0.56),
      Math.min(1.65, innerD * 0.46),
      -0.12,
      0.1,
      'study',
    );
  } else if (room.room_type === 'bathroom') {
    // Sleek frosted-glass shower partition + brushed frame separating bathtub/shower zone
    const partW = Math.min(1.22, innerW * 0.62);
    const partH = 1.65;
    const partZ = -innerD / 2 + 0.96;
    const partX = -innerW / 2 + partW / 2 + 0.02;

    const glassGeo = new THREE.BoxGeometry(partW, partH, 0.028);
    const glassMat = new THREE.MeshStandardMaterial({
      color: isStaff ? 0x7dd3fc : 0xd5ece6,
      roughness: 0.16,
      metalness: 0.08,
      transparent: true,
      opacity: active ? 0.42 : 0.1,
      depthWrite: false,
    });
    const glass = new THREE.Mesh(glassGeo, glassMat);
    glass.position.set(partX, FLOOR_TOP_Y + partH / 2, partZ);
    glass.userData = { roomId: room.id };
    roomGroup.add(glass);
    disposables.push(glassGeo, glassMat);

    const frameMat = new THREE.MeshStandardMaterial({
      color: isStaff ? 0x94a3b8 : 0x5c534a,
      roughness: 0.28,
      metalness: 0.75,
      transparent: !active,
      opacity: active ? 1 : 0.18,
    });
    disposables.push(frameMat);
    const topBarGeo = new THREE.BoxGeometry(partW + 0.04, 0.032, 0.042);
    const topBar = new THREE.Mesh(topBarGeo, frameMat);
    topBar.position.set(partX, FLOOR_TOP_Y + partH, partZ);
    roomGroup.add(topBar);
    const edgeBarGeo = new THREE.BoxGeometry(0.032, partH, 0.042);
    const edgeBar = new THREE.Mesh(edgeBarGeo, frameMat);
    edgeBar.position.set(partX + partW / 2, FLOOR_TOP_Y + partH / 2, partZ);
    roomGroup.add(edgeBar);
    disposables.push(topBarGeo, edgeBarGeo);

    // Backlit vanity mirror on west wall above sink
    const mirrorGeo = new THREE.BoxGeometry(0.03, 0.68, 0.78);
    const mirrorMat = new THREE.MeshStandardMaterial({
      color: 0xe6f2f8,
      emissive: new THREE.Color(isStaff ? 0x38bdf8 : 0xffe8c2),
      emissiveIntensity: active ? 0.28 : 0.04,
      roughness: 0.08,
      metalness: 0.85,
      transparent: !active,
      opacity: active ? 0.95 : 0.18,
    });
    const mirror = new THREE.Mesh(mirrorGeo, mirrorMat);
    mirror.position.set(-innerW / 2 + 0.04, FLOOR_TOP_Y + 1.24, 0.28);
    roomGroup.add(mirror);
    disposables.push(mirrorGeo, mirrorMat);

    // Spa bath mat in front of vanity
    addRug(0.55, 0.78, -innerW / 2 + 0.92, 0.28, 'bath');
  }
}

// ============================================================================
// Room Furniture Layout Plans (Mapped to Verified Kenney CC0 .glb Manifest)
// ============================================================================

function getRoomFurniturePlan(room: SpatialRoom): PlacementSpec[] {
  const innerW = Math.max(1.2, room.width - 0.36);
  const innerD = Math.max(1.0, room.depth - 0.36);
  const items: PlacementSpec[] = [];

  if (room.room_type === 'living') {
    const hasDining = innerW >= 4.4;
    const loungeX = hasDining ? -innerW * 0.22 : 0;
    const sofaW = Math.min(2.15, innerW * (hasDining ? 0.36 : 0.56));

    items.push(
      {
        modelId: 'sofa',
        x: loungeX,
        z: -innerD * 0.31,
        width: sofaW,
        rotY: 0,
        fallbackSize: [sofaW, 0.82, 0.85],
      },
      {
        modelId: 'coffee_table',
        x: loungeX,
        z: 0.14,
        width: Math.min(1.18, sofaW * 0.58),
        rotY: 0,
        fallbackSize: [1.1, 0.42, 0.65],
      },
      {
        modelId: 'armchair',
        x: loungeX - sofaW * 0.62,
        z: 0.22,
        width: 0.88,
        rotY: Math.PI * 0.38,
        fallbackSize: [0.85, 0.8, 0.78],
      },
      {
        modelId: 'tv_cabinet',
        x: loungeX,
        z: innerD * 0.33,
        width: Math.min(1.78, sofaW * 0.86),
        rotY: Math.PI,
        stackKey: 'tv_cabinet',
        fallbackSize: [1.7, 0.56, 0.48],
      },
      {
        modelId: 'tv',
        x: loungeX,
        z: innerD * 0.33,
        width: Math.min(1.28, sofaW * 0.62),
        rotY: Math.PI,
        stackOn: 'tv_cabinet',
        stackOffsetY: -0.01,
        fallbackSize: [1.25, 0.72, 0.14],
      },
      {
        modelId: 'floor_lamp',
        x: loungeX + sofaW * 0.61,
        z: -innerD * 0.34,
        width: 0.34,
        rotY: 0,
        fallbackSize: [0.34, 1.65, 0.34],
      },
      {
        modelId: 'plant',
        x: loungeX - sofaW * 0.63,
        z: innerD * 0.32,
        width: 0.46,
        rotY: 0.4,
        fallbackSize: [0.46, 1.2, 0.46],
      },
    );

    if (hasDining) {
      const diningX = innerW * 0.27;
      const tableW = Math.min(1.52, innerW * 0.26);
      items.push(
        {
          modelId: 'dining_table',
          x: diningX,
          z: -0.02,
          width: tableW,
          rotY: 0,
          stackKey: 'dining_table',
          fallbackSize: [tableW, 0.75, 0.82],
        },
        {
          modelId: 'plant_small',
          x: diningX,
          z: -0.02,
          width: 0.24,
          rotY: 0.2,
          stackOn: 'dining_table',
          fallbackSize: [0.22, 0.32, 0.22],
        },
        {
          modelId: 'dining_chair',
          x: diningX - tableW * 0.24,
          z: -0.68,
          width: 0.46,
          rotY: 0,
          fallbackSize: [0.45, 0.88, 0.45],
        },
        {
          modelId: 'dining_chair',
          x: diningX + tableW * 0.24,
          z: -0.68,
          width: 0.46,
          rotY: 0,
          fallbackSize: [0.45, 0.88, 0.45],
        },
        {
          modelId: 'dining_chair',
          x: diningX - tableW * 0.24,
          z: 0.64,
          width: 0.46,
          rotY: Math.PI,
          fallbackSize: [0.45, 0.88, 0.45],
        },
        {
          modelId: 'dining_chair',
          x: diningX + tableW * 0.24,
          z: 0.64,
          width: 0.46,
          rotY: Math.PI,
          fallbackSize: [0.45, 0.88, 0.45],
        },
        {
          modelId: 'plant',
          x: innerW * 0.43,
          z: -innerD * 0.36,
          width: 0.46,
          rotY: 1.1,
          fallbackSize: [0.45, 1.25, 0.45],
        },
      );
    }
  } else if (room.room_type === 'kitchen') {
    const modW = Math.min(0.84, innerW * 0.245);
    const modD = modW * (0.45 / 0.43);
    const northZ = -innerD / 2 + modD / 2 + 0.04;
    const eastX = innerW / 2 - modD / 2 - 0.04;
    const fridgeW = Math.min(0.84, innerW * 0.25);

    // North wall run: Fridge + Sink + Stove + Corner Cabinet
    items.push(
      {
        modelId: 'fridge',
        x: -innerW / 2 + fridgeW / 2 + 0.04,
        z: -innerD / 2 + 0.4,
        width: fridgeW,
        rotY: 0,
        fallbackSize: [fridgeW, 1.72, 0.68],
      },
      {
        modelId: 'kitchen_sink',
        x: eastX - modW * 2.02,
        z: northZ,
        width: modW,
        rotY: 0,
        fallbackSize: [modW, 0.9, modD],
      },
      {
        modelId: 'kitchen_stove',
        x: eastX - modW * 1.01,
        z: northZ,
        width: modW,
        rotY: 0,
        fallbackSize: [modW, 0.9, modD],
      },
      {
        modelId: 'kitchen_cabinet',
        x: eastX,
        z: northZ,
        width: modW,
        rotY: 0,
        stackKey: 'kitchen_corner',
        fallbackSize: [modW, 0.88, modD],
      },
      {
        modelId: 'plant_small',
        x: eastX + 0.08,
        z: northZ - 0.08,
        width: 0.22,
        rotY: 0.5,
        stackOn: 'kitchen_corner',
        fallbackSize: [0.2, 0.3, 0.2],
      },
    );

    // East wall L-return cabinets
    const returnStartZ = northZ + modD / 2 + modW / 2 + 0.02;
    if (returnStartZ + modW / 2 < innerD / 2) {
      items.push({
        modelId: 'kitchen_cabinet',
        x: eastX,
        z: returnStartZ,
        width: modW,
        rotY: -Math.PI / 2,
        fallbackSize: [modD, 0.88, modW],
      });
    }
    const returnSecondZ = returnStartZ + modW + 0.01;
    if (returnSecondZ + modW / 2 < innerD / 2 - 0.04) {
      items.push({
        modelId: 'kitchen_cabinet',
        x: eastX,
        z: returnSecondZ,
        width: modW,
        rotY: -Math.PI / 2,
        fallbackSize: [modD, 0.88, modW],
      });
    }
  } else if (room.room_type === 'bathroom') {
    const tubW = Math.min(1.68, innerW - 0.14);
    items.push(
      {
        modelId: 'bathtub',
        x: 0,
        z: -innerD / 2 + 0.44,
        width: tubW,
        rotY: 0,
        fallbackSize: [tubW, 0.58, 0.78],
      },
      {
        modelId: 'bathroom_sink',
        x: -innerW / 2 + 0.36,
        z: 0.28,
        width: Math.min(0.86, innerD * 0.28),
        rotY: Math.PI / 2,
        fallbackSize: [0.64, 0.88, 0.85],
      },
      {
        modelId: 'toilet',
        x: innerW / 2 - 0.38,
        z: innerD * 0.26,
        width: 0.5,
        rotY: -Math.PI / 2,
        fallbackSize: [0.62, 0.74, 0.5],
      },
    );
  } else if (room.room_type === 'bedroom') {
    const bedW = Math.min(1.86, innerW * 0.5);
    const bedCenterX = 0.28;
    const bedZ = -innerD / 2 + 1.16;
    const nsW = 0.46;

    items.push(
      {
        modelId: 'bed_double',
        x: bedCenterX,
        z: bedZ,
        width: bedW,
        rotY: 0,
        fallbackSize: [bedW, 0.72, 2.15],
      },
      {
        modelId: 'nightstand',
        x: bedCenterX - bedW / 2 - nsW / 2 - 0.06,
        z: -innerD / 2 + 0.28,
        width: nsW,
        rotY: 0,
        fallbackSize: [nsW, 0.48, 0.42],
      },
      {
        modelId: 'nightstand',
        x: bedCenterX + bedW / 2 + nsW / 2 + 0.06,
        z: -innerD / 2 + 0.28,
        width: nsW,
        rotY: 0,
        fallbackSize: [nsW, 0.48, 0.42],
      },
      {
        modelId: 'floor_lamp',
        x: innerW / 2 - 0.28,
        z: -innerD / 2 + 0.76,
        width: 0.32,
        rotY: 0,
        fallbackSize: [0.32, 1.55, 0.32],
      },
      {
        modelId: 'plant',
        x: innerW / 2 - 0.36,
        z: innerD / 2 - 0.38,
        width: 0.44,
        rotY: 0.7,
        fallbackSize: [0.44, 1.2, 0.44],
      },
    );
  } else if (room.room_type === 'study') {
    const deskW = Math.min(1.48, innerD * 0.45);
    const deskX = -innerW / 2 + 0.46;
    const deskZ = 0.14;
    const bcW = Math.min(0.88, innerW * 0.28);

    items.push(
      {
        modelId: 'desk',
        x: deskX,
        z: deskZ,
        width: deskW,
        rotY: Math.PI / 2,
        stackKey: 'study_desk',
        fallbackSize: [0.76, 0.76, deskW],
      },
      {
        modelId: 'plant_small',
        x: deskX - 0.14,
        z: deskZ - deskW * 0.34,
        width: 0.22,
        rotY: 0.3,
        stackOn: 'study_desk',
        fallbackSize: [0.22, 0.3, 0.22],
      },
      {
        modelId: 'desk_chair',
        x: deskX + 0.76,
        z: deskZ + 0.04,
        width: 0.62,
        rotY: -Math.PI / 2 + 0.24,
        fallbackSize: [0.6, 1.05, 0.58],
      },
      {
        modelId: 'bookcase',
        x: -0.22,
        z: -innerD / 2 + 0.32,
        width: bcW,
        rotY: 0,
        fallbackSize: [bcW, 1.82, 0.52],
      },
      {
        modelId: 'bookcase',
        x: -0.22 + bcW + 0.06,
        z: -innerD / 2 + 0.32,
        width: bcW,
        rotY: 0,
        fallbackSize: [bcW, 1.82, 0.52],
      },
      {
        modelId: 'plant',
        x: innerW / 2 - 0.38,
        z: innerD / 2 - 0.42,
        width: 0.46,
        rotY: 0.9,
        fallbackSize: [0.46, 1.25, 0.46],
      },
    );
  } else if (room.room_type === 'balcony') {
    const washerW = Math.min(0.72, innerD * 0.64);
    items.push(
      {
        modelId: 'washer',
        x: innerW / 2 - washerW / 2 - 0.18,
        z: -0.1,
        width: washerW,
        rotY: 0,
        fallbackSize: [washerW, 1.68, washerW],
      },
      {
        modelId: 'plant',
        x: -innerW / 2 + 0.42,
        z: 0.02,
        width: 0.44,
        rotY: 0.2,
        fallbackSize: [0.44, 1.15, 0.44],
      },
      {
        modelId: 'plant',
        x: -innerW / 2 + 1.0,
        z: -0.14,
        width: 0.38,
        rotY: 1.2,
        fallbackSize: [0.38, 1.0, 0.38],
      },
      {
        modelId: 'plant_small',
        x: -innerW / 2 + 1.5,
        z: 0.16,
        width: 0.28,
        rotY: 0.6,
        fallbackSize: [0.28, 0.38, 0.28],
      },
      {
        modelId: 'plant_small',
        x: innerW / 2 - washerW - 0.68,
        z: 0.14,
        width: 0.28,
        rotY: 1.8,
        fallbackSize: [0.28, 0.38, 0.28],
      },
    );
    if (innerW >= 4.2) {
      items.push({
        modelId: 'armchair',
        x: -0.15,
        z: -0.06,
        width: 0.78,
        rotY: 0.28,
        fallbackSize: [0.76, 0.74, 0.72],
      });
    }
  }

  return items;
}

function createProceduralFallbackItem(
  spec: PlacementSpec,
  roomId: string,
  isStaff: boolean,
  dimmed: boolean,
  disposables: { dispose: () => void }[],
): THREE.Object3D {
  const [w, h, d] = spec.fallbackSize || [spec.width, 0.65, spec.width * 0.75];
  const colorMap: Partial<Record<ModelId, number>> = {
    sofa: isStaff ? 0x64748b : 0xd6c4b0,
    armchair: isStaff ? 0x4b6a94 : 0xc57b52,
    bed_double: isStaff ? 0x566c8a : 0xc99c7b,
    plant: isStaff ? 0x3b8f6e : 0x42825e,
    plant_small: isStaff ? 0x3b8f6e : 0x42825e,
    bathtub: 0xf8fafc,
    toilet: 0xf8fafc,
    washer: 0xe2e8f0,
    fridge: 0xdbe4ef,
  };
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshStandardMaterial({
    color: colorMap[spec.modelId] ?? (isStaff ? 0x94a3b8 : 0xc99c72),
    roughness: 0.68,
    metalness: 0.08,
    transparent: dimmed,
    opacity: dimmed ? 0.2 : 1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, h / 2, 0);
  mesh.castShadow = !dimmed;
  mesh.receiveShadow = true;
  mesh.userData = { roomId };
  disposables.push(geo, mat);

  const holder = new THREE.Group();
  holder.add(mesh);
  return holder;
}

async function populateRoomFurnitureAsync(
  furnitureGroup: THREE.Group,
  room: SpatialRoom,
  isStaff: boolean,
  dimmed: boolean,
  interactiveMeshes: THREE.Object3D[],
  disposables: { dispose: () => void }[],
  isCancelled: () => boolean,
): Promise<{ loadedCount: number; fallbackCount: number }> {
  const specs = getRoomFurniturePlan(room);
  const uniqueIds = Array.from(new Set(specs.map((s) => s.modelId)));
  const loadedMap = new Map<ModelId, NormalizedGlbAsset>();

  await Promise.allSettled(
    uniqueIds.map(async (id) => {
      const asset = await loadNormalizedGlb(id);
      loadedMap.set(id, asset);
    }),
  );

  if (isCancelled()) return { loadedCount: 0, fallbackCount: 0 };

  const stackTopHeights = new Map<string, number>();
  let loadedCount = 0;
  let fallbackCount = 0;

  for (const spec of specs) {
    const baseY =
      spec.stackOn && stackTopHeights.has(spec.stackOn)
        ? (stackTopHeights.get(spec.stackOn) || FLOOR_TOP_Y) +
          (spec.stackOffsetY || 0)
        : (spec.y ?? FLOOR_TOP_Y);

    const asset = loadedMap.get(spec.modelId);
    if (asset) {
      const clone = asset.root.clone(true);
      const scale = spec.width / asset.size.x;
      clone.scale.setScalar(scale);
      clone.position.set(spec.x, baseY, spec.z);
      clone.rotation.y = spec.rotY || 0;

      clone.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = !dimmed;
          child.receiveShadow = true;
          child.userData = { roomId: room.id };
          if (Array.isArray(child.material)) {
            const nextMats = child.material.map((m) => {
              const tuned = tuneGlbMaterial(m, spec.modelId, isStaff, dimmed);
              disposables.push(tuned);
              return tuned;
            });
            child.material = nextMats;
          } else if (child.material) {
            const tuned = tuneGlbMaterial(
              child.material,
              spec.modelId,
              isStaff,
              dimmed,
            );
            disposables.push(tuned);
            child.material = tuned;
          }
          interactiveMeshes.push(child);
        }
      });

      furnitureGroup.add(clone);
      if (spec.stackKey) {
        stackTopHeights.set(spec.stackKey, baseY + asset.size.y * scale);
      }
      loadedCount += 1;
    } else {
      const fb = createProceduralFallbackItem(
        spec,
        room.id,
        isStaff,
        dimmed,
        disposables,
      );
      fb.position.set(spec.x, baseY, spec.z);
      fb.rotation.y = spec.rotY || 0;
      fb.traverse((c) => {
        if (c instanceof THREE.Mesh) interactiveMeshes.push(c);
      });
      furnitureGroup.add(fb);
      if (spec.stackKey) {
        const fbH = spec.fallbackSize?.[1] ?? 0.65;
        stackTopHeights.set(spec.stackKey, baseY + fbH);
      }
      fallbackCount += 1;
    }
  }

  return { loadedCount, fallbackCount };
}

// ============================================================================
// 2D SVG Fallback Floorplan
// ============================================================================

function Interactive2DFloorplan({
  plan,
  theme,
  layerFilter,
  selectedRoomId,
  onSelectRoom,
}: {
  plan: SpatialPlan;
  theme: 'staff' | 'customer';
  layerFilter: LayerFilter;
  selectedRoomId: string;
  onSelectRoom: (roomId: string) => void;
}) {
  const isStaff = theme === 'staff';
  const bounds = useMemo(() => {
    if (!plan.rooms.length) {
      return { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
    }
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const r of plan.rooms) {
      minX = Math.min(minX, r.x - r.width / 2);
      maxX = Math.max(maxX, r.x + r.width / 2);
      minZ = Math.min(minZ, r.z - r.depth / 2);
      maxZ = Math.max(maxZ, r.z + r.depth / 2);
    }
    return {
      minX: minX - 0.8,
      maxX: maxX + 0.8,
      minZ: minZ - 0.8,
      maxZ: maxZ + 0.8,
    };
  }, [plan.rooms]);

  const scale = 56;
  const viewW = Math.max(360, (bounds.maxX - bounds.minX) * scale);
  const viewH = Math.max(260, (bounds.maxZ - bounds.minZ) * scale);

  return (
    <div
      className={`spatial-svg-stage ${isStaff ? 'is-staff' : 'is-customer'}`}
      role="region"
      aria-label="户型平面交互沙盘"
    >
      <svg
        viewBox={`0 0 ${viewW} ${viewH}`}
        className="spatial-svg-canvas"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <pattern
            id={`grid-${theme}`}
            width="28"
            height="28"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 28 0 L 0 0 0 28"
              fill="none"
              stroke={
                isStaff
                  ? 'rgba(148, 163, 184, 0.14)'
                  : 'rgba(194, 109, 61, 0.12)'
              }
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width={viewW} height={viewH} fill={`url(#grid-${theme})`} />

        {plan.rooms.map((room) => {
          const rx = (room.x - room.width / 2 - bounds.minX) * scale;
          const ry = (room.z - room.depth / 2 - bounds.minZ) * scale;
          const rw = room.width * scale;
          const rh = room.depth * scale;
          const isSelected = room.id === selectedRoomId;
          const active = matchesLayer(room.phase, layerFilter);
          const phaseInfo = PHASE_META[room.phase] || PHASE_META.mep;
          const fillHex = isStaff ? phaseInfo.staffHex : phaseInfo.customerHex;

          return (
            <g
              key={room.id}
              onClick={() => onSelectRoom(room.id)}
              style={{
                cursor: 'pointer',
                opacity: active ? 1 : 0.28,
                transition: 'opacity 0.2s ease',
              }}
            >
              <rect
                x={rx + 3}
                y={ry + 3}
                width={Math.max(20, rw - 6)}
                height={Math.max(20, rh - 6)}
                rx={10}
                fill={fillHex}
                fillOpacity={isSelected ? 0.34 : 0.18}
                stroke={
                  isSelected
                    ? isStaff
                      ? '#60A5FA'
                      : '#C26D3D'
                    : isStaff
                      ? 'rgba(203, 213, 225, 0.55)'
                      : 'rgba(138, 112, 92, 0.5)'
                }
                strokeWidth={isSelected ? 3.5 : 1.75}
              />
              <text
                x={rx + rw / 2}
                y={ry + rh / 2 - 8}
                textAnchor="middle"
                fill={isStaff ? '#F8FAFC' : '#2C241E'}
                fontSize="14"
                fontWeight="700"
              >
                {room.name}
              </text>
              <text
                x={rx + rw / 2}
                y={ry + rh / 2 + 11}
                textAnchor="middle"
                fill={isStaff ? '#CBD5E1' : '#6B5D52'}
                fontSize="11.5"
                fontWeight="500"
              >
                {phaseInfo.short} · {room.progress_pct}% · {room.area_sqm}㎡
              </text>

              <rect
                x={rx + rw * 0.22}
                y={ry + rh / 2 + 20}
                width={rw * 0.56}
                height={5}
                rx={2.5}
                fill={
                  isStaff
                    ? 'rgba(15, 23, 42, 0.55)'
                    : 'rgba(44, 36, 30, 0.12)'
                }
              />
              <rect
                x={rx + rw * 0.22}
                y={ry + rh / 2 + 20}
                width={
                  (rw * 0.56 * Math.min(100, Math.max(0, room.progress_pct))) /
                  100
                }
                height={5}
                rx={2.5}
                fill={fillHex}
              />

              {room.pins.map((pin, idx) => {
                const pinMeta = PIN_META[pin.category] || PIN_META.checkpoint;
                const px = rx + rw - 20 - idx * 18;
                const py = ry + 20;
                return (
                  <g key={pin.id}>
                    <circle
                      cx={px}
                      cy={py}
                      r={8}
                      fill={pinMeta.hex}
                      stroke={isStaff ? '#0F172A' : '#FFFDF9'}
                      strokeWidth={2}
                    />
                    <title>
                      {pin.label}：{pin.detail}
                    </title>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ============================================================================
// Main Architectural 3D Spatial Twin Component
// ============================================================================

export default function SpatialTwin3D({
  projectId,
  projectName,
  theme = 'staff',
  editable = false,
  token = '',
  detail,
  onSaved,
}: {
  projectId: string;
  projectName?: string;
  theme?: 'staff' | 'customer';
  editable?: boolean;
  token?: string;
  detail?: Detail;
  onSaved?: (plan: SpatialPlan) => void;
}) {
  const { message } = App.useApp();
  const isStaff = theme === 'staff';
  const [plan, setPlan] = useState<SpatialPlan>(() =>
    buildFallbackSpatialPlan(projectId, detail),
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [selectedRoomId, setSelectedRoomId] = useState<string>('living-dining');
  const [layerFilter, setLayerFilter] = useState<LayerFilter>('all');
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [webglFailed, setWebglFailed] = useState(false);
  const [glbStatus, setGlbStatus] = useState<'loading' | 'ready' | 'fallback'>(
    'loading',
  );
  const [cameraSignal, setCameraSignal] = useState<{
    preset: CameraPreset;
    seq: number;
  }>({ preset: 'iso', seq: 0 });

  const mountRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const contentRootRef = useRef<THREE.Group | null>(null);
  const interactiveMeshesRef = useRef<THREE.Object3D[]>([]);
  const pinMeshesRef = useRef<
    { mesh: THREE.Object3D; baseY: number; phase: number }[]
  >([]);
  const targetCameraPosRef = useRef<THREE.Vector3 | null>(null);
  const targetLookAtRef = useRef<THREE.Vector3 | null>(null);
  const [engineEpoch, setEngineEpoch] = useState(0);

  const planMetrics = useMemo(() => {
    if (!plan.rooms.length) {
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
    for (const r of plan.rooms) {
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
  }, [plan.rooms]);

  const planMetricsRef = useRef(planMetrics);
  planMetricsRef.current = planMetrics;

  const focusOnRoom = useCallback((room: SpatialRoom | undefined) => {
    if (!room) return;
    const focusSpan = Math.max(room.width, room.depth);
    const dist = Math.max(6.4, Math.min(11.5, focusSpan * 1.48));
    targetLookAtRef.current = new THREE.Vector3(room.x, 0.55, room.z);
    targetCameraPosRef.current = new THREE.Vector3(
      room.x + dist * 0.72,
      dist * 0.72,
      room.z + dist * 0.82,
    );
  }, []);

  const selectRoomWithFocus = useCallback(
    (roomId: string) => {
      setSelectedRoomId(roomId);
      const room = plan.rooms.find((r) => r.id === roomId);
      focusOnRoom(room);
    },
    [plan.rooms, focusOnRoom],
  );

  const selectRoomWithFocusRef = useRef(selectRoomWithFocus);
  selectRoomWithFocusRef.current = selectRoomWithFocus;

  const loadPlan = useCallback(async () => {
    setLoading(true);
    try {
      if (!token) {
        const fb = buildFallbackSpatialPlan(projectId, detail);
        setPlan(fb);
        setSelectedRoomId((prev) =>
          fb.rooms.some((r) => r.id === prev) ? prev : fb.rooms[0]?.id || '',
        );
        setDirty(false);
        return;
      }
      const remote = await getSpatialPlan(token, projectId);
      if (remote && Array.isArray(remote.rooms) && remote.rooms.length > 0) {
        const normalized: SpatialPlan = {
          ...remote,
          rooms: remote.rooms.map((r) => ({
            ...r,
            pins: Array.isArray(r.pins) ? r.pins : [],
            progress_pct: Number.isFinite(r.progress_pct) ? r.progress_pct : 0,
            material_note: r.material_note || '',
          })),
        };
        setPlan(normalized);
        setSelectedRoomId((prev) =>
          normalized.rooms.some((r) => r.id === prev)
            ? prev
            : normalized.rooms[0]?.id || '',
        );
        setDirty(false);
      } else {
        const fb = buildFallbackSpatialPlan(projectId, detail);
        setPlan(fb);
        setSelectedRoomId(fb.rooms[0]?.id || '');
        setDirty(false);
      }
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
  }, [projectId, token, detail]);

  useEffect(() => {
    void loadPlan();
  }, [loadPlan]);

  // Camera preset transitions (等轴测 3D / 顶视平面 / 重置视角)
  useEffect(() => {
    if (!cameraSignal.seq) return;
    const { cx, cz, radius } = planMetrics;
    if (cameraSignal.preset === 'top') {
      targetCameraPosRef.current = new THREE.Vector3(
        cx,
        Math.max(13.5, radius * 1.44),
        cz + 0.01,
      );
      targetLookAtRef.current = new THREE.Vector3(cx, 0, cz);
    } else {
      targetCameraPosRef.current = new THREE.Vector3(
        cx + radius * 0.82,
        radius * 0.78,
        cz + radius * 0.88,
      );
      targetLookAtRef.current = new THREE.Vector3(cx, 0.4, cz);
    }
  }, [cameraSignal, planMetrics]);

  // Effect 1: Persistent WebGL Studio Engine (PMREM RoomEnvironment + Soft Shadows + OrbitControls)
  useEffect(() => {
    if (viewMode !== '3d' || webglFailed) return;
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      setViewMode('2d');
      return;
    }

    const width = Math.max(320, container.clientWidth || 640);
    const height = Math.max(360, container.clientHeight || 480);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isStaff ? 1.05 : 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglFailed(true);
      setViewMode('2d');
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const scene = new THREE.Scene();
    const bgTexture = createStudioBackdropTexture(isStaff);
    scene.background = bgTexture;
    scene.fog = new THREE.Fog(isStaff ? 0x0e172a : 0xf2e9dc, 24, 52);

    // Studio IBL PBR Environment via RoomEnvironment + PMREMGenerator
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = isStaff ? 0.62 : 0.82;

    const { cx, cz, radius } = planMetricsRef.current;
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 140);
    camera.position.set(
      cx + radius * 0.82,
      radius * 0.78,
      cz + radius * 0.88,
    );
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2.12;
    controls.minPolarAngle = 0.08;
    controls.minDistance = 4.6;
    controls.maxDistance = Math.max(26, radius * 2.5);
    controls.target.set(cx, 0.4, cz);
    controls.update();
    controlsRef.current = controls;

    const stopLerp = () => {
      targetCameraPosRef.current = null;
      targetLookAtRef.current = null;
    };
    controls.addEventListener('start', stopLerp);

    // Three-point Architectural Studio Lighting
    const hemiLight = new THREE.HemisphereLight(
      isStaff ? 0xdbeafe : 0xfffaf2,
      isStaff ? 0x1e293b : 0xdccbb6,
      isStaff ? 0.78 : 0.96,
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(
      isStaff ? 0xeef6ff : 0xfff2de,
      isStaff ? 1.32 : 1.55,
    );
    sunLight.position.set(cx + 12, 18, cz + 10);
    sunLight.target.position.set(cx, 0, cz);
    scene.add(sunLight.target);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 42;
    const shadowExtent = 10.5;
    sunLight.shadow.camera.left = -shadowExtent;
    sunLight.shadow.camera.right = shadowExtent;
    sunLight.shadow.camera.top = shadowExtent;
    sunLight.shadow.camera.bottom = -shadowExtent;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.025;
    sunLight.shadow.radius = 2.6;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(
      isStaff ? 0x60a5fa : 0xffdfb8,
      isStaff ? 0.42 : 0.36,
    );
    rimLight.position.set(cx - 11, 9, cz - 9);
    scene.add(rimLight);

    const contentRoot = new THREE.Group();
    scene.add(contentRoot);
    contentRootRef.current = contentRoot;
    setEngineEpoch((e) => e + 1);

    // Raycasting for click-to-select & hover cursor
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const getIntersections = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      return raycaster.intersectObjects(interactiveMeshesRef.current, false);
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const moved = Math.hypot(
        ev.clientX - pointerDownPos.x,
        ev.clientY - pointerDownPos.y,
      );
      if (moved > 6) return;
      const hits = getIntersections(ev);
      const roomId = hits[0]?.object?.userData?.roomId as string | undefined;
      if (roomId) selectRoomWithFocusRef.current(roomId);
    };

    const onPointerMove = (ev: PointerEvent) => {
      const hits = getIntersections(ev);
      renderer.domElement.style.cursor = hits.length ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 10 || rect.height < 10) return;
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height);
    });
    resizeObserver.observe(container);

    const reduceMotion = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();

      if (!reduceMotion) {
        for (const item of pinMeshesRef.current) {
          item.mesh.position.y =
            item.baseY + Math.sin(elapsed * 2.3 + item.phase) * 0.065;
          item.mesh.rotation.y = elapsed * 1.05 + item.phase;
        }
      }

      if (targetCameraPosRef.current && targetLookAtRef.current) {
        camera.position.lerp(targetCameraPosRef.current, 0.1);
        controls.target.lerp(targetLookAtRef.current, 0.1);
        if (
          camera.position.distanceTo(targetCameraPosRef.current) < 0.04 &&
          controls.target.distanceTo(targetLookAtRef.current) < 0.04
        ) {
          camera.position.copy(targetCameraPosRef.current);
          controls.target.copy(targetLookAtRef.current);
          targetCameraPosRef.current = null;
          targetLookAtRef.current = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', stopLerp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener(
        'webglcontextlost',
        handleContextLost,
      );
      controls.dispose();
      envRT.dispose();
      roomEnv.dispose();
      pmrem.dispose();
      bgTexture.dispose();
      renderer.dispose();
      contentRootRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
    };
  }, [viewMode, webglFailed, theme, isStaff]);

  // Effect 2: Populate Architectural Cutaway Dollhouse & Real CC0 .glb Furniture
  useEffect(() => {
    if (viewMode !== '3d' || webglFailed) return;
    const contentRoot = contentRootRef.current;
    if (!contentRoot) return;

    let cancelled = false;
    contentRoot.clear();
    const interactiveMeshes: THREE.Object3D[] = [];
    const pinMeshes: { mesh: THREE.Object3D; baseY: number; phase: number }[] =
      [];
    const disposables: { dispose: () => void }[] = [];

    interactiveMeshesRef.current = interactiveMeshes;
    pinMeshesRef.current = pinMeshes;

    const { cx, cz, minX, maxX, minZ, maxZ, spanX, spanZ, radius } =
      planMetrics;

    // Subtle studio floor shadow-catcher & architectural plinth
    const shadowPlaneGeo = new THREE.PlaneGeometry(radius * 4.5, radius * 4.5);
    const shadowPlaneMat = new THREE.ShadowMaterial({
      opacity: isStaff ? 0.34 : 0.16,
    });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(cx, -0.14, cz);
    shadowPlane.receiveShadow = true;
    contentRoot.add(shadowPlane);
    disposables.push(shadowPlaneGeo, shadowPlaneMat);

    // Subtle architectural grid (clean & understated in staff mode; warm faint lines in customer)
    const gridSize = Math.ceil(Math.max(22, radius * 2.1));
    const gridHelper = new THREE.GridHelper(
      gridSize,
      gridSize,
      isStaff ? 0x253855 : 0xdfd4c3,
      isStaff ? 0x162238 : 0xeae1d3,
    );
    gridHelper.position.set(cx, -0.135, cz);
    contentRoot.add(gridHelper);
    disposables.push(gridHelper.geometry);
    if (Array.isArray(gridHelper.material)) {
      for (const m of gridHelper.material) disposables.push(m);
    } else {
      disposables.push(gridHelper.material);
    }

    // Two-tier architectural display plinth beneath the apartment
    const plinthBaseGeo = new THREE.BoxGeometry(
      spanX + 0.36,
      0.16,
      spanZ + 0.36,
    );
    const plinthBaseMat = new THREE.MeshStandardMaterial({
      color: isStaff ? 0x131f33 : 0xe3d6c4,
      roughness: 0.78,
      metalness: isStaff ? 0.15 : 0.03,
    });
    const plinthBase = new THREE.Mesh(plinthBaseGeo, plinthBaseMat);
    plinthBase.position.set(cx, -0.08, cz);
    plinthBase.receiveShadow = true;
    plinthBase.castShadow = true;
    contentRoot.add(plinthBase);
    disposables.push(plinthBaseGeo, plinthBaseMat);

    const plinthTrimGeo = new THREE.BoxGeometry(
      spanX + 0.42,
      0.035,
      spanZ + 0.42,
    );
    const plinthTrimMat = new THREE.MeshStandardMaterial({
      color: isStaff ? 0x253652 : 0xd3c2ab,
      roughness: 0.55,
      metalness: 0.12,
    });
    const plinthTrim = new THREE.Mesh(plinthTrimGeo, plinthTrimMat);
    plinthTrim.position.set(cx, -0.145, cz);
    plinthTrim.receiveShadow = true;
    contentRoot.add(plinthTrim);
    disposables.push(plinthTrimGeo, plinthTrimMat);

    const bounds = { minX, maxX, minZ, maxZ };
    const furniturePromises: Promise<{
      loadedCount: number;
      fallbackCount: number;
    }>[] = [];

    plan.rooms.forEach((room, roomIdx) => {
      const roomGroup = new THREE.Group();
      roomGroup.position.set(room.x, 0, room.z);

      const active = matchesLayer(room.phase, layerFilter);
      const isSelected = room.id === selectedRoomId;
      const phaseInfo = PHASE_META[room.phase] || PHASE_META.mep;
      const phaseHex = isStaff ? phaseInfo.staffHex : phaseInfo.customerHex;
      const phaseColorNum = isStaff
        ? phaseInfo.staffFloor
        : phaseInfo.customerFloor;

      // PBR Textured Floor Slab (Warm Oak / Porcelain Tile / Microcement / Deck)
      const floorStyle = getFloorStyleForRoom(room.room_type);
      const baseTex = getFloorTexture(floorStyle, isStaff);
      const floorTex = baseTex.clone();
      floorTex.needsUpdate = true;
      floorTex.repeat.set(
        Math.max(1, room.width / 2.2),
        Math.max(1, room.depth / 2.2),
      );
      disposables.push(floorTex);

      const floorW = Math.max(0.8, room.width - 0.04);
      const floorD = Math.max(0.8, room.depth - 0.04);
      const floorGeo = new THREE.BoxGeometry(floorW, FLOOR_SLAB_HEIGHT, floorD);
      const floorMat = new THREE.MeshStandardMaterial({
        map: floorTex,
        color: isSelected
          ? isStaff
            ? 0xdbeafe
            : 0xffffff
          : isStaff
            ? 0xd5deeb
            : 0xfbf8f4,
        roughness:
          floorStyle === 'porcelain'
            ? 0.42
            : floorStyle === 'microcement'
              ? 0.56
              : 0.72,
        metalness: floorStyle === 'porcelain' ? 0.08 : 0.02,
        transparent: !active,
        opacity: active ? 1 : 0.22,
        emissive: isSelected
          ? new THREE.Color(isStaff ? 0x1e3a8a : 0x9a4e24)
          : new THREE.Color(0x000000),
        emissiveIntensity: isSelected && active ? 0.1 : 0,
      });
      const floorMesh = new THREE.Mesh(floorGeo, floorMat);
      floorMesh.position.y = FLOOR_SLAB_HEIGHT / 2;
      floorMesh.receiveShadow = true;
      floorMesh.userData = { roomId: room.id };
      roomGroup.add(floorMesh);
      interactiveMeshes.push(floorMesh);
      disposables.push(floorGeo, floorMat);

      // Subtle Phase-Progress Perimeter Accent Rim & Embedded Floor Progress Bar
      const rimThickness = 0.065;
      const rimInset = 0.12;
      const rimW = Math.max(0.4, room.width - rimInset * 2);
      const rimD = Math.max(0.4, room.depth - rimInset * 2);
      const rimMat = new THREE.MeshStandardMaterial({
        color: phaseColorNum,
        emissive: new THREE.Color(phaseColorNum),
        emissiveIntensity: isSelected && active ? 0.48 : active ? 0.14 : 0.02,
        roughness: 0.35,
        metalness: 0.15,
        transparent: true,
        opacity: !active ? 0.14 : isSelected ? 0.95 : 0.52,
      });
      disposables.push(rimMat);

      const rimStrips: [number, number, number, number][] = [
        [rimW, rimThickness, 0, -rimD / 2],
        [rimW, rimThickness, 0, rimD / 2],
        [rimThickness, rimD, -rimW / 2, 0],
        [rimThickness, rimD, rimW / 2, 0],
      ];
      for (const [rw, rd, rx, rz] of rimStrips) {
        const sGeo = new THREE.BoxGeometry(rw, 0.008, rd);
        const sMesh = new THREE.Mesh(sGeo, rimMat);
        sMesh.position.set(rx, FLOOR_TOP_Y + 0.004, rz);
        roomGroup.add(sMesh);
        disposables.push(sGeo);
      }

      // Thin progress indicator bar along front floor edge
      const progRatio = Math.max(0.05, Math.min(1, room.progress_pct / 100));
      const progGeo = new THREE.BoxGeometry(rimW * progRatio, 0.012, 0.075);
      const progMat = new THREE.MeshStandardMaterial({
        color: phaseColorNum,
        emissive: new THREE.Color(phaseColorNum),
        emissiveIntensity: active ? 0.35 : 0.05,
        roughness: 0.3,
        transparent: !active,
        opacity: active ? 0.95 : 0.15,
      });
      const progMesh = new THREE.Mesh(progGeo, progMat);
      progMesh.position.set(
        -rimW / 2 + (rimW * progRatio) / 2,
        FLOOR_TOP_Y + 0.007,
        rimD / 2,
      );
      roomGroup.add(progMesh);
      disposables.push(progGeo, progMat);

      // Architectural Cutaway Walls, Doorways, Windows & Glass Balustrades
      const maxWallH = buildArchitecturalWalls(
        roomGroup,
        room,
        plan.rooms,
        bounds,
        isStaff,
        isSelected,
        active,
        interactiveMeshes,
        disposables,
      );

      // Architectural Interior Accents (Rugs, Frosted Shower Partition, Wardrobe, Mirror)
      addArchitecturalAccents(
        roomGroup,
        room,
        isStaff,
        active,
        interactiveMeshes,
        disposables,
      );

      // Async CC0 .glb Furniture Staging (Cached + Graceful Fallback)
      const furnitureGroup = new THREE.Group();
      roomGroup.add(furnitureGroup);
      furniturePromises.push(
        populateRoomFurnitureAsync(
          furnitureGroup,
          room,
          isStaff,
          !active,
          interactiveMeshes,
          disposables,
          () => cancelled,
        ),
      );

      // Floating HiDPI Room Pill Badge
      const labelSprite = createLabelSprite(
        room.name,
        `${phaseInfo.short} · ${room.progress_pct}%`,
        phaseHex,
        isStaff,
        isSelected,
      );
      labelSprite.position.set(
        0,
        FLOOR_TOP_Y + maxWallH + (room.room_type === 'balcony' ? 0.72 : 0.52),
        0,
      );
      labelSprite.material.opacity = active ? 1 : 0.28;
      roomGroup.add(labelSprite);
      disposables.push(labelSprite.material);
      if (labelSprite.material.map) disposables.push(labelSprite.material.map);

      // Floating Architectural 3D Status / Risk / Change Pins
      room.pins.forEach((pin, pIdx) => {
        const pinMeta = PIN_META[pin.category] || PIN_META.checkpoint;
        const pinColor = new THREE.Color(pinMeta.hex);
        const pinGroup = new THREE.Group();

        // Clamp pin inside room footprint neatly
        const maxOffX = Math.max(0.25, room.width / 2 - 0.45);
        const maxOffZ = Math.max(0.25, room.depth / 2 - 0.45);
        const rawDx = Number.isFinite(pin.x) ? pin.x - room.x : 0;
        const rawDz = Number.isFinite(pin.z) ? pin.z - room.z : 0;
        const offsetX =
          Math.abs(rawDx) > 0.01
            ? Math.max(-maxOffX, Math.min(maxOffX, rawDx))
            : room.pins.length > 1
              ? (pIdx - (room.pins.length - 1) / 2) * 0.56
              : room.width * 0.24;
        const offsetZ =
          Math.abs(rawDz) > 0.01
            ? Math.max(-maxOffZ, Math.min(maxOffZ, rawDz))
            : -room.depth * 0.2;
        const baseY = FLOOR_TOP_Y + (room.room_type === 'balcony' ? 1.38 : 1.78);
        pinGroup.position.set(offsetX, baseY, offsetZ);

        const headGeo = new THREE.OctahedronGeometry(0.16, 0);
        const headMat = new THREE.MeshStandardMaterial({
          color: pinColor,
          emissive: pinColor,
          emissiveIntensity: active ? 0.5 : 0.08,
          roughness: 0.2,
          metalness: 0.25,
          transparent: !active,
          opacity: active ? 1 : 0.22,
        });
        const head = new THREE.Mesh(headGeo, headMat);
        head.userData = { roomId: room.id, pinId: pin.id };
        pinGroup.add(head);
        interactiveMeshes.push(head);
        disposables.push(headGeo, headMat);

        const ringGeo = new THREE.RingGeometry(0.21, 0.27, 28);
        const ringMat = new THREE.MeshBasicMaterial({
          color: pinColor,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: active ? 0.78 : 0.14,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = -0.22;
        pinGroup.add(ring);
        disposables.push(ringGeo, ringMat);

        // Delicate vertical beacon stem
        const stemGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.45, 8);
        const stemMat = new THREE.MeshBasicMaterial({
          color: pinColor,
          transparent: true,
          opacity: active ? 0.42 : 0.1,
        });
        const stem = new THREE.Mesh(stemGeo, stemMat);
        stem.position.y = -0.45;
        pinGroup.add(stem);
        disposables.push(stemGeo, stemMat);

        roomGroup.add(pinGroup);
        pinMeshes.push({
          mesh: pinGroup,
          baseY,
          phase: roomIdx * 0.9 + pIdx * 1.4,
        });
      });

      contentRoot.add(roomGroup);
    });

    setGlbStatus('loading');
    void Promise.all(furniturePromises).then((results) => {
      if (cancelled) return;
      const totalLoaded = results.reduce((s, r) => s + r.loadedCount, 0);
      const totalFallback = results.reduce((s, r) => s + r.fallbackCount, 0);
      setGlbStatus(
        totalLoaded > 0 && totalFallback === 0
          ? 'ready'
          : totalLoaded > 0
            ? 'ready'
            : 'fallback',
      );
    });

    return () => {
      cancelled = true;
      contentRoot.clear();
      interactiveMeshesRef.current = [];
      pinMeshesRef.current = [];
      for (const d of disposables) {
        d.dispose();
      }
    };
  }, [
    plan,
    planMetrics,
    isStaff,
    layerFilter,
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

  const renderPinIcon = (pin: SpatialPin) => {
    if (pin.category === 'risk') return <AlertOutlined aria-hidden="true" />;
    if (pin.category === 'change')
      return <SwapOutlined aria-hidden="true" />;
    if (pin.category === 'checkpoint')
      return <CheckCircleOutlined aria-hidden="true" />;
    return <ExclamationCircleOutlined aria-hidden="true" />;
  };

  return (
    <div
      className={`spatial-twin-shell ${isStaff ? 'is-staff' : 'is-customer'}`}
      data-testid="spatial-twin-3d"
    >
      {/* Top KPI & Control Bar */}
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
                onClick={() =>
                  setCameraSignal((s) => ({ preset: 'iso', seq: s.seq + 1 }))
                }
              >
                等轴测 3D
              </Button>
              <Button
                size="small"
                icon={<BorderOutlined aria-hidden="true" />}
                onClick={() =>
                  setCameraSignal((s) => ({ preset: 'top', seq: s.seq + 1 }))
                }
              >
                顶视平面
              </Button>
              <Button
                size="small"
                icon={<AimOutlined aria-hidden="true" />}
                onClick={() =>
                  setCameraSignal((s) => ({ preset: 'reset', seq: s.seq + 1 }))
                }
              >
                重置视角
              </Button>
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

      {/* Phase Layer Filter Bar + Quick Room Chips */}
      <div className="spatial-twin-toolbar">
        <div className="spatial-layer-filter">
          <span className="spatial-toolbar-label">
            <EyeOutlined aria-hidden="true" /> 施工图层
          </span>
          <Segmented
            size="small"
            aria-label="施工阶段图层筛选"
            value={layerFilter}
            onChange={(v) => setLayerFilter(v as LayerFilter)}
            options={LAYER_OPTIONS}
          />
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
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Stage + Architectural Inspector */}
      <div className="spatial-twin-body">
        <div className="spatial-viewport-card">
          {viewMode === '3d' && !webglFailed ? (
            <div
              ref={mountRef}
              className="spatial-canvas-host"
              aria-label="Three.js 3D 装修空间画布"
            />
          ) : (
            <Interactive2DFloorplan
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
              {glbStatus === 'loading'
                ? '正在加载 PBR 实景家具模型…'
                : glbStatus === 'ready'
                  ? 'PBR 实景家具 · 拖拽旋转 · 点击房间聚焦'
                  : '几何兼容模式 · 拖拽旋转 · 点击房间聚焦'}
            </div>
          )}
          <div className="spatial-viewport-legend">
            {Object.entries(PHASE_META).map(([key, meta]) => (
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

        {/* Architectural Side Inspector */}
        <aside className="spatial-inspector-card" aria-label="空间详情检查器">
          {selectedRoom ? (
            <>
              <div className="spatial-inspector-head">
                <div>
                  <span className="spatial-inspector-type">
                    {ROOM_TYPE_LABELS[selectedRoom.room_type] ||
                      selectedRoom.room_type}{' '}
                    · {selectedRoom.width.toFixed(1)}×
                    {selectedRoom.depth.toFixed(1)}m
                  </span>
                  <h4>{selectedRoom.name}</h4>
                </div>
                <Tag
                  color={
                    (PHASE_META[selectedRoom.phase] || PHASE_META.mep).tagColor
                  }
                >
                  {(PHASE_META[selectedRoom.phase] || PHASE_META.mep).label}
                </Tag>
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

              {editable && isStaff ? (
                <div className="spatial-inspector-editor">
                  <div className="spatial-editor-field">
                    <label htmlFor={`phase-${selectedRoom.id}`}>
                      施工阶段
                    </label>
                    <Select
                      id={`phase-${selectedRoom.id}`}
                      size="small"
                      virtual={false}
                      style={{ width: '100%' }}
                      value={selectedRoom.phase}
                      options={PHASE_OPTIONS}
                      onChange={(phase) =>
                        updateSelectedRoom({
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
                      <label htmlFor={`pct-${selectedRoom.id}`}>
                        空间进度
                      </label>
                      <span>{selectedRoom.progress_pct}%</span>
                    </div>
                    <Slider
                      id={`pct-${selectedRoom.id}`}
                      min={0}
                      max={100}
                      step={5}
                      value={selectedRoom.progress_pct}
                      onChange={(v) => updateSelectedRoom({ progress_pct: v })}
                    />
                  </div>
                  <div className="spatial-editor-field">
                    <label htmlFor={`note-${selectedRoom.id}`}>
                      主材与工艺说明
                    </label>
                    <Input.TextArea
                      id={`note-${selectedRoom.id}`}
                      rows={2}
                      value={selectedRoom.material_note}
                      onChange={(e) =>
                        updateSelectedRoom({ material_note: e.target.value })
                      }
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
                      onClick={() => void handleSave()}
                    >
                      {dirty ? '保存空间沙盘并同步业主' : '当前已是最新状态'}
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
                  <span>空间标记与待确认事项</span>
                  <Badge
                    count={selectedRoom.pins.length}
                    color={isStaff ? '#2563EB' : '#C26D3D'}
                    showZero
                  />
                </div>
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
          ) : null}
        </aside>
      </div>
    </div>
  );
}
