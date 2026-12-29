import type { MutableRefObject } from 'react';
import * as THREE from 'three';
import type { SpatialPlan } from '@/services/api';
import { addArchitecturalAccents, buildConcealedSystemsLayer } from './concealedBuilder';
import { populateRoomFurnitureAsync } from './glbLoader';
import { createLabelSprite, getFloorTexture } from './textures';
import {
  type Disposable,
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
} from './types';
import { buildArchitecturalWalls } from './wallBuilder';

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
