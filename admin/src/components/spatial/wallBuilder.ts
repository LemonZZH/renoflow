import * as THREE from 'three';
import type { SpatialDoor, SpatialRoom, SpatialRoomType } from '@/services/api';
import { getWallPlasterBumpMap } from './textures';
import {
  type Disposable,
  type EdgeAnalysis,
  FLOOR_STORY_HEIGHT,
  FLOOR_TOP_Y,
  type SpatialPlanBounds,
  type ViewLayerMode,
  type WallMode,
  wallPairKey,
  type WallSide,
} from './types';

// Architectural Cutaway Walls, Explicit Real 3D Doors, Recessed Windows,
// Glass Balustrades & Sculptural Floating Staircases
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
  const roomFloor = room.floor_level || 1;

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
    if ((other.floor_level || 1) !== roomFloor) continue;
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

interface WallOpening {
  door: SpatialDoor;
  start: number;
  end: number;
  center: number;
  isOwner: boolean;
}

function findDoorsOnRoomSide(
  room: SpatialRoom,
  side: WallSide,
  doors: SpatialDoor[],
): WallOpening[] {
  const halfW = room.width / 2;
  const halfD = room.depth / 2;
  const horizontal = side === 'north' || side === 'south';
  const expectedAxis = horizontal ? 'x' : 'z';
  const wallWorldCoord =
    side === 'north'
      ? room.z - halfD
      : side === 'south'
        ? room.z + halfD
        : side === 'west'
          ? room.x - halfW
          : room.x + halfW;
  const roomFloor = room.floor_level || 1;
  const spanHalf = horizontal ? halfW : halfD;
  const eps = 0.22;

  const openings: WallOpening[] = [];
  for (const door of doors) {
    if ((door.floor_level || 1) !== roomFloor) continue;
    if (door.wall_axis !== expectedAxis) continue;
    if (door.from_room_id !== room.id && door.to_room_id !== room.id) continue;
    const doorFixed = horizontal ? door.z : door.x;
    if (Math.abs(doorFixed - wallWorldCoord) > eps) continue;
    const doorAlong = horizontal ? door.x - room.x : door.z - room.z;
    const halfDoor = Math.min(spanHalf - 0.12, (door.width_m || 0.9) / 2);
    const start = Math.max(-spanHalf + 0.08, doorAlong - halfDoor);
    const end = Math.min(spanHalf - 0.08, doorAlong + halfDoor);
    if (end - start < 0.45) continue;
    openings.push({
      door,
      start,
      end,
      center: (start + end) / 2,
      isOwner: door.from_room_id === room.id,
    });
  }
  openings.sort((a, b) => a.start - b.start);
  return openings;
}

function shouldHaveFallbackDoorway(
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

/** Build a sculptural oak + steel + glass floating staircase inside a duplex/villa room. */
export function buildRoomStaircase(
  roomGroup: THREE.Group,
  room: SpatialRoom,
  active: boolean,
  viewLayer: ViewLayerMode,
  disposables: Disposable[],
): void {
  if (!room.has_stairs) return;
  const isXray = viewLayer === 'concealed';
  const stairGroup = new THREE.Group();
  // Position neatly along the clear north-west / west-center strip of the living/hall room
  const stairW = 0.98;
  const runLen = Math.min(2.65, Math.max(1.9, room.depth * 0.56));
  const steps = 13;
  const totalRise = FLOOR_STORY_HEIGHT - 0.08;
  const stepRise = totalRise / steps;
  const stepDepth = runLen / steps;

  const oakMat = new THREE.MeshStandardMaterial({
    color: 0xc9a378,
    roughness: 0.52,
    metalness: 0.04,
    transparent: !active || isXray,
    opacity: active ? (isXray ? 0.3 : 1) : 0.16,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x3a3a3e,
    roughness: 0.38,
    metalness: 0.62,
    transparent: !active || isXray,
    opacity: active ? (isXray ? 0.3 : 1) : 0.16,
  });
  const glassRailMat = new THREE.MeshStandardMaterial({
    color: 0xdff2ec,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: active ? (isXray ? 0.14 : 0.36) : 0.08,
    depthWrite: false,
  });
  disposables.push(oakMat, steelMat, glassRailMat);

  // Floating oak treads ascending from +Z toward -Z
  const treadGeo = new THREE.BoxGeometry(stairW, 0.048, stepDepth + 0.04);
  disposables.push(treadGeo);
  for (let i = 0; i < steps; i++) {
    const tread = new THREE.Mesh(treadGeo, oakMat);
    const y = FLOOR_TOP_Y + (i + 1) * stepRise;
    const z = runLen / 2 - (i + 0.5) * stepDepth;
    tread.position.set(0, y, z);
    tread.castShadow = active && !isXray;
    tread.receiveShadow = true;
    stairGroup.add(tread);
  }

  // Twin sloped matte-steel stringers beneath treads
  const slopeLen = Math.hypot(runLen, totalRise);
  const slopeAngle = Math.atan2(totalRise, runLen);
  const stringerGeo = new THREE.BoxGeometry(0.055, 0.16, slopeLen);
  disposables.push(stringerGeo);
  for (const sx of [-stairW * 0.34, stairW * 0.34]) {
    const beam = new THREE.Mesh(stringerGeo, steelMat);
    beam.position.set(sx, FLOOR_TOP_Y + totalRise / 2 - 0.06, 0);
    beam.rotation.x = slopeAngle;
    beam.castShadow = active && !isXray;
    stairGroup.add(beam);
  }

  // Inner frosted glass handrail + slim oak top rail
  const railGeo = new THREE.BoxGeometry(0.025, 0.86, slopeLen);
  const topRailGeo = new THREE.BoxGeometry(0.055, 0.045, slopeLen);
  disposables.push(railGeo, topRailGeo);
  const glassRail = new THREE.Mesh(railGeo, glassRailMat);
  glassRail.position.set(stairW / 2 + 0.02, FLOOR_TOP_Y + totalRise / 2 + 0.48, 0);
  glassRail.rotation.x = slopeAngle;
  stairGroup.add(glassRail);

  const handRail = new THREE.Mesh(topRailGeo, oakMat);
  handRail.position.set(stairW / 2 + 0.02, FLOOR_TOP_Y + totalRise / 2 + 0.92, 0);
  handRail.rotation.x = slopeAngle;
  stairGroup.add(handRail);

  // Place cleanly in the clear West-South zone of the hall away from doors & sofa
  stairGroup.position.set(
    -room.width / 2 + stairW / 2 + 0.38,
    0,
    room.depth / 2 - runLen / 2 - 0.45,
  );
  roomGroup.add(stairGroup);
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
  doors: SpatialDoor[] = [],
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

  const plasterColor = isXray ? 0xd4d4d8 : 0xf7f4ef;
  const baseboardColor = 0xeae3d7;
  const capColor = isSelected ? 0x0071e3 : isXray ? 0xa1a1aa : 0xdad6ce;
  const frameColor = 0x3a3a3e;

  const wallBump = getWallPlasterBumpMap();
  const wallMat = new THREE.MeshStandardMaterial({
    color: plasterColor,
    bumpMap: isXray ? null : wallBump,
    bumpScale: 0.004,
    roughness: isXray ? 0.16 : 0.86,
    metalness: isXray ? 0.12 : 0.01,
    transparent: !active || isXray,
    opacity: active ? xrayWallOpacity : 0.12,
    depthWrite: active && !isXray,
  });
  const baseboardMat = new THREE.MeshStandardMaterial({
    color: baseboardColor,
    roughness: 0.56,
    metalness: 0.04,
    transparent: !active || isXray,
    opacity: active ? (isXray ? 0.3 : 1) : 0.12,
    depthWrite: active && !isXray,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: capColor,
    roughness: 0.42,
    metalness: isSelected ? 0.18 : 0.06,
    emissive: isSelected
      ? new THREE.Color(0x0071e3)
      : isXray
        ? new THREE.Color(0x71717a)
        : new THREE.Color(0x000000),
    emissiveIntensity: isSelected && active ? 0.24 : isXray && active ? 0.12 : 0,
    transparent: !active || isXray,
    opacity: active ? (isXray ? 0.7 : 1) : 0.14,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: frameColor,
    roughness: 0.34,
    metalness: 0.58,
    transparent: !active || isXray,
    opacity: active ? (isXray ? 0.45 : 1) : 0.16,
  });
  const oakDoorMat = new THREE.MeshStandardMaterial({
    color: 0xcba67c,
    roughness: 0.54,
    metalness: 0.04,
    transparent: !active || isXray,
    opacity: active ? (isXray ? 0.35 : 1) : 0.16,
  });
  const entryDoorMat = new THREE.MeshStandardMaterial({
    color: 0x3b3532,
    roughness: 0.42,
    metalness: 0.28,
    transparent: !active || isXray,
    opacity: active ? (isXray ? 0.35 : 1) : 0.16,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4a853,
    roughness: 0.25,
    metalness: 0.85,
  });
  const welcomeMat = new THREE.MeshStandardMaterial({
    color: 0x0071e3,
    roughness: 0.65,
    transparent: true,
    opacity: active ? 0.24 : 0.08,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xdff2ec,
    roughness: 0.06,
    metalness: 0.14,
    transparent: true,
    opacity: active ? (isXray ? 0.16 : 0.32) : 0.08,
    depthWrite: false,
  });
  disposables.push(
    wallMat,
    baseboardMat,
    capMat,
    frameMat,
    oakDoorMat,
    entryDoorMat,
    brassMat,
    welcomeMat,
    glassMat,
  );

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

    const renderDoorLeafAssembly = (opening: WallOpening, wallH: number) => {
      const { door, start, end, isOwner } = opening;
      const doorW = end - start;
      const doorH = Math.min(wallH, fullWalls ? 2.1 : Math.max(1.52, wallH));

      // Door jambs (crisp wood/metal frame on both sides of the opening)
      const jambMat = door.kind === 'entry' ? entryDoorMat : door.kind === 'sliding' ? frameMat : oakDoorMat;
      placeSegment(start - 0.032, start, FLOOR_TOP_Y, doorH, jambMat, wallT + 0.02, 0, false);
      placeSegment(end, end + 0.032, FLOOR_TOP_Y, doorH, jambMat, wallT + 0.02, 0, false);
      if (fullWalls && wallH > doorH + 0.05) {
        placeSegment(start - 0.03, end + 0.03, FLOOR_TOP_Y + doorH, 0.045, jambMat, wallT + 0.02, 0, false);
        placeSegment(start, end, FLOOR_TOP_Y + doorH + 0.045, wallH - doorH - 0.045, wallMat);
      }

      if (!isOwner) return;

      // Sliding glass door: aluminum track + twin partially-open translucent panels
      if (door.kind === 'sliding') {
        placeSegment(start, end, FLOOR_TOP_Y, 0.025, frameMat, wallT * 0.9, 0, false, false);
        placeSegment(start, end, FLOOR_TOP_Y + doorH - 0.045, 0.045, frameMat, wallT * 0.95, 0, false);
        const panelW = doorW * 0.42;
        // Left glass leaf pushed left, right glass leaf pushed right, leaving clear central passage
        placeSegment(start + 0.02, start + panelW, FLOOR_TOP_Y + 0.03, doorH - 0.08, glassMat, 0.026, -0.015, false, false);
        placeSegment(start + panelW - 0.03, start + panelW, FLOOR_TOP_Y + 0.03, doorH - 0.08, frameMat, 0.04, -0.015, false);
        placeSegment(end - panelW, end - 0.02, FLOOR_TOP_Y + 0.03, doorH - 0.08, glassMat, 0.026, 0.015, false, false);
        placeSegment(end - panelW, end - panelW + 0.03, FLOOR_TOP_Y + 0.03, doorH - 0.08, frameMat, 0.04, 0.015, false);
        return;
      }

      if (door.kind === 'archway') {
        return;
      }

      // Hinged / Entry door: pivoted ajar door leaf + lever handle + threshold mat (entry)
      const leafH = Math.max(1.38, Math.min(doorH - 0.04, 2.02));
      const leafMat = door.kind === 'entry' ? entryDoorMat : oakDoorMat;
      const hingeAtMin = (door.hinge_side ?? -1) <= 0;
      const hingeAlong = hingeAtMin ? start + 0.02 : end - 0.02;
      const swingDir = door.swing_dir ?? 1;
      const openAngle = door.kind === 'entry' ? 0.52 : 0.72; // ~30° entry / ~41° interior

      const pivot = new THREE.Group();
      if (horizontal) {
        pivot.position.set(hingeAlong, FLOOR_TOP_Y, fixedCoord);
      } else {
        pivot.position.set(fixedCoord, FLOOR_TOP_Y, hingeAlong);
      }

      const leafThick = door.kind === 'entry' ? 0.055 : 0.042;
      const leafLen = Math.max(0.42, doorW - 0.05);
      const leafGeo = horizontal
        ? new THREE.BoxGeometry(leafLen, leafH, leafThick)
        : new THREE.BoxGeometry(leafThick, leafH, leafLen);
      const leafMesh = new THREE.Mesh(leafGeo, leafMat);
      const offsetSign = hingeAtMin ? 1 : -1;
      if (horizontal) {
        leafMesh.position.set((offsetSign * leafLen) / 2, leafH / 2, 0);
        // Rotate around Y so the free end swings toward swingDir (+Z or -Z)
        pivot.rotation.y = (hingeAtMin ? -1 : 1) * swingDir * openAngle;
      } else {
        leafMesh.position.set(0, leafH / 2, (offsetSign * leafLen) / 2);
        // Rotate around Y so the free end swings toward swingDir (+X or -X)
        pivot.rotation.y = (hingeAtMin ? 1 : -1) * swingDir * openAngle;
      }
      leafMesh.castShadow = active && !isXray;
      leafMesh.receiveShadow = true;
      pivot.add(leafMesh);
      disposables.push(leafGeo);

      // Lever handle on both faces of door leaf
      const handleGeo = new THREE.BoxGeometry(
        horizontal ? 0.12 : 0.09,
        0.028,
        horizontal ? 0.09 : 0.12,
      );
      const handleMesh = new THREE.Mesh(handleGeo, brassMat);
      if (horizontal) {
        handleMesh.position.set(offsetSign * (leafLen - 0.11), Math.min(0.95, leafH * 0.52), 0);
      } else {
        handleMesh.position.set(0, Math.min(0.95, leafH * 0.52), offsetSign * (leafLen - 0.11));
      }
      pivot.add(handleMesh);
      disposables.push(handleGeo);
      roomGroup.add(pivot);

      // Crisp entry welcome threshold pad so the front entrance is unmistakable
      if (door.kind === 'entry') {
        const matW = horizontal ? doorW * 0.88 : 0.56;
        const matD = horizontal ? 0.56 : doorW * 0.88;
        const matGeo = new THREE.BoxGeometry(matW, 0.012, matD);
        const matMesh = new THREE.Mesh(matGeo, welcomeMat);
        const padDist = 0.36 * swingDir;
        if (horizontal) {
          matMesh.position.set((start + end) / 2, FLOOR_TOP_Y + 0.008, fixedCoord + padDist);
        } else {
          matMesh.position.set(fixedCoord + padDist, FLOOR_TOP_Y + 0.008, (start + end) / 2);
        }
        roomGroup.add(matMesh);
        disposables.push(matGeo);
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
      placeSegment(-span / 2, span / 2, FLOOR_TOP_Y + curbH, 0.025, capMat, wallT + 0.015);
      placeSegment(-span / 2 + 0.04, span / 2 - 0.04, FLOOR_TOP_Y + curbH + 0.02, railH - 0.04, glassMat, 0.024, 0, false, false);
      placeSegment(-span / 2, span / 2, FLOOR_TOP_Y + curbH + railH, 0.04, frameMat, 0.055);
      const postCount = Math.max(2, Math.round(span / 1.4) + 1);
      for (let i = 0; i < postCount; i++) {
        const p = -span / 2 + 0.04 + ((span - 0.08) * i) / (postCount - 1);
        placeSegment(p - 0.02, p + 0.02, FLOOR_TOP_Y + curbH, railH, frameMat, 0.045, 0, false);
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
      placeSegment(openStart, openEnd, FLOOR_TOP_Y, 0.05, frameMat, wallT * 0.9);
      placeSegment(openStart, openEnd, FLOOR_TOP_Y + doorH - 0.05, 0.055, frameMat, wallT * 0.9);
      placeSegment(openStart, openEnd, FLOOR_TOP_Y + 0.05, doorH - 0.1, glassMat, 0.028, 0, false, false);
      const panels = 3;
      for (let i = 0; i <= panels; i++) {
        const mx = openStart + (openSpan * i) / panels;
        placeSegment(mx - 0.022, mx + 0.022, FLOOR_TOP_Y + 0.04, doorH - 0.08, frameMat, 0.055, 0, false);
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
      placeSegment(-span / 2 + 0.08, span / 2 - 0.08, FLOOR_TOP_Y, 0.012, stripMat, 0.045, 0, false, false);
      continue;
    }

    // Determine wall height for cutaway architectural dollhouse perspective (+X, +Y, +Z camera)
    const sideDoors = findDoorsOnRoomSide(room, side, doors);
    const hasEntryDoor = sideDoors.some((o) => o.door.kind === 'entry');
    const isBackWall = (side === 'north' || side === 'west') && info.isOuter;
    const isFrontCutaway = (side === 'south' || side === 'east') && !info.neighbor && !hasEntryDoor;
    const h = isBackWall ? backH : hasEntryDoor ? Math.max(interiorH, 1.95) : isFrontCutaway ? frontCutH : interiorH;
    maxRoomWallH = Math.max(maxRoomWallH, h);

    // 1) Explicit doors on this wall side -> multi-interval wall carving + real 3D door assemblies!
    if (sideDoors.length > 0) {
      let cursor = -span / 2;
      for (const opening of sideDoors) {
        if (opening.start - cursor > 0.06) {
          placeSegment(cursor, opening.start, FLOOR_TOP_Y, h, wallMat);
          placeSegment(cursor, opening.start, FLOOR_TOP_Y + h, 0.03, capMat, wallT + 0.01);
          placeSegment(cursor, opening.start, FLOOR_TOP_Y, 0.085, baseboardMat, 0.02, wallT / 2 + 0.008, false, false);
        }
        renderDoorLeafAssembly(opening, h);
        cursor = Math.max(cursor, opening.end);
      }
      if (span / 2 - cursor > 0.06) {
        placeSegment(cursor, span / 2, FLOOR_TOP_Y, h, wallMat);
        placeSegment(cursor, span / 2, FLOOR_TOP_Y + h, 0.03, capMat, wallT + 0.01);
        placeSegment(cursor, span / 2, FLOOR_TOP_Y, 0.085, baseboardMat, 0.02, wallT / 2 + 0.008, false, false);
      }
      continue;
    }

    // 2) Tall back exterior wall with architectural daylight window
    if (isBackWall && span >= 2.1) {
      const winW = Math.min(span * 0.48, room.room_type === 'bathroom' ? 1.05 : 1.75);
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
      placeSegment(winStart - 0.03, winEnd + 0.03, FLOOR_TOP_Y + sillY - 0.025, 0.04, capMat, wallT + 0.04, 0.015);
      placeSegment(winStart, winEnd, FLOOR_TOP_Y + headerY - 0.03, 0.035, frameMat, wallT * 0.85);
      placeSegment(winStart, winStart + 0.035, FLOOR_TOP_Y + sillY, winH, frameMat, wallT * 0.85);
      placeSegment(winEnd - 0.035, winEnd, FLOOR_TOP_Y + sillY, winH, frameMat, wallT * 0.85);
      placeSegment(-0.016, 0.016, FLOOR_TOP_Y + sillY, winH, frameMat, wallT * 0.65, 0, false);
      placeSegment(winStart + 0.03, winEnd - 0.03, FLOOR_TOP_Y + sillY + 0.02, winH - 0.04, glassMat, 0.024, 0, false, false);
      placeSegment(-span / 2, span / 2, FLOOR_TOP_Y, 0.085, baseboardMat, 0.02, wallT / 2 + 0.008, false, false);
      placeSegment(-span / 2, span / 2, FLOOR_TOP_Y + h, 0.032, capMat, wallT + 0.012);
      continue;
    }

    // 3) Legacy fallback doorway only when plan has no explicit doors list at all
    if (
      doors.length === 0 &&
      info.neighbor &&
      shouldHaveFallbackDoorway(room.room_type, info.neighbor.room_type) &&
      info.sharedLength >= 1.55
    ) {
      const doorW = room.room_type === 'kitchen' || info.neighbor.room_type === 'kitchen' ? 1.15 : 0.9;
      const clampMargin = doorW / 2 + 0.22;
      const dc = Math.max(-span / 2 + clampMargin, Math.min(span / 2 - clampMargin, info.sharedCenterLocal));
      const dStart = dc - doorW / 2;
      const dEnd = dc + doorW / 2;
      placeSegment(-span / 2, dStart, FLOOR_TOP_Y, h, wallMat);
      placeSegment(dEnd, span / 2, FLOOR_TOP_Y, h, wallMat);
      placeSegment(dStart - 0.03, dStart, FLOOR_TOP_Y, h, frameMat, wallT + 0.014, 0, false);
      placeSegment(dEnd, dEnd + 0.03, FLOOR_TOP_Y, h, frameMat, wallT + 0.014, 0, false);
      placeSegment(-span / 2, dStart, FLOOR_TOP_Y + h, 0.03, capMat, wallT + 0.01);
      placeSegment(dEnd, span / 2, FLOOR_TOP_Y + h, 0.03, capMat, wallT + 0.01);
      continue;
    }

    // 4) Standard solid wall or low front cutaway wall
    placeSegment(-span / 2, span / 2, FLOOR_TOP_Y, h, wallMat);
    placeSegment(-span / 2, span / 2, FLOOR_TOP_Y + h, 0.032, capMat, wallT + 0.012);
    if (h > 0.7) {
      placeSegment(-span / 2, span / 2, FLOOR_TOP_Y, 0.085, baseboardMat, 0.02, wallT / 2 + 0.008, false, false);
    }
  }

  return maxRoomWallH;
}
