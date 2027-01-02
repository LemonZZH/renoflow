import type { MutableRefObject } from 'react';
import * as THREE from 'three';
import type { SpatialPlan } from '@/services/api';
import { addArchitecturalAccents, buildConcealedSystemsLayer } from './concealedBuilder';
import { populateRoomFurnitureAsync } from './glbLoader';
import { createLabelSprite, getFloorPbrMaps } from './textures';
import {
  type Disposable,
  FLOOR_SLAB_HEIGHT,
  FLOOR_STORY_HEIGHT,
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
} from './types';
import { buildArchitecturalWalls, buildRoomStaircase } from './wallBuilder';

export {
  computePresetCamera,
  computeRoomFocusCamera,
  createStudioEngine,
  type StudioEngineHandle,
  type StudioEngineOptions,
} from './studioEngine';
export { buildArchitecturalWalls } from './wallBuilder';
export { addArchitecturalAccents, buildConcealedSystemsLayer } from './concealedBuilder';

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
  showLabels?: boolean;
  activeFloor?: number | 'all';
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
    showLabels = true,
    activeFloor = 'all',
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

  // Soft studio floor shadow-catcher & architectural museum maquette plinth
  const shadowPlaneGeo = new THREE.PlaneGeometry(radius * 4.5, radius * 4.5);
  const shadowPlaneMat = new THREE.ShadowMaterial({
    opacity: nightMode ? 0.38 : 0.26,
  });
  const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(cx, -0.14, cz);
  shadowPlane.receiveShadow = true;
  contentRoot.add(shadowPlane);
  disposables.push(shadowPlaneGeo, shadowPlaneMat);

  // Whisper-subtle architectural drafting grid
  const gridSize = Math.ceil(Math.max(22, radius * 2.1));
  const gridHelper = new THREE.GridHelper(
    gridSize,
    gridSize,
    nightMode ? 0x2c2c31 : 0xe2e2e7,
    nightMode ? 0x1e1e22 : 0xededf2,
  );
  gridHelper.position.set(cx, -0.135, cz);
  contentRoot.add(gridHelper);
  disposables.push(gridHelper.geometry);
  if (Array.isArray(gridHelper.material)) {
    for (const m of gridHelper.material) disposables.push(m);
  } else {
    disposables.push(gridHelper.material);
  }

  // Two-tier architectural presentation plinth beneath the apartment
  const plinthBaseGeo = new THREE.BoxGeometry(
    spanX + 0.36,
    0.16,
    spanZ + 0.36,
  );
  const plinthBaseMat = new THREE.MeshStandardMaterial({
    color: nightMode ? 0x232328 : 0xebebef,
    roughness: 0.72,
    metalness: 0.03,
  });
  const plinthBase = new THREE.Mesh(plinthBaseGeo, plinthBaseMat);
  plinthBase.position.set(cx, -0.08, cz);
  plinthBase.receiveShadow = true;
  plinthBase.castShadow = true;
  contentRoot.add(plinthBase);
  disposables.push(plinthBaseGeo, plinthBaseMat);

  const plinthTrimGeo = new THREE.BoxGeometry(
    spanX + 0.44,
    0.035,
    spanZ + 0.44,
  );
  const plinthTrimMat = new THREE.MeshStandardMaterial({
    color: nightMode ? 0x303036 : 0xdcdce2,
    roughness: 0.52,
    metalness: 0.06,
  });
  const plinthTrim = new THREE.Mesh(plinthTrimGeo, plinthTrimMat);
  plinthTrim.position.set(cx, -0.145, cz);
  plinthTrim.receiveShadow = true;
  contentRoot.add(plinthTrim);
  disposables.push(plinthTrimGeo, plinthTrimMat);

  const demolishedWallSet = new Set(plan.demolished_walls || []);
  const planDoors = plan.doors || [];
  const visibleRooms =
    activeFloor === 'all'
      ? plan.rooms
      : plan.rooms.filter((r) => (r.floor_level || 1) === activeFloor);

  // Per-floor exterior perimeter bounds so upper stories render accurate exterior windows & walls
  const boundsByFloor = new Map<number, SpatialPlanBounds>();
  for (const r of visibleRooms) {
    const fl = r.floor_level || 1;
    const prev = boundsByFloor.get(fl);
    const rMinX = r.x - r.width / 2;
    const rMaxX = r.x + r.width / 2;
    const rMinZ = r.z - r.depth / 2;
    const rMaxZ = r.z + r.depth / 2;
    if (!prev) {
      boundsByFloor.set(fl, { minX: rMinX, maxX: rMaxX, minZ: rMinZ, maxZ: rMaxZ });
    } else {
      prev.minX = Math.min(prev.minX, rMinX);
      prev.maxX = Math.max(prev.maxX, rMaxX);
      prev.minZ = Math.min(prev.minZ, rMinZ);
      prev.maxZ = Math.max(prev.maxZ, rMaxZ);
    }
  }

  // Architectural floorplate divider slabs for upper stories in stacked 3D view
  if (activeFloor === 'all') {
    for (const [fl, fb] of boundsByFloor.entries()) {
      if (fl <= 1) continue;
      const slabW = fb.maxX - fb.minX + 0.24;
      const slabD = fb.maxZ - fb.minZ + 0.24;
      const slabGeo = new THREE.BoxGeometry(slabW, 0.1, slabD);
      const slabMat = new THREE.MeshStandardMaterial({
        color: nightMode ? 0x26262c : 0xe4e4ea,
        roughness: 0.62,
        metalness: 0.04,
      });
      const slabMesh = new THREE.Mesh(slabGeo, slabMat);
      slabMesh.position.set(
        (fb.minX + fb.maxX) / 2,
        (fl - 1) * FLOOR_STORY_HEIGHT - 0.05,
        (fb.minZ + fb.maxZ) / 2,
      );
      slabMesh.receiveShadow = true;
      slabMesh.castShadow = true;
      contentRoot.add(slabMesh);
      disposables.push(slabGeo, slabMat);
    }
  }

  const furniturePromises: Promise<{
    loadedCount: number;
    fallbackCount: number;
  }>[] = [];

  visibleRooms.forEach((room, roomIdx) => {
    const floorLevel = room.floor_level || 1;
    const floorBaseY =
      activeFloor === 'all' ? (floorLevel - 1) * FLOOR_STORY_HEIGHT : 0;
    const floorBounds = boundsByFloor.get(floorLevel) || { minX, maxX, minZ, maxZ };
    const roomGroup = new THREE.Group();
    roomGroup.position.set(room.x, floorBaseY, room.z);

    const active = matchesLayer(room.phase, layerFilter);
    const isSelected = room.id === selectedRoomId;
    const phaseInfo = PHASE_META[room.phase] || PHASE_META.mep;
    const phaseHex = isStaff ? phaseInfo.staffHex : phaseInfo.customerHex;

    // True PBR Textured Floor Slab (Diffuse + Bump + Roughness live-synced to hard_finish)
    const floorStyle = resolveFloorStyleForRoom(room);
    const basePbr = getFloorPbrMaps(floorStyle, false);
    const repeatX = Math.max(1, room.width / 2.2);
    const repeatY = Math.max(1, room.depth / 2.2);
    const floorTex = basePbr.map.clone();
    floorTex.repeat.set(repeatX, repeatY);
    floorTex.needsUpdate = true;
    const floorBump = basePbr.bumpMap.clone();
    floorBump.repeat.set(repeatX, repeatY);
    floorBump.needsUpdate = true;
    const floorRough = basePbr.roughnessMap.clone();
    floorRough.repeat.set(repeatX, repeatY);
    floorRough.needsUpdate = true;
    disposables.push(floorTex, floorBump, floorRough);

    const floorW = Math.max(0.8, room.width - 0.04);
    const floorD = Math.max(0.8, room.depth - 0.04);
    const floorGeo = new THREE.BoxGeometry(floorW, FLOOR_SLAB_HEIGHT, floorD);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      bumpMap: floorBump,
      bumpScale: floorStyle === 'oak' ? 0.012 : floorStyle === 'marble' ? 0.005 : 0.015,
      roughnessMap: floorRough,
      roughness: 0.92,
      metalness: floorStyle === 'marble' ? 0.1 : floorStyle === 'porcelain' ? 0.06 : 0.02,
      color: isSelected ? 0xffffff : 0xfbfbfa,
      transparent: !active,
      opacity: active ? 1 : 0.22,
      emissive: isSelected ? new THREE.Color(0x0071e3) : new THREE.Color(0x000000),
      emissiveIntensity: isSelected && active ? 0.03 : 0,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.y = FLOOR_SLAB_HEIGHT / 2;
    floorMesh.receiveShadow = true;
    floorMesh.userData = { roomId: room.id };
    roomGroup.add(floorMesh);
    interactiveMeshes.push(floorMesh);
    disposables.push(floorGeo, floorMat);

    // Subtle Wall-Floor Ambient Occlusion crease & clean selection hairline (no gaudy neon rims)
    if (isSelected && active) {
      const rimThickness = 0.036;
      const rimInset = 0.1;
      const rimW = Math.max(0.4, room.width - rimInset * 2);
      const rimD = Math.max(0.4, room.depth - rimInset * 2);
      const rimMat = new THREE.MeshStandardMaterial({
        color: 0x0071e3,
        emissive: new THREE.Color(0x0071e3),
        emissiveIntensity: 0.25,
        roughness: 0.4,
        transparent: true,
        opacity: 0.72,
      });
      disposables.push(rimMat);
      const rimStrips: [number, number, number, number][] = [
        [rimW, rimThickness, 0, -rimD / 2],
        [rimW, rimThickness, 0, rimD / 2],
        [rimThickness, rimD, -rimW / 2, 0],
        [rimThickness, rimD, rimW / 2, 0],
      ];
      for (const [rw, rd, rx, rz] of rimStrips) {
        const sGeo = new THREE.BoxGeometry(rw, 0.006, rd);
        const sMesh = new THREE.Mesh(sGeo, rimMat);
        sMesh.position.set(rx, FLOOR_TOP_Y + 0.003, rz);
        roomGroup.add(sMesh);
        disposables.push(sGeo);
      }
    }

    // Architectural Cutaway / Full Walls, Explicit Real 3D Doors, Windows & Glass Balustrades
    const maxWallH = buildArchitecturalWalls(
      roomGroup,
      room,
      visibleRooms,
      floorBounds,
      isStaff,
      isSelected,
      active,
      viewLayer,
      interactiveMeshes,
      disposables,
      wallMode,
      demolishedWallSet,
      planDoors,
    );

    // Sculptural oak & glass floating staircase for Duplex / Villa rooms
    if (room.has_stairs) {
      buildRoomStaircase(roomGroup, room, active, viewLayer, disposables);
    }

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

    // Floating HiDPI Room Pill Badge (compact frosted pill, cleanly toggleable for pure architectural view)
    if (showLabels) {
      const labelSprite = createLabelSprite(
        room.name,
        `${phaseInfo.short} ${room.progress_pct}%`,
        phaseHex,
        isStaff,
        isSelected,
      );
      labelSprite.position.set(
        0,
        FLOOR_TOP_Y + maxWallH + (room.room_type === 'balcony' ? 0.68 : 0.56),
        0,
      );
      labelSprite.material.opacity = active ? 0.96 : 0.28;
      roomGroup.add(labelSprite);
      disposables.push(labelSprite.material);
      if (labelSprite.material.map) disposables.push(labelSprite.material.map);
    }

    // Floating Architectural 3D Status / Risk / Change Pins (only when labels enabled or non-surface layer)
    if (showLabels || viewLayer !== 'surface') {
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
    }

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
