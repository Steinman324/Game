import { Config } from './config.js';
import { FLOORS } from './floors.js';

let floor = FLOORS.surface;

export function createMapState(id) {
  floor = FLOORS[id];
  const doors = {};
  floor.grid.forEach((row, y) => row.forEach((cell, x) => {
    if (cell === Config.CELL_DOOR) doors[`${x},${y}`] = { x, y, state: Config.DOOR_CLOSED, offset: 0, timer: 0 };
  }));
  const grid = floor.grid.map(row => [...row]);
  floor.gate?.cells.forEach(([x, y]) => { grid[y][x] = Config.CELL_GATE; });
  return { id, floor, grid, doors, gateTimer: 0, gateOpen: false,
           triggers: floor.triggers.map(t => ({ ...t, fired: false })) };
}

export function getCell(mapState, x, y) {
  const gx = Math.floor(x), gy = Math.floor(y);
  if (gx < 0 || gx >= Config.MAP_WIDTH || gy < 0 || gy >= Config.MAP_HEIGHT) return 1;
  return mapState.grid[gy][gx];
}

export function isWall(mapState, x, y) {
  const cell = getCell(mapState, x, y);
  if (cell === 0) return false;
  if (cell === Config.CELL_DOOR) {
    const key = `${Math.floor(x)},${Math.floor(y)}`;
    const door = mapState.doors[key];
    return door ? door.offset < Config.DOOR_PASSABLE : true;
  }
  return true;
}

export function isInLowSignalZone(x, y) {
  for (const z of floor.lowSignal) {
    if (x >= z.x1 && x <= z.x2 && y >= z.y1 && y <= z.y2) return true;
  }
  return false;
}

export function nearestAnchor(x, y) {
  let best = floor.anchors[0], bestDist = Infinity;
  for (const a of floor.anchors) {
    const d = (x - a.x) ** 2 + (y - a.y) ** 2;
    if (d < bestDist) { bestDist = d; best = a; }
  }
  return best;
}

export function checkTriggers(mapState, px, py, addLogEntry) {
  for (const t of mapState.triggers) {
    if (t.fired) continue;
    if (px >= t.x1 && px <= t.x2 && py >= t.y1 && py <= t.y2) {
      t.fired = true;
      addLogEntry(t.entry);
    }
  }
}
