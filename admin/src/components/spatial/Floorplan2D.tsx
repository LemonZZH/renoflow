import { useMemo } from 'react';
import type { SpatialPlan } from '@/services/api';
import { COLORS } from '@/theme/tokens';
import {
  type LayerFilter,
  matchesLayer,
  PHASE_META,
  PIN_META,
  type SpatialTwinTheme,
} from './types';

export interface Floorplan2DProps {
  plan: SpatialPlan;
  theme: SpatialTwinTheme;
  layerFilter: LayerFilter;
  selectedRoomId: string;
  onSelectRoom: (roomId: string) => void;
}

export default function Floorplan2D({
  plan,
  theme,
  layerFilter,
  selectedRoomId,
  onSelectRoom,
}: Floorplan2DProps) {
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
                      : COLORS.vermilion
                    : isStaff
                      ? 'rgba(203, 213, 225, 0.55)'
                      : 'rgba(82, 82, 91, 0.45)'
                }
                strokeWidth={isSelected ? 3.5 : 1.75}
              />
              <text
                x={rx + rw / 2}
                y={ry + rh / 2 - 8}
                textAnchor="middle"
                fill={isStaff ? '#F8FAFC' : COLORS.graphiteInk}
                fontSize="14"
                fontWeight="700"
              >
                {room.name}
              </text>
              <text
                x={rx + rw / 2}
                y={ry + rh / 2 + 11}
                textAnchor="middle"
                fill={isStaff ? '#CBD5E1' : COLORS.inkSecondary}
                fontSize="12"
                fontWeight="500"
              >
                {phaseInfo.short} {room.progress_pct}% / {room.area_sqm}㎡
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
                    : 'rgba(20, 20, 22, 0.10)'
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
                      stroke={isStaff ? '#0F172A' : COLORS.surfaceWhite}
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
