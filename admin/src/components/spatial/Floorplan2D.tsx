/**
 * Interactive Architectural 2D Floorplan (SVG)
 *
 * Architectural furniture symbol rendering, wall-snap drag & millimeter ruler
 * adapted from wy51ai/floorplan-3d (MIT License, Copyright (c) 2026 wuyi;
 * see admin/LICENSE.floorplan-3d) and synced to RenoFlow DESIGN.md tokens.
 */

import { Button, Segmented, Space, Switch } from 'antd';
import { useMemo, useRef, useState } from 'react';
import type { SpatialPlan, SpatialRoom } from '@/services/api';
import { COLORS } from '@/theme/tokens';
import { getRoomFurniturePlan } from './glbLoader';
import {
  type LayerFilter,
  matchesLayer,
  type ModelId,
  PHASE_META,
  PIN_META,
  type SpatialTwinTheme,
  wallPairKey,
} from './types';

export interface Floorplan2DProps {
  plan: SpatialPlan;
  theme: SpatialTwinTheme;
  layerFilter: LayerFilter;
  selectedRoomId: string;
  activeFloor?: number;
  editable?: boolean;
  selectedItem?: { roomId: string; itemId: string; name: string } | null;
  onSelectRoom: (roomId: string) => void;
  onSelectFurniture?: (
    selection: { roomId: string; itemId: string; name: string } | null,
  ) => void;
  onMoveFurniture?: (move: {
    roomId: string;
    itemId: string;
    x: number;
    z: number;
  }) => void;
  onRotateFurniture?: (roomId: string, itemId: string, deltaRad?: number) => void;
  onResizeRoom?: (resize: {
    roomId: string;
    x: number;
    z: number;
    width: number;
    depth: number;
  }) => void;
  onToggleDemolishWall?: (pairKey: string, label: string) => void;
  onLoadBearingAttempt?: () => void;
}

type Tool2D = 'select' | 'measure' | 'demolish';

interface InteriorPartitionSegment {
  pairKey: string;
  label: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  horizontal: boolean;
}

interface ExteriorWallSegment {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

function renderFurnitureSymbol(
  modelId: ModelId,
  w: number,
  d: number,
  _isStaff: boolean,
  isSelected: boolean,
) {
  const x = -w / 2;
  const y = -d / 2;
  const stroke = isSelected ? '#0071E3' : COLORS.inkSecondary;
  const fill = '#FFFFFF';
  const fillSoft = COLORS.surfaceRecessed;
  const sw = isSelected ? 1.8 : 1.1;

  switch (modelId) {
    case 'bed_double': {
      const headH = Math.max(4, d * 0.08);
      const pilH = Math.max(7, d * 0.17);
      const pilW = Math.max(8, (w - 10) / 2);
      return (
        <>
          <rect x={x} y={y} width={w} height={d} rx={3} fill={fill} stroke={stroke} strokeWidth={sw} />
          <rect x={x} y={y} width={w} height={headH} rx={2} fill={stroke} fillOpacity={0.35} />
          <rect x={x + 3} y={y + headH + 3} width={pilW} height={pilH} rx={3} fill={fillSoft} stroke={stroke} strokeWidth={0.8} />
          <rect x={x + w - 3 - pilW} y={y + headH + 3} width={pilW} height={pilH} rx={3} fill={fillSoft} stroke={stroke} strokeWidth={0.8} />
          <line x1={x + 2} y1={y + d * 0.45} x2={x + w - 2} y2={y + d * 0.45} stroke={stroke} strokeWidth={0.8} strokeDasharray="3 2" />
        </>
      );
    }
    case 'sofa':
    case 'armchair': {
      const backD = d * 0.24;
      const armW = Math.min(8, w * 0.14);
      const seats = modelId === 'armchair' ? 1 : w > 95 ? 3 : 2;
      const seatW = (w - armW * 2) / seats;
      return (
        <>
          <rect x={x} y={y} width={w} height={d} rx={4} fill={fill} stroke={stroke} strokeWidth={sw} />
          <rect x={x} y={y} width={w} height={backD} rx={2} fill={fillSoft} stroke={stroke} strokeWidth={0.8} />
          <rect x={x} y={y} width={armW} height={d} rx={2} fill={fillSoft} stroke={stroke} strokeWidth={0.8} />
          <rect x={x + w - armW} y={y} width={armW} height={d} rx={2} fill={fillSoft} stroke={stroke} strokeWidth={0.8} />
          {Array.from({ length: seats }).map((_, i) => (
            <rect
              key={i}
              x={x + armW + i * seatW + 1}
              y={y + backD + 1}
              width={Math.max(4, seatW - 2)}
              height={Math.max(4, d - backD - 3)}
              rx={2}
              fill="none"
              stroke={stroke}
              strokeWidth={0.75}
            />
          ))}
        </>
      );
    }
    case 'kitchen_stove': {
      const r = Math.min(w, d) * 0.22;
      return (
        <>
          <rect x={x} y={y} width={w} height={d} rx={2} fill={COLORS.graphiteInk} fillOpacity={0.85} stroke={stroke} strokeWidth={sw} />
          <circle cx={-w * 0.24} cy={0} r={r} fill="none" stroke="#E4E4E7" strokeWidth={1} />
          <circle cx={w * 0.24} cy={0} r={r} fill="none" stroke="#E4E4E7" strokeWidth={1} />
        </>
      );
    }
    case 'kitchen_sink':
      return (
        <>
          <rect x={x} y={y} width={w} height={d} rx={2} fill={fill} stroke={stroke} strokeWidth={sw} />
          <rect x={x + 3} y={y + 4} width={w * 0.42} height={d - 8} rx={3} fill={fillSoft} stroke={stroke} strokeWidth={0.8} />
          <rect x={x + w * 0.54} y={y + 4} width={w * 0.42 - 3} height={d - 8} rx={3} fill={fillSoft} stroke={stroke} strokeWidth={0.8} />
        </>
      );
    case 'toilet':
      return (
        <>
          <rect x={x + 2} y={y} width={w - 4} height={d * 0.3} rx={2} fill={fill} stroke={stroke} strokeWidth={sw} />
          <ellipse cx={0} cy={y + d * 0.64} rx={w * 0.44} ry={d * 0.34} fill={fill} stroke={stroke} strokeWidth={sw} />
        </>
      );
    case 'bathroom_sink':
      return (
        <>
          <rect x={x} y={y} width={w} height={d} rx={2} fill={fill} stroke={stroke} strokeWidth={sw} />
          <ellipse cx={0} cy={y + d * 0.56} rx={Math.min(w * 0.32, 14)} ry={d * 0.28} fill={fillSoft} stroke={stroke} strokeWidth={0.85} />
        </>
      );
    case 'bathtub':
      return (
        <>
          <rect x={x} y={y} width={w} height={d} rx={4} fill={fill} stroke={stroke} strokeWidth={sw} />
          <rect x={x + 4} y={y + 4} width={Math.max(4, w - 8)} height={Math.max(4, d - 8)} rx={Math.min(w, d) * 0.3} fill={fillSoft} stroke={stroke} strokeWidth={0.85} />
        </>
      );
    case 'washer':
      return (
        <>
          <rect x={x} y={y} width={w} height={d} rx={3} fill={fill} stroke={stroke} strokeWidth={sw} />
          <circle cx={0} cy={2} r={Math.min(w, d) * 0.3} fill={fillSoft} stroke={stroke} strokeWidth={0.9} />
        </>
      );
    case 'plant':
    case 'plant_small': {
      const r = Math.min(w, d) * 0.48;
      return (
        <>
          <circle cx={0} cy={0} r={r} fill="#1F6F4A" fillOpacity={0.28} stroke="#1F6F4A" strokeWidth={sw} />
          <circle cx={0} cy={0} r={r * 0.35} fill="#1F6F4A" fillOpacity={0.5} />
        </>
      );
    }
    case 'floor_lamp':
      return (
        <>
          <circle cx={0} cy={0} r={Math.min(w, d) * 0.48} fill="#FEF6EC" stroke="#9A5B13" strokeWidth={sw} />
          <circle cx={0} cy={0} r={2.5} fill="#9A5B13" />
        </>
      );
    case 'desk':
      return (
        <>
          <rect x={x} y={y} width={w} height={d} rx={2} fill={fill} stroke={stroke} strokeWidth={sw} />
          <rect x={-w * 0.22} y={y + 3} width={w * 0.44} height={3} fill={stroke} />
        </>
      );
    default:
      return (
        <>
          <rect x={x} y={y} width={w} height={d} rx={2.5} fill={fill} stroke={stroke} strokeWidth={sw} />
          <line x1={x + 3} y1={y + d - 3} x2={x + w - 3} y2={y + 3} stroke={stroke} strokeWidth={0.6} strokeOpacity={0.4} />
        </>
      );
  }
}

export default function Floorplan2D({
  plan,
  theme,
  layerFilter,
  selectedRoomId,
  activeFloor = 1,
  editable = false,
  selectedItem = null,
  onSelectRoom,
  onSelectFurniture,
  onMoveFurniture,
  onRotateFurniture,
  onResizeRoom,
  onToggleDemolishWall,
  onLoadBearingAttempt,
}: Floorplan2DProps) {
  const isStaff = theme === 'staff';
  const [tool, setTool] = useState<Tool2D>('select');
  const [wallSnap, setWallSnap] = useState(true);
  const [hoveredWallKey, setHoveredWallKey] = useState<string | null>(null);
  const [resizePreview, setResizePreview] = useState<{
    roomId: string;
    x: number;
    z: number;
    width: number;
    depth: number;
  } | null>(null);
  const [measurePts, setMeasurePts] = useState<
    { x: number; z: number }[]
  >([]);
  const [measureHover, setMeasureHover] = useState<{
    x: number;
    z: number;
  } | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    roomId: string;
    itemId: string;
    x: number;
    z: number;
  } | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const resizeStateRef = useRef<{
    room: SpatialRoom;
    edge: 'east' | 'west' | 'north' | 'south';
    moved: boolean;
  } | null>(null);
  const dragStateRef = useRef<{
    room: SpatialRoom;
    itemId: string;
    w: number;
    d: number;
    offsetX: number;
    offsetZ: number;
    moved: boolean;
  } | null>(null);

  const floorRooms = useMemo(() => {
    const filtered = plan.rooms.filter((r) => (r.floor_level || 1) === activeFloor);
    return filtered.length ? filtered : plan.rooms;
  }, [plan.rooms, activeFloor]);

  const floorDoors = useMemo(() => {
    const roomIdSet = new Set(floorRooms.map((r) => r.id));
    return (plan.doors || []).filter(
      (d) =>
        (d.floor_level || 1) === activeFloor &&
        (roomIdSet.has(d.from_room_id) || roomIdSet.has(d.to_room_id)),
    );
  }, [plan.doors, activeFloor, floorRooms]);

  const bounds = useMemo(() => {
    if (!floorRooms.length) {
      return { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
    }
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const r of floorRooms) {
      minX = Math.min(minX, r.x - r.width / 2);
      maxX = Math.max(maxX, r.x + r.width / 2);
      minZ = Math.min(minZ, r.z - r.depth / 2);
      maxZ = Math.max(maxZ, r.z + r.depth / 2);
    }
    return {
      minX: minX - 0.9,
      maxX: maxX + 0.9,
      minZ: minZ - 0.9,
      maxZ: maxZ + 0.9,
    };
  }, [floorRooms]);

  const scale = 60; // 60px per meter
  const viewW = Math.max(420, (bounds.maxX - bounds.minX) * scale);
  const viewH = Math.max(300, (bounds.maxZ - bounds.minZ) * scale);

  const demolishedSet = useMemo(
    () => new Set(plan.demolished_walls || []),
    [plan.demolished_walls],
  );

  // Derive shared non-load-bearing interior partition walls and exterior load-bearing walls
  const { interiorWalls, exteriorWalls } = useMemo(() => {
    const interiors: InteriorPartitionSegment[] = [];
    const seenPairs = new Set<string>();
    const rooms = floorRooms;

    for (let i = 0; i < rooms.length; i++) {
      const a = rooms[i];
      if (a.room_type === 'balcony') continue;
      const ax0 = a.x - a.width / 2;
      const ax1 = a.x + a.width / 2;
      const az0 = a.z - a.depth / 2;
      const az1 = a.z + a.depth / 2;
      for (let j = i + 1; j < rooms.length; j++) {
        const b = rooms[j];
        if (b.room_type === 'balcony') continue;
        const bx0 = b.x - b.width / 2;
        const bx1 = b.x + b.width / 2;
        const bz0 = b.z - b.depth / 2;
        const bz1 = b.z + b.depth / 2;
        const key = wallPairKey(a.id, b.id);
        if (seenPairs.has(key)) continue;

        const zOverlapStart = Math.max(az0, bz0);
        const zOverlapEnd = Math.min(az1, bz1);
        if (zOverlapEnd - zOverlapStart >= 0.4) {
          if (Math.abs(ax1 - bx0) <= 0.14) {
            seenPairs.add(key);
            interiors.push({
              pairKey: key,
              label: `${a.name} ↔ ${b.name}`,
              x1: (ax1 + bx0) / 2,
              z1: zOverlapStart,
              x2: (ax1 + bx0) / 2,
              z2: zOverlapEnd,
              horizontal: false,
            });
            continue;
          }
          if (Math.abs(bx1 - ax0) <= 0.14) {
            seenPairs.add(key);
            interiors.push({
              pairKey: key,
              label: `${a.name} ↔ ${b.name}`,
              x1: (bx1 + ax0) / 2,
              z1: zOverlapStart,
              x2: (bx1 + ax0) / 2,
              z2: zOverlapEnd,
              horizontal: false,
            });
            continue;
          }
        }

        const xOverlapStart = Math.max(ax0, bx0);
        const xOverlapEnd = Math.min(ax1, bx1);
        if (xOverlapEnd - xOverlapStart >= 0.4) {
          if (Math.abs(az1 - bz0) <= 0.14) {
            seenPairs.add(key);
            interiors.push({
              pairKey: key,
              label: `${a.name} ↔ ${b.name}`,
              x1: xOverlapStart,
              z1: (az1 + bz0) / 2,
              x2: xOverlapEnd,
              z2: (az1 + bz0) / 2,
              horizontal: true,
            });
            continue;
          }
          if (Math.abs(bz1 - az0) <= 0.14) {
            seenPairs.add(key);
            interiors.push({
              pairKey: key,
              label: `${a.name} ↔ ${b.name}`,
              x1: xOverlapStart,
              z1: (bz1 + az0) / 2,
              x2: xOverlapEnd,
              z2: (bz1 + az0) / 2,
              horizontal: true,
            });
          }
        }
      }
    }

    // Exterior perimeter walls (outermost structural boundary of indoor rooms, excluding balcony)
    let rawMinX = Number.POSITIVE_INFINITY;
    let rawMaxX = Number.NEGATIVE_INFINITY;
    let rawMinZ = Number.POSITIVE_INFINITY;
    let rawMaxZ = Number.NEGATIVE_INFINITY;
    for (const r of rooms) {
      if (r.room_type === 'balcony') continue;
      rawMinX = Math.min(rawMinX, r.x - r.width / 2);
      rawMaxX = Math.max(rawMaxX, r.x + r.width / 2);
      rawMinZ = Math.min(rawMinZ, r.z - r.depth / 2);
      rawMaxZ = Math.max(rawMaxZ, r.z + r.depth / 2);
    }
    const exteriors: ExteriorWallSegment[] = [];
    for (const r of rooms) {
      if (r.room_type === 'balcony') continue;
      const x0 = r.x - r.width / 2;
      const x1 = r.x + r.width / 2;
      const z0 = r.z - r.depth / 2;
      const z1 = r.z + r.depth / 2;
      if (Math.abs(z0 - rawMinZ) <= 0.14) {
        exteriors.push({ id: `${r.id}-n`, x1: x0, z1: z0, x2: x1, z2: z0 });
      }
      if (Math.abs(x0 - rawMinX) <= 0.14) {
        exteriors.push({ id: `${r.id}-w`, x1: x0, z1: z0, x2: x0, z2: z1 });
      }
      if (Math.abs(x1 - rawMaxX) <= 0.14) {
        exteriors.push({ id: `${r.id}-e`, x1: x1, z1: z0, x2: x1, z2: z1 });
      }
      if (Math.abs(z1 - rawMaxZ) <= 0.14) {
        const bordersBalcony = rooms.some(
          (b) =>
            b.room_type === 'balcony' &&
            Math.abs(b.z - b.depth / 2 - z1) <= 0.14 &&
            Math.min(x1, b.x + b.width / 2) - Math.max(x0, b.x - b.width / 2) >=
              0.4,
        );
        if (!bordersBalcony) {
          exteriors.push({ id: `${r.id}-s`, x1: x0, z1: z1, x2: x1, z2: z1 });
        }
      }
    }
    return { interiorWalls: interiors, exteriorWalls: exteriors };
  }, [floorRooms]);

  const clientToWorld = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, z: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, z: 0 };
    const local = pt.matrixTransform(ctm.inverse());
    return {
      x: local.x / scale + bounds.minX,
      z: local.y / scale + bounds.minZ,
    };
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'measure' && measurePts.length === 1) {
      const world = clientToWorld(e.clientX, e.clientY);
      const start = measurePts[0];
      if (e.shiftKey) {
        if (Math.abs(world.x - start.x) >= Math.abs(world.z - start.z)) {
          world.z = start.z;
        } else {
          world.x = start.x;
        }
      }
      setMeasureHover(world);
      return;
    }

    const rsz = resizeStateRef.current;
    if (rsz) {
      const world = clientToWorld(e.clientX, e.clientY);
      const { room, edge } = rsz;
      const snap = (v: number) => Math.round(v * 10) / 10;
      const x0 = room.x - room.width / 2;
      const x1 = room.x + room.width / 2;
      const z0 = room.z - room.depth / 2;
      const z1 = room.z + room.depth / 2;
      let nx0 = x0;
      let nx1 = x1;
      let nz0 = z0;
      let nz1 = z1;
      if (edge === 'east') nx1 = Math.max(x0 + 1.4, Math.min(x0 + 12, snap(world.x)));
      if (edge === 'west') nx0 = Math.min(x1 - 1.4, Math.max(x1 - 12, snap(world.x)));
      if (edge === 'south') nz1 = Math.max(z0 + 1.4, Math.min(z0 + 12, snap(world.z)));
      if (edge === 'north') nz0 = Math.min(z1 - 1.4, Math.max(z1 - 12, snap(world.z)));
      rsz.moved = true;
      setResizePreview({
        roomId: room.id,
        x: Number(((nx0 + nx1) / 2).toFixed(2)),
        z: Number(((nz0 + nz1) / 2).toFixed(2)),
        width: Number((nx1 - nx0).toFixed(2)),
        depth: Number((nz1 - nz0).toFixed(2)),
      });
      return;
    }

    const drag = dragStateRef.current;
    if (!drag) return;
    const world = clientToWorld(e.clientX, e.clientY);
    const { room, w, d, offsetX, offsetZ } = drag;
    const halfW = Math.max(0.2, room.width / 2 - w / 2 - 0.1);
    const halfD = Math.max(0.2, room.depth / 2 - d / 2 - 0.1);
    let nx = Math.max(-halfW, Math.min(halfW, world.x - room.x - offsetX));
    let nz = Math.max(-halfD, Math.min(halfD, world.z - room.z - offsetZ));
    if (wallSnap) {
      if (Math.abs(nx - halfW) < 0.14) nx = halfW;
      if (Math.abs(nx + halfW) < 0.14) nx = -halfW;
      if (Math.abs(nz - halfD) < 0.14) nz = halfD;
      if (Math.abs(nz + halfD) < 0.14) nz = -halfD;
    }
    drag.moved = true;
    setDragPreview({
      roomId: room.id,
      itemId: drag.itemId,
      x: Number(nx.toFixed(2)),
      z: Number(nz.toFixed(2)),
    });
  };

  const handleSvgPointerUp = () => {
    const rsz = resizeStateRef.current;
    if (rsz) {
      resizeStateRef.current = null;
      if (rsz.moved && resizePreview) {
        onResizeRoom?.(resizePreview);
      }
      setResizePreview(null);
      return;
    }
    const drag = dragStateRef.current;
    if (!drag) return;
    dragStateRef.current = null;
    if (drag.moved && dragPreview) {
      // Persist in canonical WORLD coordinates (dragPreview holds room-local coords for live preview)
      onMoveFurniture?.({
        roomId: dragPreview.roomId,
        itemId: dragPreview.itemId,
        x: Number((drag.room.x + dragPreview.x).toFixed(2)),
        z: Number((drag.room.z + dragPreview.z).toFixed(2)),
      });
    }
    setDragPreview(null);
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool !== 'measure') return;
    const world = clientToWorld(e.clientX, e.clientY);
    if (measurePts.length === 0 || measurePts.length >= 2) {
      setMeasurePts([world]);
      setMeasureHover(world);
    } else {
      const start = measurePts[0];
      const end = { ...world };
      if (e.shiftKey) {
        if (Math.abs(end.x - start.x) >= Math.abs(end.z - start.z)) {
          end.z = start.z;
        } else {
          end.x = start.x;
        }
      }
      setMeasurePts([start, end]);
      setMeasureHover(null);
    }
  };

  const activeMeasureEnd =
    measurePts.length === 2 ? measurePts[1] : measureHover;
  const measureDistM =
    measurePts.length >= 1 && activeMeasureEnd
      ? Math.hypot(
          activeMeasureEnd.x - measurePts[0].x,
          activeMeasureEnd.z - measurePts[0].z,
        )
      : 0;

  return (
    <div
      className={`spatial-svg-stage ${isStaff ? 'is-staff' : 'is-customer'}`}
      role="region"
      aria-label="户型平面交互沙盘"
    >
      <div className="spatial-2d-topbar">
        <Space size={8} wrap>
          <Segmented
            size="small"
            aria-label="2D 平面工具切换"
            value={tool}
            onChange={(v) => {
              setTool(v as Tool2D);
              setMeasurePts([]);
              setMeasureHover(null);
            }}
            options={
              editable
                ? [
                    { label: '选择 / 拖拽', value: 'select' },
                    { label: '拆改隔墙', value: 'demolish' },
                    { label: '毫米测距', value: 'measure' },
                  ]
                : [
                    { label: '选择查看', value: 'select' },
                    { label: '毫米测距', value: 'measure' },
                  ]
            }
          />
          {editable && tool === 'select' && (
            <label className="spatial-2d-snap-toggle">
              <Switch size="small" checked={wallSnap} onChange={setWallSnap} />
              <span>贴墙吸附</span>
            </label>
          )}
          {tool === 'measure' && measurePts.length > 0 && (
            <Button
              size="small"
              onClick={() => {
                setMeasurePts([]);
                setMeasureHover(null);
              }}
            >
              清除测距
            </Button>
          )}
        </Space>
        <div className="spatial-2d-hint">
          {tool === 'measure'
            ? measureDistM > 0
              ? `实测距离：${Math.round(measureDistM * 1000).toLocaleString()} mm (${measureDistM.toFixed(2)} m)，Shift 锁定正交`
              : '在平面图上点击两点测量毫米净距（按住 Shift 锁定水平/垂直）'
            : tool === 'demolish'
              ? `点击室内非承重隔墙即可打通或恢复（外圈粗黑墙为承重保护，已拆改 ${demolishedSet.size} 面）`
              : selectedItem && editable
                ? `已选「${selectedItem.name}」，拖动物件调整位置，点击按钮或按 R 旋转 90°`
                : editable
                  ? '点击房间切换，拖动家具自动贴墙吸附并同步至 3D'
                  : '点击任意房间查看施工进度与家具清单'}
        </div>
        {editable && selectedItem && tool === 'select' && onRotateFurniture && (
          <Button
            size="small"
            onClick={() =>
              onRotateFurniture(selectedItem.roomId, selectedItem.itemId, Math.PI / 2)
            }
          >
            旋转 90°
          </Button>
        )}
      </div>

      <svg
        ref={svgRef}
        role="application"
        aria-label="2D 建筑平面画布"
        viewBox={`0 0 ${viewW} ${viewH}`}
        className="spatial-svg-canvas"
        preserveAspectRatio="xMidYMid meet"
        style={{ cursor: tool === 'measure' ? 'crosshair' : 'default' }}
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onPointerLeave={handleSvgPointerUp}
      >
        <defs>
          <pattern
            id={`grid-${theme}`}
            width={scale * 0.5}
            height={scale * 0.5}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${scale * 0.5} 0 L 0 0 0 ${scale * 0.5}`}
              fill="none"
              stroke="rgba(29, 29, 31, 0.065)"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width={viewW} height={viewH} fill={`url(#grid-${theme})`} />

        {floorRooms.map((room) => {
          const isResizing = resizePreview && resizePreview.roomId === room.id;
          const effX = isResizing ? resizePreview.x : room.x;
          const effZ = isResizing ? resizePreview.z : room.z;
          const effW = isResizing ? resizePreview.width : room.width;
          const effD = isResizing ? resizePreview.depth : room.depth;
          const rx = (effX - effW / 2 - bounds.minX) * scale;
          const ry = (effZ - effD / 2 - bounds.minZ) * scale;
          const rw = effW * scale;
          const rh = effD * scale;
          const isSelected = room.id === selectedRoomId;
          const active = matchesLayer(room.phase, layerFilter);
          const phaseInfo = PHASE_META[room.phase] || PHASE_META.mep;
          const fillHex = phaseInfo.customerHex;
          const furnSpecs = getRoomFurniturePlan(room);

          return (
            <g
              key={room.id}
              onClick={() =>
                onSelectRoom(tool === 'select' ? room.id : selectedRoomId)
              }
              style={{
                cursor: tool === 'measure' ? 'crosshair' : 'pointer',
                opacity: active ? 1 : 0.28,
                transition: 'opacity 0.2s ease',
              }}
            >
              <rect
                x={rx + 2}
                y={ry + 2}
                width={Math.max(20, rw - 4)}
                height={Math.max(20, rh - 4)}
                rx={6}
                fill={fillHex}
                fillOpacity={isSelected ? 0.16 : 0.07}
                stroke={
                  isSelected
                    ? isStaff
                      ? '#0071E3'
                      : COLORS.vermilion
                    : 'rgba(29, 29, 31, 0.24)'
                }
                strokeWidth={isSelected ? 2.6 : 1.4}
              />

              {/* Architectural top-down furniture symbols */}
              {furnSpecs.map((spec, idx) => {
                const isDraggingThis =
                  dragPreview &&
                  spec.catalogItemId &&
                  dragPreview.roomId === room.id &&
                  dragPreview.itemId === spec.catalogItemId;
                const fxLocal = isDraggingThis ? dragPreview.x : spec.x;
                const fzLocal = isDraggingThis ? dragPreview.z : spec.z;
                const cx = (room.x + fxLocal - bounds.minX) * scale;
                const cy = (room.z + fzLocal - bounds.minZ) * scale;
                const fw = Math.max(12, spec.width * scale);
                const fd = Math.max(
                  10,
                  (spec.fallbackSize?.[2] ?? spec.width * 0.72) * scale,
                );
                const rotDeg = -((spec.rotY || 0) * 180) / Math.PI;
                const isItemSel = Boolean(
                  selectedItem &&
                    spec.catalogItemId &&
                    selectedItem.roomId === room.id &&
                    selectedItem.itemId === spec.catalogItemId,
                );
                const canDrag =
                  editable && tool === 'select' && Boolean(spec.catalogItemId);

                return (
                  <g
                    key={`${room.id}-${spec.catalogItemId || spec.modelId}-${idx}`}
                    transform={`translate(${cx}, ${cy}) rotate(${rotDeg})`}
                    style={{ cursor: canDrag ? 'move' : 'inherit' }}
                    onPointerDown={(ev) => {
                      if (!canDrag || !spec.catalogItemId) return;
                      ev.stopPropagation();
                      const world = clientToWorld(ev.clientX, ev.clientY);
                      onSelectRoom(room.id);
                      onSelectFurniture?.({
                        roomId: room.id,
                        itemId: spec.catalogItemId,
                        name: spec.itemName || spec.modelId,
                      });
                      dragStateRef.current = {
                        room,
                        itemId: spec.catalogItemId,
                        w: spec.width,
                        d: spec.fallbackSize?.[2] ?? spec.width * 0.72,
                        offsetX: world.x - (room.x + fxLocal),
                        offsetZ: world.z - (room.z + fzLocal),
                        moved: false,
                      };
                    }}
                  >
                    {renderFurnitureSymbol(
                      spec.modelId,
                      fw,
                      fd,
                      isStaff,
                      isItemSel,
                    )}
                    {isItemSel && (
                      <rect
                        x={-fw / 2 - 4}
                        y={-fd / 2 - 4}
                        width={fw + 8}
                        height={fd + 8}
                        rx={4}
                        fill="none"
                        stroke={COLORS.vermilion}
                        strokeWidth={1.6}
                        strokeDasharray="4 3"
                      />
                    )}
                    <title>{spec.itemName || spec.modelId}</title>
                  </g>
                );
              })}

              {/* Architectural 2D Staircase Symbol (Duplex / Villa) */}
              {room.has_stairs && (() => {
                const stW = 0.98 * scale;
                const stL = Math.min(2.65, Math.max(1.9, effD * 0.56)) * scale;
                const sx = rx + 0.38 * scale;
                const sy = ry + rh - stL - 0.45 * scale;
                const steps = 10;
                return (
                  <g style={{ pointerEvents: 'none' }}>
                    <rect
                      x={sx}
                      y={sy}
                      width={stW}
                      height={stL}
                      rx={3}
                      fill="#FAF6F0"
                      stroke="#8B6E4E"
                      strokeWidth={1.3}
                    />
                    {Array.from({ length: steps - 1 }).map((_, idx) => {
                      const ty = sy + ((idx + 1) * stL) / steps;
                      return (
                        <line
                          key={idx}
                          x1={sx}
                          y1={ty}
                          x2={sx + stW}
                          y2={ty}
                          stroke="#B89B7A"
                          strokeWidth={0.9}
                        />
                      );
                    })}
                    <line
                      x1={sx + stW / 2}
                      y1={sy + stL - 8}
                      x2={sx + stW / 2}
                      y2={sy + 10}
                      stroke="#0071E3"
                      strokeWidth={1.5}
                    />
                    <text
                      x={sx + stW / 2}
                      y={sy + stL / 2 + 4}
                      textAnchor="middle"
                      fill="#0071E3"
                      fontSize="9.5"
                      fontWeight="700"
                    >
                      楼梯 ↑
                    </text>
                  </g>
                );
              })()}

              {/* Room architectural label & millimeter dimensions */}
              <g style={{ pointerEvents: 'none' }}>
                <rect
                  x={rx + rw / 2 - Math.min(rw - 12, rw < 175 ? 64 : 88)}
                  y={ry + rh / 2 - 20}
                  width={Math.min(rw - 12, rw < 175 ? 64 : 88) * 2}
                  height={36}
                  rx={6}
                  fill="rgba(255, 255, 255, 0.9)"
                  stroke="rgba(29, 29, 31, 0.08)"
                  strokeWidth={1}
                />
                <text
                  x={rx + rw / 2}
                  y={ry + rh / 2 - 4}
                  textAnchor="middle"
                  fill={COLORS.graphiteInk}
                  fontSize={rw < 175 ? '12' : '13'}
                  fontWeight="700"
                >
                  {room.name}
                </text>
                <text
                  x={rx + rw / 2}
                  y={ry + rh / 2 + 10}
                  textAnchor="middle"
                  fill={COLORS.inkMuted}
                  fontSize={rw < 175 ? '9.5' : '10.5'}
                  fontWeight="500"
                >
                  {rw < 175
                    ? `${Math.round(effW * 1000)}×${Math.round(effD * 1000)}mm`
                    : `${Math.round(effW * 1000)}×${Math.round(effD * 1000)}mm · ${(effW * effD).toFixed(1)}㎡`}
                </text>
              </g>

              {/* Draggable 2D Wall-Edge Resize Handles (when selected & editable) */}
              {isSelected && editable && tool === 'select' && onResizeRoom && (
                <g data-testid="room-resize-handles">
                  {(
                    [
                      { edge: 'east', cx: rx + rw, cy: ry + rh / 2, w: 8, h: 24, cur: 'ew-resize' },
                      { edge: 'west', cx: rx, cy: ry + rh / 2, w: 8, h: 24, cur: 'ew-resize' },
                      { edge: 'south', cx: rx + rw / 2, cy: ry + rh, w: 24, h: 8, cur: 'ns-resize' },
                      { edge: 'north', cx: rx + rw / 2, cy: ry, w: 24, h: 8, cur: 'ns-resize' },
                    ] as const
                  ).map((h) => (
                    <rect
                      key={h.edge}
                      x={h.cx - h.w / 2}
                      y={h.cy - h.h / 2}
                      width={h.w}
                      height={h.h}
                      rx={3}
                      fill={COLORS.vermilion}
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                      style={{ cursor: h.cur }}
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        resizeStateRef.current = {
                          room,
                          edge: h.edge,
                          moved: false,
                        };
                      }}
                    >
                      <title>拖动调整「{room.name}」毫米尺寸（100mm 步进吸附）</title>
                    </rect>
                  ))}
                </g>
              )}

              {room.pins.map((pin, idx) => {
                const pinMeta = PIN_META[pin.category] || PIN_META.checkpoint;
                const px = rx + rw - 16 - idx * 16;
                const py = ry + rh - 16;
                return (
                  <g key={pin.id}>
                    <circle
                      cx={px}
                      cy={py}
                      r={6.5}
                      fill={pinMeta.hex}
                      stroke={COLORS.surfaceWhite}
                      strokeWidth={1.8}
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

        {/* Exterior Load-Bearing Walls (protected structural perimeter) */}
        {exteriorWalls.map((wall) => {
          const sx1 = (wall.x1 - bounds.minX) * scale;
          const sy1 = (wall.z1 - bounds.minZ) * scale;
          const sx2 = (wall.x2 - bounds.minX) * scale;
          const sy2 = (wall.z2 - bounds.minZ) * scale;
          return (
            <g
              key={wall.id}
              style={{
                cursor: tool === 'demolish' ? 'not-allowed' : 'default',
              }}
              onPointerDown={(ev) => {
                if (tool !== 'demolish') return;
                ev.stopPropagation();
                onLoadBearingAttempt?.();
              }}
            >
              <line
                x1={sx1}
                y1={sy1}
                x2={sx2}
                y2={sy2}
                stroke={COLORS.graphiteInk}
                strokeWidth={tool === 'demolish' ? 6.5 : 4.5}
                strokeLinecap="square"
              />
              {tool === 'demolish' && (
                <line
                  x1={sx1}
                  y1={sy1}
                  x2={sx2}
                  y2={sy2}
                  stroke="transparent"
                  strokeWidth={16}
                />
              )}
              <title>外墙承重结构（受保护，严禁拆除）</title>
            </g>
          );
        })}

        {/* Shared Non-Load-Bearing Interior Partitions (Demolish / Open-Plan Toggle) */}
        {interiorWalls.map((wall) => {
          const sx1 = (wall.x1 - bounds.minX) * scale;
          const sy1 = (wall.z1 - bounds.minZ) * scale;
          const sx2 = (wall.x2 - bounds.minX) * scale;
          const sy2 = (wall.z2 - bounds.minZ) * scale;
          const mx = (sx1 + sx2) / 2;
          const my = (sy1 + sy2) / 2;
          const isDemolished = demolishedSet.has(wall.pairKey);
          const isHovered = hoveredWallKey === wall.pairKey;
          const isInteractive = editable && tool === 'demolish';

          if (!isDemolished && !isInteractive) return null;

          return (
            <g
              key={wall.pairKey}
              style={{ cursor: isInteractive ? 'pointer' : 'default' }}
              onPointerEnter={() => isInteractive && setHoveredWallKey(wall.pairKey)}
              onPointerLeave={() =>
                hoveredWallKey === wall.pairKey && setHoveredWallKey(null)
              }
              onPointerDown={(ev) => {
                if (!isInteractive) return;
                ev.stopPropagation();
                onToggleDemolishWall?.(wall.pairKey, wall.label);
              }}
            >
              {/* Wide hit target for comfortable clicking */}
              {isInteractive && (
                <line
                  x1={sx1}
                  y1={sy1}
                  x2={sx2}
                  y2={sy2}
                  stroke="transparent"
                  strokeWidth={18}
                />
              )}
              <line
                x1={sx1}
                y1={sy1}
                x2={sx2}
                y2={sy2}
                stroke={
                  isDemolished
                    ? COLORS.vermilion
                    : isHovered
                      ? COLORS.vermilion
                      : '#52525B'
                }
                strokeWidth={isDemolished ? 3.2 : isHovered ? 5.5 : 4}
                strokeDasharray={isDemolished ? '7 5' : undefined}
                strokeLinecap="round"
              />
              {(isDemolished || isHovered) && (
                <g transform={`translate(${mx}, ${my})`} style={{ pointerEvents: 'none' }}>
                  <rect
                    x={-30}
                    y={-10}
                    width={60}
                    height={20}
                    rx={4}
                    fill={isDemolished ? COLORS.vermilion : COLORS.graphiteInk}
                  />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize="10"
                    fontWeight="600"
                  >
                    {isDemolished ? '开放打通' : '可拆隔墙'}
                  </text>
                </g>
              )}
              <title>
                {isDemolished
                  ? `已拆改打通：${wall.label}（拆改模式下点击恢复隔墙）`
                  : `非承重隔墙：${wall.label}（点击打通为开放式空间）`}
              </title>
            </g>
          );
        })}

        {/* Architectural 2D Doors (Entry Door + Hinged Swing Arcs + Sliding Glass Tracks) */}
        {floorDoors.map((door) => {
          const sx = (door.x - bounds.minX) * scale;
          const sy = (door.z - bounds.minZ) * scale;
          const dw = (door.width_m || 0.9) * scale;
          const isHoriz = door.wall_axis === 'x';
          const swingDir = door.swing_dir ?? 1;
          const hingeMin = (door.hinge_side ?? -1) <= 0;
          const isEntry = door.kind === 'entry';
          const isSliding = door.kind === 'sliding';
          const doorColor = isEntry ? '#0071E3' : isSliding ? '#0284C7' : '#9A6B3F';

          if (isSliding) {
            return (
              <g key={door.id} style={{ pointerEvents: 'none' }}>
                {isHoriz ? (
                  <>
                    <line x1={sx - dw / 2} y1={sy} x2={sx + dw / 2} y2={sy} stroke="#FAFAFB" strokeWidth={7} />
                    <line x1={sx - dw / 2} y1={sy - 2.2} x2={sx + dw * 0.08} y2={sy - 2.2} stroke={doorColor} strokeWidth={2.4} />
                    <line x1={sx - dw * 0.08} y1={sy + 2.2} x2={sx + dw / 2} y2={sy + 2.2} stroke={doorColor} strokeWidth={2.4} />
                  </>
                ) : (
                  <>
                    <line x1={sx} y1={sy - dw / 2} x2={sx} y2={sy + dw / 2} stroke="#FAFAFB" strokeWidth={7} />
                    <line x1={sx - 2.2} y1={sy - dw / 2} x2={sx - 2.2} y2={sy + dw * 0.08} stroke={doorColor} strokeWidth={2.4} />
                    <line x1={sx + 2.2} y1={sy - dw * 0.08} x2={sx + 2.2} y2={sy + dw / 2} stroke={doorColor} strokeWidth={2.4} />
                  </>
                )}
                <title>{door.label || '推拉门'}</title>
              </g>
            );
          }

          const leafR = Math.min(dw, 58);
          let hx = sx;
          let hy = sy;
          let tipX = sx;
          let tipY = sy;
          let arcEndX = sx;
          let arcEndY = sy;
          let sweepFlag = 1;

          if (isHoriz) {
            hx = hingeMin ? sx - dw / 2 : sx + dw / 2;
            hy = sy;
            tipX = hx;
            tipY = sy + swingDir * leafR;
            arcEndX = hingeMin ? sx - dw / 2 + leafR : sx + dw / 2 - leafR;
            arcEndY = sy;
            sweepFlag = (hingeMin ? swingDir > 0 : swingDir < 0) ? 0 : 1;
          } else {
            hx = sx;
            hy = hingeMin ? sy - dw / 2 : sy + dw / 2;
            tipX = sx + swingDir * leafR;
            tipY = hy;
            arcEndX = sx;
            arcEndY = hingeMin ? sy - dw / 2 + leafR : sy + dw / 2 - leafR;
            sweepFlag = (hingeMin ? swingDir > 0 : swingDir < 0) ? 1 : 0;
          }

          return (
            <g key={door.id} style={{ pointerEvents: 'none' }}>
              {isHoriz ? (
                <line x1={sx - dw / 2} y1={sy} x2={sx + dw / 2} y2={sy} stroke="#FAFAFB" strokeWidth={7} />
              ) : (
                <line x1={sx} y1={sy - dw / 2} x2={sx} y2={sy + dw / 2} stroke="#FAFAFB" strokeWidth={7} />
              )}
              <path
                d={`M ${tipX} ${tipY} A ${leafR} ${leafR} 0 0 ${sweepFlag} ${arcEndX} ${arcEndY}`}
                fill={isEntry ? 'rgba(0, 113, 227, 0.08)' : 'rgba(154, 107, 63, 0.07)'}
                stroke={doorColor}
                strokeWidth={1.1}
                strokeDasharray="3 2.5"
              />
              <line
                x1={hx}
                y1={hy}
                x2={tipX}
                y2={tipY}
                stroke={doorColor}
                strokeWidth={isEntry ? 3.2 : 2.4}
                strokeLinecap="round"
              />
              {isEntry && (
                <g transform={`translate(${sx + (isHoriz ? 0 : swingDir * -26)}, ${sy + (isHoriz ? swingDir * -16 : 0)})`}>
                  <rect x={-18} y={-9} width={36} height={18} rx={9} fill="#0071E3" />
                  <text x={0} y={3.5} textAnchor="middle" fill="#FFFFFF" fontSize="9.5" fontWeight="700">
                    入户
                  </text>
                </g>
              )}
              <title>{door.label || '平开门'}</title>
            </g>
          );
        })}

        {/* Interactive Millimeter Measurement Overlay */}
        {measurePts.length >= 1 && activeMeasureEnd && (
          <g style={{ pointerEvents: 'none' }}>
            <line
              x1={(measurePts[0].x - bounds.minX) * scale}
              y1={(measurePts[0].z - bounds.minZ) * scale}
              x2={(activeMeasureEnd.x - bounds.minX) * scale}
              y2={(activeMeasureEnd.z - bounds.minZ) * scale}
              stroke={COLORS.vermilion}
              strokeWidth={2}
              strokeDasharray="6 4"
            />
            <circle
              cx={(measurePts[0].x - bounds.minX) * scale}
              cy={(measurePts[0].z - bounds.minZ) * scale}
              r={4.5}
              fill={COLORS.vermilion}
            />
            <circle
              cx={(activeMeasureEnd.x - bounds.minX) * scale}
              cy={(activeMeasureEnd.z - bounds.minZ) * scale}
              r={4.5}
              fill={COLORS.vermilion}
            />
            {measureDistM > 0.05 && (
              <g
                transform={`translate(${
                  (((measurePts[0].x + activeMeasureEnd.x) / 2) - bounds.minX) *
                  scale
                }, ${
                  (((measurePts[0].z + activeMeasureEnd.z) / 2) - bounds.minZ) *
                    scale -
                  14
                })`}
              >
                <rect
                  x={-44}
                  y={-12}
                  width={88}
                  height={22}
                  rx={4}
                  fill={COLORS.graphiteInk}
                />
                <text
                  x={0}
                  y={3}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="11.5"
                  fontWeight="600"
                >
                  {Math.round(measureDistM * 1000)} mm
                </text>
              </g>
            )}
          </g>
        )}
      </svg>
    </div>
  );
}
