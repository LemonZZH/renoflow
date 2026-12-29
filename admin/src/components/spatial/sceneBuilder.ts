import type { MutableRefObject } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type {
  ConcealedSystem,
  SpatialPlan,
  SpatialRoom,
  SpatialRoomType,
} from '@/services/api';
import { populateRoomFurnitureAsync } from './glbLoader';
import {
  createLabelSprite,
  createStudioBackdropTexture,
  getFloorTexture,
  getRugTexture,
} from './textures';
import {
  type CameraPreset,
  type Disposable,
  type EdgeAnalysis,
  FLOOR_SLAB_HEIGHT,
  FLOOR_TOP_Y,
  type FloatingPinRef,
  type LayerFilter,
  matchesLayer,
  PHASE_META,
  PIN_META,
  resolveFloorStyleForRoom,
  type SpatialPlanBounds,
  type SpatialPlanMetrics,
  type ViewLayerMode,
  type WallMode,
  wallPairKey,
  type WallSide,
} from './types';

export function computeRoomFocusCamera(room: SpatialRoom): {
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
} {
  const focusSpan = Math.max(room.width, room.depth);
  const dist = Math.max(6.4, Math.min(11.5, focusSpan * 1.48));
  return {
    lookAt: new THREE.Vector3(room.x, 0.55, room.z),
    position: new THREE.Vector3(
      room.x + dist * 0.72,
      dist * 0.72,
      room.z + dist * 0.82,
    ),
  };
}

export function computePresetCamera(
  preset: CameraPreset,
  metrics: SpatialPlanMetrics,
): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
  const { cx, cz, radius } = metrics;
  if (preset === 'top') {
    return {
      position: new THREE.Vector3(cx, Math.max(13.5, radius * 1.44), cz + 0.01),
      lookAt: new THREE.Vector3(cx, 0, cz),
    };
  }
  return {
    position: new THREE.Vector3(
      cx + radius * 0.82,
      radius * 0.78,
      cz + radius * 0.88,
    ),
    lookAt: new THREE.Vector3(cx, 0.4, cz),
  };
}

// ============================================================================
// Persistent WebGL Studio Engine (RoomEnvironment IBL + Soft Shadows + Orbit)
// ============================================================================

export interface StudioEngineOptions {
  container: HTMLDivElement;
  isStaff: boolean;
  initialMetrics: SpatialPlanMetrics;
  planRoomsRef: MutableRefObject<SpatialRoom[]>;
  editableRef: MutableRefObject<boolean>;
  interactiveMeshesRef: MutableRefObject<THREE.Object3D[]>;
  pinMeshesRef: MutableRefObject<FloatingPinRef[]>;
  targetCameraPosRef: MutableRefObject<THREE.Vector3 | null>;
  targetLookAtRef: MutableRefObject<THREE.Vector3 | null>;
  onSelectRoom: (roomId: string) => void;
  onSelectFurniture?: (selection: { roomId: string; itemId: string; name: string } | null) => void;
  onMoveFurniture?: (move: { roomId: string; itemId: string; x: number; z: number }) => void;
  onWalkLockChange?: (locked: boolean) => void;
  onWebglFailed: () => void;
}

export interface StudioEngineHandle {
  contentRoot: THREE.Group;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  updateLighting: (sunHour: number, nightMode: boolean) => void;
  setWalkMode: (enabled: boolean, spawnRoom?: SpatialRoom | null) => void;
  lockWalkPointer: () => void;
  syncSelectionHighlight: (itemId: string | null) => void;
  captureSnapshot: () => string | null;
  exportGlb: () => Promise<Blob>;
  dispose: () => void;
}

export function createStudioEngine(
  options: StudioEngineOptions,
): StudioEngineHandle | null {
  const {
    container,
    isStaff,
    initialMetrics,
    planRoomsRef,
    editableRef,
    interactiveMeshesRef,
    pinMeshesRef,
    targetCameraPosRef,
    targetLookAtRef,
    onSelectRoom,
    onSelectFurniture,
    onMoveFurniture,
    onWalkLockChange,
    onWebglFailed,
  } = options;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
  } catch {
    onWebglFailed();
    return null;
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
    onWebglFailed();
  };
  renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

  const scene = new THREE.Scene();
  const bgTexture = createStudioBackdropTexture(isStaff);
  scene.background = bgTexture;
  scene.fog = new THREE.Fog(isStaff ? 0x141416 : 0xf6f6f7, 24, 52);

  // Studio IBL PBR Environment via RoomEnvironment + PMREMGenerator
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envRT = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = isStaff ? 0.62 : 0.82;

  const { cx, cz, radius } = initialMetrics;
  const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 140);
  camera.position.set(
    cx + radius * 0.82,
    radius * 0.78,
    cz + radius * 0.88,
  );

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI / 2.12;
  controls.minPolarAngle = 0.08;
  controls.minDistance = 4.6;
  controls.maxDistance = Math.max(26, radius * 2.5);
  controls.target.set(cx, 0.4, cz);
  controls.update();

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

  // First-person walkthrough controller (PointerLockControls + WASD)
  const walkControls = new PointerLockControls(camera, renderer.domElement);
  let walkActive = false;
  const walkKeys: Record<string, boolean> = {};

  const onWalkLock = () => onWalkLockChange?.(true);
  const onWalkUnlock = () => onWalkLockChange?.(false);
  walkControls.addEventListener('lock', onWalkLock);
  walkControls.addEventListener('unlock', onWalkUnlock);

  const onKeyDown = (e: KeyboardEvent) => {
    if (!walkActive) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    walkKeys[e.code] = true;
  };
  const onKeyUp = (e: KeyboardEvent) => {
    walkKeys[e.code] = false;
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // Selected furniture highlight box (Architectural Vermilion #C83E2B)
  let selHelper: THREE.BoxHelper | null = null;
  let selectedItemId: string | null = null;

  const findFurnitureGroup = (itemId: string): THREE.Object3D | null => {
    let found: THREE.Object3D | null = null;
    contentRoot.traverse((obj) => {
      if (!found && obj.userData?.catalogItemId === itemId && obj instanceof THREE.Group) {
        found = obj;
      }
    });
    return found;
  };

  const syncSelectionHighlight = (itemId: string | null) => {
    selectedItemId = itemId;
    if (selHelper) {
      scene.remove(selHelper);
      selHelper.geometry.dispose();
      selHelper = null;
    }
    if (!itemId) return;
    const grp = findFurnitureGroup(itemId);
    if (grp) {
      selHelper = new THREE.BoxHelper(grp, 0xc83e2b);
      scene.add(selHelper);
    }
  };

  // Dynamic Sun (06:00–18:00) + Night Lamp Lighting (adapted from wy51ai/floorplan-3d MIT)
  const updateLighting = (sunHour: number, nightMode: boolean) => {
    const clampedH = Math.max(6, Math.min(18, sunHour));
    const t = (clampedH - 6) / 12;
    const az = Math.PI * (0.15 + t * 0.7);
    const el = Math.sin(Math.PI * t) * 1.05 + 0.16;
    const warm = 1 - Math.sin(Math.PI * t);

    sunLight.position.set(
      cx + Math.cos(az) * 17,
      Math.sin(el) * 19 + 3,
      cz - Math.sin(az) * 9 + 8,
    );
    sunLight.target.position.set(cx, 0, cz);
    sunLight.color.setHSL(0.09, 0.42 + warm * 0.4, 0.92 - warm * 0.12);
    sunLight.intensity = nightMode ? 0.08 : 1.15 + Math.sin(Math.PI * t) * 1.2;
    hemiLight.intensity = nightMode ? 0.18 : isStaff ? 0.78 : 0.96;
    rimLight.intensity = nightMode ? 0.12 : isStaff ? 0.42 : 0.36;
    scene.environmentIntensity = nightMode ? 0.16 : isStaff ? 0.62 : 0.82;
    renderer.toneMappingExposure = nightMode ? 1.22 : isStaff ? 1.05 : 1.08;
    scene.background = nightMode ? new THREE.Color(0x141416) : bgTexture;
    scene.fog = new THREE.Fog(
      nightMode ? 0x141416 : isStaff ? 0x141416 : 0xf6f6f7,
      24,
      52,
    );

    contentRoot.traverse((obj) => {
      if (obj instanceof THREE.PointLight && obj.userData?.roomLamp) {
        obj.intensity = nightMode ? 5.0 : 0;
      }
      if (obj instanceof THREE.Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial && m.userData?.lampGlow) {
            const base = (m.userData.baseEmissive as number) || 0.45;
            m.emissiveIntensity = nightMode ? base * 2.4 : base;
          }
        }
      }
    });
  };

  const setWalkMode = (enabled: boolean, spawnRoom?: SpatialRoom | null) => {
    walkActive = enabled;
    if (enabled) {
      targetCameraPosRef.current = null;
      targetLookAtRef.current = null;
      controls.enabled = false;
      syncSelectionHighlight(null);
      const rx = spawnRoom ? spawnRoom.x : cx;
      const rz = spawnRoom ? spawnRoom.z : cz;
      camera.position.set(rx, FLOOR_TOP_Y + 1.56, rz + 0.4);
      camera.lookAt(rx, FLOOR_TOP_Y + 1.48, rz - 2.2);
    } else {
      if (walkControls.isLocked) walkControls.unlock();
      controls.enabled = true;
      const iso = computePresetCamera('iso', initialMetrics);
      targetCameraPosRef.current = iso.position;
      targetLookAtRef.current = iso.lookAt;
    }
  };

  const lockWalkPointer = () => {
    if (walkActive && !walkControls.isLocked) {
      try {
        walkControls.lock();
      } catch {
        // Ignore browser pointer lock rejection
      }
    }
  };

  // Raycasting for click-to-select, hover cursor & 3D floor-plane furniture dragging
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -FLOOR_TOP_Y);
  let pointerDownPos = { x: 0, y: 0 };
  let draggingFurn: {
    group: THREE.Group;
    room: SpatialRoom;
    itemId: string;
    offsetX: number;
    offsetZ: number;
    moved: boolean;
  } | null = null;

  const setPointerFromEvent = (ev: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
  };

  const getIntersections = (ev: PointerEvent) => {
    setPointerFromEvent(ev);
    return raycaster.intersectObjects(interactiveMeshesRef.current, false);
  };

  const onPointerDown = (ev: PointerEvent) => {
    if (walkActive) return;
    pointerDownPos = { x: ev.clientX, y: ev.clientY };

    if (editableRef.current && ev.button === 0) {
      const hits = getIntersections(ev);
      const hitItem = hits.find((h) => h.object.userData?.catalogItemId);
      const itemId = hitItem?.object.userData?.catalogItemId as string | undefined;
      const roomId = hitItem?.object.userData?.roomId as string | undefined;
      if (itemId && roomId && itemId === selectedItemId) {
        const grp = findFurnitureGroup(itemId) as THREE.Group | null;
        const room = planRoomsRef.current.find((r) => r.id === roomId);
        const hitPt = new THREE.Vector3();
        if (grp && room && raycaster.ray.intersectPlane(floorPlane, hitPt)) {
          draggingFurn = {
            group: grp,
            room,
            itemId,
            offsetX: hitPt.x - room.x - grp.position.x,
            offsetZ: hitPt.z - room.z - grp.position.z,
            moved: false,
          };
          controls.enabled = false;
          renderer.domElement.style.cursor = 'grabbing';
        }
      }
    }
  };

  const onPointerMove = (ev: PointerEvent) => {
    if (walkActive) return;
    if (draggingFurn) {
      setPointerFromEvent(ev);
      const hitPt = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(floorPlane, hitPt)) {
        const { group, room, offsetX, offsetZ } = draggingFurn;
        const fw = (group.userData?.width as number) || 0.7;
        const fd = (group.userData?.depth as number) || 0.6;
        const halfW = Math.max(0.2, room.width / 2 - fw / 2 - 0.12);
        const halfD = Math.max(0.2, room.depth / 2 - fd / 2 - 0.12);
        let nx = Math.max(-halfW, Math.min(halfW, hitPt.x - room.x - offsetX));
        let nz = Math.max(-halfD, Math.min(halfD, hitPt.z - room.z - offsetZ));
        // Auto wall-snap within 14cm
        if (Math.abs(nx - halfW) < 0.14) nx = halfW;
        if (Math.abs(nx + halfW) < 0.14) nx = -halfW;
        if (Math.abs(nz - halfD) < 0.14) nz = halfD;
        if (Math.abs(nz + halfD) < 0.14) nz = -halfD;
        group.position.x = nx;
        group.position.z = nz;
        draggingFurn.moved = true;
        if (selHelper) selHelper.update();
      }
      return;
    }

    const hits = getIntersections(ev);
    const hasEditableFurn =
      editableRef.current && Boolean(hits[0]?.object?.userData?.catalogItemId);
    renderer.domElement.style.cursor = hasEditableFurn
      ? 'move'
      : hits.length
        ? 'pointer'
        : 'grab';
  };

  const onPointerUp = (ev: PointerEvent) => {
    if (walkActive) return;
    if (draggingFurn) {
      const done = draggingFurn;
      draggingFurn = null;
      controls.enabled = true;
      renderer.domElement.style.cursor = 'grab';
      if (done.moved) {
        onMoveFurniture?.({
          roomId: done.room.id,
          itemId: done.itemId,
          x: Number(done.group.position.x.toFixed(2)),
          z: Number(done.group.position.z.toFixed(2)),
        });
      }
      return;
    }

    const moved = Math.hypot(
      ev.clientX - pointerDownPos.x,
      ev.clientY - pointerDownPos.y,
    );
    if (moved > 6) return;
    const hits = getIntersections(ev);
    const hitFurn = hits.find((h) => h.object.userData?.catalogItemId);
    if (editableRef.current && hitFurn) {
      const itemId = hitFurn.object.userData.catalogItemId as string;
      const roomId = hitFurn.object.userData.roomId as string;
      const name = String(hitFurn.object.userData.itemName || '家具');
      syncSelectionHighlight(itemId);
      onSelectFurniture?.({ roomId, itemId, name });
      onSelectRoom(roomId);
      return;
    }
    if (selectedItemId) {
      syncSelectionHighlight(null);
      onSelectFurniture?.(null);
    }
    const roomId = hits[0]?.object?.userData?.roomId as string | undefined;
    if (roomId) onSelectRoom(roomId);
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
  const walkFwd = new THREE.Vector3();
  const walkRight = new THREE.Vector3();
  const walkMove = new THREE.Vector3();

  const animate = () => {
    rafId = window.requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());
    const elapsed = clock.elapsedTime;

    if (!reduceMotion) {
      for (const item of pinMeshesRef.current) {
        item.mesh.position.y =
          item.baseY + Math.sin(elapsed * 2.3 + item.phase) * 0.065;
        item.mesh.rotation.y = elapsed * 1.05 + item.phase;
      }
    }

    if (walkActive && walkControls.isLocked) {
      const speed = (walkKeys.ShiftLeft || walkKeys.ShiftRight ? 2.8 : 1.55) * dt;
      camera.getWorldDirection(walkFwd);
      walkFwd.y = 0;
      if (walkFwd.lengthSq() > 0.0001) walkFwd.normalize();
      walkRight.set(-walkFwd.z, 0, walkFwd.x);
      walkMove.set(0, 0, 0);
      if (walkKeys.KeyW || walkKeys.ArrowUp) walkMove.add(walkFwd);
      if (walkKeys.KeyS || walkKeys.ArrowDown) walkMove.sub(walkFwd);
      if (walkKeys.KeyD || walkKeys.ArrowRight) walkMove.add(walkRight);
      if (walkKeys.KeyA || walkKeys.ArrowLeft) walkMove.sub(walkRight);
      if (walkMove.lengthSq() > 0.0001) {
        walkMove.normalize().multiplyScalar(speed);
        const pad = 0.25;
        camera.position.x = Math.max(
          initialMetrics.minX + pad,
          Math.min(initialMetrics.maxX - pad, camera.position.x + walkMove.x),
        );
        camera.position.z = Math.max(
          initialMetrics.minZ + pad,
          Math.min(initialMetrics.maxZ - pad, camera.position.z + walkMove.z),
        );
      }
      camera.position.y = FLOOR_TOP_Y + 1.56;
    } else if (targetCameraPosRef.current && targetLookAtRef.current) {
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

    if (!walkActive) controls.update();
    if (selHelper) selHelper.update();
    renderer.render(scene, camera);
  };
  animate();

  const dispose = () => {
    window.cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    walkControls.removeEventListener('lock', onWalkLock);
    walkControls.removeEventListener('unlock', onWalkUnlock);
    if (walkControls.isLocked) walkControls.unlock();
    walkControls.dispose();
    controls.removeEventListener('start', stopLerp);
    renderer.domElement.removeEventListener('pointerdown', onPointerDown);
    renderer.domElement.removeEventListener('pointerup', onPointerUp);
    renderer.domElement.removeEventListener('pointermove', onPointerMove);
    renderer.domElement.removeEventListener(
      'webglcontextlost',
      handleContextLost,
    );
    if (selHelper) {
      scene.remove(selHelper);
      selHelper.geometry.dispose();
    }
    controls.dispose();
    envRT.dispose();
    roomEnv.dispose();
    pmrem.dispose();
    bgTexture.dispose();
    renderer.dispose();
  };

  const captureSnapshot = (): string | null => {
    try {
      if (!walkActive) controls.update();
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/png');
    } catch {
      return null;
    }
  };

  const exportGlb = (): Promise<Blob> =>
    new Promise((resolve, reject) => {
      const exporter = new GLTFExporter();
      // Clone mesh hierarchy without Sprites/GridHelpers/Lights for clean Blender/QuickLook GLB
      const exportGroup = new THREE.Group();
      exportGroup.name = 'RenoFlowSpatialTwin';
      contentRoot.updateMatrixWorld(true);
      contentRoot.traverse((obj) => {
        if (
          obj instanceof THREE.Mesh &&
          !(obj.material instanceof THREE.ShadowMaterial)
        ) {
          const clone = obj.clone();
          clone.applyMatrix4(obj.matrixWorld);
          clone.matrixAutoUpdate = true;
          exportGroup.add(clone);
        }
      });
      exporter.parse(
        exportGroup,
        (result) => {
          if (result instanceof ArrayBuffer) {
            resolve(new Blob([result], { type: 'model/gltf-binary' }));
          } else {
            resolve(
              new Blob([JSON.stringify(result)], {
                type: 'model/gltf+json',
              }),
            );
          }
        },
        (err) => reject(err instanceof Error ? err : new Error(String(err))),
        { binary: true },
      );
    });

  return {
    contentRoot,
    camera,
    controls,
    updateLighting,
    setWalkMode,
    lockWalkPointer,
    syncSelectionHighlight,
    captureSnapshot,
    exportGlb,
    dispose,
  };
}

// ============================================================================
// Architectural Cutaway Walls, Doorways, Recessed Windows & Glass Balustrades
// ============================================================================

function analyzeRoomEdge(
  room: SpatialRoom,
  side: WallSide,
  allRooms: SpatialRoom[],
  bounds: SpatialPlanBounds,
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

export function buildArchitecturalWalls(
  roomGroup: THREE.Group,
  room: SpatialRoom,
  allRooms: SpatialRoom[],
  bounds: SpatialPlanBounds,
  isStaff: boolean,
  isSelected: boolean,
  active: boolean,
  viewLayer: ViewLayerMode,
  interactiveMeshes: THREE.Object3D[],
  disposables: Disposable[],
  wallMode: WallMode = 'cutaway',
  demolishedWalls: ReadonlySet<string> = new Set(),
): number {
  const wallT = 0.085;
  const fullWalls = wallMode === 'full';
  const backH = fullWalls ? 2.6 : 2.12;
  const interiorH = fullWalls ? 2.52 : 1.62;
  const frontCutH = fullWalls ? 2.6 : 0.44;
  const balconyH = 0.96;

  const isXray = viewLayer === 'concealed' || viewLayer === 'all';
  const xrayWallOpacity =
    viewLayer === 'concealed' ? 0.2 : viewLayer === 'all' ? 0.42 : 1;

  const plasterColor = isXray
    ? isStaff
      ? 0x71717a
      : 0xd4d4d8
    : isStaff
      ? 0x2c2c31
      : 0xf6f6f7;
  const baseboardColor = isStaff ? 0x1c1c20 : 0xe4e4e7;
  const capColor = isSelected
    ? 0xc83e2b
    : isXray
      ? 0xa1a1aa
      : isStaff
        ? 0x3f3f46
        : 0xd4d4d8;
  const frameColor = isStaff ? 0x18181b : 0x52525b;

  const wallMat = new THREE.MeshStandardMaterial({
    color: plasterColor,
    roughness: isXray ? 0.16 : isStaff ? 0.62 : 0.84,
    metalness: isXray ? 0.14 : isStaff ? 0.1 : 0.02,
    transparent: !active || isXray,
    opacity: active ? xrayWallOpacity : 0.12,
    depthWrite: active && !isXray,
  });
  const baseboardMat = new THREE.MeshStandardMaterial({
    color: baseboardColor,
    roughness: 0.68,
    metalness: 0.06,
    transparent: !active || isXray,
    opacity: active ? (isXray ? 0.3 : 1) : 0.12,
    depthWrite: active && !isXray,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: capColor,
    roughness: 0.42,
    metalness: isSelected ? 0.25 : 0.08,
    emissive: isSelected
      ? new THREE.Color(0xc83e2b)
      : isXray
        ? new THREE.Color(0x71717a)
        : new THREE.Color(0x000000),
    emissiveIntensity: isSelected && active ? 0.32 : isXray && active ? 0.15 : 0,
    transparent: !active || isXray,
    opacity: active ? (isXray ? 0.7 : 1) : 0.14,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: frameColor,
    roughness: 0.38,
    metalness: 0.55,
    transparent: !active || isXray,
    opacity: active ? (isXray ? 0.45 : 1) : 0.16,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: isStaff ? 0x7dd3fc : 0xdff2ec,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: active ? (isXray ? 0.16 : isStaff ? 0.26 : 0.34) : 0.08,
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
      placeSegment(-span / 2, openStart, FLOOR_TOP_Y, doorH, wallMat);
      placeSegment(openEnd, span / 2, FLOOR_TOP_Y, doorH, wallMat);
      placeSegment(-span / 2, openStart, FLOOR_TOP_Y + doorH, 0.03, capMat);
      placeSegment(openEnd, span / 2, FLOOR_TOP_Y + doorH, 0.03, capMat);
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

    // Demolished interior non-load-bearing partition -> seamless open-plan floor threshold strip
    if (
      info.neighbor &&
      info.neighbor.room_type !== 'balcony' &&
      demolishedWalls.has(wallPairKey(room.id, info.neighbor.id))
    ) {
      const stripMat = new THREE.MeshStandardMaterial({
        color: isStaff ? 0x52525b : 0xa1a1aa,
        roughness: 0.45,
        metalness: 0.35,
        transparent: !active,
        opacity: active ? 0.85 : 0.2,
      });
      disposables.push(stripMat);
      placeSegment(
        -span / 2 + 0.08,
        span / 2 - 0.08,
        FLOOR_TOP_Y,
        0.012,
        stripMat,
        0.045,
        0,
        false,
        false,
      );
      continue;
    }

    // Determine wall height for cutaway architectural dollhouse perspective (+X, +Y, +Z camera)
    const isBackWall = (side === 'north' || side === 'west') && info.isOuter;
    const isFrontCutaway =
      (side === 'south' || side === 'east') && !info.neighbor;
    const h = isBackWall ? backH : isFrontCutaway ? frontCutH : interiorH;
    maxRoomWallH = Math.max(maxRoomWallH, h);

    // Tall back exterior wall with architectural daylight window
    if (isBackWall && span >= 2.1) {
      const winW = Math.min(
        span * 0.48,
        room.room_type === 'bathroom' ? 1.05 : 1.75,
      );
      const winStart = -winW / 2;
      const winEnd = winW / 2;
      const sillY = room.room_type === 'bathroom' ? 1.25 : 0.88;
      const winH = room.room_type === 'bathroom' ? 0.56 : 0.96;
      const headerY = sillY + winH;
      const headerH = h - headerY;

      placeSegment(-span / 2, winStart, FLOOR_TOP_Y, h, wallMat);
      placeSegment(winEnd, span / 2, FLOOR_TOP_Y, h, wallMat);
      placeSegment(winStart, winEnd, FLOOR_TOP_Y, sillY, wallMat);
      if (headerH > 0.04) {
        placeSegment(winStart, winEnd, FLOOR_TOP_Y + headerY, headerH, wallMat);
      }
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
      placeSegment(
        -span / 2,
        span / 2,
        FLOOR_TOP_Y + h,
        0.032,
        capMat,
        wallT + 0.012,
      );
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
      placeSegment(
        dStart - 0.03,
        dStart,
        FLOOR_TOP_Y,
        h,
        frameMat,
        wallT + 0.014,
        0,
        false,
      );
      placeSegment(
        dEnd,
        dEnd + 0.03,
        FLOOR_TOP_Y,
        h,
        frameMat,
        wallT + 0.014,
        0,
        false,
      );
      placeSegment(
        -span / 2,
        dStart,
        FLOOR_TOP_Y + h,
        0.03,
        capMat,
        wallT + 0.01,
      );
      placeSegment(
        dEnd,
        span / 2,
        FLOOR_TOP_Y + h,
        0.03,
        capMat,
        wallT + 0.01,
      );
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
    placeSegment(
      -span / 2,
      span / 2,
      FLOOR_TOP_Y + h,
      0.032,
      capMat,
      wallT + 0.012,
    );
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

export function addArchitecturalAccents(
  roomGroup: THREE.Group,
  room: SpatialRoom,
  isStaff: boolean,
  active: boolean,
  interactiveMeshes: THREE.Object3D[],
  disposables: Disposable[],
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
    ward.position.set(
      -innerW / 2 + wardW / 2 + 0.04,
      FLOOR_TOP_Y + wardH / 2,
      0.08,
    );
    ward.castShadow = active;
    ward.receiveShadow = true;
    ward.userData = { roomId: room.id };
    roomGroup.add(ward);
    interactiveMeshes.push(ward);
    disposables.push(wardGeo, wardMat);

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

    addRug(0.55, 0.78, -innerW / 2 + 0.92, 0.28, 'bath');
  }
}

// ============================================================================
// Concealed Engineering X-Ray Layer (MEP Pipes, Conduits, Waterproof, Gas, Millwork)
// ============================================================================

export function buildConcealedSystemsLayer(
  roomGroup: THREE.Group,
  room: SpatialRoom,
  active: boolean,
  prominent: boolean,
  disposables: Disposable[],
) {
  const systems: ConcealedSystem[] = room.concealed_systems || [];
  if (!systems.length) return;

  const halfW = Math.max(0.5, room.width / 2 - 0.13);
  const halfD = Math.max(0.5, room.depth / 2 - 0.13);
  const baseOpacity = !active ? 0.18 : prominent ? 0.96 : 0.78;
  const emissiveBoost = !active ? 0.06 : prominent ? 0.55 : 0.32;

  const addPipe = (
    p1: [number, number, number],
    p2: [number, number, number],
    radius: number,
    mat: THREE.Material,
  ) => {
    const start = new THREE.Vector3(...p1);
    const end = new THREE.Vector3(...p2);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    if (len < 0.02) return;
    const geo = new THREE.CylinderGeometry(radius, radius, len, 10);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.clone().normalize(),
    );
    mesh.userData = { roomId: room.id };
    roomGroup.add(mesh);
    disposables.push(geo);
  };

  const addIssueMarker = (x: number, y: number, z: number) => {
    const ringGeo = new THREE.TorusGeometry(0.14, 0.024, 8, 24);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: new THREE.Color(0xef4444),
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: active ? 0.95 : 0.25,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(x, y, z);
    ring.rotation.x = Math.PI / 2;
    roomGroup.add(ring);
    disposables.push(ringGeo, ringMat);
  };

  for (const sys of systems) {
    const isIssue = sys.status === 'issue';

    if (sys.system_type === 'water_supply') {
      const coldMat = new THREE.MeshStandardMaterial({
        color: 0x2563eb,
        emissive: new THREE.Color(0x1d4ed8),
        emissiveIntensity: emissiveBoost,
        roughness: 0.28,
        metalness: 0.25,
        transparent: true,
        opacity: baseOpacity,
      });
      const hotMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: new THREE.Color(0xdc2626),
        emissiveIntensity: emissiveBoost,
        roughness: 0.28,
        metalness: 0.25,
        transparent: true,
        opacity: baseOpacity,
      });
      disposables.push(coldMat, hotMat);

      const wallZ = -halfD + 0.04;
      const coldY = FLOOR_TOP_Y + 0.52;
      const hotY = FLOOR_TOP_Y + 0.64;
      const startX = -halfW * 0.78;
      const endX = halfW * 0.72;

      // Dual parallel cold + hot horizontal runs along north wet wall
      addPipe([startX, coldY, wallZ], [endX, coldY, wallZ], 0.024, coldMat);
      addPipe([startX, hotY, wallZ], [endX, hotY, wallZ], 0.024, hotMat);
      // Vertical supply risers & stub-outs
      addPipe(
        [startX, FLOOR_TOP_Y + 0.04, wallZ],
        [startX, FLOOR_TOP_Y + 1.45, wallZ],
        0.026,
        coldMat,
      );
      addPipe(
        [startX + 0.13, FLOOR_TOP_Y + 0.04, wallZ],
        [startX + 0.13, FLOOR_TOP_Y + 1.45, wallZ],
        0.026,
        hotMat,
      );
      // West wall return for bathroom/kitchen
      if (room.room_type === 'bathroom' || room.room_type === 'kitchen') {
        const wallX = -halfW + 0.04;
        addPipe(
          [wallX, coldY, wallZ],
          [wallX, coldY, halfD * 0.55],
          0.022,
          coldMat,
        );
        addPipe(
          [wallX, hotY, wallZ],
          [wallX, hotY, halfD * 0.55],
          0.022,
          hotMat,
        );
      }
      if (isIssue) addIssueMarker(0, hotY + 0.15, wallZ + 0.1);
    } else if (sys.system_type === 'drainage') {
      const drainMat = new THREE.MeshStandardMaterial({
        color: 0x0d9488,
        emissive: new THREE.Color(0x0f766e),
        emissiveIntensity: emissiveBoost,
        roughness: 0.35,
        metalness: 0.2,
        transparent: true,
        opacity: baseOpacity,
      });
      disposables.push(drainMat);

      const drainY = FLOOR_TOP_Y + 0.065;
      addPipe(
        [-halfW * 0.65, drainY, -halfD * 0.55],
        [halfW * 0.58, drainY, halfD * 0.45],
        0.044,
        drainMat,
      );
      addPipe(
        [0, drainY, -halfD * 0.62],
        [0, drainY, halfD * 0.35],
        0.036,
        drainMat,
      );

      // Drain trap nodes
      const nodes: [number, number][] = [
        [-halfW * 0.65, -halfD * 0.55],
        [halfW * 0.58, halfD * 0.45],
        [0, 0],
      ];
      for (const [nx, nz] of nodes) {
        const trapGeo = new THREE.CylinderGeometry(0.095, 0.08, 0.05, 16);
        const trap = new THREE.Mesh(trapGeo, drainMat);
        trap.position.set(nx, FLOOR_TOP_Y + 0.04, nz);
        roomGroup.add(trap);
        disposables.push(trapGeo);
      }
      if (isIssue) addIssueMarker(0, FLOOR_TOP_Y + 0.18, 0);
    } else if (sys.system_type === 'electrical') {
      const elecMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: new THREE.Color(0xea580c),
        emissiveIntensity: emissiveBoost + 0.1,
        roughness: 0.3,
        metalness: 0.2,
        transparent: true,
        opacity: baseOpacity,
      });
      const weakMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: new THREE.Color(0xdc2626),
        emissiveIntensity: emissiveBoost,
        roughness: 0.32,
        metalness: 0.2,
        transparent: true,
        opacity: baseOpacity,
      });
      disposables.push(elecMat, weakMat);

      const wallZ = -halfD + 0.06;
      const wallX = -halfW + 0.06;
      const topY = FLOOR_TOP_Y + 1.42;
      const outletY = FLOOR_TOP_Y + 0.36;

      // Strong power conduit horizontal + vertical drops
      addPipe([-halfW * 0.75, topY, wallZ], [halfW * 0.75, topY, wallZ], 0.018, elecMat);
      addPipe(
        [-halfW * 0.4, topY, wallZ],
        [-halfW * 0.4, outletY, wallZ],
        0.018,
        elecMat,
      );
      addPipe(
        [halfW * 0.4, topY, wallZ],
        [halfW * 0.4, outletY, wallZ],
        0.018,
        elecMat,
      );
      // Secondary run along west wall (weak current separated >= 300mm)
      addPipe(
        [wallX, FLOOR_TOP_Y + 1.05, -halfD * 0.65],
        [wallX, FLOOR_TOP_Y + 1.05, halfD * 0.65],
        0.016,
        weakMat,
      );
      addPipe(
        [wallX, FLOOR_TOP_Y + 1.05, 0],
        [wallX, outletY, 0],
        0.016,
        weakMat,
      );

      // Junction box cubes
      const boxCoords: [number, number, number][] = [
        [-halfW * 0.4, outletY, wallZ],
        [halfW * 0.4, outletY, wallZ],
        [0, topY, wallZ],
        [wallX, outletY, 0],
      ];
      for (const [bx, by, bz] of boxCoords) {
        const jGeo = new THREE.BoxGeometry(0.11, 0.11, 0.08);
        const jBox = new THREE.Mesh(jGeo, elecMat);
        jBox.position.set(bx, by, bz);
        roomGroup.add(jBox);
        disposables.push(jGeo);
      }
      if (isIssue) addIssueMarker(0, topY + 0.12, wallZ + 0.1);
    } else if (sys.system_type === 'waterproofing') {
      const wpMat = new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: new THREE.Color(0x0891b2),
        emissiveIntensity: prominent ? 0.45 : 0.25,
        roughness: 0.22,
        metalness: 0.1,
        transparent: true,
        opacity: !active ? 0.08 : prominent ? 0.34 : 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      disposables.push(wpMat);

      const memH = room.room_type === 'bathroom' ? 1.72 : 0.38;
      // Luminous floor waterproof coating
      const floorMemGeo = new THREE.BoxGeometry(
        room.width - 0.18,
        0.018,
        room.depth - 0.18,
      );
      const floorMem = new THREE.Mesh(floorMemGeo, wpMat);
      floorMem.position.set(0, FLOOR_TOP_Y + 0.02, 0);
      roomGroup.add(floorMem);
      disposables.push(floorMemGeo);

      // North & West wall 1.8m waterproof membrane wrap
      const northMemGeo = new THREE.BoxGeometry(
        room.width - 0.2,
        memH,
        0.022,
      );
      const northMem = new THREE.Mesh(northMemGeo, wpMat);
      northMem.position.set(0, FLOOR_TOP_Y + memH / 2, -halfD + 0.03);
      roomGroup.add(northMem);
      disposables.push(northMemGeo);

      const westMemGeo = new THREE.BoxGeometry(0.022, memH, room.depth - 0.2);
      const westMem = new THREE.Mesh(westMemGeo, wpMat);
      westMem.position.set(-halfW + 0.03, FLOOR_TOP_Y + memH / 2, 0);
      roomGroup.add(westMem);
      disposables.push(westMemGeo);

      if (isIssue) addIssueMarker(0, FLOOR_TOP_Y + memH * 0.6, -halfD + 0.15);
    } else if (sys.system_type === 'gas') {
      const gasMat = new THREE.MeshStandardMaterial({
        color: 0xeab308,
        emissive: new THREE.Color(0xca8a04),
        emissiveIntensity: emissiveBoost + 0.15,
        roughness: 0.28,
        metalness: 0.45,
        transparent: true,
        opacity: baseOpacity,
      });
      const valveMat = new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        emissive: new THREE.Color(0xb91c1c),
        emissiveIntensity: 0.4,
        roughness: 0.3,
        metalness: 0.4,
        transparent: true,
        opacity: baseOpacity,
      });
      disposables.push(gasMat, valveMat);

      const gx = halfW - 0.14;
      const gz = -halfD + 0.1;
      // Exposed vertical gas riser
      addPipe(
        [gx, FLOOR_TOP_Y + 0.04, gz],
        [gx, FLOOR_TOP_Y + 1.95, gz],
        0.032,
        gasMat,
      );
      // Horizontal feed to stove
      addPipe(
        [gx, FLOOR_TOP_Y + 0.92, gz],
        [gx - Math.min(1.4, room.width * 0.42), FLOOR_TOP_Y + 0.92, gz],
        0.024,
        gasMat,
      );
      // Gas alarm cutoff valve cylinder
      const valveGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.14, 14);
      const valve = new THREE.Mesh(valveGeo, valveMat);
      valve.position.set(gx, FLOOR_TOP_Y + 1.18, gz);
      roomGroup.add(valve);
      disposables.push(valveGeo);

      // Gas meter box
      const meterGeo = new THREE.BoxGeometry(0.22, 0.28, 0.16);
      const meter = new THREE.Mesh(meterGeo, gasMat);
      meter.position.set(gx - 0.18, FLOOR_TOP_Y + 1.46, gz + 0.05);
      roomGroup.add(meter);
      disposables.push(meterGeo);

      if (isIssue) addIssueMarker(gx, FLOOR_TOP_Y + 1.5, gz + 0.15);
    } else if (sys.system_type === 'fixed_cabinetry') {
      const fillMat = new THREE.MeshStandardMaterial({
        color: 0x8b5cf6,
        emissive: new THREE.Color(0x7c3aed),
        emissiveIntensity: prominent ? 0.32 : 0.18,
        roughness: 0.35,
        transparent: true,
        opacity: !active ? 0.06 : prominent ? 0.22 : 0.14,
        depthWrite: false,
      });
      const wireMat = new THREE.LineBasicMaterial({
        color: 0xa78bfa,
        transparent: true,
        opacity: !active ? 0.2 : prominent ? 0.95 : 0.72,
      });
      disposables.push(fillMat, wireMat);

      const envelopes: [number, number, number, number, number, number][] = [];
      if (room.room_type === 'kitchen') {
        envelopes.push(
          [
            Math.max(1.0, room.width - 0.55),
            0.88,
            0.62,
            0,
            FLOOR_TOP_Y + 0.44,
            -halfD + 0.34,
          ],
          [
            0.6,
            0.88,
            Math.max(1.0, room.depth * 0.5),
            halfW - 0.32,
            FLOOR_TOP_Y + 0.44,
            0.25,
          ],
        );
      } else if (room.room_type === 'bedroom') {
        envelopes.push([
          0.56,
          1.98,
          Math.min(2.15, room.depth * 0.65),
          -halfW + 0.32,
          FLOOR_TOP_Y + 0.99,
          0.08,
        ]);
      } else if (room.room_type === 'study') {
        envelopes.push([
          Math.min(1.85, room.width * 0.58),
          1.88,
          0.46,
          0.15,
          FLOOR_TOP_Y + 0.94,
          -halfD + 0.26,
        ]);
      } else {
        envelopes.push([
          Math.min(1.1, room.width * 0.35),
          1.75,
          0.52,
          halfW - 0.45,
          FLOOR_TOP_Y + 0.88,
          -halfD + 0.32,
        ]);
      }

      for (const [ew, eh, ed, ex, ey, ez] of envelopes) {
        const boxGeo = new THREE.BoxGeometry(ew, eh, ed);
        const boxMesh = new THREE.Mesh(boxGeo, fillMat);
        boxMesh.position.set(ex, ey, ez);
        roomGroup.add(boxMesh);

        const edgesGeo = new THREE.EdgesGeometry(boxGeo);
        const wire = new THREE.LineSegments(edgesGeo, wireMat);
        wire.position.set(ex, ey, ez);
        roomGroup.add(wire);
        disposables.push(boxGeo, edgesGeo);
      }
      if (isIssue && envelopes[0]) {
        addIssueMarker(envelopes[0][3], envelopes[0][4] + 0.4, envelopes[0][5]);
      }
    }
  }
}

// ============================================================================
// Scene Content Builder (Plinth, Rooms, Floating Pins & Async GLB Staging)
// ============================================================================

export function buildSpatialSceneContent(options: {
  contentRoot: THREE.Group;
  plan: SpatialPlan;
  planMetrics: SpatialPlanMetrics;
  isStaff: boolean;
  layerFilter: LayerFilter;
  viewLayer: ViewLayerMode;
  wallMode?: WallMode;
  nightMode?: boolean;
  selectedRoomId: string;
  interactiveMeshesRef: MutableRefObject<THREE.Object3D[]>;
  pinMeshesRef: MutableRefObject<FloatingPinRef[]>;
  onGlbStatus: (status: 'loading' | 'ready' | 'fallback') => void;
}): () => void {
  const {
    contentRoot,
    plan,
    planMetrics,
    isStaff,
    layerFilter,
    viewLayer,
    wallMode = 'cutaway',
    nightMode = false,
    selectedRoomId,
    interactiveMeshesRef,
    pinMeshesRef,
    onGlbStatus,
  } = options;

  let cancelled = false;
  contentRoot.clear();
  const interactiveMeshes: THREE.Object3D[] = [];
  const pinMeshes: FloatingPinRef[] = [];
  const disposables: Disposable[] = [];

  interactiveMeshesRef.current = interactiveMeshes;
  pinMeshesRef.current = pinMeshes;

  const { cx, cz, minX, maxX, minZ, maxZ, spanX, spanZ, radius } = planMetrics;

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

  // Subtle architectural grid
  const gridSize = Math.ceil(Math.max(22, radius * 2.1));
  const gridHelper = new THREE.GridHelper(
    gridSize,
    gridSize,
    isStaff ? 0x2c2c31 : 0xe4e4e7,
    isStaff ? 0x1e1e22 : 0xededf0,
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
    color: isStaff ? 0x1c1c20 : 0xe4e4e7,
    roughness: 0.78,
    metalness: isStaff ? 0.12 : 0.02,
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
    color: isStaff ? 0x27272a : 0xd4d4d8,
    roughness: 0.55,
    metalness: 0.08,
  });
  const plinthTrim = new THREE.Mesh(plinthTrimGeo, plinthTrimMat);
  plinthTrim.position.set(cx, -0.145, cz);
  plinthTrim.receiveShadow = true;
  contentRoot.add(plinthTrim);
  disposables.push(plinthTrimGeo, plinthTrimMat);

  const bounds: SpatialPlanBounds = { minX, maxX, minZ, maxZ };
  const demolishedWallSet = new Set(plan.demolished_walls || []);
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

    // PBR Textured Floor Slab (live-synced to room.hard_finish.floor_material)
    const floorStyle = resolveFloorStyleForRoom(room);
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
          ? 0xf4f4f5
          : 0xffffff
        : isStaff
          ? 0xe4e4e7
          : 0xfafafb,
      roughness:
        floorStyle === 'marble'
          ? 0.24
          : floorStyle === 'porcelain' || floorStyle === 'terrazzo'
            ? 0.42
            : floorStyle === 'microcement'
              ? 0.56
              : 0.72,
      metalness: floorStyle === 'marble' ? 0.12 : floorStyle === 'porcelain' ? 0.08 : 0.02,
      transparent: !active,
      opacity: active ? 1 : 0.22,
      emissive: isSelected
        ? new THREE.Color(0xc83e2b)
        : new THREE.Color(0x000000),
      emissiveIntensity: isSelected && active ? 0.06 : 0,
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

    // Architectural Cutaway / Full Walls, Doorways, Windows & Glass Balustrades (X-Ray aware)
    const maxWallH = buildArchitecturalWalls(
      roomGroup,
      room,
      plan.rooms,
      bounds,
      isStaff,
      isSelected,
      active,
      viewLayer,
      interactiveMeshes,
      disposables,
      wallMode,
      demolishedWallSet,
    );

    // Warm room ceiling light for Night Mode
    const roomLamp = new THREE.PointLight(
      0xffe2b5,
      nightMode ? 5.0 : 0,
      Math.max(5.5, Math.max(room.width, room.depth) * 1.9),
      1.6,
    );
    roomLamp.position.set(0, FLOOR_TOP_Y + 2.35, 0);
    roomLamp.userData = { roomLamp: true };
    roomGroup.add(roomLamp);

    const surfaceDimmed = !active || viewLayer === 'concealed';

    // Architectural Interior Accents
    addArchitecturalAccents(
      roomGroup,
      room,
      isStaff,
      !surfaceDimmed,
      interactiveMeshes,
      disposables,
    );

    // Concealed Engineering X-Ray 3D Layer (pipes, conduits, waterproofing, gas, millwork)
    if (viewLayer === 'concealed' || viewLayer === 'all') {
      buildConcealedSystemsLayer(
        roomGroup,
        room,
        active,
        viewLayer === 'concealed',
        disposables,
      );
    }

    // High-Craft Procedural PBR Furniture Staging (Dynamic Catalog SKUs + Night Glow)
    const furnitureGroup = new THREE.Group();
    roomGroup.add(furnitureGroup);
    furniturePromises.push(
      populateRoomFurnitureAsync(
        furnitureGroup,
        room,
        isStaff,
        surfaceDimmed,
        interactiveMeshes,
        disposables,
        () => cancelled,
        nightMode,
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

  onGlbStatus('loading');
  void Promise.all(furniturePromises).then((results) => {
    if (cancelled) return;
    const totalLoaded = results.reduce((s, r) => s + r.loadedCount, 0);
    onGlbStatus(totalLoaded > 0 ? 'ready' : 'fallback');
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
}
