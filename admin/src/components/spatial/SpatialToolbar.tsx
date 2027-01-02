import {
  ExperimentOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  MoonOutlined,
  SunOutlined,
} from '@ant-design/icons';
import { Button, Segmented, Slider } from 'antd';
import type { SpatialRoom } from '@/services/api';
import {
  LAYER_OPTIONS,
  type LayerFilter,
  PHASE_META,
  VIEW_LAYER_OPTIONS,
  type ViewLayerMode,
  type WallMode,
} from './types';

function formatSunHour(hour: number): string {
  const h = Math.floor(hour);
  const m = Math.round((hour - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface SpatialToolbarProps {
  rooms: SpatialRoom[];
  selectedRoomId?: string;
  isStaff: boolean;
  viewMode: '3d' | '2d';
  webglFailed: boolean;
  viewLayer: ViewLayerMode;
  layerFilter: LayerFilter;
  wallMode: WallMode;
  sunHour: number;
  nightMode: boolean;
  showLabels?: boolean;
  showControls?: boolean;
  roomIssueCount: (roomId: string) => number;
  setViewLayer: (v: ViewLayerMode) => void;
  setLayerFilter: (v: LayerFilter) => void;
  setWallMode: (v: WallMode) => void;
  setSunHour: (v: number) => void;
  setNightMode: (updater: (prev: boolean) => boolean) => void;
  setShowLabels?: (updater: (prev: boolean) => boolean) => void;
  selectRoomWithFocus: (roomId: string) => void;
}

export default function SpatialToolbar({
  rooms,
  selectedRoomId,
  isStaff,
  viewMode,
  webglFailed,
  viewLayer,
  layerFilter,
  wallMode,
  sunHour,
  nightMode,
  showLabels = true,
  showControls = true,
  roomIssueCount,
  setViewLayer,
  setLayerFilter,
  setWallMode,
  setSunHour,
  setNightMode,
  setShowLabels,
  selectRoomWithFocus,
}: SpatialToolbarProps) {
  return (
    <div className={`spatial-twin-toolbar ${showControls ? '' : 'is-compact'}`}>
      {showControls && (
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
              {setShowLabels && (
                <Button
                  size="small"
                  data-testid="toggle-3d-labels-btn"
                  type={showLabels ? 'default' : 'primary'}
                  icon={
                    showLabels ? (
                      <EyeOutlined aria-hidden="true" />
                    ) : (
                      <EyeInvisibleOutlined aria-hidden="true" />
                    )
                  }
                  onClick={() => setShowLabels((v) => !v)}
                >
                  {showLabels ? '隐藏标签' : '纯净实景'}
                </Button>
              )}
            </div>
          </>
        )}
      </div>
      )}
      <div
        className="spatial-room-pills"
        role="tablist"
        aria-label="快速定位房间"
      >
        {rooms.map((room) => {
          const pInfo = PHASE_META[room.phase] || PHASE_META.mep;
          const active = room.id === selectedRoomId;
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
  );
}
