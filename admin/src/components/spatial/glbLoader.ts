import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { RoomCatalogItem, SpatialRoom } from '@/services/api';
import { buildProceduralFurniture } from './proceduralFurniture';
import { getContactShadowTexture } from './textures';
import {
  type Disposable,
  FLOOR_TOP_Y,
  type ModelId,
  type NormalizedGlbAsset,
  type PlacementSpec,
  toModelId,
} from './types';

// ============================================================================
// Module-level Cached GLB Asset Loader & Pivot Grounding
// ============================================================================

const gltfLoader = new GLTFLoader();
const glbCache = new Map<string, Promise<NormalizedGlbAsset>>();

export function loadNormalizedGlb(
  modelId: ModelId,
): Promise<NormalizedGlbAsset> {
  const existing = glbCache.get(modelId);
  if (existing) return existing;

  const promise = new Promise<NormalizedGlbAsset>((resolve, reject) => {
    gltfLoader.load(
      `/models/${modelId}.glb`,
      (gltf) => {
        const scene = gltf.scene;
        scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(scene);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        // Normalize pivot: centered horizontally (X/Z) and grounded flush on Y=0.
        const wrapper = new THREE.Group();
        scene.position.set(-center.x, -box.min.y, -center.z);
        wrapper.add(scene);
        wrapper.updateMatrixWorld(true);

        resolve({
          root: wrapper,
          size: new THREE.Vector3(
            Math.max(0.01, size.x),
            Math.max(0.01, size.y),
            Math.max(0.01, size.z),
          ),
        });
      },
      undefined,
      (err) => {
        glbCache.delete(modelId);
        reject(err);
      },
    );
  });

  glbCache.set(modelId, promise);
  return promise;
}

export function tuneGlbMaterial(
  srcMat: THREE.Material,
  modelId: ModelId,
  isStaff: boolean,
  dimmed: boolean,
): THREE.Material {
  const mat = srcMat.clone();
  const name = (mat.name || '').toLowerCase();

  if (mat instanceof THREE.MeshStandardMaterial) {
    // Harmonize Kenney PBR values so RoomEnvironment reflections look architectural.
    if (name.includes('glass')) {
      mat.color.set(isStaff ? 0x93c5fd : 0xd8ece8);
      mat.transparent = true;
      mat.opacity = dimmed ? 0.1 : 0.36;
      mat.roughness = 0.08;
      mat.metalness = 0.16;
      mat.depthWrite = false;
    } else if (name.includes('lamp')) {
      mat.color.set(0xfff7e6);
      mat.emissive.set(0xffd28a);
      mat.emissiveIntensity = dimmed ? 0.08 : isStaff ? 0.65 : 0.5;
      mat.roughness = 0.45;
      mat.metalness = 0.0;
    } else if (name.includes('plant')) {
      mat.color.set(isStaff ? 0x3b8f6e : 0x42825e);
      mat.roughness = 0.72;
      mat.metalness = 0.02;
    } else if (name.includes('carpetwhite')) {
      const isCeramic =
        modelId === 'toilet' ||
        modelId === 'bathtub' ||
        modelId === 'bathroom_sink' ||
        modelId === 'kitchen_stove';
      mat.color.set(isCeramic ? 0xfafbfc : isStaff ? 0xe8edf4 : 0xfaf5ee);
      mat.roughness = isCeramic ? 0.2 : 0.86;
      mat.metalness = isCeramic ? 0.06 : 0.02;
    } else if (name.includes('carpet')) {
      if (modelId === 'sofa') {
        mat.color.set(isStaff ? 0x64748b : 0xd6c4b0);
      } else if (modelId === 'armchair') {
        mat.color.set(isStaff ? 0x4b6a94 : 0xc57b52);
      } else if (modelId === 'bed_double') {
        mat.color.set(isStaff ? 0x566c8a : 0xc99c7b);
      } else if (modelId === 'dining_chair' || modelId === 'desk_chair') {
        mat.color.set(isStaff ? 0x475569 : 0x8f7a68);
      } else {
        mat.color.set(isStaff ? 0x64748b : 0xd6c3ae);
      }
      mat.roughness = 0.88;
      mat.metalness = 0.02;
    } else if (name.includes('wooddark')) {
      mat.color.set(isStaff ? 0x695443 : 0x8a6142);
      mat.roughness = 0.58;
      mat.metalness = 0.04;
    } else if (name.includes('wood')) {
      mat.color.set(
        modelId === 'kitchen_cabinet' ||
          modelId === 'kitchen_sink' ||
          modelId === 'kitchen_stove'
          ? isStaff
            ? 0x9aa7b8
            : 0xdecbb5
          : isStaff
            ? 0x9e7d5f
            : 0xc99c72,
      );
      mat.roughness = 0.54;
      mat.metalness = 0.04;
    } else if (name.includes('metaldark')) {
      mat.color.set(modelId === 'tv' ? 0x111827 : 0x263142);
      mat.roughness = modelId === 'tv' ? 0.14 : 0.36;
      mat.metalness = modelId === 'tv' ? 0.35 : 0.72;
    } else if (name.includes('metallight')) {
      mat.color.set(isStaff ? 0xdbe4ef : 0xebeff4);
      mat.roughness = 0.26;
      mat.metalness = 0.62;
    } else if (name.includes('metalmedium')) {
      mat.color.set(isStaff ? 0x94a3b8 : 0xbcc5cf);
      mat.roughness = 0.32;
      mat.metalness = 0.68;
    } else if (name.includes('metal')) {
      mat.color.set(isStaff ? 0x9fb0c4 : 0xc0b6a9);
      mat.roughness = 0.3;
      mat.metalness = 0.65;
    } else {
      mat.roughness = Math.max(0.35, mat.roughness);
    }

    if (dimmed) {
      mat.transparent = true;
      mat.opacity = Math.min(mat.opacity, 0.2);
      mat.depthWrite = false;
    }
    mat.needsUpdate = true;
  } else if (dimmed) {
    mat.transparent = true;
    mat.opacity = 0.2;
    mat.depthWrite = false;
  }

  return mat;
}

// ============================================================================
// Room Furniture Layout Plans (Mapped to Verified Kenney CC0 .glb Manifest)
// ============================================================================

export function getDefaultRoomFurniturePlan(room: SpatialRoom): PlacementSpec[] {
  const innerW = Math.max(1.2, room.width - 0.36);
  const innerD = Math.max(1.0, room.depth - 0.36);
  const items: PlacementSpec[] = [];

  if (room.room_type === 'living') {
    const hasDining = innerW >= 4.4;
    const loungeX = hasDining ? -innerW * 0.22 : 0;
    const sofaW = Math.min(2.15, innerW * (hasDining ? 0.36 : 0.56));

    items.push(
      {
        modelId: 'sofa',
        x: loungeX,
        z: -innerD * 0.31,
        width: sofaW,
        rotY: 0,
        fallbackSize: [sofaW, 0.82, 0.85],
      },
      {
        modelId: 'coffee_table',
        x: loungeX,
        z: 0.14,
        width: Math.min(1.18, sofaW * 0.58),
        rotY: 0,
        fallbackSize: [1.1, 0.42, 0.65],
      },
      {
        modelId: 'armchair',
        x: loungeX - sofaW * 0.62,
        z: 0.22,
        width: 0.88,
        rotY: Math.PI * 0.38,
        fallbackSize: [0.85, 0.8, 0.78],
      },
      {
        modelId: 'tv_cabinet',
        x: loungeX,
        z: innerD * 0.33,
        width: Math.min(1.78, sofaW * 0.86),
        rotY: Math.PI,
        stackKey: 'tv_cabinet',
        fallbackSize: [1.7, 0.56, 0.48],
      },
      {
        modelId: 'tv',
        x: loungeX,
        z: innerD * 0.33,
        width: Math.min(1.28, sofaW * 0.62),
        rotY: Math.PI,
        stackOn: 'tv_cabinet',
        stackOffsetY: -0.01,
        fallbackSize: [1.25, 0.72, 0.14],
      },
      {
        modelId: 'floor_lamp',
        x: loungeX + sofaW * 0.61,
        z: -innerD * 0.34,
        width: 0.34,
        rotY: 0,
        fallbackSize: [0.34, 1.65, 0.34],
      },
      {
        modelId: 'plant',
        x: loungeX - sofaW * 0.63,
        z: innerD * 0.32,
        width: 0.46,
        rotY: 0.4,
        fallbackSize: [0.46, 1.2, 0.46],
      },
    );

    if (hasDining) {
      const diningX = innerW * 0.27;
      const tableW = Math.min(1.52, innerW * 0.26);
      items.push(
        {
          modelId: 'dining_table',
          x: diningX,
          z: -0.02,
          width: tableW,
          rotY: 0,
          stackKey: 'dining_table',
          fallbackSize: [tableW, 0.75, 0.82],
        },
        {
          modelId: 'plant_small',
          x: diningX,
          z: -0.02,
          width: 0.24,
          rotY: 0.2,
          stackOn: 'dining_table',
          fallbackSize: [0.22, 0.32, 0.22],
        },
        {
          modelId: 'dining_chair',
          x: diningX - tableW * 0.24,
          z: -0.68,
          width: 0.46,
          rotY: 0,
          fallbackSize: [0.45, 0.88, 0.45],
        },
        {
          modelId: 'dining_chair',
          x: diningX + tableW * 0.24,
          z: -0.68,
          width: 0.46,
          rotY: 0,
          fallbackSize: [0.45, 0.88, 0.45],
        },
        {
          modelId: 'dining_chair',
          x: diningX - tableW * 0.24,
          z: 0.64,
          width: 0.46,
          rotY: Math.PI,
          fallbackSize: [0.45, 0.88, 0.45],
        },
        {
          modelId: 'dining_chair',
          x: diningX + tableW * 0.24,
          z: 0.64,
          width: 0.46,
          rotY: Math.PI,
          fallbackSize: [0.45, 0.88, 0.45],
        },
        {
          modelId: 'plant',
          x: innerW * 0.43,
          z: -innerD * 0.36,
          width: 0.46,
          rotY: 1.1,
          fallbackSize: [0.45, 1.25, 0.45],
        },
      );
    }
  } else if (room.room_type === 'kitchen') {
    const modW = Math.min(0.84, innerW * 0.245);
    const modD = modW * (0.45 / 0.43);
    const northZ = -innerD / 2 + modD / 2 + 0.04;
    const eastX = innerW / 2 - modD / 2 - 0.04;
    const fridgeW = Math.min(0.84, innerW * 0.25);

    // North wall run: Fridge + Sink + Stove + Corner Cabinet
    items.push(
      {
        modelId: 'fridge',
        x: -innerW / 2 + fridgeW / 2 + 0.04,
        z: -innerD / 2 + 0.4,
        width: fridgeW,
        rotY: 0,
        fallbackSize: [fridgeW, 1.72, 0.68],
      },
      {
        modelId: 'kitchen_sink',
        x: eastX - modW * 2.02,
        z: northZ,
        width: modW,
        rotY: 0,
        fallbackSize: [modW, 0.9, modD],
      },
      {
        modelId: 'kitchen_stove',
        x: eastX - modW * 1.01,
        z: northZ,
        width: modW,
        rotY: 0,
        fallbackSize: [modW, 0.9, modD],
      },
      {
        modelId: 'kitchen_cabinet',
        x: eastX,
        z: northZ,
        width: modW,
        rotY: 0,
        stackKey: 'kitchen_corner',
        fallbackSize: [modW, 0.88, modD],
      },
      {
        modelId: 'plant_small',
        x: eastX + 0.08,
        z: northZ - 0.08,
        width: 0.22,
        rotY: 0.5,
        stackOn: 'kitchen_corner',
        fallbackSize: [0.2, 0.3, 0.2],
      },
    );

    // East wall L-return cabinets
    const returnStartZ = northZ + modD / 2 + modW / 2 + 0.02;
    if (returnStartZ + modW / 2 < innerD / 2) {
      items.push({
        modelId: 'kitchen_cabinet',
        x: eastX,
        z: returnStartZ,
        width: modW,
        rotY: -Math.PI / 2,
        fallbackSize: [modD, 0.88, modW],
      });
    }
    const returnSecondZ = returnStartZ + modW + 0.01;
    if (returnSecondZ + modW / 2 < innerD / 2 - 0.04) {
      items.push({
        modelId: 'kitchen_cabinet',
        x: eastX,
        z: returnSecondZ,
        width: modW,
        rotY: -Math.PI / 2,
        fallbackSize: [modD, 0.88, modW],
      });
    }
  } else if (room.room_type === 'bathroom') {
    const tubW = Math.min(1.68, innerW - 0.14);
    items.push(
      {
        modelId: 'bathtub',
        x: 0,
        z: -innerD / 2 + 0.44,
        width: tubW,
        rotY: 0,
        fallbackSize: [tubW, 0.58, 0.78],
      },
      {
        modelId: 'bathroom_sink',
        x: -innerW / 2 + 0.36,
        z: 0.28,
        width: Math.min(0.86, innerD * 0.28),
        rotY: Math.PI / 2,
        fallbackSize: [0.64, 0.88, 0.85],
      },
      {
        modelId: 'toilet',
        x: innerW / 2 - 0.38,
        z: innerD * 0.26,
        width: 0.5,
        rotY: -Math.PI / 2,
        fallbackSize: [0.62, 0.74, 0.5],
      },
    );
  } else if (room.room_type === 'bedroom') {
    const bedW = Math.min(1.86, innerW * 0.5);
    const bedCenterX = 0.28;
    const bedZ = -innerD / 2 + 1.16;
    const nsW = 0.46;

    items.push(
      {
        modelId: 'bed_double',
        x: bedCenterX,
        z: bedZ,
        width: bedW,
        rotY: 0,
        fallbackSize: [bedW, 0.72, 2.15],
      },
      {
        modelId: 'nightstand',
        x: bedCenterX - bedW / 2 - nsW / 2 - 0.06,
        z: -innerD / 2 + 0.28,
        width: nsW,
        rotY: 0,
        fallbackSize: [nsW, 0.48, 0.42],
      },
      {
        modelId: 'nightstand',
        x: bedCenterX + bedW / 2 + nsW / 2 + 0.06,
        z: -innerD / 2 + 0.28,
        width: nsW,
        rotY: 0,
        fallbackSize: [nsW, 0.48, 0.42],
      },
      {
        modelId: 'floor_lamp',
        x: innerW / 2 - 0.28,
        z: -innerD / 2 + 0.76,
        width: 0.32,
        rotY: 0,
        fallbackSize: [0.32, 1.55, 0.32],
      },
      {
        modelId: 'plant',
        x: innerW / 2 - 0.36,
        z: innerD / 2 - 0.38,
        width: 0.44,
        rotY: 0.7,
        fallbackSize: [0.44, 1.2, 0.44],
      },
    );
  } else if (room.room_type === 'study') {
    const deskW = Math.min(1.48, innerD * 0.45);
    const deskX = -innerW / 2 + 0.46;
    const deskZ = 0.14;
    const bcW = Math.min(0.88, innerW * 0.28);

    items.push(
      {
        modelId: 'desk',
        x: deskX,
        z: deskZ,
        width: deskW,
        rotY: Math.PI / 2,
        stackKey: 'study_desk',
        fallbackSize: [0.76, 0.76, deskW],
      },
      {
        modelId: 'plant_small',
        x: deskX - 0.14,
        z: deskZ - deskW * 0.34,
        width: 0.22,
        rotY: 0.3,
        stackOn: 'study_desk',
        fallbackSize: [0.22, 0.3, 0.22],
      },
      {
        modelId: 'desk_chair',
        x: deskX + 0.76,
        z: deskZ + 0.04,
        width: 0.62,
        rotY: -Math.PI / 2 + 0.24,
        fallbackSize: [0.6, 1.05, 0.58],
      },
      {
        modelId: 'bookcase',
        x: -0.22,
        z: -innerD / 2 + 0.32,
        width: bcW,
        rotY: 0,
        fallbackSize: [bcW, 1.82, 0.52],
      },
      {
        modelId: 'bookcase',
        x: -0.22 + bcW + 0.06,
        z: -innerD / 2 + 0.32,
        width: bcW,
        rotY: 0,
        fallbackSize: [bcW, 1.82, 0.52],
      },
      {
        modelId: 'plant',
        x: innerW / 2 - 0.38,
        z: innerD / 2 - 0.42,
        width: 0.46,
        rotY: 0.9,
        fallbackSize: [0.46, 1.25, 0.46],
      },
    );
  } else if (room.room_type === 'balcony') {
    const washerW = Math.min(0.72, innerD * 0.64);
    items.push(
      {
        modelId: 'washer',
        x: innerW / 2 - washerW / 2 - 0.18,
        z: -0.1,
        width: washerW,
        rotY: 0,
        fallbackSize: [washerW, 1.68, washerW],
      },
      {
        modelId: 'plant',
        x: -innerW / 2 + 0.42,
        z: 0.02,
        width: 0.44,
        rotY: 0.2,
        fallbackSize: [0.44, 1.15, 0.44],
      },
      {
        modelId: 'plant',
        x: -innerW / 2 + 1.0,
        z: -0.14,
        width: 0.38,
        rotY: 1.2,
        fallbackSize: [0.38, 1.0, 0.38],
      },
      {
        modelId: 'plant_small',
        x: -innerW / 2 + 1.5,
        z: 0.16,
        width: 0.28,
        rotY: 0.6,
        fallbackSize: [0.28, 0.38, 0.28],
      },
      {
        modelId: 'plant_small',
        x: innerW / 2 - washerW - 0.68,
        z: 0.14,
        width: 0.28,
        rotY: 1.8,
        fallbackSize: [0.28, 0.38, 0.28],
      },
    );
    if (innerW >= 4.2) {
      items.push({
        modelId: 'armchair',
        x: -0.15,
        z: -0.06,
        width: 0.78,
        rotY: 0.28,
        fallbackSize: [0.76, 0.74, 0.72],
      });
    }
  }

  return items;
}

function resolveItemLocalPos(
  item: RoomCatalogItem,
  room: SpatialRoom,
): { x: number; z: number } | null {
  if (
    typeof item.x !== 'number' ||
    !Number.isFinite(item.x) ||
    typeof item.z !== 'number' ||
    !Number.isFinite(item.z)
  ) {
    return null;
  }
  const halfW = room.width / 2;
  const halfD = room.depth / 2;

  // Canonical contract (spatial_defaults.py / spatial_validator.py / floorplan_importer.py):
  // item.x / item.z are WORLD meters; convert to room-local by subtracting (room.x, room.z).
  const fromWorldX = item.x - room.x;
  const fromWorldZ = item.z - room.z;
  const worldFitsRoom =
    Math.abs(fromWorldX) <= halfW + 0.45 && Math.abs(fromWorldZ) <= halfD + 0.45;
  if (worldFitsRoom) {
    return { x: fromWorldX, z: fromWorldZ };
  }

  // Graceful fallback for legacy local-saved coordinates (if already centered near 0,0)
  const rawFitsLocal =
    Math.abs(item.x) <= halfW + 0.25 &&
    Math.abs(item.z) <= halfD + 0.25 &&
    (Math.abs(item.x) > 0.001 || Math.abs(item.z) > 0.001);
  if (rawFitsLocal) {
    return { x: item.x, z: item.z };
  }

  return { x: fromWorldX, z: fromWorldZ };
}

/**
 * Build PlacementSpecs from a room's dynamic catalog_items when configured,
 * accurately mapping WORLD coordinates -> room-local coordinates, symmetrically
 * arranging multi-instance sets (dining chairs around dining_table, nightstands
 * flanking bed_double), and cleanly stacking tabletop items (TV on tv_cabinet,
 * desk plant on desk) with zero corner-clamping pileups.
 */
export function getRoomFurniturePlan(room: SpatialRoom): PlacementSpec[] {
  const defaults = getDefaultRoomFurniturePlan(room);
  const catalogItems = room.catalog_items;
  if (!catalogItems || catalogItems.length === 0) {
    return defaults;
  }

  const innerW = Math.max(1.2, room.width - 0.26);
  const innerD = Math.max(1.0, room.depth - 0.26);
  const maxX = Math.max(0.25, innerW / 2 - 0.28);
  const maxZ = Math.max(0.25, innerD / 2 - 0.28);

  // Pool of curated default slots keyed by modelId
  const slotQueues = new Map<ModelId, PlacementSpec[]>();
  for (const spec of defaults) {
    const queue = slotQueues.get(spec.modelId) || [];
    queue.push(spec);
    slotQueues.set(spec.modelId, queue);
  }

  const clampInsideRoom = (
    px: number,
    pz: number,
    w: number,
    d: number,
    rotY: number,
  ): [number, number] => {
    const absCos = Math.abs(Math.cos(rotY));
    const absSin = Math.abs(Math.sin(rotY));
    const effW = w * absCos + d * absSin;
    const effD = w * absSin + d * absCos;
    const boundX = Math.max(0.05, innerW / 2 - effW / 2 - 0.04);
    const boundZ = Math.max(0.05, innerD / 2 - effD / 2 - 0.04);
    return [
      Math.max(-boundX, Math.min(boundX, px)),
      Math.max(-boundZ, Math.min(boundZ, pz)),
    ];
  };

  // First pass: place primary/host furniture (tables, beds, tv_cabinets, desks, sofas, etc.)
  // so dependent sets (dining chairs, nightstands, TV, desk plants) align directly to them.
  const dependentModels = new Set<ModelId>([
    'dining_chair',
    'nightstand',
    'tv',
    'plant_small',
  ]);
  const orderedCatalog = [
    ...catalogItems.filter((it) => !dependentModels.has(toModelId(it.glb_model))),
    ...catalogItems.filter((it) => dependentModels.has(toModelId(it.glb_model))),
  ];

  const specs: PlacementSpec[] = [];
  const presentStackKeys = new Set<string>();
  const hostByModel = new Map<ModelId, PlacementSpec>();
  let overflowIdx = 0;

  const overflowCoords = (idx: number): [number, number] => {
    const ring: [number, number][] = [
      [-maxX * 0.55, maxZ * 0.52],
      [maxX * 0.55, maxZ * 0.52],
      [-maxX * 0.55, -maxZ * 0.52],
      [maxX * 0.55, -maxZ * 0.52],
      [0, maxZ * 0.55],
      [0, -maxZ * 0.55],
      [-maxX * 0.25, 0],
      [maxX * 0.25, 0],
    ];
    const [ox, oz] = ring[idx % ring.length];
    return [ox, oz];
  };

  const pushSpec = (spec: PlacementSpec) => {
    if (spec.stackKey) presentStackKeys.add(spec.stackKey);
    if (!hostByModel.has(spec.modelId)) hostByModel.set(spec.modelId, spec);
    specs.push(spec);
  };

  for (const item of orderedCatalog) {
    const modelId = toModelId(item.glb_model);
    const count = Math.max(1, Math.min(6, Math.round(item.quantity || 1)));
    const clampWidth = (rawW: number) =>
      Math.max(0.22, Math.min(rawW, Math.max(0.55, innerW * 0.68)));

    // --- 1. Symmetrical Dining Chairs arranged cleanly around the room's actual dining_table ---
    const diningHost = hostByModel.get('dining_table');
    if (modelId === 'dining_chair' && diningHost) {
      const cw =
        typeof item.width_m === 'number' && item.width_m > 0.15
          ? item.width_m
          : 0.48;
      const cd =
        typeof item.depth_m === 'number' && item.depth_m > 0.15
          ? item.depth_m
          : 0.52;
      const ch =
        typeof item.height_m === 'number' && item.height_m > 0.15
          ? item.height_m
          : 0.86;
      const tw = diningHost.width;
      const td = diningHost.fallbackSize?.[2] ?? 0.85;
      const trot = diningHost.rotY || 0;
      const cosT = Math.cos(trot);
      const sinT = Math.sin(trot);

      // Build ergonomic local offsets around dining table (long sides first, then short ends)
      const sideOffsetZ = td / 2 + cd * 0.42;
      const perLongSide = count <= 2 ? 1 : count <= 4 ? 2 : 3;
      const chairOffsets: [number, number, number][] = [];
      for (const sideSign of [-1, 1]) {
        for (let k = 0; k < perLongSide; k++) {
          const frac =
            perLongSide === 1
              ? 0
              : (k / (perLongSide - 1) - 0.5) * Math.min(0.62, (tw - 0.42) / tw);
          const ox = frac * tw;
          const oz = sideSign * sideOffsetZ;
          // At rotY = 0 chair back is at -Z (faces +Z); north side (-Z) faces +Z (0), south side (+Z) faces -Z (PI)
          const chairRotLocal = sideSign < 0 ? 0 : Math.PI;
          chairOffsets.push([ox, oz, chairRotLocal]);
        }
      }
      for (let i = 0; i < count; i++) {
        const [ox, oz, localRot] = chairOffsets[i % chairOffsets.length];
        // Rotate offset by table's Y rotation (Three.js rotation.y: x' = x*cos + z*sin, z' = -x*sin + z*cos)
        const rx = diningHost.x + ox * cosT + oz * sinT;
        const rz = diningHost.z - ox * sinT + oz * cosT;
        const finalRot = trot + localRot;
        const [cx, cz] = clampInsideRoom(rx, rz, cw, cd, finalRot);
        pushSpec({
          modelId,
          catalogItemId: i === 0 ? item.id : undefined,
          itemName: item.name,
          x: cx,
          z: cz,
          width: cw,
          rotY: finalRot,
          fallbackSize: [cw, ch, cd],
        });
      }
      continue;
    }

    // --- 2. Symmetrical Nightstands flanking the room's actual bed_double headboard ---
    const bedHost = hostByModel.get('bed_double');
    if (modelId === 'nightstand' && bedHost && count === 2) {
      const nw =
        typeof item.width_m === 'number' && item.width_m > 0.15
          ? item.width_m
          : 0.5;
      const nd =
        typeof item.depth_m === 'number' && item.depth_m > 0.15
          ? item.depth_m
          : 0.42;
      const nh =
        typeof item.height_m === 'number' && item.height_m > 0.15
          ? item.height_m
          : 0.5;
      const bw = bedHost.width;
      const bd = bedHost.fallbackSize?.[2] ?? 2.15;
      const brot = bedHost.rotY || 0;
      const cosB = Math.cos(brot);
      const sinB = Math.sin(brot);
      const offX = bw / 2 + nw / 2 + 0.08;
      const offZ = -bd / 2 + nd / 2 + 0.04;
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        const rx = bedHost.x + s * offX * cosB + offZ * sinB;
        const rz = bedHost.z - s * offX * sinB + offZ * cosB;
        const [cx, cz] = clampInsideRoom(rx, rz, nw, nd, brot);
        pushSpec({
          modelId,
          catalogItemId: i === 0 ? item.id : undefined,
          itemName: item.name,
          x: cx,
          z: cz,
          width: nw,
          rotY: brot,
          fallbackSize: [nw, nh, nd],
        });
      }
      continue;
    }

    // --- 3. TV cleanly centered & stacked on top of tv_cabinet ---
    const tvCabHost = hostByModel.get('tv_cabinet');
    if (modelId === 'tv' && tvCabHost) {
      const tw =
        typeof item.width_m === 'number' && item.width_m > 0.15
          ? Math.min(item.width_m, tvCabHost.width * 0.92)
          : Math.min(1.42, tvCabHost.width * 0.8);
      const td =
        typeof item.depth_m === 'number' && item.depth_m > 0.05
          ? item.depth_m
          : 0.12;
      const th =
        typeof item.height_m === 'number' && item.height_m > 0.1
          ? item.height_m
          : 0.84;
      pushSpec({
        modelId,
        catalogItemId: item.id,
        itemName: item.name,
        x: tvCabHost.x,
        z: tvCabHost.z,
        width: tw,
        rotY: tvCabHost.rotY,
        stackOn: 'tv_cabinet',
        stackOffsetY: -0.01,
        fallbackSize: [tw, th, td],
      });
      continue;
    }

    // --- 4. Small desk plant cleanly stacked on corner of study_desk ---
    const deskHost = hostByModel.get('desk');
    if (modelId === 'plant_small' && deskHost) {
      const pw =
        typeof item.width_m === 'number' && item.width_m > 0.1
          ? item.width_m
          : 0.24;
      const drot = deskHost.rotY || 0;
      const ox = -deskHost.width * 0.34;
      const oz = -(deskHost.fallbackSize?.[2] ?? 0.65) * 0.2;
      const rx = deskHost.x + ox * Math.cos(drot) + oz * Math.sin(drot);
      const rz = deskHost.z - ox * Math.sin(drot) + oz * Math.cos(drot);
      pushSpec({
        modelId,
        catalogItemId: item.id,
        itemName: item.name,
        x: rx,
        z: rz,
        width: pw,
        rotY: drot,
        stackOn: 'study_desk',
        fallbackSize: [pw, 0.35, pw],
      });
      continue;
    }

    // --- 5. General placement (World -> Room-Local with clean clamping) ---
    const localPos = resolveItemLocalPos(item, room);
    for (let i = 0; i < count; i++) {
      const queue = slotQueues.get(modelId);
      const anchor = queue && queue.length > 0 ? queue.shift() : undefined;

      const desiredWidth =
        typeof item.width_m === 'number' &&
        Number.isFinite(item.width_m) &&
        item.width_m > 0.15
          ? clampWidth(item.width_m)
          : anchor?.width || 0.72;
      const fbH =
        typeof item.height_m === 'number' && item.height_m > 0.1
          ? item.height_m
          : anchor?.fallbackSize?.[1] || 0.85;
      const fbD =
        typeof item.depth_m === 'number' && item.depth_m > 0.1
          ? item.depth_m
          : anchor?.fallbackSize?.[2] || desiredWidth * 0.75;

      let px: number;
      let pz: number;
      let rotY: number;

      if (i === 0 && localPos) {
        px = localPos.x;
        pz = localPos.z;
        rotY =
          typeof item.rotation_y === 'number' &&
          Number.isFinite(item.rotation_y)
            ? item.rotation_y
            : anchor?.rotY || 0;
      } else if (anchor) {
        px = anchor.x;
        pz = anchor.z;
        rotY =
          typeof item.rotation_y === 'number' &&
          Number.isFinite(item.rotation_y)
            ? item.rotation_y
            : anchor.rotY || 0;
      } else {
        const [ox, oz] = overflowCoords(overflowIdx++);
        px = ox;
        pz = oz;
        rotY =
          typeof item.rotation_y === 'number' &&
          Number.isFinite(item.rotation_y)
            ? item.rotation_y
            : 0;
      }

      const [cx, cz] = clampInsideRoom(px, pz, desiredWidth, fbD, rotY);
      const stackKey =
        modelId === 'tv_cabinet'
          ? 'tv_cabinet'
          : modelId === 'desk'
            ? 'study_desk'
            : anchor?.stackKey;

      pushSpec({
        modelId,
        catalogItemId: i === 0 ? item.id : undefined,
        itemName: item.name,
        x: cx,
        z: cz,
        width: desiredWidth,
        rotY,
        stackKey,
        stackOn: anchor?.stackOn,
        stackOffsetY: anchor?.stackOffsetY,
        fallbackSize: [desiredWidth, fbH, fbD],
      });
    }
  }

  // Ensure any stackOn target actually exists; otherwise ground cleanly
  for (const spec of specs) {
    if (spec.stackOn && !presentStackKeys.has(spec.stackOn)) {
      spec.stackOn = undefined;
    }
  }

  // Sort so stack parents always come before stacked children
  specs.sort((a, b) => {
    const aChild = a.stackOn ? 1 : 0;
    const bChild = b.stackOn ? 1 : 0;
    return aChild - bChild;
  });

  return specs;
}

export function createProceduralFallbackItem(
  spec: PlacementSpec,
  roomId: string,
  isStaff: boolean,
  dimmed: boolean,
  disposables: Disposable[],
): THREE.Object3D {
  const [w, h, d] = spec.fallbackSize || [spec.width, 0.65, spec.width * 0.75];
  const colorMap: Partial<Record<ModelId, number>> = {
    sofa: isStaff ? 0x64748b : 0xd6c4b0,
    armchair: isStaff ? 0x4b6a94 : 0xc57b52,
    bed_double: isStaff ? 0x566c8a : 0xc99c7b,
    plant: isStaff ? 0x3b8f6e : 0x42825e,
    plant_small: isStaff ? 0x3b8f6e : 0x42825e,
    bathtub: 0xf8fafc,
    toilet: 0xf8fafc,
    washer: 0xe2e8f0,
    fridge: 0xdbe4ef,
  };
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshStandardMaterial({
    color: colorMap[spec.modelId] ?? (isStaff ? 0x94a3b8 : 0xc99c72),
    roughness: 0.68,
    metalness: 0.08,
    transparent: dimmed,
    opacity: dimmed ? 0.2 : 1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, h / 2, 0);
  mesh.castShadow = !dimmed;
  mesh.receiveShadow = true;
  mesh.userData = { roomId };
  disposables.push(geo, mat);

  const holder = new THREE.Group();
  holder.add(mesh);
  return holder;
}

export async function populateRoomFurnitureAsync(
  furnitureGroup: THREE.Group,
  room: SpatialRoom,
  isStaff: boolean,
  dimmed: boolean,
  interactiveMeshes: THREE.Object3D[],
  disposables: Disposable[],
  isCancelled: () => boolean,
  nightMode = false,
): Promise<{ loadedCount: number; fallbackCount: number }> {
  if (isCancelled()) return { loadedCount: 0, fallbackCount: 0 };

  const specs = getRoomFurniturePlan(room);
  const stackTopHeights = new Map<string, number>();
  let loadedCount = 0;

  for (const spec of specs) {
    const baseY =
      spec.stackOn && stackTopHeights.has(spec.stackOn)
        ? (stackTopHeights.get(spec.stackOn) || FLOOR_TOP_Y) +
          (spec.stackOffsetY || 0)
        : (spec.y ?? FLOOR_TOP_Y);

    const built = buildProceduralFurniture(
      spec,
      isStaff,
      dimmed,
      nightMode,
      disposables,
    );
    built.group.position.set(spec.x, baseY, spec.z);
    built.group.rotation.y = spec.rotY || 0;
    built.group.userData = {
      roomId: room.id,
      catalogItemId: spec.catalogItemId,
      itemName: spec.itemName || spec.modelId,
      modelId: spec.modelId,
      width: spec.width,
      depth: spec.fallbackSize?.[2] ?? spec.width * 0.72,
    };

    built.group.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.userData = {
          ...child.userData,
          roomId: room.id,
          catalogItemId: spec.catalogItemId,
          itemName: spec.itemName || spec.modelId,
        };
        interactiveMeshes.push(child);
      }
    });

    furnitureGroup.add(built.group);

    // Soft grounded radial Contact Shadow under every floor-resting piece (zero floating feel)
    if (!spec.stackOn && !dimmed) {
      const fW = Math.max(0.32, spec.width * 1.24);
      const fD = Math.max(
        0.32,
        (spec.fallbackSize?.[2] ?? spec.width * 0.72) * 1.24,
      );
      const shGeo = new THREE.PlaneGeometry(fW, fD);
      const shMat = new THREE.MeshBasicMaterial({
        map: getContactShadowTexture(),
        transparent: true,
        opacity: nightMode ? 0.42 : 0.52,
        depthWrite: false,
      });
      const shMesh = new THREE.Mesh(shGeo, shMat);
      shMesh.rotation.x = -Math.PI / 2;
      shMesh.rotation.z = -(spec.rotY || 0);
      shMesh.position.set(spec.x, FLOOR_TOP_Y + 0.004, spec.z);
      furnitureGroup.add(shMesh);
      disposables.push(shGeo, shMat);
    }

    if (spec.stackKey) {
      stackTopHeights.set(spec.stackKey, baseY + built.height);
    }
    loadedCount += 1;
  }

  return { loadedCount, fallbackCount: 0 };
}
