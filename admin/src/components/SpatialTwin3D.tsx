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
    staffFloor: 0x334155,
    staffHex: '#475569',
    customerFloor: 0xd9c5b2,
    customerHex: '#B6896B',
    tagColor: 'default',
  },
  mep: {
    label: '水电布管',
    short: '水电',
    staffFloor: 0x1d4ed8,
    staffHex: '#2563EB',
    customerFloor: 0xd7b38c,
    customerHex: '#C26D3D',
    tagColor: 'blue',
  },
  waterproof: {
    label: '防水隐蔽',
    short: '防水',
    staffFloor: 0x0e7490,
    staffHex: '#0891B2',
    customerFloor: 0x89a89b,
    customerHex: '#3B7A6B',
    tagColor: 'cyan',
  },
  carpentry: {
    label: '泥木安装',
    short: '泥木',
    staffFloor: 0xb45309,
    staffHex: '#D97706',
    customerFloor: 0xd8a47f,
    customerHex: '#C87D28',
    tagColor: 'orange',
  },
  finishing: {
    label: '油漆软装',
    short: '收尾',
    staffFloor: 0x4338ca,
    staffHex: '#4F46E5',
    customerFloor: 0xc9936d,
    customerHex: '#A8582C',
    tagColor: 'purple',
  },
  done: {
    label: '完工验收',
    short: '完工',
    staffFloor: 0x047857,
    staffHex: '#059669',
    customerFloor: 0x4d8b78,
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

function matchesLayer(phase: SpatialPhase, layer: LayerFilter): boolean {
  if (layer === 'all') return true;
  if (layer === 'mep') return phase === 'demolition' || phase === 'mep';
  if (layer === 'waterproof') return phase === 'waterproof';
  if (layer === 'carpentry')
    return phase === 'carpentry' || phase === 'finishing';
  return phase === 'done';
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

  const rooms: SpatialRoom[] = [
    {
      id: 'living',
      name: '客厅 / 餐厅',
      room_type: 'living',
      x: -2.2,
      z: 0.4,
      width: 5.4,
      depth: 4.4,
      height: 2.8,
      area_sqm: 28.5,
      phase: basePct >= 80 ? 'finishing' : 'carpentry',
      progress_pct: Math.min(95, basePct + 12),
      material_note: '原木鱼骨拼地板 · 柔光奶油艺术漆 · 无主灯线性灯带',
      color_hint: '#E6DAC8',
      pins: [
        {
          id: 'pin-living-light',
          label: '无主灯磁吸轨道定位',
          category: 'checkpoint',
          severity: 'info',
          x: -2.2,
          y: 1.5,
          z: 0.4,
          detail: '吊顶龙骨与磁吸轨道预埋槽已完成复核，色温 3500K。',
        },
      ],
    },
    {
      id: 'kitchen',
      name: '厨房',
      room_type: 'kitchen',
      x: 2.6,
      z: -0.9,
      width: 3.4,
      depth: 2.8,
      height: 2.6,
      area_sqm: 9.5,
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
          x: 2.6,
          y: 1.45,
          z: -0.9,
          detail:
            pendingChange?.impact ||
            '岩板台面升级需确认色板与倒角工艺，避免影响橱柜复尺排期。',
        },
      ],
    },
    {
      id: 'bathroom',
      name: '主卫',
      room_type: 'bathroom',
      x: 2.6,
      z: 2.0,
      width: 3.4,
      depth: 2.4,
      height: 2.6,
      area_sqm: 6.2,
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
          x: 2.6,
          y: 1.5,
          z: 2.0,
          detail: '淋浴区刷高 1800mm，需完成 48 小时闭水试验并由楼下物业联合签字。',
        },
      ],
    },
    {
      id: 'master-bed',
      name: '主卧',
      room_type: 'bedroom',
      x: -2.8,
      z: -3.7,
      width: 4.2,
      depth: 3.4,
      height: 2.8,
      area_sqm: 16.8,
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
          x: -2.8,
          y: 1.4,
          z: -3.7,
          detail: 'ENF 级环保板材已锁定批次，预计下周进场安装。',
        },
      ],
    },
    {
      id: 'study',
      name: '次卧 / 书房',
      room_type: 'study',
      x: 1.8,
      z: -3.7,
      width: 4.2,
      depth: 3.4,
      height: 2.8,
      area_sqm: 14.2,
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
          x: 1.8,
          y: 1.35,
          z: -3.7,
          detail: '书桌下方预留五孔插座 4 组及千兆双网口。',
        },
      ],
    },
    {
      id: 'balcony',
      name: '生活阳台',
      room_type: 'balcony',
      x: -2.2,
      z: 3.55,
      width: 5.4,
      depth: 1.5,
      height: 2.7,
      area_sqm: 7.8,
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
          x: -2.2,
          y: 1.35,
          z: 3.55,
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

function createLabelSprite(
  title: string,
  subtitle: string,
  accentHex: string,
  isStaff: boolean,
  isSelected: boolean,
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const r = 18;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = isStaff
      ? isSelected
        ? 'rgba(30, 58, 95, 0.96)'
        : 'rgba(15, 23, 42, 0.86)'
      : isSelected
        ? 'rgba(194, 109, 61, 0.96)'
        : 'rgba(255, 253, 249, 0.94)';
    ctx.strokeStyle = isSelected
      ? isStaff
        ? '#60A5FA'
        : '#FFFDF9'
      : isStaff
        ? 'rgba(148, 163, 184, 0.35)'
        : 'rgba(194, 109, 61, 0.35)';
    ctx.lineWidth = isSelected ? 4 : 2;
    ctx.beginPath();
    ctx.roundRect(8, 8, canvas.width - 16, canvas.height - 16, r);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.arc(34, 48, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isStaff || isSelected ? '#FFFFFF' : '#2C241E';
    ctx.font =
      '600 26px "PingFang SC", "Noto Sans SC", -apple-system, sans-serif';
    ctx.fillText(title.slice(0, 10), 54, 45);

    ctx.fillStyle =
      isStaff || isSelected
        ? 'rgba(241, 245, 249, 0.86)'
        : 'rgba(107, 93, 82, 0.92)';
    ctx.font =
      '500 20px "JetBrains Mono", "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(subtitle.slice(0, 18), 54, 72);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.25, 0.68, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function addFurniture(
  group: THREE.Group,
  room: SpatialRoom,
  isStaff: boolean,
  dimmed: boolean,
) {
  const opacity = dimmed ? 0.22 : 0.94;
  const woodColor = isStaff ? 0x64748b : 0xc79f79;
  const fabricColor = isStaff ? 0x94a3b8 : 0xe8dfd3;
  const stoneColor = isStaff ? 0xcbd5e1 : 0xf2ece3;
  const accentColor = isStaff ? 0x3b82f6 : 0xc26d3d;
  const plantColor = isStaff ? 0x10b981 : 0x2e6f5e;

  const mkMat = (color: number, metalness = 0.08, roughness = 0.72) =>
    new THREE.MeshStandardMaterial({
      color,
      metalness,
      roughness,
      transparent: dimmed,
      opacity,
    });

  const maxW = Math.max(1.2, room.width - 0.65);
  const maxD = Math.max(1.1, room.depth - 0.65);

  const box = (
    w: number,
    h: number,
    d: number,
    px: number,
    py: number,
    pz: number,
    mat: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(px, py, pz);
    mesh.castShadow = !dimmed;
    mesh.receiveShadow = true;
    mesh.userData = { roomId: room.id };
    group.add(mesh);
  };

  if (room.room_type === 'living') {
    const sofaMat = mkMat(fabricColor, 0.02, 0.9);
    const woodMat = mkMat(woodColor, 0.08, 0.65);
    const cushionMat = mkMat(accentColor, 0.02, 0.85);
    const sw = Math.min(2.3, maxW * 0.56);
    const sd = Math.min(0.82, maxD * 0.26);
    // Rug
    box(sw + 0.5, 0.025, Math.min(2.1, maxD * 0.55), 0, 0.1, 0.1, mkMat(stoneColor, 0, 0.95));
    // Sofa base & back
    box(sw, 0.34, sd, -0.15, 0.27, -maxD * 0.24, sofaMat);
    box(sw, 0.62, 0.18, -0.15, 0.42, -maxD * 0.24 - sd / 2 + 0.09, sofaMat);
    // Chaise arm
    box(0.75, 0.34, sd * 1.45, -0.15 - sw / 2 + 0.38, 0.27, -maxD * 0.24 + sd * 0.22, sofaMat);
    // Throw pillow
    box(0.32, 0.22, 0.14, 0.45, 0.54, -maxD * 0.24 - 0.14, cushionMat);
    // Coffee table
    box(1.15, 0.26, 0.62, 0.05, 0.23, 0.22, woodMat);
    // TV console
    box(Math.min(2.2, maxW * 0.55), 0.36, 0.38, 0, 0.28, maxD * 0.36, woodMat);
  } else if (room.room_type === 'kitchen') {
    const cabMat = mkMat(woodColor, 0.1, 0.55);
    const topMat = mkMat(stoneColor, 0.18, 0.32);
    const wCounter = Math.min(maxW * 0.85, 2.5);
    const dCounter = Math.min(maxD * 0.78, 2.0);
    // L-shaped base + countertop
    box(wCounter, 0.76, 0.56, 0, 0.48, -dCounter / 2 + 0.28, cabMat);
    box(wCounter + 0.04, 0.06, 0.6, 0, 0.89, -dCounter / 2 + 0.28, topMat);
    box(0.56, 0.76, dCounter * 0.65, wCounter / 2 - 0.28, 0.48, 0.15, cabMat);
    box(0.6, 0.06, dCounter * 0.65 + 0.04, wCounter / 2 - 0.28, 0.89, 0.15, topMat);
    // Compact island / prep cart
    box(Math.min(1.05, maxW * 0.38), 0.78, 0.52, -0.42, 0.49, 0.38, topMat);
  } else if (room.room_type === 'bathroom') {
    const ceramicMat = mkMat(0xf8fafc, 0.12, 0.25);
    const vanityMat = mkMat(woodColor, 0.08, 0.58);
    const glassMat = new THREE.MeshStandardMaterial({
      color: isStaff ? 0x7dd3fc : 0xbbe0d4,
      transparent: true,
      opacity: dimmed ? 0.1 : 0.34,
      roughness: 0.15,
      metalness: 0.1,
    });
    // Vanity + basin
    box(Math.min(1.1, maxW * 0.42), 0.68, 0.46, -maxW * 0.22, 0.44, -maxD * 0.28, vanityMat);
    box(0.52, 0.1, 0.34, -maxW * 0.22, 0.83, -maxD * 0.28, ceramicMat);
    // Shower glass screen
    box(0.05, 1.28, Math.min(1.0, maxD * 0.52), maxW * 0.12, 0.74, -maxD * 0.1, glassMat);
    // Toilet silhouette
    box(0.38, 0.38, 0.56, -maxW * 0.24, 0.29, maxD * 0.24, ceramicMat);
  } else if (room.room_type === 'bedroom') {
    const bedFrame = mkMat(woodColor, 0.06, 0.7);
    const bedding = mkMat(fabricColor, 0.02, 0.92);
    const pillow = mkMat(accentColor, 0.02, 0.88);
    const bw = Math.min(1.85, maxW * 0.52);
    const bd = Math.min(2.05, maxD * 0.66);
    // Platform bed + headboard + duvet + pillows
    box(bw, 0.24, bd, 0.15, 0.22, 0.05, bedFrame);
    box(bw - 0.08, 0.2, bd - 0.1, 0.15, 0.42, 0.05, bedding);
    box(bw + 0.12, 0.78, 0.14, 0.15, 0.49, 0.05 - bd / 2, bedFrame);
    box(0.55, 0.14, 0.32, -0.2, 0.58, 0.05 - bd / 2 + 0.34, pillow);
    box(0.55, 0.14, 0.32, 0.5, 0.58, 0.05 - bd / 2 + 0.34, pillow);
    // Wardrobe
    box(0.52, 1.32, Math.min(1.9, maxD * 0.65), -maxW * 0.38, 0.76, 0, bedFrame);
  } else if (room.room_type === 'study') {
    const deskMat = mkMat(woodColor, 0.08, 0.6);
    const chairMat = mkMat(accentColor, 0.12, 0.7);
    box(Math.min(1.65, maxW * 0.48), 0.08, 0.62, 0, 0.68, -maxD * 0.22, deskMat);
    box(0.08, 0.64, 0.56, -0.68, 0.36, -maxD * 0.22, deskMat);
    box(0.08, 0.64, 0.56, 0.68, 0.36, -maxD * 0.22, deskMat);
    box(0.44, 0.42, 0.44, 0, 0.31, 0.24, chairMat);
    box(0.42, 1.25, Math.min(1.5, maxD * 0.52), maxW * 0.35, 0.72, 0, deskMat);
  } else if (room.room_type === 'balcony') {
    const washerMat = mkMat(0xf1f5f9, 0.16, 0.35);
    const planterMat = mkMat(plantColor, 0.04, 0.85);
    const potMat = mkMat(woodColor, 0.05, 0.75);
    // Washer-dryer stack
    box(0.64, 1.18, 0.62, maxW * 0.38, 0.69, 0, washerMat);
    // Potted greenery
    box(0.42, 0.32, 0.42, -maxW * 0.36, 0.26, 0.05, potMat);
    const foliage = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.32, 0),
      planterMat,
    );
    foliage.position.set(-maxW * 0.36, 0.62, 0.05);
    foliage.userData = { roomId: room.id };
    group.add(foliage);
  }
}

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
              {/* Room Label */}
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

              {/* Progress bar inside room */}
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
                width={(rw * 0.56 * Math.min(100, Math.max(0, room.progress_pct))) / 100}
                height={5}
                rx={2.5}
                fill={fillHex}
              />

              {/* Pins */}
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
  const [selectedRoomId, setSelectedRoomId] = useState<string>('living');
  const [layerFilter, setLayerFilter] = useState<LayerFilter>('all');
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [webglFailed, setWebglFailed] = useState(false);
  const [cameraSignal, setCameraSignal] = useState<{
    preset: CameraPreset;
    seq: number;
  }>({ preset: 'iso', seq: 0 });

  const mountRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const targetCameraPosRef = useRef<THREE.Vector3 | null>(null);
  const targetLookAtRef = useRef<THREE.Vector3 | null>(null);

  const planMetrics = useMemo(() => {
    if (!plan.rooms.length) {
      return { cx: 0, cz: 0, spanX: 11.6, spanZ: 11.2, radius: 11 };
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
    const spanX = Math.max(6, maxX - minX + 1.4);
    const spanZ = Math.max(6, maxZ - minZ + 1.4);
    const radius = Math.max(spanX, spanZ);
    return { cx, cz, spanX, spanZ, radius };
  }, [plan.rooms]);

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

  // Camera preset transitions
  useEffect(() => {
    if (!cameraSignal.seq) return;
    const { cx, cz, radius } = planMetrics;
    if (cameraSignal.preset === 'top') {
      targetCameraPosRef.current = new THREE.Vector3(
        cx,
        Math.max(13, radius * 1.45),
        cz + 0.01,
      );
      targetLookAtRef.current = new THREE.Vector3(cx, 0, cz);
    } else {
      targetCameraPosRef.current = new THREE.Vector3(
        cx + radius * 0.86,
        radius * 0.84,
        cz + radius * 0.94,
      );
      targetLookAtRef.current = new THREE.Vector3(cx, 0.35, cz);
    }
  }, [cameraSignal, planMetrics]);

  // Procedural Three.js 3D Engine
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
    const height = Math.max(340, container.clientHeight || 460);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isStaff ? 1.08 : 1.12;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglFailed(true);
      setViewMode('2d');
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isStaff ? 0x0d172a : 0xf6f0e6);
    scene.fog = new THREE.Fog(isStaff ? 0x0d172a : 0xf6f0e6, 20, 42);

    const { cx, cz, spanX, spanZ, radius } = planMetrics;
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 120);
    camera.position.set(
      cx + radius * 0.86,
      radius * 0.84,
      cz + radius * 0.94,
    );
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2.15;
    controls.minPolarAngle = 0.08;
    controls.minDistance = Math.max(5.5, radius * 0.55);
    controls.maxDistance = Math.max(24, radius * 2.4);
    controls.target.set(cx, 0.35, cz);
    controls.update();
    controlsRef.current = controls;

    // Stop camera lerp if user starts dragging
    const stopLerp = () => {
      targetCameraPosRef.current = null;
      targetLookAtRef.current = null;
    };
    controls.addEventListener('start', stopLerp);

    // Lighting — Architectural Slate vs Warm Sunlit Residential
    const hemiLight = new THREE.HemisphereLight(
      isStaff ? 0xcbd5e1 : 0xfff8ee,
      isStaff ? 0x1e293b : 0xd6c3ae,
      isStaff ? 0.9 : 1.05,
    );
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(
      isStaff ? 0xe0f2fe : 0xfff1dc,
      isStaff ? 1.15 : 1.3,
    );
    dirLight.position.set(11, 16, 9);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 36;
    const d = 10;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    dirLight.shadow.bias = -0.001;
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(
      isStaff ? 0x3b82f6 : 0xe5a77c,
      isStaff ? 0.42 : 0.35,
    );
    fillLight.position.set(-10, 8, -8);
    scene.add(fillLight);

    // Architectural baseplate & grid (auto-centered on plan bounds)
    const gridSize = Math.ceil(Math.max(24, radius * 2.1));
    const gridHelper = new THREE.GridHelper(
      gridSize,
      gridSize,
      isStaff ? 0x2563eb : 0xc26d3d,
      isStaff ? 0x1e293b : 0xe4d9c9,
    );
    gridHelper.position.set(cx, -0.06, cz);
    scene.add(gridHelper);

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(spanX, 0.16, spanZ),
      new THREE.MeshStandardMaterial({
        color: isStaff ? 0x162238 : 0xede3d5,
        roughness: 0.85,
        metalness: 0.06,
      }),
    );
    plinth.position.set(cx, -0.02, cz);
    plinth.receiveShadow = true;
    scene.add(plinth);

    const interactiveMeshes: THREE.Object3D[] = [];
    const pinMeshes: { mesh: THREE.Object3D; baseY: number; phase: number }[] =
      [];
    const disposables: { dispose: () => void }[] = [];

    const wallHeight = 1.28;
    const wallThickness = 0.09;

    plan.rooms.forEach((room, roomIdx) => {
      const roomGroup = new THREE.Group();
      roomGroup.position.set(room.x, 0, room.z);

      const active = matchesLayer(room.phase, layerFilter);
      const isSelected = room.id === selectedRoomId;
      const phaseInfo = PHASE_META[room.phase] || PHASE_META.mep;
      const floorColor = isStaff
        ? phaseInfo.staffFloor
        : phaseInfo.customerFloor;

      // Floor slab
      const floorGeo = new THREE.BoxGeometry(
        Math.max(0.8, room.width - 0.14),
        0.12,
        Math.max(0.8, room.depth - 0.14),
      );
      const floorMat = new THREE.MeshStandardMaterial({
        color: floorColor,
        roughness: isStaff ? 0.62 : 0.78,
        metalness: isStaff ? 0.14 : 0.04,
        transparent: !active,
        opacity: active ? (isSelected ? 1 : 0.88) : 0.2,
        emissive: isSelected
          ? new THREE.Color(isStaff ? 0x1d4ed8 : 0xc26d3d)
          : new THREE.Color(0x000000),
        emissiveIntensity: isSelected ? 0.24 : 0,
      });
      const floorMesh = new THREE.Mesh(floorGeo, floorMat);
      floorMesh.position.y = 0.06;
      floorMesh.receiveShadow = true;
      floorMesh.userData = { roomId: room.id };
      roomGroup.add(floorMesh);
      interactiveMeshes.push(floorMesh);
      disposables.push(floorGeo, floorMat);

      // Semi-translucent cutaway architectural walls (4 sides)
      const wallMat = new THREE.MeshStandardMaterial({
        color: isStaff
          ? isSelected
            ? 0x60a5fa
            : 0x94a3b8
          : isSelected
            ? 0xc26d3d
            : 0xfefbf6,
        transparent: true,
        opacity: !active ? 0.1 : isSelected ? 0.56 : isStaff ? 0.34 : 0.62,
        roughness: 0.45,
        metalness: isStaff ? 0.15 : 0.02,
      });
      disposables.push(wallMat);

      const h = room.room_type === 'balcony' ? 0.72 : wallHeight;
      const wallDefs: [number, number, number, number, number][] = [
        [room.width, h, wallThickness, 0, -room.depth / 2 + wallThickness / 2],
        [room.width, h, wallThickness, 0, room.depth / 2 - wallThickness / 2],
        [wallThickness, h, room.depth, -room.width / 2 + wallThickness / 2, 0],
        [wallThickness, h, room.depth, room.width / 2 - wallThickness / 2, 0],
      ];
      for (const [ww, wh, wd, wx, wz] of wallDefs) {
        const wGeo = new THREE.BoxGeometry(ww, wh, wd);
        const wMesh = new THREE.Mesh(wGeo, wallMat);
        wMesh.position.set(wx, wh / 2 + 0.08, wz);
        wMesh.castShadow = active;
        wMesh.receiveShadow = true;
        wMesh.userData = { roomId: room.id };
        roomGroup.add(wMesh);
        interactiveMeshes.push(wMesh);
        disposables.push(wGeo);
      }

      // Crisp architectural wireframe outline for selected or active room
      const outlineGeo = new THREE.EdgesGeometry(
        new THREE.BoxGeometry(room.width, h, room.depth),
      );
      const outlineMat = new THREE.LineBasicMaterial({
        color: isSelected
          ? isStaff
            ? 0x60a5fa
            : 0xc26d3d
          : isStaff
            ? 0x475569
            : 0xcbbba8,
        transparent: true,
        opacity: !active ? 0.16 : isSelected ? 0.95 : 0.48,
      });
      const outline = new THREE.LineSegments(outlineGeo, outlineMat);
      outline.position.y = h / 2 + 0.08;
      roomGroup.add(outline);
      disposables.push(outlineGeo, outlineMat);

      // Stylized low-poly architectural furniture
      addFurniture(roomGroup, room, isStaff, !active);

      // Floating Room Sprite Badge
      const labelSprite = createLabelSprite(
        room.name,
        `${phaseInfo.short} · ${room.progress_pct}%`,
        isStaff ? phaseInfo.staffHex : phaseInfo.customerHex,
        isStaff,
        isSelected,
      );
      labelSprite.position.set(0, h + 0.56, 0);
      labelSprite.material.opacity = active ? 1 : 0.3;
      roomGroup.add(labelSprite);
      disposables.push(labelSprite.material);
      if (labelSprite.material.map) disposables.push(labelSprite.material.map);

      // Floating 3D Status / Risk / Change Pins
      room.pins.forEach((pin, pIdx) => {
        const pinMeta = PIN_META[pin.category] || PIN_META.checkpoint;
        const pinColor = new THREE.Color(pinMeta.hex);
        const pinGroup = new THREE.Group();
        const offsetX =
          room.pins.length > 1
            ? (pIdx - (room.pins.length - 1) / 2) * 0.58
            : room.width * 0.26;
        const offsetZ = -room.depth * 0.24;
        const baseY = h + 0.22;
        pinGroup.position.set(offsetX, baseY, offsetZ);

        const headGeo = new THREE.OctahedronGeometry(0.18, 0);
        const headMat = new THREE.MeshStandardMaterial({
          color: pinColor,
          emissive: pinColor,
          emissiveIntensity: active ? 0.42 : 0.08,
          roughness: 0.25,
          metalness: 0.2,
          transparent: !active,
          opacity: active ? 1 : 0.25,
        });
        const head = new THREE.Mesh(headGeo, headMat);
        head.userData = { roomId: room.id, pinId: pin.id };
        pinGroup.add(head);
        interactiveMeshes.push(head);
        disposables.push(headGeo, headMat);

        const ringGeo = new THREE.RingGeometry(0.22, 0.28, 24);
        const ringMat = new THREE.MeshBasicMaterial({
          color: pinColor,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: active ? 0.72 : 0.14,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = -0.26;
        pinGroup.add(ring);
        disposables.push(ringGeo, ringMat);

        roomGroup.add(pinGroup);
        pinMeshes.push({
          mesh: pinGroup,
          baseY,
          phase: roomIdx * 0.9 + pIdx * 1.4,
        });
      });

      scene.add(roomGroup);
    });

    // Raycasting for click-to-select & hover cursor
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const getIntersections = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      return raycaster.intersectObjects(interactiveMeshes, false);
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const moved = Math.hypot(
        ev.clientX - pointerDownPos.x,
        ev.clientY - pointerDownPos.y,
      );
      if (moved > 6) return; // Dragging to orbit, not clicking
      const hits = getIntersections(ev);
      const roomId = hits[0]?.object?.userData?.roomId as string | undefined;
      if (roomId) setSelectedRoomId(roomId);
    };

    const onPointerMove = (ev: PointerEvent) => {
      const hits = getIntersections(ev);
      renderer.domElement.style.cursor = hits.length ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    // ResizeObserver for crisp responsive sizing
    const resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 10 || rect.height < 10) return;
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height);
    });
    resizeObserver.observe(container);

    // Animation loop
    const reduceMotion = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();

      if (!reduceMotion) {
        for (const item of pinMeshes) {
          item.mesh.position.y =
            item.baseY + Math.sin(elapsed * 2.4 + item.phase) * 0.08;
          item.mesh.rotation.y = elapsed * 1.1 + item.phase;
        }
      }

      if (targetCameraPosRef.current && targetLookAtRef.current) {
        camera.position.lerp(targetCameraPosRef.current, 0.12);
        controls.target.lerp(targetLookAtRef.current, 0.12);
        if (camera.position.distanceTo(targetCameraPosRef.current) < 0.05) {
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
      for (const d of disposables) {
        d.dispose();
      }
      renderer.dispose();
      cameraRef.current = null;
      controlsRef.current = null;
    };
  }, [
    plan,
    planMetrics,
    theme,
    isStaff,
    layerFilter,
    selectedRoomId,
    viewMode,
    webglFailed,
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
                {isStaff ? '3D 空间装修孪生沙盘' : '我的家 · 3D 施工沙盘'}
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
                ? '拖拽旋转 / 滚轮缩放 / 点击房间更新施工阶段并同步业主端'
                : '拖拽旋转查看每个房间当前施工阶段、用材备注与待确认点位'}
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
        <div className="spatial-room-pills" role="tablist" aria-label="快速定位房间">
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
                onClick={() => setSelectedRoomId(room.id)}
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
                  ? `WebGL 实时 3D · ${plan.rooms.length} 空间 · ${totalPins} 点位`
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
