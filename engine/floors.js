import { MAP_DATA } from './b1.js';

// Build a 24x24 grid from solid rock by carving rectangles [x1, y1, x2, y2]
function carve(rooms, walls = []) {
  const g = Array.from({ length: 24 }, () => Array(24).fill(1));
  for (const [x1, y1, x2, y2] of rooms)
    for (let y = y1; y <= y2; y++)
      for (let x = x1; x <= x2; x++) g[y][x] = 0;
  for (const [x, y, t] of walls) g[y][x] = t;
  return g;
}

export const FLOORS = {
  surface: {
    name: 'SURFACE LOCK',
    grid: carve(
      [[1, 9, 6, 13], [7, 10, 16, 12], [17, 8, 22, 15]],
      [[10, 10, 1], [10, 12, 1], [11, 10, 1], [11, 12, 1], [4, 8, 4], [20, 7, 2]],
    ),
    start: { x: 2.5, y: 11.5, dirX: 1, dirY: 0 },
    anchors: [{ x: 2.5, y: 11.5 }],
    lowSignal: [],
    gate: { cells: [[10, 11], [11, 11]], period: 3, open: 0.25 },
    anomalies: [{ type: 'OBSERVER', x: 19.5, y: 11.5, facingAngle: Math.PI, range: 16 }],
    lift: { x: 21.5, y: 14.3, to: 'b1' },
    documents: [
      { id: 'notice', x: 4.5, y: 9.6, title: 'Evacuation notice',
        text: 'STATION MERIDIAN — ALL PERSONNEL EVACUATED.\n\nNo entry without survey clearance.\n\nSomeone has crossed out EVACUATED. The pencil mark is in your handwriting.' },
      { id: 'reyl1', x: 18, y: 8.8, title: 'Note from T. Reyl',
        text: 'If you are reading this, you got past the shutter, so you already understand the one rule that matters here:\n\nwhat it watches cannot change.\n\nDo not thank it. Take the lift. I will try the radio again from below.\n\n— Tomas' },
    ],
    triggers: [
      { x1: 7, y1: 10, x2: 10, y2: 13, entry: 'SHUTTER\nIt opens for an instant, then slams. Something down the corridor is facing this way.' },
      { x1: 12, y1: 10, x2: 16, y2: 13, entry: 'OBSERVATION\nThe shutter held while the figure could see you through it.\nHypothesis: what it watches cannot change.' },
    ],
  },
  b1: {
    name: 'B1 INTAKE',
    grid: MAP_DATA,
    start: { x: 2.5, y: 2.5, dirX: 1, dirY: 0 },
    anchors: [{ x: 2.5, y: 2.5 }, { x: 21.5, y: 2.5 }, { x: 2.5, y: 21.5 }, { x: 11.5, y: 8 }],
    lowSignal: [{ x1: 7, y1: 7, x2: 16, y2: 16 }],
    anomalies: [
      { type: 'WANDERER', x: 5.5, y: 11.5, anchorX: 5.5, anchorY: 11.5, orbitAngle: 0 },
      { type: 'WANDERER', x: 18.5, y: 11.5, anchorX: 18.5, anchorY: 11.5, orbitAngle: Math.PI },
      { type: 'OBSERVER', x: 20.5, y: 20.5, facingAngle: Math.PI },
      { type: 'ECHO', x: 11.5, y: 11.5 },
      { type: 'RESONATOR', x: 11.5, y: 9.5, pulsePhase: 0 },
    ],
    lift: { x: 1.6, y: 4.5, to: 'surface' },
    documents: [
      { id: 'roster', x: 21.5, y: 1.6, title: 'Night crew roster',
        text: 'Twelve names. Beside each, the time they signed in.\n\nNobody has signed out.' },
      { id: 'varga1', x: 1.6, y: 21.5, title: 'Memo — Dr. I. Varga',
        text: 'The Resonator test goes ahead tonight.\n\nIf the measurements of this room disagree with the drawings, trust the measurements.' },
      { id: 'okonjo1', x: 11.5, y: 21.5, title: 'Archive slip — M. Okonjo',
        text: 'I have catalogued the symbols three times. The count changes.\n\nI will keep watching them until they stop.' },
    ],
    triggers: [
      { x1: 1, y1: 18, x2: 5, y2: 22, entry: 'MEASUREMENT ANOMALY — SECTOR SW\nCalculated volume: 14.6 m³\nMeasured: 58.4 m³\nThis room is larger inside than physics permits.' },
      { x1: 7, y1: 7, x2: 16, y2: 16, entry: 'ENVIRONMENTAL NOTE — CENTRAL SECTOR\nSignal attenuation detected. Do not linger.' },
      { x1: 10, y1: 20, x2: 13, y2: 22, entry: 'SYMBOL ANALYSIS — ALCOVE\nSix recurring glyphs. No translation possible.\nThey appeared to rearrange between observations.' },
    ],
  },
};
