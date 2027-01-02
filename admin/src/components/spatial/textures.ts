import * as THREE from 'three';
import type { FloorStyle } from './types';

// ============================================================================
// Module-level Procedural PBR Texture Caches (Diffuse + Bump + Roughness + AO)
// ============================================================================

export interface FloorPbrMaps {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const floorPbrCache = new Map<string, FloorPbrMaps>();
const rugTextureCache = new Map<string, THREE.CanvasTexture>();
let cachedWallBump: THREE.CanvasTexture | null = null;
let cachedContactShadow: THREE.CanvasTexture | null = null;

function finalizeMap(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy = 8,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function getFloorPbrMaps(
  style: FloorStyle,
  _isStaff = false,
): FloorPbrMaps {
  const key = `${style}-architectural-v2`;
  const cached = floorPbrCache.get(key);
  if (cached) return cached;

  const size = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  if (dCtx && bCtx && rCtx) {
    if (style === 'oak') {
      // Warm Scandinavian white-oak wide planks with realistic wood grain & satin finish
      const palette = ['#DFC8AE', '#D9BE9F', '#E4D0B8', '#D3B694', '#DCC3A6'];
      dCtx.fillStyle = '#B79A79';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#383838';
      bCtx.fillRect(0, 0, size, size);
      rCtx.fillStyle = '#E8E8E8';
      rCtx.fillRect(0, 0, size, size);

      const rows = 8;
      const plankH = size / rows;
      for (let r = 0; r < rows; r++) {
        const y = r * plankH;
        const offset = ((r * 173) % 256) - 128;
        const cols = 2;
        const plankW = size / cols;
        for (let c = -1; c <= cols; c++) {
          const x = c * plankW + offset;
          const color = palette[(r * 3 + c + 5) % palette.length];
          dCtx.fillStyle = color;
          dCtx.fillRect(x + 1.5, y + 1.5, plankW - 3, plankH - 3);

          bCtx.fillStyle = '#C8C8C8';
          bCtx.fillRect(x + 1.5, y + 1.5, plankW - 3, plankH - 3);

          const plankRough = 152 + ((r * 7 + c * 11 + 20) % 26);
          rCtx.fillStyle = `rgb(${plankRough},${plankRough},${plankRough})`;
          rCtx.fillRect(x + 1.5, y + 1.5, plankW - 3, plankH - 3);

          // Organic wood grain lines on diffuse, bump & roughness
          dCtx.strokeStyle = 'rgba(134, 96, 58, 0.11)';
          dCtx.lineWidth = 1.1;
          bCtx.strokeStyle = 'rgba(90, 90, 90, 0.28)';
          bCtx.lineWidth = 1;
          rCtx.strokeStyle = 'rgba(210, 210, 210, 0.22)';
          rCtx.lineWidth = 1;

          for (let g = 0; g < 7; g++) {
            const gy = y + 5 + g * ((plankH - 10) / 6);
            const dy1 = (r + g) % 2 === 0 ? 2.2 : -2.2;
            const dy2 = (r + g) % 2 === 0 ? -1.6 : 1.6;
            for (const ctx of [dCtx, bCtx, rCtx]) {
              ctx.beginPath();
              ctx.moveTo(x + 2, gy);
              ctx.bezierCurveTo(
                x + plankW * 0.35,
                gy + dy1,
                x + plankW * 0.7,
                gy + dy2,
                x + plankW - 2,
                gy,
              );
              ctx.stroke();
            }
          }
        }
      }
    } else if (style === 'porcelain') {
      // 750x1500 / 600x600 warm matte architectural porcelain tiles with recessed epoxy grout
      dCtx.fillStyle = '#D4CCC1';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#303030';
      bCtx.fillRect(0, 0, size, size);
      rCtx.fillStyle = '#EBEBEB';
      rCtx.fillRect(0, 0, size, size);

      const grid = 4;
      const cell = size / grid;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          dCtx.fillStyle = (r + c) % 2 === 0 ? '#EFEAE2' : '#EAE4DA';
          dCtx.fillRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);

          bCtx.fillStyle = '#D6D6D6';
          bCtx.fillRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);

          const rv = 112 + ((r * 5 + c * 7) % 16);
          rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
          rCtx.fillRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);
        }
      }
      // Subtle mineral variation
      for (let i = 0; i < 420; i++) {
        const fx = (i * 97) % size;
        const fy = (i * 193) % size;
        const fr = 0.8 + (i % 3) * 0.6;
        dCtx.fillStyle =
          i % 3 === 0 ? 'rgba(150, 134, 116, 0.12)' : 'rgba(255, 255, 255, 0.32)';
        dCtx.beginPath();
        dCtx.arc(fx, fy, fr, 0, Math.PI * 2);
        dCtx.fill();
      }
    } else if (style === 'marble') {
      // Honed Carrara / Jazz-White architectural marble slabs with crisp veining
      dCtx.fillStyle = '#DCDCE0';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#404040';
      bCtx.fillRect(0, 0, size, size);
      rCtx.fillStyle = '#D8D8D8';
      rCtx.fillRect(0, 0, size, size);

      const grid = 2;
      const cell = size / grid;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          dCtx.fillStyle = (r + c) % 2 === 0 ? '#F6F6F7' : '#F2F2F4';
          dCtx.fillRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);
          bCtx.fillStyle = '#E2E2E2';
          bCtx.fillRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);
          rCtx.fillStyle = '#484848'; // Satin-polished marble reflection
          rCtx.fillRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);
        }
      }
      dCtx.strokeStyle = 'rgba(120, 120, 132, 0.17)';
      rCtx.strokeStyle = 'rgba(125, 125, 125, 0.38)';
      for (let v = 0; v < 16; v++) {
        const lw = v % 3 === 0 ? 2.0 : 0.9;
        dCtx.lineWidth = lw;
        rCtx.lineWidth = lw;
        for (const ctx of [dCtx, rCtx]) {
          ctx.beginPath();
          let vx = ((v * 83) % size) - 40;
          let vy = (v * 47) % size;
          ctx.moveTo(vx, vy);
          for (let step = 0; step < 5; step++) {
            vx += 52 + ((v * 17 + step * 29) % 38);
            vy += ((v + step) % 2 === 0 ? 1 : -1) * (18 + ((v * step * 13) % 24));
            ctx.lineTo(vx, vy);
          }
          ctx.stroke();
        }
      }
    } else if (style === 'terrazzo') {
      dCtx.fillStyle = '#D5D0C8';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#424242';
      bCtx.fillRect(0, 0, size, size);
      rCtx.fillStyle = '#C8C8C8';
      rCtx.fillRect(0, 0, size, size);

      const grid = 4;
      const cell = size / grid;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          dCtx.fillStyle = '#ECE8E2';
          dCtx.fillRect(c * cell + 1.5, r * cell + 1.5, cell - 3, cell - 3);
          bCtx.fillStyle = '#D2D2D2';
          bCtx.fillRect(c * cell + 1.5, r * cell + 1.5, cell - 3, cell - 3);
          rCtx.fillStyle = '#7E7E7E';
          rCtx.fillRect(c * cell + 1.5, r * cell + 1.5, cell - 3, cell - 3);
        }
      }
      const chips = ['#A1A1AA', '#71717A', '#D6C7B2', '#52525B', '#C89B7B'];
      for (let i = 0; i < 640; i++) {
        const fx = (i * 113 + (i % 7) * 19) % size;
        const fy = (i * 197 + (i % 5) * 23) % size;
        const fw = 2.2 + (i % 5) * 1.4;
        const fh = 1.6 + ((i * 3) % 4) * 1.3;
        dCtx.fillStyle = chips[i % chips.length];
        dCtx.save();
        dCtx.translate(fx, fy);
        dCtx.rotate((i % 12) * 0.52);
        dCtx.fillRect(-fw / 2, -fh / 2, fw, fh);
        dCtx.restore();
      }
    } else if (style === 'microcement') {
      // Soft matte warm-grey microcement-look porcelain tiles (bathroom/kitchen)
      dCtx.fillStyle = '#C9CCC7';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#484848';
      bCtx.fillRect(0, 0, size, size);
      rCtx.fillStyle = '#DCDCDC';
      rCtx.fillRect(0, 0, size, size);

      const grid = 4;
      const cell = size / grid;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          dCtx.fillStyle = (r + c) % 2 === 0 ? '#E2E5E1' : '#DCE0DB';
          dCtx.fillRect(c * cell + 1.5, r * cell + 1.5, cell - 3, cell - 3);
          bCtx.fillStyle = '#CACACA';
          bCtx.fillRect(c * cell + 1.5, r * cell + 1.5, cell - 3, cell - 3);
          rCtx.fillStyle = '#B8B8B8';
          rCtx.fillRect(c * cell + 1.5, r * cell + 1.5, cell - 3, cell - 3);
        }
      }
      for (let i = 0; i < 320; i++) {
        const fx = (i * 131) % size;
        const fy = (i * 227) % size;
        dCtx.fillStyle = 'rgba(255, 255, 255, 0.24)';
        dCtx.fillRect(fx, fy, 6, 3);
        bCtx.fillStyle = 'rgba(170, 170, 170, 0.25)';
        bCtx.fillRect(fx, fy, 6, 3);
      }
    } else {
      // Sunlit teak balcony deck slats
      dCtx.fillStyle = '#9D866F';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#242424';
      bCtx.fillRect(0, 0, size, size);
      rCtx.fillStyle = '#E4E4E4';
      rCtx.fillRect(0, 0, size, size);

      const slats = 12;
      const sh = size / slats;
      for (let i = 0; i < slats; i++) {
        dCtx.fillStyle = i % 2 === 0 ? '#D4C1AA' : '#CCB69E';
        dCtx.fillRect(0, i * sh + 2, size, sh - 4);
        bCtx.fillStyle = '#C6C6C6';
        bCtx.fillRect(0, i * sh + 2, size, sh - 4);
        rCtx.fillStyle = '#B4B4B4';
        rCtx.fillRect(0, i * sh + 2, size, sh - 4);
      }
    }
  }

  const maps: FloorPbrMaps = {
    map: finalizeMap(diffCanvas, true),
    bumpMap: finalizeMap(bumpCanvas, false),
    roughnessMap: finalizeMap(roughCanvas, false),
  };
  floorPbrCache.set(key, maps);
  return maps;
}

export function getFloorTexture(
  style: FloorStyle,
  isStaff: boolean,
): THREE.CanvasTexture {
  return getFloorPbrMaps(style, isStaff).map;
}

export function getWallPlasterBumpMap(): THREE.CanvasTexture {
  if (cachedWallBump) return cachedWallBump;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 1800; i++) {
      const x = (i * 73 + (i % 13) * 17) % size;
      const y = (i * 139 + (i % 11) * 19) % size;
      const v = 114 + (i % 28);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  cachedWallBump = finalizeMap(canvas, false, 4);
  return cachedWallBump;
}

export function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadow) return cachedContactShadow;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.08,
      size / 2,
      size / 2,
      size * 0.5,
    );
    grad.addColorStop(0, 'rgba(20, 18, 16, 0.34)');
    grad.addColorStop(0.55, 'rgba(20, 18, 16, 0.16)');
    grad.addColorStop(0.82, 'rgba(20, 18, 16, 0.05)');
    grad.addColorStop(1, 'rgba(20, 18, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedContactShadow = tex;
  return tex;
}

export function getRugTexture(
  variant: 'living' | 'bedroom' | 'study' | 'bath',
  _isStaff = false,
): THREE.CanvasTexture {
  const key = `${variant}-arch-v2`;
  const cached = rugTextureCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const bgMap = {
      living: '#F1EAE0',
      bedroom: '#EFE5D9',
      study: '#E9E5DE',
      bath: '#E4ECE8',
    };
    const borderMap = {
      living: '#D8C7B2',
      bedroom: '#D9C3AC',
      study: '#D1C9BC',
      bath: '#BDD1C6',
    };
    ctx.fillStyle = bgMap[variant];
    ctx.fillRect(0, 0, 256, 256);

    // Fine woven linen texture
    ctx.strokeStyle = 'rgba(130, 104, 78, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 256; i += 5) {
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
    }

    ctx.strokeStyle = borderMap[variant];
    ctx.lineWidth = 6;
    ctx.strokeRect(14, 14, 228, 228);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  rugTextureCache.set(key, tex);
  return tex;
}

export function createStudioBackdropTexture(
  _isStaff = false,
): THREE.CanvasTexture {
  // Architectural museum-gallery light-stone backdrop so warm cream walls & oak floors pop crisply
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 180, 30, 256, 256, 380);
    grad.addColorStop(0, '#F4F4F7');
    grad.addColorStop(0.55, '#E8E8EE');
    grad.addColorStop(1, '#DCDCE4');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createLabelSprite(
  title: string,
  subtitle: string,
  accentHex: string,
  _isStaff: boolean,
  isSelected: boolean,
): THREE.Sprite {
  // Compact Apple Liquid Glass architectural micro-pill (never obscures furniture)
  const canvas = document.createElement('canvas');
  canvas.width = 400;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.shadowColor = 'rgba(29, 29, 31, 0.14)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;

    ctx.fillStyle = isSelected
      ? 'rgba(0, 113, 227, 0.94)'
      : 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    ctx.roundRect(14, 12, canvas.width - 28, canvas.height - 24, 36);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = isSelected
      ? 'rgba(0, 113, 227, 1)'
      : 'rgba(29, 29, 31, 0.12)';
    ctx.lineWidth = isSelected ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(14, 12, canvas.width - 28, canvas.height - 24, 36);
    ctx.stroke();

    // Small crisp accent bar
    ctx.fillStyle = isSelected ? '#FFFFFF' : accentHex;
    ctx.beginPath();
    ctx.roundRect(38, 34, 8, 28, 4);
    ctx.fill();

    ctx.fillStyle = isSelected ? '#FFFFFF' : '#1D1D1F';
    ctx.font =
      '600 28px "SF Pro Display", "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(title.slice(0, 8), 60, 56);

    ctx.fillStyle = isSelected ? 'rgba(255, 255, 255, 0.9)' : '#6E6E73';
    ctx.font =
      '500 22px "SF Mono", "PingFang SC", -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(subtitle.slice(0, 12), canvas.width - 36, 55);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(1.62, 0.39, 1);
  sprite.renderOrder = 20;
  return sprite;
}
