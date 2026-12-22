import { Config } from './config.js';

const W = Config.CANVAS_WIDTH;
const H = Config.CANVAS_HEIGHT;
const HH = Math.floor(H / 2);

// Shared frame buffer — single putImageData per frame
export const frameBuf = new Uint8ClampedArray(W * H * 4);
export const frameImgData = new ImageData(frameBuf, W, H);
export const zBuffer = new Float32Array(W);

// Reused column temp buffer for Resonator warp
const _colTemp = new Uint8Array(H * 4);

// ── lighting ───────────────────────────────────────────────────────────────────
const FOG = [6, 13, 19];
const fogAt = dist => 1 / (1 + dist * dist * 0.012);
// Ceiling lamps sit every 4 cells
function lampAt(wx, wy) {
  const fx = (wx % 4) - 2, fy = (wy % 4) - 2;
  return 0.5 + 0.95 * Math.max(0, 1 - (fx * fx + fy * fy) / 4.5);
}

function castPlanes(player, textures, horizon) {
  const { x: px, y: py, dirX, dirY, planeX, planeY } = player;
  const T = Config.TEX_SIZE;

  for (let y = 0; y < H; y++) {
    const isFloor = y >= horizon;
    const dist = HH / Math.max(1, Math.abs(y - horizon + 0.5));
    const fog = fogAt(dist);
    const tex = (isFloor ? textures.floor : textures.ceiling).data;

    let wx = px + (dirX - planeX) * dist;
    let wy = py + (dirY - planeY) * dist;
    const stepX = 4 * planeX * dist / W;
    const stepY = 4 * planeY * dist / W;

    // Two pixels per sample: halves the cost, barely visible
    for (let x = 0, i = y * W * 4; x < W; x += 2, i += 8, wx += stepX, wy += stepY) {
      const src = ((((wy * T) & (T - 1)) * T) + ((wx * T) & (T - 1))) * 4;
      const panel = !isFloor && Math.abs((((wx % 4) + 4) % 4) - 2) < 0.45
                             && Math.abs((((wy % 4) + 4) % 4) - 2) < 0.16;
      if (panel) {
        frameBuf[i]     = FOG[0] + 170 * fog;
        frameBuf[i + 1] = FOG[1] + 240 * fog;
        frameBuf[i + 2] = FOG[2] + 230 * fog;
      } else {
        const l = lampAt(Math.abs(wx), Math.abs(wy)) * fog;
        frameBuf[i]     = FOG[0] + (tex[src]     * l - FOG[0] * fog);
        frameBuf[i + 1] = FOG[1] + (tex[src + 1] * l * 1.04 - FOG[1] * fog);
        frameBuf[i + 2] = FOG[2] + (tex[src + 2] * l * 1.04 - FOG[2] * fog);
      }
      frameBuf[i + 3] = 255;
      frameBuf.copyWithin(i + 4, i, i + 4);
    }
  }
}

// ── main wall cast ────────────────────────────────────────────────────────────

export function castWalls(player, mapState, textures) {
  const { grid, doors } = mapState;
  const { x: px, y: py, dirX, dirY, planeX, planeY, bobAmount, pitch } = player;
  const bob = Math.round(bobAmount + pitch);
  castPlanes(player, textures, HH + bob);
  const T = Config.TEX_SIZE;

  for (let col = 0; col < W; col++) {
    const cameraX = 2 * col / W - 1;
    const rayDirX = dirX + planeX * cameraX;
    const rayDirY = dirY + planeY * cameraX;

    let mapX = Math.floor(px);
    let mapY = Math.floor(py);

    const deltaDistX = rayDirX === 0 ? 1e30 : Math.abs(1 / rayDirX);
    const deltaDistY = rayDirY === 0 ? 1e30 : Math.abs(1 / rayDirY);

    let stepX, stepY, sideDistX, sideDistY;
    if (rayDirX < 0) { stepX = -1; sideDistX = (px - mapX) * deltaDistX; }
    else             { stepX =  1; sideDistX = (mapX + 1 - px) * deltaDistX; }
    if (rayDirY < 0) { stepY = -1; sideDistY = (py - mapY) * deltaDistY; }
    else             { stepY =  1; sideDistY = (mapY + 1 - py) * deltaDistY; }

    let side = 0, cellType = 0, perpWallDist = 0;
    let wallX = 0, doorHit = false;

    // DDA loop
    for (let depth = 0; depth < Config.MAX_DEPTH; depth++) {
      if (sideDistX < sideDistY) { sideDistX += deltaDistX; mapX += stepX; side = 0; }
      else                       { sideDistY += deltaDistY; mapY += stepY; side = 1; }

      if (mapX < 0 || mapX >= Config.MAP_WIDTH || mapY < 0 || mapY >= Config.MAP_HEIGHT) {
        cellType = 1;
        perpWallDist = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
        break;
      }

      cellType = grid[mapY][mapX];

      if (cellType === Config.CELL_DOOR) {
        // Classic Wolf3D door: test at midpoint of cell
        const halfDist = side === 0 ? sideDistX - deltaDistX * 0.5 : sideDistY - deltaDistY * 0.5;
        // Ray leaves the cell sideways before reaching the door: it hits the jamb instead
        if ((side === 0 ? sideDistY : sideDistX) < halfDist) continue;
        let wx = side === 0 ? py + halfDist * rayDirY : px + halfDist * rayDirX;
        wx -= Math.floor(wx);
        const door = doors[`${mapX},${mapY}`];
        const dOff = door ? door.offset : 0;
        if (wx < dOff) continue; // ray passes through open portion
        doorHit = true;
        wallX = wx - dOff;
        perpWallDist = halfDist;
        break;
      }

      if (cellType > 0) {
        perpWallDist = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
        if (!doorHit) {
          wallX = side === 0 ? py + perpWallDist * rayDirY : px + perpWallDist * rayDirX;
          wallX -= Math.floor(wallX);
        }
        break;
      }
    }

    perpWallDist = Math.max(0.001, perpWallDist);
    zBuffer[col] = perpWallDist;

    const lineHeight = Math.floor(H / perpWallDist);
    const drawStart = Math.max(0, Math.floor(HH - lineHeight / 2) + bob);
    const drawEnd   = Math.min(H - 1, Math.floor(HH + lineHeight / 2) + bob);
    if (drawEnd <= drawStart) continue;

    // Select texture
    let texData;
    if (doorHit) {
      texData = textures.door;
    } else {
      texData = textures.walls[Math.min(cellType, textures.walls.length - 1)];
    }
    if (!texData) continue;

    let texX = Math.floor(wallX * T);
    if (!doorHit) {
      if (side === 0 && rayDirX > 0) texX = T - texX - 1;
      if (side === 1 && rayDirY < 0) texX = T - texX - 1;
    }
    texX = Math.max(0, Math.min(T - 1, texX));

    const fog = fogAt(perpWallDist);
    // Sample the lamp slightly in front of the wall face
    const hitX = px + rayDirX * (perpWallDist - 0.05);
    const hitY = py + rayDirY * (perpWallDist - 0.05);
    const light = lampAt(hitX, hitY) * ((side === 1 && !doorHit) ? Config.WALL_SHADE_SIDE + 0.12 : 1.0) * fog;
    // Veins, stripes and glyphs glow on their own
    const emissive = !doorHit && cellType > 1;

    const step = T / lineHeight;
    let texPos = (drawStart - bob - (HH - lineHeight / 2)) * step;

    for (let y = drawStart; y <= drawEnd; y++) {
      const texY = Math.max(0, Math.min(T - 1, Math.floor(texPos)));
      texPos += step;
      const src = (texY * T + texX) * 4;
      const dst = (y * W + col) * 4;
      const g = texData.data[src+1];
      const l = emissive && g > 150 ? Math.max(light, fog * 1.1) : light;
      // Darken toward floor and ceiling
      const edge = 0.72 + 0.28 * Math.min(1, Math.min(texY, T - texY) / (T * 0.18));
      frameBuf[dst]   = FOG[0] * (1 - fog) + texData.data[src]   * l * edge;
      frameBuf[dst+1] = FOG[1] * (1 - fog) + g                   * l * edge;
      frameBuf[dst+2] = FOG[2] * (1 - fog) + texData.data[src+2] * l * edge;
      frameBuf[dst+3] = 255;
    }
  }
}

// ── Resonator warp — applied AFTER castWalls, BEFORE sprite draw ───────────────

export function applyResonatorWarp(anomalies, player) {
  for (const a of anomalies) {
    if (a.type !== 'RESONATOR') continue;
    const dx = a.x - player.x, dy = a.y - player.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > Config.RESONATOR_RANGE) continue;

    const invDet = 1 / (player.planeX * player.dirY - player.dirX * player.planeY);
    const transformX = invDet * ( player.dirY * dx  - player.dirX * dy);
    const transformY = invDet * (-player.planeY * dx + player.planeX * dy);
    if (transformY <= 0.1) continue;

    const screenX = Math.floor(W / 2 * (1 + transformX / transformY));
    const influence = Math.max(1, Math.floor(W * 0.28 * (1 - dist / Config.RESONATOR_RANGE)));
    const strength  = Config.RESONATOR_WARP_AMT * (1 - dist / Config.RESONATOR_RANGE);
    const phase = a.pulsePhase;

    for (let x = Math.max(0, screenX - influence); x < Math.min(W, screenX + influence); x++) {
      const d = Math.abs(x - screenX) / influence;
      const offset = Math.round(strength * (1 - d) * Math.sin(phase + x * 0.18));
      if (offset === 0) continue;

      // Copy column into temp buffer
      for (let y = 0; y < H; y++) {
        const si = (y * W + x) * 4;
        const di = y * 4;
        _colTemp[di]   = frameBuf[si];
        _colTemp[di+1] = frameBuf[si+1];
        _colTemp[di+2] = frameBuf[si+2];
        _colTemp[di+3] = frameBuf[si+3];
      }
      // Write back shifted
      for (let y = 0; y < H; y++) {
        const srcY = Math.max(0, Math.min(H - 1, y - offset));
        const si = srcY * 4;
        const di = (y * W + x) * 4;
        frameBuf[di]   = _colTemp[si];
        frameBuf[di+1] = _colTemp[si+1];
        frameBuf[di+2] = _colTemp[si+2];
        frameBuf[di+3] = _colTemp[si+3];
      }
    }
  }
}

const vignette = new Float32Array(W * H);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const d = ((x / W - 0.5) ** 2 + (y / H - 0.5) ** 2) * 2;
    vignette[y * W + x] = 1 - 0.55 * d * d - 0.15 * d;
  }
}

export function commitFrame(ctx) {
  for (let p = 0, i = 0; p < vignette.length; p++, i += 4) {
    const v = vignette[p];
    frameBuf[i] *= v; frameBuf[i+1] *= v; frameBuf[i+2] *= v;
  }
  ctx.putImageData(frameImgData, 0, 0);
}
