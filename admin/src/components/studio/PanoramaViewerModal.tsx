import {
  CompassOutlined,
  CompressOutlined,
  ExpandOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from '@ant-design/icons';
import { Button, Modal, Space, Spin, Tag } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { type RoomRender, renderImageUrl } from '@/services/api';

export interface PanoramaViewerModalProps {
  open: boolean;
  render: RoomRender | null;
  renders: RoomRender[];
  token: string;
  theme?: 'staff' | 'customer';
  onClose: () => void;
  onSelectRender: (render: RoomRender) => void;
}

const DEFAULT_FOV = 74;
const MIN_FOV = 42;
const MAX_FOV = 98;
const PERSPECTIVE_PHI_DEG = 122;
const PERSPECTIVE_THETA_DEG = 74;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeHeading(lon: number): number {
  const mod = ((Math.round(lon) % 360) + 360) % 360;
  return mod;
}

export default function PanoramaViewerModal({
  open,
  render,
  renders,
  token,
  theme = 'staff',
  onClose,
  onSelectRender,
}: PanoramaViewerModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hostEl, setHostEl] = useState<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const attachHost = useCallback((node: HTMLDivElement | null) => {
    hostRef.current = node;
    setHostEl(node);
  }, []);

  const is360 = render?.projection_mode === 'equirectangular_360';
  const prefersReducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [webglFailed, setWebglFailed] = useState(false);
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [autoRotate, setAutoRotate] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hud, setHud] = useState<{ heading: number; fov: number }>({
    heading: 0,
    fov: DEFAULT_FOV,
  });

  // View state refs so Three.js render loop runs at 60fps without React re-render churn.
  const lonRef = useRef(0);
  const latRef = useRef(0);
  const fovRef = useRef(DEFAULT_FOV);
  const targetLonRef = useRef(0);
  const targetLatRef = useRef(0);
  const targetFovRef = useRef(DEFAULT_FOV);
  const autoRotateRef = useRef(false);
  const is360Ref = useRef(is360);
  const isDraggingRef = useRef(false);
  const dragStartRef = useRef<{
    x: number;
    y: number;
    lon: number;
    lat: number;
  }>({ x: 0, y: 0, lon: 0, lat: 0 });
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);

  const viewableRenders = useMemo(
    () => renders.filter((r) => Boolean(r.has_image || r.image_url)),
    [renders],
  );

  useEffect(() => {
    is360Ref.current = is360;
    const nextAuto = is360 && !prefersReducedMotion;
    setAutoRotate(nextAuto);
    autoRotateRef.current = nextAuto;
    lonRef.current = 0;
    latRef.current = 0;
    fovRef.current = DEFAULT_FOV;
    targetLonRef.current = 0;
    targetLatRef.current = 0;
    targetFovRef.current = DEFAULT_FOV;
    setHud({ heading: 0, fov: DEFAULT_FOV });
  }, [render?.id, is360, prefersReducedMotion]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  const applyViewLimits = useCallback(
    (lon: number, lat: number, fov: number) => {
      const clampedFov = clamp(fov, MIN_FOV, MAX_FOV);
      if (is360Ref.current) {
        return {
          lon,
          lat: clamp(lat, -78, 78),
          fov: clampedFov,
        };
      }
      // Keep camera frustum safely inside the curved 122°x74° perspective surface.
      const aspect =
        hostRef.current && hostRef.current.clientHeight > 0
          ? hostRef.current.clientWidth / hostRef.current.clientHeight
          : 16 / 9;
      const vHalf = clampedFov / 2;
      const hHalf =
        (Math.atan(Math.tan(THREE.MathUtils.degToRad(vHalf)) * aspect) * 180) /
        Math.PI;
      const maxLon = Math.max(4, PERSPECTIVE_PHI_DEG / 2 - hHalf * 0.82);
      const maxLat = Math.max(3, PERSPECTIVE_THETA_DEG / 2 - vHalf * 0.82);
      return {
        lon: clamp(lon, -maxLon, maxLon),
        lat: clamp(lat, -maxLat, maxLat),
        fov: clampedFov,
      };
    },
    [],
  );

  const resetView = useCallback(() => {
    targetLonRef.current = 0;
    targetLatRef.current = 0;
    targetFovRef.current = DEFAULT_FOV;
    setHud({ heading: 0, fov: DEFAULT_FOV });
  }, []);

  const stepZoom = useCallback(
    (deltaFov: number) => {
      const next = applyViewLimits(
        targetLonRef.current,
        targetLatRef.current,
        targetFovRef.current + deltaFov,
      );
      targetLonRef.current = next.lon;
      targetLatRef.current = next.lat;
      targetFovRef.current = next.fov;
      setHud((prev) => ({ ...prev, fov: Math.round(next.fov) }));
    },
    [applyViewLimits],
  );

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in headless/sandboxed iframes.
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard navigation while modal is open
  useEffect(() => {
    if (!open || !render) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setAutoRotate(false);
        const n = applyViewLimits(
          targetLonRef.current - 12,
          targetLatRef.current,
          targetFovRef.current,
        );
        targetLonRef.current = n.lon;
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setAutoRotate(false);
        const n = applyViewLimits(
          targetLonRef.current + 12,
          targetLatRef.current,
          targetFovRef.current,
        );
        targetLonRef.current = n.lon;
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const n = applyViewLimits(
          targetLonRef.current,
          targetLatRef.current + 8,
          targetFovRef.current,
        );
        targetLatRef.current = n.lat;
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const n = applyViewLimits(
          targetLonRef.current,
          targetLatRef.current - 8,
          targetFovRef.current,
        );
        targetLatRef.current = n.lat;
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        stepZoom(-8);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        stepZoom(8);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        resetView();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, render, applyViewLimits, stepZoom, resetView]);

  // Mount Three.js spherical viewer whenever modal opens, host mounts, or selected render changes
  useEffect(() => {
    if (!open || !render || !hostEl) return;
    const host = hostEl;

    let cancelled = false;
    let rafId = 0;
    let objectUrl = '';
    let renderer: THREE.WebGLRenderer | null = null;
    let geometry: THREE.BufferGeometry | null = null;
    let material: THREE.MeshBasicMaterial | null = null;
    let texture: THREE.Texture | null = null;
    let resizeObserver: ResizeObserver | null = null;
    const ac = new AbortController();

    setLoading(true);
    setErrorMsg('');
    setWebglFailed(false);
    setFallbackUrl('');

    const run = async () => {
      try {
        const src = render.image_url || renderImageUrl(render.id);
        const res = await fetch(src, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: ac.signal,
        });
        if (!res.ok) {
          throw new Error(`图片加载失败（HTTP ${res.status}）`);
        }
        const blob = await res.blob();
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setFallbackUrl(objectUrl);

        try {
          renderer = new THREE.WebGLRenderer({
            antialias: true,
            preserveDrawingBuffer: true,
            powerPreference: 'high-performance',
          });
        } catch {
          setWebglFailed(true);
          setLoading(false);
          return;
        }

        // Wait a frame if AntD Modal animation hasn't laid out container width yet.
        if (host.clientWidth === 0 || host.clientHeight === 0) {
          await new Promise<void>((resolve) =>
            window.requestAnimationFrame(() => resolve()),
          );
          if (cancelled) {
            renderer.dispose();
            return;
          }
        }

        const width = Math.max(320, host.clientWidth || 960);
        const height = Math.max(320, host.clientHeight || 540);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height);
        renderer.outputColorSpace = THREE.SRGBColorSpace;

        host.innerHTML = '';
        host.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(
          theme === 'customer' ? 0xf5efe6 : 0x0f172a,
        );

        const camera = new THREE.PerspectiveCamera(
          DEFAULT_FOV,
          width / height,
          1,
          1100,
        );
        camera.position.set(0, 0, 0);
        cameraRef.current = camera;

        const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.decoding = 'async';
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('全景图片解码失败'));
          el.src = objectUrl;
        });
        if (cancelled) return;

        texture = new THREE.Texture(imgEl);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.generateMipmaps = false;
        texture.needsUpdate = true;

        if (render.projection_mode === 'equirectangular_360') {
          geometry = new THREE.SphereGeometry(500, 64, 40);
          geometry.scale(-1, 1, 1);
          // Rotate sphere so center of equirectangular texture faces initial camera (+X).
          geometry.rotateY(-Math.PI / 2);
        } else {
          const phiLen = THREE.MathUtils.degToRad(PERSPECTIVE_PHI_DEG);
          const thetaLen = THREE.MathUtils.degToRad(PERSPECTIVE_THETA_DEG);
          geometry = new THREE.SphereGeometry(
            500,
            48,
            32,
            -phiLen / 2,
            phiLen,
            (Math.PI - thetaLen) / 2,
            thetaLen,
          );
          geometry.scale(-1, 1, 1);
          // Place center of curved wall directly ahead of camera at lon=0, lat=0.
          geometry.rotateY(Math.PI);
        }

        material = new THREE.MeshBasicMaterial({
          map: texture,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(geometry, material);
        scene.add(mesh);

        const onResize = () => {
          if (!host || !renderer || !cameraRef.current) return;
          const w = Math.max(320, host.clientWidth);
          const h = Math.max(320, host.clientHeight);
          cameraRef.current.aspect = w / h;
          cameraRef.current.updateProjectionMatrix();
          renderer.setSize(w, h);
        };
        resizeObserver = new ResizeObserver(onResize);
        resizeObserver.observe(host);

        setLoading(false);

        let frameCount = 0;
        const targetVec = new THREE.Vector3();
        const animate = () => {
          if (cancelled || !renderer || !cameraRef.current) return;
          rafId = window.requestAnimationFrame(animate);

          if (autoRotateRef.current && !isDraggingRef.current && is360Ref.current) {
            targetLonRef.current += 0.08;
          }

          const bounded = applyViewLimits(
            targetLonRef.current,
            targetLatRef.current,
            targetFovRef.current,
          );
          targetLonRef.current = bounded.lon;
          targetLatRef.current = bounded.lat;
          targetFovRef.current = bounded.fov;

          lonRef.current += (targetLonRef.current - lonRef.current) * 0.14;
          latRef.current += (targetLatRef.current - latRef.current) * 0.14;
          fovRef.current += (targetFovRef.current - fovRef.current) * 0.16;

          if (Math.abs(cameraRef.current.fov - fovRef.current) > 0.05) {
            cameraRef.current.fov = fovRef.current;
            cameraRef.current.updateProjectionMatrix();
          }

          const phi = THREE.MathUtils.degToRad(90 - latRef.current);
          const theta = THREE.MathUtils.degToRad(lonRef.current);
          targetVec.set(
            500 * Math.sin(phi) * Math.cos(theta),
            500 * Math.cos(phi),
            500 * Math.sin(phi) * Math.sin(theta),
          );
          cameraRef.current.lookAt(targetVec);
          renderer.render(scene, cameraRef.current);

          frameCount += 1;
          if (frameCount % 12 === 0) {
            const h = normalizeHeading(lonRef.current);
            const f = Math.round(fovRef.current);
            setHud((prev) =>
              prev.heading === h && prev.fov === f
                ? prev
                : { heading: h, fov: f },
            );
          }
        };
        animate();
      } catch (err) {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : '全景图加载失败');
        setLoading(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
      ac.abort();
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      texture?.dispose();
      material?.dispose();
      geometry?.dispose();
      if (renderer) {
        renderer.dispose();
        renderer.domElement.remove();
      }
      cameraRef.current = null;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [open, render, hostEl, token, theme, applyViewLimits]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (webglFailed) return;
    isDraggingRef.current = true;
    setAutoRotate(false);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      lon: targetLonRef.current,
      lat: targetLatRef.current,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    const factor = (fovRef.current / DEFAULT_FOV) * 0.18;
    const next = applyViewLimits(
      dragStartRef.current.lon - dx * factor,
      dragStartRef.current.lat + dy * factor,
      targetFovRef.current,
    );
    targetLonRef.current = next.lon;
    targetLatRef.current = next.lat;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (webglFailed) return;
    e.preventDefault();
    stepZoom(e.deltaY > 0 ? 5 : -5);
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={1080}
      centered
      destroyOnHidden
      className={`rf-pano-modal ${theme === 'customer' ? 'is-customer' : 'is-staff'}`}
      title={
        render ? (
          <div className="rf-pano-header-title">
            <CompassOutlined aria-hidden="true" />
            <span>{render.room_name}</span>
            <Tag variant="outlined">
              {is360 ? '360° 全景环视' : '广角沉浸预览（110°）'}
            </Tag>
            {render.style && (
              <span className="rf-pano-style-meta">{render.style}</span>
            )}
          </div>
        ) : (
          '全景查看'
        )
      }
    >
      <div
        ref={containerRef}
        className={`rf-pano-shell ${theme === 'customer' ? 'is-customer' : 'is-staff'}`}
        data-testid="panorama-viewer-modal"
      >
        <div
          className="rf-pano-stage"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          role="application"
          aria-label={
            render
              ? `${render.room_name}${is360 ? ' 360度全景视图，按住拖拽旋转视角' : ' 广角沉浸视图，按住拖拽平移视角'}`
              : '全景视图'
          }
        >
          <div ref={attachHost} className="rf-pano-canvas-host" />

          {loading && (
            <div className="rf-pano-overlay-state">
              <Spin size="large" />
              <span>正在加载高清全景纹理…</span>
            </div>
          )}

          {!loading && errorMsg && (
            <div className="rf-pano-overlay-state">
              <span>{errorMsg}</span>
            </div>
          )}

          {!loading && webglFailed && fallbackUrl && (
            <div className="rf-pano-fallback-wrap">
              <img
                src={fallbackUrl}
                alt={render ? `${render.room_name}全景图` : '全景图'}
                className="rf-pano-fallback-img"
              />
              <span className="rf-pano-fallback-note">
                当前环境不支持 WebGL 球面渲染，已降级为高清大图查看
              </span>
            </div>
          )}

          {!loading && !errorMsg && !webglFailed && (
            <div className="rf-pano-hud" aria-live="polite">
              <span>
                {is360
                  ? `拖拽环视 360°，方位 ${hud.heading}°，视角 ${hud.fov}°`
                  : `拖拽平移广角视角，当前视角 ${hud.fov}°`}
              </span>
            </div>
          )}
        </div>

        <div className="rf-pano-toolbar">
          <div
            className="rf-pano-rooms"
            role="tablist"
            aria-label="切换房间视角"
          >
            {viewableRenders.map((item) => {
              const active = item.id === render?.id;
              const itemIs360 = item.projection_mode === 'equirectangular_360';
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`rf-pano-room-btn ${active ? 'is-active' : ''}`}
                  onClick={() => onSelectRender(item)}
                >
                  <span>{item.room_name}</span>
                  <small>{itemIs360 ? '360°' : '广角'}</small>
                </button>
              );
            })}
          </div>

          <Space size={6} wrap className="rf-pano-controls">
            <Button
              size="small"
              aria-label="放大视角"
              icon={<ZoomInOutlined aria-hidden="true" />}
              onClick={() => stepZoom(-10)}
            />
            <Button
              size="small"
              aria-label="缩小视角"
              icon={<ZoomOutOutlined aria-hidden="true" />}
              onClick={() => stepZoom(10)}
            />
            {is360 && (
              <Button
                size="small"
                aria-label={autoRotate ? '暂停自动环视' : '开启自动环视'}
                icon={
                  autoRotate ? (
                    <PauseCircleOutlined aria-hidden="true" />
                  ) : (
                    <PlayCircleOutlined aria-hidden="true" />
                  )
                }
                onClick={() => setAutoRotate((v) => !v)}
              >
                {autoRotate ? '暂停' : '自动环视'}
              </Button>
            )}
            <Button
              size="small"
              aria-label="重置视角"
              icon={<ReloadOutlined aria-hidden="true" />}
              onClick={resetView}
            >
              重置
            </Button>
            <Button
              size="small"
              aria-label={isFullscreen ? '退出全屏' : '全屏查看'}
              icon={
                isFullscreen ? (
                  <CompressOutlined aria-hidden="true" />
                ) : (
                  <ExpandOutlined aria-hidden="true" />
                )
              }
              onClick={() => void toggleFullscreen()}
            >
              {isFullscreen ? '退出全屏' : '全屏'}
            </Button>
          </Space>
        </div>
      </div>
    </Modal>
  );
}
