import { Config } from './config.js';
import { hasLoS } from './anomalies.js';

// A shutter that blinks open. It stays open while an Observer can see the player.
export function updateGate(mapState, anomalies, player, delta) {
  const gate = mapState.floor.gate;
  if (!gate) return;

  const set = open => {
    mapState.gateOpen = open;
    for (const [x, y] of gate.cells) mapState.grid[y][x] = open ? 0 : Config.CELL_GATE;
  };
  const watched = () => anomalies.some(a => a.type === 'OBSERVER'
    && Math.hypot(a.x - player.x, a.y - player.y) < a.range
    && hasLoS(a.x, a.y, player.x, player.y, mapState));

  mapState.gateTimer = (mapState.gateTimer + delta) % gate.period;

  if (mapState.gateOpen) {
    if (watched() || mapState.gateTimer < gate.open) return;
    set(false);
    // Never close on the player: push them back out the side they are nearer to
    const xs = gate.cells.map(c => c[0]);
    const lo = Math.min(...xs), hi = Math.max(...xs) + 1;
    const r = Config.PLAYER_COLLISION_RADIUS + 0.02;
    if (player.x > lo - r && player.x < hi + r && Math.floor(player.y) === gate.cells[0][1]) {
      player.x = player.x < (lo + hi) / 2 ? lo - r : hi + r;
    }
  } else if (mapState.gateTimer < gate.open) {
    set(true);
  }
}
