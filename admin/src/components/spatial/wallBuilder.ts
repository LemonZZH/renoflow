import * as THREE from 'three';
import type { SpatialRoom, SpatialRoomType } from '@/services/api';
import {
  type Disposable,
  type EdgeAnalysis,
  FLOOR_TOP_Y,
  type SpatialPlanBounds,
  type ViewLayerMode,
  type WallMode,
  wallPairKey,
  type WallSide,
} from './types';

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
