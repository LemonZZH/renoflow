import * as THREE from 'three';
import type { ConcealedSystem, SpatialRoom } from '@/services/api';
import { getRugTexture } from './textures';
import { type Disposable, FLOOR_TOP_Y } from './types';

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

    // Architectural Fluted Oak Accent Panel + Minimalist Framed Artwork + 3500K Cove Glow on north back wall
    const wallZ = -room.depth / 2 + 0.095;
    const panelW = Math.min(2.4, innerW * 0.38);
    const panelH = 1.48;
    const oakSlatMat = new THREE.MeshStandardMaterial({
      color: 0xcba983,
      roughness: 0.58,
      metalness: 0.03,
      transparent: !active,
      opacity: active ? 1 : 0.18,
    });
    const coveGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfff5e0,
      emissive: new THREE.Color(0xffd28e),
      emissiveIntensity: active ? 0.78 : 0.08,
      roughness: 0.3,
      transparent: !active,
      opacity: active ? 0.95 : 0.15,
    });
    coveGlowMat.userData.lampGlow = true;
    coveGlowMat.userData.baseEmissive = 0.78;
    disposables.push(oakSlatMat, coveGlowMat);

    // Fluted wood vertical slats behind sofa
    const slatCount = 11;
    const slatSpan = panelW * 0.52;
    for (let i = 0; i < slatCount; i++) {
      const sx = loungeX - panelW * 0.5 + (i / (slatCount - 1)) * slatSpan;
      const sg = new THREE.BoxGeometry(0.036, panelH, 0.022);
      const sm = new THREE.Mesh(sg, oakSlatMat);
      sm.position.set(sx, FLOOR_TOP_Y + 0.85, wallZ + 0.012);
      sm.castShadow = active;
      sm.receiveShadow = true;
      roomGroup.add(sm);
      disposables.push(sg);
    }

    // Minimalist framed warm abstract gallery canvas
    const artFrameMat = new THREE.MeshStandardMaterial({
      color: 0x4b4239,
      roughness: 0.45,
      metalness: 0.2,
      transparent: !active,
      opacity: active ? 1 : 0.18,
    });
    const artCanvasMat = new THREE.MeshStandardMaterial({
      color: 0xf4eee4,
      roughness: 0.85,
      transparent: !active,
      opacity: active ? 1 : 0.18,
    });
    const artAccentMat = new THREE.MeshStandardMaterial({
      color: 0xc99c74,
      roughness: 0.8,
      transparent: !active,
      opacity: active ? 1 : 0.18,
    });
    disposables.push(artFrameMat, artCanvasMat, artAccentMat);

    const artX = loungeX + panelW * 0.24;
    const artY = FLOOR_TOP_Y + 1.18;
    const frameGeo = new THREE.BoxGeometry(0.76, 0.56, 0.026);
    const frameMesh = new THREE.Mesh(frameGeo, artFrameMat);
    frameMesh.position.set(artX, artY, wallZ + 0.016);
    roomGroup.add(frameMesh);
    const canvasGeo = new THREE.BoxGeometry(0.69, 0.49, 0.012);
    const canvasMesh = new THREE.Mesh(canvasGeo, artCanvasMat);
    canvasMesh.position.set(artX, artY, wallZ + 0.028);
    roomGroup.add(canvasMesh);
    const shapeGeo = new THREE.CircleGeometry(0.14, 24);
    const shapeMesh = new THREE.Mesh(shapeGeo, artAccentMat);
    shapeMesh.position.set(artX - 0.06, artY + 0.02, wallZ + 0.036);
    roomGroup.add(shapeMesh);
    disposables.push(frameGeo, canvasGeo, shapeGeo);

    // 3500K Recessed Cove Glow Strip along upper north wall
    const coveGeo = new THREE.BoxGeometry(Math.min(innerW * 0.82, 4.8), 0.022, 0.018);
    const coveMesh = new THREE.Mesh(coveGeo, coveGlowMat);
    coveMesh.position.set(0, FLOOR_TOP_Y + 1.54, wallZ + 0.018);
    roomGroup.add(coveMesh);
    disposables.push(coveGeo);

    // Sheer Linen Drapery Curtains framing south patio sliding doors
    const sheerMat = new THREE.MeshStandardMaterial({
      color: 0xefe7dc,
      roughness: 0.92,
      metalness: 0.0,
      transparent: true,
      opacity: active ? 0.82 : 0.14,
      side: THREE.DoubleSide,
    });
    const rodMat = new THREE.MeshStandardMaterial({
      color: 0x3a3a3e,
      roughness: 0.32,
      metalness: 0.7,
      transparent: !active,
      opacity: active ? 1 : 0.18,
    });
    disposables.push(sheerMat, rodMat);
    const curtainZ = room.depth / 2 - 0.24;
    const rodGeo = new THREE.CylinderGeometry(0.012, 0.012, innerW * 0.86, 10);
    rodGeo.rotateZ(Math.PI / 2);
    const rodMesh = new THREE.Mesh(rodGeo, rodMat);
    rodMesh.position.set(0, FLOOR_TOP_Y + 1.94, curtainZ);
    roomGroup.add(rodMesh);
    disposables.push(rodGeo);
    for (const sideSign of [-1, 1]) {
      const baseX = sideSign * (innerW * 0.39);
      for (let f = 0; f < 4; f++) {
        const foldGeo = new THREE.CylinderGeometry(0.032, 0.036, 1.88, 10);
        const fold = new THREE.Mesh(foldGeo, sheerMat);
        fold.position.set(baseX - sideSign * f * 0.068, FLOOR_TOP_Y + 0.98, curtainZ + (f % 2 === 0 ? 0.015 : -0.015));
        roomGroup.add(fold);
        disposables.push(foldGeo);
      }
    }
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
      color: 0xede5d9,
      roughness: 0.58,
      metalness: 0.03,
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
      color: 0xb79a7b,
      roughness: 0.35,
      metalness: 0.45,
      transparent: !active,
      opacity: active ? 0.92 : 0.16,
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

    // Bedroom warm headboard cove glow strip on north wall
    const bedCoveMat = new THREE.MeshStandardMaterial({
      color: 0xfff5e0,
      emissive: new THREE.Color(0xffd28e),
      emissiveIntensity: active ? 0.72 : 0.08,
      roughness: 0.3,
      transparent: !active,
      opacity: active ? 0.92 : 0.15,
    });
    bedCoveMat.userData.lampGlow = true;
    bedCoveMat.userData.baseEmissive = 0.72;
    const bedCoveGeo = new THREE.BoxGeometry(Math.min(2.2, innerW * 0.56), 0.02, 0.016);
    const bedCove = new THREE.Mesh(bedCoveGeo, bedCoveMat);
    bedCove.position.set(0.28, FLOOR_TOP_Y + 1.18, -room.depth / 2 + 0.105);
    roomGroup.add(bedCove);
    disposables.push(bedCoveGeo, bedCoveMat);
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
      color: 0xd8eee8,
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: active ? 0.4 : 0.1,
      depthWrite: false,
    });
    const glass = new THREE.Mesh(glassGeo, glassMat);
    glass.position.set(partX, FLOOR_TOP_Y + partH / 2, partZ);
    glass.userData = { roomId: room.id };
    roomGroup.add(glass);
    disposables.push(glassGeo, glassMat);

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x4b4640,
      roughness: 0.28,
      metalness: 0.72,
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
      color: 0xedf4f8,
      emissive: new THREE.Color(0xffe8c2),
      emissiveIntensity: active ? 0.34 : 0.04,
      roughness: 0.06,
      metalness: 0.85,
      transparent: !active,
      opacity: active ? 0.95 : 0.18,
    });
    mirrorMat.userData.lampGlow = true;
    mirrorMat.userData.baseEmissive = 0.34;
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
