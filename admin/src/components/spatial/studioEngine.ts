import type { MutableRefObject } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { SpatialRoom } from '@/services/api';
import { createStudioBackdropTexture } from './textures';
import {
  type CameraPreset,
  FLOOR_TOP_Y,
  type FloatingPinRef,
  type SpatialPlanMetrics,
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
