import * as THREE from 'three';
import type { FloorStyle } from './types';

// ============================================================================
// Module-level Procedural PBR Texture Caches & HiDPI Room Badge Sprites
// ============================================================================

const floorTextureCache = new Map<string, THREE.CanvasTexture>();
const rugTextureCache = new Map<string, THREE.CanvasTexture>();

export function getFloorTexture(
  style: FloorStyle,
  isStaff: boolean,
): THREE.CanvasTexture {
  const key = `${style}-${isStaff ? 'staff' : 'customer'}`;
  const cached = floorTextureCache.get(key);
  if (cached) return cached;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    if (style === 'oak') {
      // Staggered warm Scandinavian oak / smoked architectural ash hardwood planks
      const palette = isStaff
        ? ['#475569', '#4D5C70', '#435164', '#526176', '#48566A']
        : ['#DFC4A4', '#D6B691', '#E5CCB0', '#CFAF89', '#DCBE9B'];
      ctx.fillStyle = isStaff ? '#344052' : '#B99874';
      ctx.fillRect(0, 0, size, size);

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
          ctx.fillStyle = color;
          ctx.fillRect(x + 1, y + 1, plankW - 2, plankH - 2);

          // Subtle wood grain lines
          ctx.strokeStyle = isStaff
            ? 'rgba(15, 23, 42, 0.14)'
            : 'rgba(130, 88, 48, 0.11)';
          ctx.lineWidth = 1;
          for (let g = 0; g < 6; g++) {
            const gy = y + 6 + g * ((plankH - 12) / 5);
            ctx.beginPath();
            ctx.moveTo(x + 2, gy);
            ctx.bezierCurveTo(
              x + plankW * 0.35,
              gy + ((r + g) % 2 === 0 ? 2 : -2),
              x + plankW * 0.7,
              gy + ((r + g) % 2 === 0 ? -1.5 : 1.5),
              x + plankW - 2,
              gy,
            );
            ctx.stroke();
          }
        }
      }
    } else if (style === 'porcelain') {
      // Crisp 600x600 matte porcelain / terrazzo architectural tiles
      const tileBg = isStaff ? '#374559' : '#ECE6DC';
      const tileAlt = isStaff ? '#3B4A60' : '#E7E0D5';
      const grout = isStaff ? '#253142' : '#D5CBBD';
      ctx.fillStyle = grout;
      ctx.fillRect(0, 0, size, size);

      const grid = 4;
      const cell = size / grid;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? tileBg : tileAlt;
          ctx.fillRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);
        }
      }
      // Fine terrazzo mineral flecks
      for (let i = 0; i < 420; i++) {
        const fx = (i * 97) % size;
        const fy = (i * 193) % size;
        const fr = 0.8 + (i % 3) * 0.6;
        ctx.fillStyle =
          i % 3 === 0
            ? isStaff
              ? 'rgba(203, 213, 225, 0.12)'
              : 'rgba(148, 128, 108, 0.14)'
            : isStaff
              ? 'rgba(15, 23, 42, 0.14)'
              : 'rgba(255, 255, 255, 0.32)';
        ctx.beginPath();
        ctx.arc(fx, fy, fr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (style === 'marble') {
      // Architectural Carrara / Jazz-White marble slabs with organic veining
      const base = isStaff ? '#3A404B' : '#F3F3F5';
      const grout = isStaff ? '#272B33' : '#E4E4E7';
      ctx.fillStyle = grout;
      ctx.fillRect(0, 0, size, size);
      const grid = 2;
      const cell = size / grid;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          ctx.fillStyle = base;
          ctx.fillRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);
        }
      }
      ctx.strokeStyle = isStaff
        ? 'rgba(228, 228, 231, 0.14)'
        : 'rgba(113, 113, 122, 0.18)';
      for (let v = 0; v < 14; v++) {
        ctx.lineWidth = v % 3 === 0 ? 1.8 : 0.9;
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
    } else if (style === 'terrazzo') {
      // Multi-mineral terrazzo aggregate floor tiles
      const bg = isStaff ? '#353A44' : '#E8E5E0';
      const grout = isStaff ? '#23272F' : '#D4D0C9';
      ctx.fillStyle = grout;
      ctx.fillRect(0, 0, size, size);
      const grid = 4;
      const cell = size / grid;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          ctx.fillStyle = bg;
          ctx.fillRect(c * cell + 1.5, r * cell + 1.5, cell - 3, cell - 3);
        }
      }
      const chips = isStaff
        ? ['#52525B', '#71717A', '#A1A1AA', '#27272A', '#B87654']
        : ['#A1A1AA', '#71717A', '#D6C7B2', '#52525B', '#C89B7B'];
      for (let i = 0; i < 680; i++) {
        const fx = (i * 113 + (i % 7) * 19) % size;
        const fy = (i * 197 + (i % 5) * 23) % size;
        const fw = 2.2 + (i % 5) * 1.4;
        const fh = 1.6 + ((i * 3) % 4) * 1.3;
        ctx.fillStyle = chips[i % chips.length];
        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate((i % 12) * 0.52);
        ctx.fillRect(-fw / 2, -fh / 2, fw, fh);
        ctx.restore();
      }
    } else if (style === 'microcement') {
      // Spa stone / soft microcement tiles for bathroom
      const base = isStaff ? '#2F4354' : '#DCE4DF';
      const alt = isStaff ? '#344A5D' : '#D5DFD9';
      const grout = isStaff ? '#1E2D3B' : '#C3CFC9';
      ctx.fillStyle = grout;
      ctx.fillRect(0, 0, size, size);
      const grid = 4;
      const cell = size / grid;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? base : alt;
          ctx.fillRect(c * cell + 1.5, r * cell + 1.5, cell - 3, cell - 3);
        }
      }
      for (let i = 0; i < 240; i++) {
        const fx = (i * 131) % size;
        const fy = (i * 227) % size;
        ctx.fillStyle = isStaff
          ? 'rgba(186, 230, 253, 0.06)'
          : 'rgba(255, 255, 255, 0.25)';
        ctx.fillRect(fx, fy, 4, 2);
      }
    } else {
      // Sunlit outdoor balcony deck slats
      const slatA = isStaff ? '#334155' : '#D2C2AE';
      const slatB = isStaff ? '#3A4A60' : '#CBB9A3';
      ctx.fillStyle = isStaff ? '#1E293B' : '#A99681';
      ctx.fillRect(0, 0, size, size);
      const slats = 12;
      const sh = size / slats;
      for (let i = 0; i < slats; i++) {
        ctx.fillStyle = i % 2 === 0 ? slatA : slatB;
        ctx.fillRect(0, i * sh + 2, size, sh - 4);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  floorTextureCache.set(key, texture);
  return texture;
}

export function getRugTexture(
  variant: 'living' | 'bedroom' | 'study' | 'bath',
  isStaff: boolean,
): THREE.CanvasTexture {
  const key = `${variant}-${isStaff ? 'staff' : 'customer'}`;
  const cached = rugTextureCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const bgMap = {
      living: isStaff ? '#334155' : '#EFE7DB',
      bedroom: isStaff ? '#364152' : '#EFE4D7',
      study: isStaff ? '#2E3B4E' : '#E7E3DC',
      bath: isStaff ? '#2B4050' : '#E3EBE6',
    };
    const borderMap = {
      living: isStaff ? '#475569' : '#D5C3AE',
      bedroom: isStaff ? '#4E5D75' : '#D8BFA7',
      study: isStaff ? '#43536B' : '#CFC7BA',
      bath: isStaff ? '#3C596E' : '#B9CEC2',
    };
    ctx.fillStyle = bgMap[variant];
    ctx.fillRect(0, 0, 256, 256);

    // Subtle woven texture
    ctx.strokeStyle = isStaff
      ? 'rgba(226, 232, 240, 0.06)'
      : 'rgba(130, 102, 76, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 256; i += 6) {
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
    }

    // Minimalist architectural rug border
    ctx.strokeStyle = borderMap[variant];
    ctx.lineWidth = 8;
    ctx.strokeRect(14, 14, 228, 228);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  rugTextureCache.set(key, tex);
  return tex;
}

export function createStudioBackdropTexture(
  isStaff: boolean,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 210, 40, 256, 256, 360);
    if (isStaff) {
      grad.addColorStop(0, '#222226');
      grad.addColorStop(0.58, '#18181B');
      grad.addColorStop(1, '#141416');
    } else {
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.65, '#F6F6F7');
      grad.addColorStop(1, '#EBEBEF');
    }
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
  isStaff: boolean,
  isSelected: boolean,
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.shadowColor = isStaff
      ? 'rgba(0, 0, 0, 0.5)'
      : 'rgba(20, 20, 22, 0.14)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;

    ctx.fillStyle = isStaff
      ? isSelected
        ? 'rgba(20, 20, 22, 0.96)'
        : 'rgba(24, 24, 27, 0.88)'
      : isSelected
        ? 'rgba(20, 20, 22, 0.95)'
        : 'rgba(255, 255, 255, 0.96)';
    ctx.beginPath();
    ctx.roundRect(14, 12, canvas.width - 28, canvas.height - 28, 22);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = isSelected
      ? '#C83E2B'
      : isStaff
        ? 'rgba(228, 228, 231, 0.22)'
        : '#E4E4E7';
    ctx.lineWidth = isSelected ? 4 : 2;
    ctx.beginPath();
    ctx.roundRect(14, 12, canvas.width - 28, canvas.height - 28, 22);
    ctx.stroke();

    ctx.fillStyle = isSelected ? '#C83E2B' : accentHex;
    ctx.beginPath();
    ctx.arc(52, 62, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isStaff || isSelected ? '#FFFFFF' : '#141416';
    ctx.font =
      '700 34px "PingFang SC", "Noto Sans SC", -apple-system, sans-serif';
    ctx.fillText(title.slice(0, 10), 80, 57);

    ctx.fillStyle =
      isStaff || isSelected
        ? 'rgba(228, 228, 231, 0.88)'
        : '#52525B';
    ctx.font =
      '500 24px "JetBrains Mono", "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(subtitle.slice(0, 20), 80, 89);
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
  sprite.scale.set(2.35, 0.63, 1);
  sprite.renderOrder = 20;
  return sprite;
}
