/**
 * High-Craft Procedural Architectural PBR Furniture Engine
 *
 * Adapted from wy51ai/floorplan-3d (MIT License, Copyright (c) 2026 wuyi;
 * see admin/LICENSE.floorplan-3d and admin/UPSTREAM.md).
 *
 * Builds detailed, real-scale interior furniture & appliances with
 * RoundedBoxGeometry, LatheGeometry, TubeGeometry, ExtrudeGeometry, recessed
 * cabinet fronts, metallic hardware, ceramics, and night-reactive lamp glow.
 * Zero network dependency, instant render, full X-Ray translucency support.
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Disposable, ModelId, PlacementSpec } from './types';

export interface ProceduralBuildResult {
  group: THREE.Group;
  height: number;
}

interface BuilderCtx {
  disposables: Disposable[];
  dimmed: boolean;
  nightMode: boolean;
  matCache: Map<string, THREE.MeshStandardMaterial>;
  rng: () => number;
}

function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function darker(hex: string, factor = 0.8): string {
  return `#${new THREE.Color(hex).multiplyScalar(factor).getHexString()}`;
}

function lighter(hex: string, factor = 0.2): string {
  return `#${new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), factor).getHexString()}`;
}

function getMat(
  ctx: BuilderCtx,
  color: string,
  opts: {
    roughness?: number;
    metalness?: number;
    emissive?: string;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
    lampGlow?: boolean;
    baseEmissive?: number;
  } = {},
): THREE.MeshStandardMaterial {
  const key = JSON.stringify([color, opts, ctx.dimmed, ctx.nightMode]);
  const cached = ctx.matCache.get(key);
  if (cached) return cached;

  const baseOpacity = opts.opacity ?? 1;
  const effectiveOpacity = ctx.dimmed ? Math.min(baseOpacity, 0.2) : baseOpacity;
  const effectiveEmissive = opts.lampGlow
    ? ctx.dimmed
      ? 0.08
      : ctx.nightMode
        ? (opts.baseEmissive ?? opts.emissiveIntensity ?? 0.5) * 2.4
        : (opts.baseEmissive ?? opts.emissiveIntensity ?? 0.45)
    : (opts.emissiveIntensity ?? 0);

  const m = new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.72,
    metalness: opts.metalness ?? 0.04,
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : undefined,
    emissiveIntensity: effectiveEmissive,
    transparent: ctx.dimmed || Boolean(opts.transparent),
    opacity: effectiveOpacity,
    depthWrite: !ctx.dimmed && !opts.transparent,
    side: opts.side ?? THREE.FrontSide,
  });
  if (opts.lampGlow) {
    m.userData.lampGlow = true;
    m.userData.baseEmissive = opts.baseEmissive ?? opts.emissiveIntensity ?? 0.45;
  }
  ctx.matCache.set(key, m);
  ctx.disposables.push(m);
  return m;
}

function addMesh(
  ctx: BuilderCtx,
  geo: THREE.BufferGeometry,
  m: THREE.Material | string,
  casts = true,
): THREE.Mesh {
  ctx.disposables.push(geo);
  const mat = typeof m === 'string' ? getMat(ctx, m) : m;
  const o = new THREE.Mesh(geo, mat);
  o.castShadow = !ctx.dimmed && casts;
  o.receiveShadow = true;
  return o;
}

function box(
  ctx: BuilderCtx,
  w: number,
  h: number,
  d: number,
  m: THREE.Material | string,
  x = 0,
  y = 0,
  z = 0,
  casts = true,
): THREE.Mesh {
  const o = addMesh(
    ctx,
    new THREE.BoxGeometry(Math.max(0.002, w), Math.max(0.002, h), Math.max(0.002, d)),
    m,
    casts,
  );
  o.position.set(x, y + h / 2, z);
  return o;
}

function rbox(
  ctx: BuilderCtx,
  w: number,
  h: number,
  d: number,
  m: THREE.Material | string,
  x = 0,
  y = 0,
  z = 0,
  r = 0.04,
): THREE.Mesh {
  const safeW = Math.max(0.006, w);
  const safeH = Math.max(0.006, h);
  const safeD = Math.max(0.006, d);
  const radius = Math.max(
    0.001,
    Math.min(r, safeW / 2 - 0.001, safeH / 2 - 0.001, safeD / 2 - 0.001),
  );
  const o = addMesh(
    ctx,
    new RoundedBoxGeometry(safeW, safeH, safeD, 3, radius),
    m,
  );
  o.position.set(x, y + safeH / 2, z);
  return o;
}

function cyl(
  ctx: BuilderCtx,
  rt: number,
  rb: number,
  h: number,
  m: THREE.Material | string,
  x = 0,
  y = 0,
  z = 0,
  seg = 24,
): THREE.Mesh {
  const o = addMesh(ctx, new THREE.CylinderGeometry(rt, rb, h, seg), m);
  o.position.set(x, y + h / 2, z);
  return o;
}

function lathe(
  ctx: BuilderCtx,
  pts: [number, number][],
  m: THREE.Material | string,
  x = 0,
  y = 0,
  z = 0,
  seg = 32,
): THREE.Mesh {
  const vecs = pts.map(([r, h]) => new THREE.Vector2(Math.max(r, 1e-4), h));
  const o = addMesh(ctx, new THREE.LatheGeometry(vecs, seg), m);
  o.position.set(x, y, z);
  return o;
}

function rod(
  ctx: BuilderCtx,
  a: [number, number, number],
  b: [number, number, number],
  r0: number,
  m: THREE.Material | string,
  r1 = r0,
  seg = 10,
): THREE.Mesh {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const len = Math.max(0.002, A.distanceTo(B));
  const o = addMesh(ctx, new THREE.CylinderGeometry(r1, r0, len, seg), m);
  o.position.copy(A).add(B).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    B.clone().sub(A).normalize(),
  );
  return o;
}

function tube(
  ctx: BuilderCtx,
  pts: [number, number, number][],
  r: number,
  m: THREE.Material | string,
  seg = 28,
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(
    pts.map((p) => new THREE.Vector3(...p)),
    false,
    'centripetal',
  );
  return addMesh(ctx, new THREE.TubeGeometry(curve, seg, r, 10), m);
}

function blob(
  ctx: BuilderCtx,
  rx: number,
  ry: number,
  rz: number,
  m: THREE.Material | string,
  x = 0,
  y = 0,
  z = 0,
  seg = 18,
): THREE.Mesh {
  const o = addMesh(
    ctx,
    new THREE.SphereGeometry(1, seg, Math.max(8, Math.round(seg * 0.7))),
    m,
  );
  o.scale.set(rx, ry, rz);
  o.position.set(x, y, z);
  return o;
}

function ring(
  ctx: BuilderCtx,
  R: number,
  r: number,
  m: THREE.Material | string,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const o = addMesh(ctx, new THREE.TorusGeometry(R, r, 10, 36), m);
  o.rotation.x = Math.PI / 2;
  o.position.set(x, y, z);
  return o;
}

function rrect(w: number, d: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  const rr = Math.max(0.002, Math.min(r, w / 2 - 0.001, d / 2 - 0.001));
  s.moveTo(x + rr, y);
  s.lineTo(x + w - rr, y);
  s.quadraticCurveTo(x + w, y, x + w, y + rr);
  s.lineTo(x + w, y + d - rr);
  s.quadraticCurveTo(x + w, y + d, x + w - rr, y + d);
  s.lineTo(x + rr, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - rr);
  s.lineTo(x, y + rr);
  s.quadraticCurveTo(x, y, x + rr, y);
  return s;
}

function shell(
  ctx: BuilderCtx,
  w: number,
  d: number,
  h: number,
  t: number,
  r: number,
  m: THREE.Material | string,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const s = rrect(w, d, r);
  s.holes.push(rrect(Math.max(0.04, w - 2 * t), Math.max(0.04, d - 2 * t), Math.max(0.004, r - t)));
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: h,
    bevelEnabled: false,
    curveSegments: 10,
  });
  geo.rotateX(-Math.PI / 2);
  const o = addMesh(ctx, geo, m);
  o.position.set(x, y, z);
  return o;
}

function rotObj<T extends THREE.Object3D>(o: T, x = 0, y = 0, z = 0): T {
  o.rotation.set(x, y, z);
  return o;
}

function addLegs(
  ctx: BuilderCtx,
  g: THREE.Group,
  w: number,
  d: number,
  h: number,
  m: THREE.Material,
  inset = 0.05,
  r = 0.018,
) {
  for (const [a, b] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    g.add(
      rod(
        ctx,
        [a * (w / 2 - inset), 0, b * (d / 2 - inset)],
        [a * (w / 2 - inset), h, b * (d / 2 - inset)],
        r * 0.7,
        m,
        r,
      ),
    );
  }
}

function addPull(
  ctx: BuilderCtx,
  g: THREE.Group,
  len: number,
  vert: boolean,
  x: number,
  y: number,
  z: number,
) {
  const m = getMat(ctx, '#b9b3a8', { metalness: 0.85, roughness: 0.28 });
  const o = new THREE.Group();
  o.add(
    vert
      ? box(ctx, 0.01, len, 0.01, m, 0, -len / 2, 0.026)
      : box(ctx, len, 0.01, 0.01, m, 0, -0.005, 0.026),
  );
  for (const s of [-1, 1]) {
    o.add(
      vert
        ? box(ctx, 0.008, 0.008, 0.026, m, 0, s * (len / 2 - 0.015) - 0.004, 0.013)
        : box(ctx, 0.008, 0.008, 0.026, m, s * (len / 2 - 0.015), -0.004, 0.013),
    );
  }
  o.position.set(x, y, z);
  g.add(o);
}

function addFronts(
  ctx: BuilderCtx,
  g: THREE.Group,
  x0: number,
  y0: number,
  w: number,
  h: number,
  z: number,
  nx: number,
  ny: number,
  m: THREE.Material,
  hd: 'bar' | 'edge' | 'none' = 'bar',
  hy: number | null = null,
) {
  const gap = 0.005;
  const pw = w / nx;
  const ph = h / ny;
  const fz = z + 0.018;
  g.add(box(ctx, w, h, 0.002, '#2a2724', x0 + w / 2, y0, z + 0.001));
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const cx = x0 + pw * (i + 0.5);
      const yb = y0 + ph * j;
      const isDrawer = ph < 0.4 && pw >= ph;
      g.add(rbox(ctx, pw - gap, ph - gap, 0.018, m, cx, yb + gap / 2, z + 0.009, 0.003));
      if (hd === 'none') continue;
      if (hd === 'edge') {
        g.add(box(ctx, Math.max(0.06, pw - 0.05), 0.01, 0.006, '#3c3a37', cx, yb + ph - gap - 0.018, fz));
        continue;
      }
      if (isDrawer) {
        addPull(ctx, g, Math.min(0.28, pw * 0.45), false, cx, yb + ph / 2, fz);
        continue;
      }
      const len = Math.min(0.42, ph * 0.35);
      const hx =
        nx === 1
          ? cx + pw / 2 - 0.045
          : i % 2
            ? cx - pw / 2 + 0.04
            : cx + pw / 2 - 0.04;
      const y = Math.min(
        yb + ph - 0.05 - len / 2,
        Math.max(yb + 0.05 + len / 2, hy ?? yb + ph / 2),
      );
      addPull(ctx, g, len, true, hx, y, fz);
    }
  }
}

function addVase(
  ctx: BuilderCtx,
  g: THREE.Group,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  c: string,
  flowers = true,
) {
  const pts: [number, number][] = [
    [0, 0],
    [r * 0.65, 0],
    [r, h * 0.32],
    [r * 0.92, h * 0.62],
    [r * 0.42, h * 0.86],
    [r * 0.5, h],
  ];
  g.add(lathe(ctx, pts, getMat(ctx, c, { roughness: 0.32, side: THREE.DoubleSide }), x, y, z, 24));
  if (!flowers) return;
  const cols = ['#f3e6d8', '#e8b4a0', '#f6d27a', '#ffffff'];
  for (let k = 0; k < 4; k++) {
    const a = k * 1.55 + ctx.rng() * 0.4;
    const s = 0.025 + ctx.rng() * 0.04;
    const top: [number, number, number] = [
      x + Math.cos(a) * s,
      y + h + 0.1 + ctx.rng() * 0.12,
      z + Math.sin(a) * s,
    ];
    g.add(
      rod(ctx, [x, y + h * 0.6, z], top, 0.003, '#5d7c46', 0.003, 6),
      blob(ctx, 0.02, 0.016, 0.02, cols[k % 4], top[0], top[1], top[2], 10),
    );
  }
}

function addTableLamp(
  ctx: BuilderCtx,
  g: THREE.Group,
  x: number,
  y: number,
  z: number,
  s = 1,
) {
  const cer = getMat(ctx, '#fbfbf9', { roughness: 0.25 });
  const shade = getMat(ctx, '#f6ecd9', {
    emissive: '#ffdca0',
    emissiveIntensity: 0.42,
    roughness: 0.9,
    side: THREE.DoubleSide,
    lampGlow: true,
    baseEmissive: 0.42,
  });
  const bulb = getMat(ctx, '#ffffff', {
    emissive: '#ffe2b0',
    emissiveIntensity: 1.0,
    roughness: 0.5,
    lampGlow: true,
    baseEmissive: 1.0,
  });
  g.add(
    lathe(
      ctx,
      [
        [0, 0],
        [0.06 * s, 0],
        [0.075 * s, 0.05 * s],
        [0.08 * s, 0.12 * s],
        [0.055 * s, 0.2 * s],
        [0.018 * s, 0.25 * s],
        [0.012 * s, 0.3 * s],
      ],
      cer,
      x,
      y,
      z,
      24,
    ),
    lathe(ctx, [[0.13 * s, 0], [0.1 * s, 0.18 * s]], shade, x, y + 0.26 * s, z, 28),
    blob(ctx, 0.03 * s, 0.03 * s, 0.03 * s, bulb, x, y + 0.31 * s, z, 10),
  );
}

function addPlate(
  ctx: BuilderCtx,
  g: THREE.Group,
  r: number,
  x: number,
  y: number,
  z: number,
) {
  const cer = getMat(ctx, '#fbfbf9', { roughness: 0.14, side: THREE.DoubleSide });
  g.add(
    lathe(
      ctx,
      [
        [0, 0],
        [r * 0.6, 0],
        [r * 0.72, 0.008],
        [r, 0.02],
      ],
      cer,
      x,
      y,
      z,
      24,
    ),
  );
}

function defaultColorForModel(modelId: ModelId, isStaff: boolean): string {
  const map: Record<ModelId, string> = {
    sofa: isStaff ? '#6b7585' : '#cfc2b2',
    armchair: isStaff ? '#4b637e' : '#b87654',
    coffee_table: isStaff ? '#8c7a69' : '#c8a98a',
    tv_cabinet: isStaff ? '#545b66' : '#c5ae93',
    tv: '#18181a',
    dining_table: isStaff ? '#8e745c' : '#c59e77',
    dining_chair: isStaff ? '#5b6675' : '#a89684',
    floor_lamp: '#b6a58e',
    plant: '#5f8f4e',
    plant_small: '#689a56',
    kitchen_cabinet: isStaff ? '#8b95a3' : '#e4ded5',
    kitchen_stove: '#141416',
    kitchen_sink: '#c7ccd1',
    fridge: isStaff ? '#b9c2cc' : '#dce1e6',
    bathroom_sink: isStaff ? '#7c8796' : '#d6cfc4',
    toilet: '#fbfbf9',
    bathtub: '#fbfbf9',
    bed_double: isStaff ? '#6a788c' : '#c7a48a',
    nightstand: isStaff ? '#78685a' : '#c4a482',
    desk: isStaff ? '#8c7863' : '#c9a682',
    desk_chair: isStaff ? '#475569' : '#6b6560',
    bookcase: isStaff ? '#78685a' : '#c09c77',
    washer: '#e8ecef',
  };
  return map[modelId] || '#c8bcae';
}

export function buildProceduralFurniture(
  spec: PlacementSpec,
  isStaff: boolean,
  dimmed: boolean,
  nightMode: boolean,
  disposables: Disposable[],
): ProceduralBuildResult {
  const g = new THREE.Group();
  const w = Math.max(0.22, spec.width);
  const d = Math.max(0.18, spec.fallbackSize?.[2] ?? w * 0.72);
  const bz = -d / 2;
  const c = defaultColorForModel(spec.modelId, isStaff);
  const seed = Math.round(w * 97 + d * 131 + (spec.x + 10) * 19 + (spec.z + 10) * 29);
  const ctx: BuilderCtx = {
    disposables,
    dimmed,
    nightMode,
    matCache: new Map(),
    rng: makeRng(seed),
  };

  const woodM = (hex: string) => getMat(ctx, hex, { roughness: 0.56, metalness: 0.04 });
  const fabric = (hex: string) => getMat(ctx, hex, { roughness: 0.94, metalness: 0.01 });
  const chrome = () => getMat(ctx, '#eef0f2', { metalness: 0.95, roughness: 0.1 });
  const blackMetal = () => getMat(ctx, '#27272a', { metalness: 0.62, roughness: 0.38 });
  const ceramic = (extra: { side?: THREE.Side } = {}) =>
    getMat(ctx, '#fbfbf9', { roughness: 0.14, metalness: 0.04, ...extra });
  const mirror = () => getMat(ctx, '#dfeaee', { metalness: 0.6, roughness: 0.08 });
  const screenMat = (glow = '#1d2d40') =>
    getMat(ctx, '#0b0e13', {
      roughness: 0.12,
      metalness: 0.35,
      emissive: glow,
      emissiveIntensity: nightMode ? 0.55 : 0.32,
    });

  let topHeight = spec.fallbackSize?.[1] ?? 0.8;

  switch (spec.modelId) {
    case 'bed_double': {
      const fr = woodM('#7d6550');
      const fab = fabric(c);
      const fh = 0.28;
      const mt = 0.22;
      const top = fh + mt;
      const n = Math.max(3, Math.round(w / 0.3));
      const sw = (w - 0.04) / n;
      g.add(
        box(ctx, w - 0.12, 0.06, d - 0.14, '#3d342d', 0, 0, 0.03),
        rbox(ctx, w, fh - 0.06, d - 0.08, fr, 0, 0.06, 0.04, 0.015),
        rbox(ctx, w, 1.06, 0.06, fr, 0, 0, bz + 0.03, 0.012),
      );
      for (let i = 0; i < n; i++) {
        g.add(
          rbox(
            ctx,
            sw - 0.006,
            0.6,
            0.055,
            fabric(darker(c, 0.82)),
            -w / 2 + 0.02 + sw * (i + 0.5),
            0.4,
            bz + 0.075,
            0.024,
          ),
        );
      }
      const md = Math.max(0.8, d - 0.13);
      const dd = md * 0.66;
      const dz = d / 2 - 0.015 - dd / 2;
      g.add(
        rbox(ctx, w - 0.06, mt, md, '#f6f3ee', 0, fh, bz + 0.11 + md / 2, 0.065),
        rbox(ctx, w + 0.02, 0.26, dd, fab, 0, top - 0.19, dz, 0.04),
        rbox(ctx, w + 0.024, 0.06, 0.22, fabric('#fbfaf7'), 0, top + 0.025, dz - dd / 2 + 0.11, 0.025),
        rbox(ctx, w + 0.045, 0.275, Math.min(0.4, dd * 0.36), fabric(darker(c, 0.64)), 0, top - 0.195, d / 2 - 0.32, 0.03),
      );
      const np = w >= 1.3 ? 2 : 1;
      const pw = (w - 0.16 - (np - 1) * 0.06) / np;
      for (let i = 0; i < np; i++) {
        const x = -w / 2 + 0.08 + pw / 2 + i * (pw + 0.06);
        g.add(
          rotObj(rbox(ctx, pw, 0.14, 0.38, fabric('#ffffff'), x, top - 0.01, bz + 0.32, 0.065), -0.26),
          rotObj(
            rbox(ctx, pw * 0.62, 0.28, 0.1, fabric(i ? '#efe7da' : darker(c, 0.7)), x, top, bz + 0.5, 0.04),
            -0.3,
          ),
        );
      }
      topHeight = 1.06;
      break;
    }

    case 'sofa':
    case 'armchair': {
      const fab = fabric(c);
      const dk = fabric(darker(c, 0.86));
      const a = Math.min(0.18, w * 0.14);
      const n = spec.modelId === 'armchair' ? 1 : w > 2.0 ? 3 : 2;
      const cw = (w - 2 * a) / n;
      const bd = Math.min(0.2, d * 0.24);
      const lh = 0.12;
      const sd = Math.max(0.35, d - bd - 0.02);
      addLegs(ctx, g, w, d, lh, woodM('#3a3027'), 0.07, 0.017);
      g.add(
        rbox(ctx, w, 0.16, d, dk, 0, lh, 0, 0.03),
        rbox(ctx, w, 0.72, bd, dk, 0, lh, bz + bd / 2, 0.06),
      );
      for (const s of [-1, 1]) {
        g.add(rbox(ctx, a, 0.5, d, dk, s * (w / 2 - a / 2), lh, 0, 0.065));
      }
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + a + cw / 2 + i * cw;
        g.add(
          rbox(ctx, cw - 0.012, 0.15, sd, fab, x, lh + 0.16, bz + bd + sd / 2, 0.052),
          rotObj(rbox(ctx, cw - 0.03, 0.43, 0.16, fab, x, lh + 0.29, bz + bd + 0.08, 0.065), -0.16),
        );
      }
      if (n > 1) {
        for (const s of [-1, 1]) {
          g.add(
            rotObj(
              rbox(
                ctx,
                0.38,
                0.38,
                0.11,
                fabric(s < 0 ? '#ece5d8' : darker(c, 0.7)),
                s * (w / 2 - a - 0.24),
                lh + 0.31,
                bz + bd + 0.2,
                0.055,
              ),
              -0.3,
              s * -0.25,
            ),
          );
        }
      } else {
        g.add(rotObj(rbox(ctx, 0.36, 0.24, 0.1, fabric('#ece5d8'), 0, lh + 0.32, bz + bd + 0.18, 0.045), -0.25));
      }
      topHeight = 0.86;
      break;
    }

    case 'coffee_table': {
      const tm = getMat(ctx, c, { roughness: 0.36 });
      const lw = woodM('#3a3027');
      for (const [a, b] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        g.add(
          rod(
            ctx,
            [a * (w / 2 - 0.05), 0, b * (d / 2 - 0.05)],
            [a * (w / 2 - 0.07), 0.365, b * (d / 2 - 0.07)],
            0.012,
            lw,
            0.019,
          ),
        );
      }
      g.add(
        rbox(ctx, w, 0.035, d, tm, 0, 0.365, 0, 0.015),
        rbox(ctx, w - 0.12, 0.02, d - 0.12, woodM(darker(c, 0.85)), 0, 0.12, 0, 0.006),
        box(ctx, Math.min(0.28, w * 0.26), 0.028, 0.2, '#2f5d62', w * 0.18, 0.14, 0),
        rbox(ctx, Math.min(0.36, w * 0.32), 0.015, Math.min(0.22, d * 0.36), woodM('#6b543f'), -w * 0.18, 0.4, 0, 0.006),
      );
      addVase(ctx, g, w * 0.22, 0.4, -0.04, 0.048, 0.16, '#e9e2d6');
      topHeight = 0.42;
      break;
    }

    case 'tv_cabinet': {
      const sm = getMat(ctx, c, { roughness: 0.48 });
      const n = Math.max(2, Math.round(w / 0.58));
      addLegs(ctx, g, w, d, 0.1, blackMetal(), 0.08, 0.012);
      g.add(rbox(ctx, w, 0.4, d - 0.02, sm, 0, 0.1, -0.01, 0.01));
      addFronts(ctx, g, -w / 2 + 0.005, 0.105, w - 0.01, 0.39, d / 2 - 0.02, n, 1, sm, 'edge');
      g.add(
        rbox(ctx, Math.min(0.85, w * 0.5), 0.055, 0.085, '#27272a', 0, 0.5, -0.02, 0.018),
        box(ctx, 0.22, 0.03, 0.16, '#a9433b', -w / 2 + 0.24, 0.5, 0),
      );
      addVase(ctx, g, w / 2 - 0.2, 0.5, 0, 0.052, 0.22, '#d8cfc2');
      topHeight = 0.51;
      break;
    }

    case 'tv': {
      const th = Math.min(0.84, w * 0.5625);
      const standH = 0.08;
      g.add(
        rbox(ctx, Math.min(0.46, w * 0.38), 0.018, 0.18, blackMetal(), 0, 0, 0, 0.006),
        box(ctx, 0.06, standH, 0.03, blackMetal(), 0, 0.018, -0.02),
        rbox(ctx, w, th, 0.026, getMat(ctx, '#18181a', { roughness: 0.36, metalness: 0.32 }), 0, standH, 0, 0.004),
        box(ctx, w - 0.02, th - 0.026, 0.003, screenMat(), 0, standH + 0.013, 0.014),
      );
      topHeight = standH + th;
      break;
    }

    case 'dining_table': {
      const tm = getMat(ctx, c, { roughness: 0.4 });
      const lw = woodM(darker(c, 0.56));
      const ns = Math.max(1, Math.round(w / 0.64));
      const top = 0.75;
      for (const [a, b] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        g.add(
          rod(
            ctx,
            [a * (w / 2 - 0.08), 0, b * (d / 2 - 0.08)],
            [a * (w / 2 - 0.1), 0.715, b * (d / 2 - 0.1)],
            0.016,
            lw,
            0.025,
          ),
        );
      }
      g.add(
        rbox(ctx, w, 0.035, d, tm, 0, 0.715, 0, 0.012),
        box(ctx, w - 0.22, 0.065, d - 0.22, lw, 0, 0.65),
        box(ctx, w * 0.7, 0.003, Math.min(0.3, d * 0.34), fabric('#b9a58c'), 0, top, 0),
      );
      for (let i = 0; i < ns; i++) {
        for (const s of [-1, 1]) {
          const x = -w / 2 + (w / ns) * (i + 0.5);
          const z = s * (d / 2 - 0.16);
          addPlate(ctx, g, 0.11, x, top + 0.003, z);
        }
      }
      addVase(ctx, g, 0, top + 0.003, 0, 0.055, 0.19, '#e9e2d6');
      topHeight = 0.76;
      break;
    }

    case 'dining_chair': {
      const lw = woodM('#6b543f');
      const fab = fabric(c);
      const sy = 0.44;
      for (const s of [-1, 1]) {
        g.add(
          rod(ctx, [s * (w / 2 - 0.04), 0, d / 2 - 0.05], [s * (w / 2 - 0.05), sy, d / 2 - 0.07], 0.012, lw, 0.017),
          rod(ctx, [s * (w / 2 - 0.04), 0, bz + 0.03], [s * (w / 2 - 0.05), 0.85, bz + 0.07], 0.012, lw, 0.017),
          box(ctx, 0.02, 0.024, d - 0.12, lw, s * (w / 2 - 0.045), 0.18, 0),
        );
      }
      g.add(
        box(ctx, w - 0.08, 0.024, 0.02, lw, 0, 0.15, d / 2 - 0.06),
        box(ctx, w - 0.08, 0.024, 0.02, lw, 0, 0.15, bz + 0.05),
        box(ctx, w - 0.06, 0.036, d - 0.1, lw, 0, sy - 0.03, 0),
        rbox(ctx, w - 0.04, 0.05, d - 0.08, fab, 0, sy, 0.005, 0.022),
        rotObj(rbox(ctx, w - 0.08, 0.15, 0.025, lw, 0, 0.65, bz + 0.065, 0.012), -0.12),
      );
      topHeight = 0.86;
      break;
    }

    case 'floor_lamp': {
      const r = Math.min(w, d) / 2;
      const lm = getMat(ctx, c, { roughness: 0.34, metalness: 0.55 });
      const shade = getMat(ctx, '#f6ecd9', {
        emissive: '#ffdca0',
        emissiveIntensity: 0.5,
        roughness: 0.88,
        side: THREE.DoubleSide,
        lampGlow: true,
        baseEmissive: 0.5,
      });
      const bulb = getMat(ctx, '#ffffff', {
        emissive: '#ffe2b0',
        emissiveIntensity: 1.2,
        lampGlow: true,
        baseEmissive: 1.2,
      });
      g.add(
        lathe(ctx, [[0, 0], [r * 0.55, 0], [r * 0.58, 0.012], [r * 0.5, 0.03], [0.02, 0.035]], lm, 0, 0, 0, 28),
        rod(ctx, [0, 0.03, 0], [0, 1.36, 0], 0.011, lm),
        lathe(ctx, [[r * 0.85, 0], [r * 0.55, 0.34]], shade, 0, 1.22, 0, 32),
        blob(ctx, 0.035, 0.035, 0.035, bulb, 0, 1.36, 0, 10),
        ring(ctx, r * 0.85, 0.004, lm, 0, 1.22, 0),
        ring(ctx, r * 0.55, 0.004, lm, 0, 1.56, 0),
      );
      topHeight = 1.58;
      break;
    }

    case 'plant':
    case 'plant_small': {
      const isSmall = spec.modelId === 'plant_small';
      const r = Math.min(w, d) / 2;
      const H = isSmall ? 0.38 + r * 0.9 : 0.85 + r * 1.45;
      const potH = isSmall ? 0.16 : 0.36;
      const pot = getMat(ctx, '#d9d2c5', { roughness: 0.58 });
      const leafMats = [
        getMat(ctx, '#568547', { roughness: 0.62, side: THREE.DoubleSide }),
        getMat(ctx, '#73a15d', { roughness: 0.62, side: THREE.DoubleSide }),
      ];
      g.add(
        lathe(
          ctx,
          [
            [0, 0],
            [r * 0.42, 0],
            [r * 0.46, 0.02],
            [r * 0.56, potH * 0.9],
            [r * 0.58, potH],
            [r * 0.52, potH],
            [r * 0.5, potH * 0.92],
            [0, potH * 0.92],
          ],
          pot,
          0,
          0,
          0,
          28,
        ),
        cyl(ctx, r * 0.49, r * 0.49, 0.006, '#4a3a2c', 0, potH * 0.92, 0, 20),
        rod(ctx, [0, potH * 0.92, 0], [0.015, H * 0.62, -0.01], 0.014, '#6b5540', 0.008),
      );
      const count = isSmall ? 12 : 22;
      const sc = Math.sqrt(Math.max(0.12, r) / 0.25);
      for (let k = 0; k < count; k++) {
        const t = k / count;
        const a = k * 2.399 + ctx.rng() * 0.3;
        const len = (0.12 + ctx.rng() * 0.07) * (1.1 - t * 0.38) * sc;
        const s0 = (0.02 + ctx.rng() * 0.06) * sc;
        const p = new THREE.Group();
        p.position.set(0, H * (0.4 + 0.58 * t), 0);
        p.rotation.set(0, -a, 0.1 + t * 0.48 + ctx.rng() * 0.25, 'YXZ');
        const lf = blob(ctx, len / 2, 0.005, len * 0.28, leafMats[k % 2], s0 + len / 2, 0, 0, 12);
        lf.rotation.z = -0.28;
        p.add(box(ctx, s0, 0.005, 0.005, '#688747', s0 / 2, 0, 0), lf);
        g.add(p);
      }
      topHeight = H;
      break;
    }

    case 'kitchen_cabinet': {
      const cm = getMat(ctx, c, { roughness: 0.45 });
      const stone = getMat(ctx, '#dcd7cf', { roughness: 0.22 });
      const n = Math.max(1, Math.round(w / 0.58));
      const fz = d / 2 - 0.04;
      const led = getMat(ctx, '#fff7e6', {
        emissive: '#ffe9c4',
        emissiveIntensity: 0.75,
        lampGlow: true,
        baseEmissive: 0.75,
      });
      g.add(
        box(ctx, w - 0.01, 0.1, d - 0.1, '#4a4641', 0, 0, -0.05),
        box(ctx, w, 0.72, d - 0.04, cm, 0, 0.1, -0.02),
        rbox(ctx, w + 0.01, 0.04, d, stone, 0, 0.82, 0, 0.004),
        box(ctx, w, 0.6, 0.012, getMat(ctx, '#efece6', { roughness: 0.3 }), 0, 0.86, bz + 0.006),
        box(ctx, w, 0.64, Math.min(0.32, d * 0.55), cm, 0, 1.46, bz + Math.min(0.32, d * 0.55) / 2),
        box(ctx, Math.max(0.1, w - 0.04), 0.01, 0.02, led, 0, 1.45, bz + 0.26),
      );
      addFronts(ctx, g, -w / 2, 0.64, w, 0.18, fz, n, 1, cm, 'bar');
      addFronts(ctx, g, -w / 2, 0.1, w, 0.54, fz, n, 1, cm, 'bar', 0.56);
      addFronts(ctx, g, -w / 2, 1.46, w, 0.64, bz + Math.min(0.32, d * 0.55), n, 1, cm, 'bar', 1.54);
      if (w >= 0.7) {
        g.add(rbox(ctx, 0.32, 0.018, 0.22, woodM('#c9a27a'), -w / 2 + 0.26, 0.86, 0, 0.005));
      }
      topHeight = 2.1;
      break;
    }

    case 'kitchen_stove': {
      const cm = getMat(ctx, isStaff ? '#8b95a3' : '#e4ded5', { roughness: 0.45 });
      const stone = getMat(ctx, '#dcd7cf', { roughness: 0.22 });
      const hoodMat = getMat(ctx, '#b9bec3', { metalness: 0.8, roughness: 0.28 });
      const fz = d / 2 - 0.04;
      g.add(
        box(ctx, w - 0.01, 0.1, d - 0.1, '#4a4641', 0, 0, -0.05),
        box(ctx, w, 0.72, d - 0.04, cm, 0, 0.1, -0.02),
        rbox(ctx, w + 0.01, 0.04, d, stone, 0, 0.82, 0, 0.004),
        rbox(ctx, w * 0.9, 0.014, d * 0.84, getMat(ctx, '#0d0d0e', { roughness: 0.08, metalness: 0.32 }), 0, 0.86, 0, 0.004),
      );
      addFronts(ctx, g, -w / 2, 0.1, w, 0.72, fz, 1, 2, cm, 'bar');
      for (const bx of [-w * 0.22, w * 0.22]) {
        g.add(
          cyl(ctx, 0.08, 0.085, 0.008, '#2b2b2b', bx, 0.874, 0, 24),
          cyl(ctx, 0.042, 0.048, 0.014, getMat(ctx, '#6b5a45', { metalness: 0.7, roughness: 0.35 }), bx, 0.874, 0, 20),
          cyl(ctx, 0.024, 0.024, 0.02, '#1a1a1a', bx, 0.874, 0, 16),
        );
      }
      g.add(
        rbox(ctx, w, 0.06, Math.min(0.46, d * 0.82), hoodMat, 0, 1.54, bz + Math.min(0.46, d * 0.82) / 2, 0.01),
        box(ctx, 0.28, 0.56, 0.24, hoodMat, 0, 1.6, bz + 0.12),
        rotObj(box(ctx, w - 0.02, 0.26, 0.008, getMat(ctx, '#15181b', { roughness: 0.06, metalness: 0.5 }), 0, 1.56, bz + 0.34), -0.9),
      );
      topHeight = 2.15;
      break;
    }

    case 'kitchen_sink': {
      const cm = getMat(ctx, isStaff ? '#8b95a3' : '#e4ded5', { roughness: 0.45 });
      const stone = getMat(ctx, '#dcd7cf', { roughness: 0.22 });
      const st = getMat(ctx, '#c7ccd1', { metalness: 0.85, roughness: 0.26 });
      const inner = getMat(ctx, '#9aa1a8', { metalness: 0.8, roughness: 0.35 });
      const fz = d / 2 - 0.04;
      const two = w >= 0.72;
      const bw = two ? w * 0.4 : w * 0.68;
      const bd = d * 0.62;
      g.add(
        box(ctx, w - 0.01, 0.1, d - 0.1, '#4a4641', 0, 0, -0.05),
        box(ctx, w, 0.72, d - 0.04, cm, 0, 0.1, -0.02),
        rbox(ctx, w + 0.01, 0.04, d, stone, 0, 0.82, 0, 0.004),
        box(ctx, w * 0.92, 0.008, d * 0.82, st, 0, 0.86, 0),
      );
      addFronts(ctx, g, -w / 2, 0.1, w, 0.72, fz, Math.max(1, Math.round(w / 0.45)), 1, cm, 'bar');
      for (const x of two ? [-w * 0.22, w * 0.22] : [0]) {
        g.add(
          shell(ctx, bw, bd, 0.02, 0.015, 0.035, st, x, 0.862, 0.02),
          box(ctx, bw - 0.03, 0.003, bd - 0.03, inner, x, 0.87, 0.02),
          cyl(ctx, 0.026, 0.026, 0.004, chrome(), x, 0.873, 0.02, 16),
        );
      }
      const fx = two ? 0 : w * 0.28;
      g.add(
        cyl(ctx, 0.022, 0.025, 0.03, chrome(), fx, 0.87, bz + 0.06, 16),
        tube(
          ctx,
          [
            [fx, 0.9, bz + 0.06],
            [fx, 1.1, bz + 0.06],
            [fx, 1.15, bz + 0.1],
            [fx, 1.12, bz + 0.18],
            [fx, 1.06, bz + 0.2],
          ],
          0.011,
          chrome(),
        ),
      );
      topHeight = 1.16;
      break;
    }

    case 'fridge': {
      const fm = getMat(ctx, c, { metalness: 0.45, roughness: 0.26 });
      const h = 1.78;
      const fz = d / 2 - 0.05;
      g.add(
        box(ctx, w - 0.02, 0.06, d - 0.06, '#2a2c2e', 0, 0, -0.03),
        rbox(ctx, w, h - 0.06, d - 0.05, fm, 0, 0.06, -0.025, 0.02),
        box(ctx, w - 0.01, h - 0.07, 0.003, '#2a2c2e', 0, 0.065, fz + 0.0015),
      );
      if (w >= 0.82) {
        for (const s of [-1, 1]) {
          g.add(rbox(ctx, w / 2 - 0.004, h - 0.08, 0.04, fm, (s * w) / 4, 0.07, fz + 0.023, 0.012));
          addPull(ctx, g, 0.72, true, s * 0.035, 1.05, fz + 0.043);
        }
        g.add(box(ctx, 0.09, 0.13, 0.003, screenMat('#2a6f8f'), -w / 4, 1.24, fz + 0.044));
      } else {
        g.add(
          rbox(ctx, w - 0.006, 1.04, 0.04, fm, 0, 0.72, fz + 0.023, 0.012),
          rbox(ctx, w - 0.006, 0.64, 0.04, fm, 0, 0.07, fz + 0.023, 0.012),
          box(ctx, 0.07, 0.09, 0.003, screenMat('#2a6f8f'), w * 0.22, 1.38, fz + 0.044),
        );
        addPull(ctx, g, 0.48, true, -w / 2 + 0.06, 1.05, fz + 0.043);
        addPull(ctx, g, w * 0.48, false, 0, 0.64, fz + 0.043);
      }
      topHeight = h;
      break;
    }

    case 'toilet': {
      const cer = ceramic();
      const Rb = w * 0.44;
      const zc = bz + d * 0.62;
      const kz = (d * 0.36) / Math.max(0.08, Rb);
      g.add(
        rbox(ctx, w * 0.88, 0.4, d * 0.24, cer, 0, 0.36, bz + d * 0.12, 0.04),
        rbox(ctx, w * 0.92, 0.03, d * 0.27, cer, 0, 0.76, bz + d * 0.135, 0.012),
        cyl(ctx, 0.022, 0.022, 0.006, chrome(), 0, 0.79, bz + d * 0.135, 18),
      );
      const ped = lathe(
        ctx,
        [
          [0, 0],
          [Rb * 0.62, 0],
          [Rb * 0.66, 0.02],
          [Rb * 0.56, 0.12],
          [Rb * 0.62, 0.22],
          [Rb * 0.92, 0.33],
          [Rb, 0.37],
        ],
        cer,
        0,
        0,
        zc,
        28,
      );
      const seat = cyl(ctx, Rb * 1.01, Rb * 1.01, 0.022, getMat(ctx, '#f4f4f2', { roughness: 0.2 }), 0, 0.37, zc, 28);
      const lid = cyl(ctx, Rb * 0.97, Rb * 0.99, 0.02, getMat(ctx, '#f4f4f2', { roughness: 0.2 }), 0, 0.392, zc, 28);
      ped.scale.z = seat.scale.z = lid.scale.z = kz;
      g.add(ped, seat, lid);
      topHeight = 0.8;
      break;
    }

    case 'bathroom_sink': {
      const vm = getMat(ctx, c, { roughness: 0.48 });
      const stone = getMat(ctx, '#fafafa', { roughness: 0.18 });
      const nb = w >= 1.1 ? 2 : 1;
      const cd = Math.max(0.32, d - 0.04);
      const backlight = getMat(ctx, '#fff7e6', {
        emissive: '#ffe9c4',
        emissiveIntensity: 0.85,
        lampGlow: true,
        baseEmissive: 0.85,
      });
      g.add(
        rbox(ctx, w, 0.44, cd, vm, 0, 0.34, bz + cd / 2, 0.008),
        rbox(ctx, w, 0.03, d, stone, 0, 0.78, 0, 0.006),
      );
      addFronts(ctx, g, -w / 2 + 0.005, 0.345, w - 0.01, 0.43, d / 2 - 0.04, nb, 2, vm, 'edge');
      const rb = Math.min(0.18, (w / nb) * 0.36);
      for (let i = 0; i < nb; i++) {
        const x = nb === 1 ? 0 : i ? w / 4 : -w / 4;
        g.add(
          lathe(ctx, [[0, 0], [rb * 0.55, 0], [rb * 0.85, 0.03], [rb, 0.1], [rb * 0.97, 0.12]], ceramic({ side: THREE.DoubleSide }), x, 0.81, 0.02, 28),
          cyl(ctx, 0.018, 0.018, 0.003, chrome(), x, 0.812, 0.02, 14),
          cyl(ctx, 0.02, 0.022, 0.02, chrome(), x, 0.81, bz + 0.06, 14),
          tube(ctx, [[x, 0.83, bz + 0.06], [x, 1.02, bz + 0.06], [x, 1.06, bz + 0.11], [x, 1.02, bz + 0.15]], 0.01, chrome()),
        );
      }
      const mw = Math.min(w * 0.9, nb * 0.68);
      g.add(
        rbox(ctx, mw + 0.02, 0.76, 0.02, backlight, 0, 1.14, bz + 0.01, 0.01),
        box(ctx, mw, 0.74, 0.01, mirror(), 0, 1.15, bz + 0.025),
      );
      topHeight = 1.9;
      break;
    }

    case 'bathtub': {
      const cer = ceramic();
      const h = 0.56;
      const t = 0.068;
      g.add(
        shell(ctx, w, d, h, t, 0.14, cer),
        box(ctx, Math.max(0.2, w - 0.1), 0.12, Math.max(0.2, d - 0.1), cer, 0, 0, 0),
        box(
          ctx,
          Math.max(0.15, w - 2 * t),
          0.004,
          Math.max(0.15, d - 2 * t),
          getMat(ctx, '#bfe0ea', { roughness: 0.05, transparent: true, opacity: 0.58 }),
          0,
          0.4,
          0,
          false,
        ),
      );
      const fx = w / 2 - t / 2;
      g.add(
        tube(ctx, [[fx, h - 0.02, 0], [fx, h + 0.1, 0], [fx - 0.06, h + 0.13, 0], [fx - 0.13, h + 0.09, 0]], 0.013, chrome()),
        rbox(ctx, 0.2, 0.045, 0.15, fabric('#e9e2d6'), fx - 0.05, h, d / 2 - 0.1, 0.018),
      );
      topHeight = h + 0.13;
      break;
    }

    case 'washer': {
      const bm = getMat(ctx, c, { roughness: 0.34 });
      const R0 = Math.min(w, d) * 0.25;
      const fz = d / 2 - 0.02;
      g.add(
        box(ctx, w - 0.02, 0.04, d - 0.04, '#8f969b', 0, 0, -0.02),
        rbox(ctx, w, 0.8, d - 0.02, bm, 0, 0.04, -0.01, 0.024),
        box(ctx, w - 0.04, 0.1, 0.006, lighter(c, 0.28), 0, 0.72, fz + 0.003),
        box(ctx, 0.11, 0.032, 0.003, screenMat('#1f6f6a'), w * 0.14, 0.745, fz + 0.007),
      );
      const kn = cyl(ctx, 0.028, 0.028, 0.02, chrome(), -w * 0.02, 0.75, fz + 0.016, 22);
      kn.rotation.x = Math.PI / 2;
      const dr = addMesh(ctx, new THREE.CircleGeometry(R0, 32), getMat(ctx, '#1b1f22', { roughness: 0.6 }));
      dr.position.set(0, 0.4, fz + 0.004);
      const rg = addMesh(ctx, new THREE.TorusGeometry(R0 + 0.02, 0.02, 12, 36), getMat(ctx, '#c7cfd5', { metalness: 0.72, roughness: 0.24 }));
      rg.position.set(0, 0.4, fz + 0.016);
      const Rs = R0 * 1.4;
      const cap = addMesh(
        ctx,
        new THREE.SphereGeometry(Rs, 24, 10, 0, Math.PI * 2, 0, 0.76),
        getMat(ctx, '#26343d', { roughness: 0.05, metalness: 0.22, transparent: true, opacity: 0.78 }),
      );
      cap.rotation.x = Math.PI / 2;
      cap.position.set(0, 0.4, fz + 0.012 - Rs * Math.cos(0.76));
      g.add(kn, dr, rg, cap);
      topHeight = 0.85;
      break;
    }

    case 'nightstand': {
      const wm = woodM(c);
      addLegs(ctx, g, w, d, 0.1, woodM('#5a4a3b'), 0.04, 0.014);
      g.add(rbox(ctx, w, 0.4, d - 0.02, wm, 0, 0.1, -0.01, 0.012));
      addFronts(ctx, g, -w / 2 + 0.02, 0.12, w - 0.04, 0.36, d / 2 - 0.02, 1, 2, wm, 'bar');
      addTableLamp(ctx, g, -w * 0.1, 0.5, -d * 0.1, 0.9);
      g.add(box(ctx, 0.15, 0.024, 0.2, '#2f5d62', w * 0.22, 0.5, 0.04));
      topHeight = 0.92;
      break;
    }

    case 'desk': {
      const tm = woodM(c);
      const bm = blackMetal();
      g.add(rbox(ctx, w, 0.025, d, tm, 0, 0.72, 0, 0.006));
      for (const s of [-1, 1]) {
        const x = s * (w / 2 - 0.06);
        g.add(
          box(ctx, 0.03, 0.72, 0.03, bm, x, 0, d / 2 - 0.06),
          box(ctx, 0.03, 0.72, 0.03, bm, x, 0, bz + 0.06),
          box(ctx, 0.03, 0.03, d - 0.1, bm, x, 0, 0),
          box(ctx, 0.03, 0.03, d - 0.1, bm, x, 0.69, 0),
        );
      }
      const my = 0.745;
      const mz = bz + 0.15;
      g.add(
        rbox(ctx, 0.2, 0.012, 0.15, bm, 0, my, mz, 0.004),
        rod(ctx, [0, my, mz - 0.02], [0, my + 0.2, mz - 0.03], 0.012, bm),
        rbox(ctx, Math.min(0.6, w * 0.48), 0.35, 0.02, '#1d1d1f', 0, my + 0.12, mz - 0.04, 0.006),
        box(ctx, Math.min(0.58, w * 0.46), 0.31, 0.002, screenMat('#27405c'), 0, my + 0.15, mz - 0.028),
        rbox(ctx, 0.38, 0.014, 0.12, '#e8e8ea', 0, my, 0.06, 0.004),
      );
      const lx = -w / 2 + 0.14;
      const lz = bz + 0.12;
      const lampShade = cyl(ctx, 0.02, 0.055, 0.09, bm, lx + 0.12, my + 0.33, lz + 0.1, 18);
      lampShade.rotation.x = 0.5;
      g.add(
        cyl(ctx, 0.065, 0.07, 0.018, bm, lx, my, lz, 20),
        tube(ctx, [[lx, my + 0.02, lz], [lx, my + 0.28, lz + 0.03], [lx + 0.11, my + 0.4, lz + 0.09]], 0.008, bm),
        lampShade,
      );
      topHeight = 1.22;
      break;
    }

    case 'desk_chair': {
      const r = Math.min(w, d) * 0.45;
      const bm = getMat(ctx, '#27272a', { roughness: 0.45 });
      for (let k = 0; k < 5; k++) {
        const a = (k * Math.PI * 2) / 5;
        const tx = Math.sin(a) * r * 0.92;
        const tz = Math.cos(a) * r * 0.92;
        g.add(rod(ctx, [0, 0.09, 0], [tx, 0.06, tz], 0.02, bm, 0.013, 8));
      }
      g.add(
        cyl(ctx, 0.024, 0.024, 0.28, chrome(), 0, 0.1, 0, 14),
        rbox(ctx, w * 0.78, 0.075, d * 0.72, fabric(c), 0, 0.39, 0.04, 0.032),
        tube(ctx, [[0, 0.36, 0], [0, 0.38, bz + 0.12], [0, 0.62, bz + 0.07]], 0.018, bm),
        rotObj(rbox(ctx, w * 0.68, 0.52, 0.035, fabric(darker(c, 0.8)), 0, 0.62, bz + 0.08, 0.018), -0.12),
        rbox(ctx, w * 0.42, 0.11, 0.045, fabric(darker(c, 0.75)), 0, 1.12, bz + 0.02, 0.022),
      );
      for (const s of [-1, 1]) {
        g.add(
          box(ctx, 0.03, 0.2, 0.03, bm, s * w * 0.38, 0.42, 0.04),
          rbox(ctx, 0.065, 0.028, d * 0.38, bm, s * w * 0.38, 0.61, 0.04, 0.01),
        );
      }
      topHeight = 1.24;
      break;
    }

    case 'bookcase': {
      const h = Math.min(2.1, Math.max(1.5, spec.fallbackSize?.[1] ?? 1.82));
      const t = 0.022;
      const ns = 5;
      const wm = woodM(c);
      const sh0 = (h - 0.06 - t) / ns;
      const cols = ['#b88a6a', '#6f8f8a', '#d9c08c', '#9aa58c', '#a8675e', '#e6dccd', '#7d8ea3', '#c9bfae'];
      g.add(
        box(ctx, w, h, 0.012, woodM(darker(c, 0.85)), 0, 0, bz + 0.006),
        box(ctx, t, h, d, wm, -w / 2 + t / 2),
        box(ctx, t, h, d, wm, w / 2 - t / 2),
        box(ctx, w - 2 * t, 0.06, d - 0.03, wm, 0, 0, 0),
      );
      for (let s = 0; s <= ns; s++) {
        const y = s < ns ? 0.06 + s * sh0 : h - t;
        g.add(box(ctx, w - 2 * t, t, d - 0.012, wm, 0, y, 0.006));
        if (s === ns) break;
        const yb = y + t;
        const end = w / 2 - t - 0.015;
        let x = -w / 2 + t + 0.015;
        while (x < end - 0.04) {
          if (ctx.rng() < 0.14) {
            x += 0.04 + ctx.rng() * 0.06;
            continue;
          }
          const bw = 0.022 + ctx.rng() * 0.028;
          const bh = Math.min(sh0 - t - 0.03, 0.16 + ctx.rng() * 0.12);
          const bd = d * (0.62 + ctx.rng() * 0.2);
          if (x + bw > end) break;
          g.add(
            box(
              ctx,
              bw,
              bh,
              bd,
              getMat(ctx, cols[Math.floor(ctx.rng() * cols.length)], { roughness: 0.75 }),
              x + bw / 2,
              yb,
              d / 2 - 0.015 - bd / 2,
            ),
          );
          x += bw + 0.003;
        }
      }
      topHeight = h;
      break;
    }

    default: {
      g.add(rbox(ctx, w, topHeight, d, getMat(ctx, c, { roughness: 0.55 }), 0, 0, 0, 0.02));
    }
  }

  return { group: g, height: topHeight };
}
