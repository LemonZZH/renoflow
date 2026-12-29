/**
 * Interactive Before/After Curtain Comparison Slider (3D Snapshot <-> AI Render)
 *
 * Inspired by Coohom / ReimagineHome / RoomGPT visual inspection flows:
 * uses compositor-only CSS clip-path and a native accessible range input for
 * smooth pointer, touch, and keyboard scrubbing.
 */
import { ColumnWidthOutlined } from '@ant-design/icons';
import { Skeleton } from 'antd';
import { useEffect, useState } from 'react';

export interface BeforeAfterCompareProps {
  beforeSrc: string;
  afterSrc: string;
  token: string;
  beforeLabel?: string;
  afterLabel?: string;
  height?: number;
}

function useAuthObjectUrl(src: string, token: string): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!src) {
      setUrl('');
      return;
    }
    if (src.startsWith('data:') || src.startsWith('blob:')) {
      setUrl(src);
      return;
    }
    let alive = true;
    let objUrl = '';
    fetch(src, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then((blob) => {
        if (!alive) return;
        objUrl = URL.createObjectURL(blob);
        setUrl(objUrl);
      })
      .catch(() => {
        if (alive) setUrl('');
      });
    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [src, token]);
  return url;
}

export default function BeforeAfterCompare({
  beforeSrc,
  afterSrc,
  token,
  beforeLabel = '3D 构图底图',
  afterLabel = '实景效果图',
  height = 260,
}: BeforeAfterCompareProps) {
  const [ratio, setRatio] = useState(50);
  const beforeUrl = useAuthObjectUrl(beforeSrc, token);
  const afterUrl = useAuthObjectUrl(afterSrc, token);

  if (!beforeUrl || !afterUrl) {
    return (
      <div className="studio-auth-image-placeholder" style={{ height }}>
        <Skeleton.Image active />
        <span>加载 3D 底图与实景对比视图…</span>
      </div>
    );
  }

  return (
    <div
      className="studio-compare-stage"
      data-testid="render-before-after-compare"
      style={{ height }}
    >
      <img
        src={afterUrl}
        alt={afterLabel}
        className="studio-compare-img"
        draggable={false}
      />
      <img
        src={beforeUrl}
        alt={beforeLabel}
        className="studio-compare-img is-before"
        style={{ clipPath: `inset(0 ${100 - ratio}% 0 0)` }}
        draggable={false}
      />

      <div
        className="studio-compare-divider"
        style={{ left: `${ratio}%` }}
        aria-hidden="true"
      >
        <span className="studio-compare-handle">
          <ColumnWidthOutlined />
        </span>
      </div>

      <span className="studio-compare-badge is-left">{beforeLabel}</span>
      <span className="studio-compare-badge is-right">{afterLabel}</span>

      <input
        type="range"
        min={0}
        max={100}
        value={ratio}
        aria-label="拖动对比 3D 构图底图与实景效果图"
        className="studio-compare-range"
        onChange={(e) => setRatio(Number(e.target.value))}
      />
    </div>
  );
}
