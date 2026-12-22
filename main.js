import { Config } from './engine/config.js';
import { initInput, InputState } from './engine/input.js';
import { createMapState, checkTriggers } from './engine/map.js';
import { FLOORS } from './engine/floors.js';
import { createPlayer, updatePlayer, updateAnchor, displace } from './engine/player.js';
import { createAnomalies, updateAnomalies, findScanTarget, buildAnomalySprites } from './engine/anomalies.js';
import { updateDoors } from './engine/doors.js';
import { updateGate } from './engine/gate.js';
import { castWalls, applyResonatorPulse, commitFrame } from './engine/raycaster.js';
import { drawSpritesToBuffer } from './engine/sprites.js';
import { drawHUD, drawMenu, drawPause, drawDocument, drawPrompt, drawWin, drawDisplacedOverlay } from './engine/hud.js';
import { createLog, addEntry, drawLogOverlay } from './engine/log.js';
import { initAudio, setVolume, updateSoundscape, playScanSuccess, playDisplacement, playScanTick,
         playStep, playDoor, playShutter, playLift, playPaper } from './engine/audio.js';
import { loadSave, writeSave, clearSave } from './engine/save.js';
import { loadTextures } from './assets/textures.js';

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d', { alpha: false });
canvas.width = Config.CANVAS_WIDTH;
canvas.height = Config.CANVAS_HEIGHT;

const settings = { volume: 0.7, sensitivity: 1 };
let textures, player, mapState, anomalies, log, scanned, read, fired;
let state = 'MENU';
let hasSave = false;
let openDoc = null;
let scanTarget = null, scanProgress = 0, scanTick = 0;
let displacedTimer = 0, totalTime = 0, saveTimer = 0, lastTime = 0;
let clicked = false;

function enterFloor(id, position) {
  mapState = createMapState(id);
  for (const t of mapState.triggers) t.fired = fired.has(t.entry);
  const spawn = position ?? mapState.floor.start;
  player = Object.assign(createPlayer(), spawn, {
    planeX: -spawn.dirY * Config.FOV_PLANE, planeY: spawn.dirX * Config.FOV_PLANE,
    anchorX: spawn.x, anchorY: spawn.y,
  });
  anomalies = createAnomalies(mapState.floor.anomalies);
  for (const a of anomalies) a.scanned = scanned.has(a.type);
  scanTarget = null;
  scanProgress = 0;
}

function newGame() {
  scanned = new Set(); read = new Set(); fired = new Set();
  log = createLog();
  enterFloor('surface');
}

function save() {
  const { x, y, dirX, dirY, signal } = player;
  writeSave({ floor: mapState.id, position: { x, y, dirX, dirY, signal }, settings,
              scanned: [...scanned], read: [...read], fired: [...fired], entries: log.entries });
  hasSave = true;
}

function restore() {
  const data = loadSave();
  if (!data || !FLOORS[data.floor]) return false;
  Object.assign(settings, data.settings);
  scanned = new Set(data.scanned); read = new Set(data.read); fired = new Set(data.fired);
  log = { entries: data.entries ?? [] };
  enterFloor(data.floor, data.position);
  return true;
}

// The thing in front of the player that E would act on
function interactable() {
  const { documents, lift } = mapState.floor;
  const near = o => {
    const dx = o.x - player.x, dy = o.y - player.y, d = Math.hypot(dx, dy);
    return d < 1.4 && (d < 0.5 || (dx * player.dirX + dy * player.dirY) / d > 0.6);
  };
  const doc = documents.find(near);
  if (doc) return { doc, label: `[E] Read: ${doc.title}` };
  if (near(lift)) return { lift, label: `[E] Take the lift to ${FLOORS[lift.to].name}` };
  return null;
}

const SCAN_TEXT = {
  WANDERER: 'WANDERER — Class II Mobile Anomaly\nWalks the same circuit under all observed conditions.\nIt does not know you are here.',
  OBSERVER: 'OBSERVER — Class III Passive Entity\nWhat it watches cannot change.\nIf you are reading this, it is still watching you.',
  ECHO: 'ECHO — Class I Temporal Residue\nRepeats a path already walked. The path is yours.',
  RESONATOR: 'RESONATOR — Class IV Spatial Anomaly\nWall geometry is not where it appears.\nDo not attempt extended proximity.',
};

function updateScan(delta) {
  const candidate = InputState.scanHeld ? findScanTarget(anomalies, player, mapState) : null;
  if (!candidate) {
    scanTarget = null;
    scanProgress = Math.max(0, scanProgress - delta * 3);
    return;
  }
  if (candidate !== scanTarget) { scanTarget = candidate; scanProgress = 0; }
  scanProgress += delta * 1000 / Config.SCAN_HOLD_DURATION;
  scanTick += delta;
  if (scanTick >= 0.3) { scanTick = 0; playScanTick(); }
  if (scanProgress < 1) return;
  scanned.add(candidate.type);
  for (const a of anomalies) if (a.type === candidate.type) a.scanned = true;
  addEntry(log, SCAN_TEXT[candidate.type]);
  playScanSuccess();
  scanTarget = null;
  scanProgress = 0;
  save();
  if (scanned.size === 4) state = 'WIN';
}

function play(delta, keys) {
  totalTime += delta;
  if (keys.has('KeyP') || keys.has('Escape')) { state = 'PAUSED'; document.exitPointerLock?.(); return; }
  if (keys.has('KeyL')) { state = 'LOG'; return; }

  InputState.mouseDX *= settings.sensitivity;
  InputState.mouseDY *= settings.sensitivity;
  const stride = Math.floor(player.bobTimer / Math.PI);
  const before = { x: player.x, y: player.y };
  updatePlayer(player, mapState, delta);
  if (Math.floor(player.bobTimer / Math.PI) !== stride
      && Math.hypot(player.x - before.x, player.y - before.y) > 0.005) playStep();
  updateAnchor(player, mapState);
  const doors = Object.values(mapState.doors);
  const doorStates = doors.map(d => d.state);
  updateDoors(mapState, player, delta);
  doors.forEach((d, i) => {
    if (d.state === doorStates[i]) return;
    if (d.state === Config.DOOR_OPENING) playDoor(player, d, true);
    if (d.state === Config.DOOR_CLOSING) playDoor(player, d, false);
  });
  updateAnomalies(anomalies, player, mapState, delta, totalTime);
  const gateWasOpen = mapState.gateOpen;
  updateGate(mapState, anomalies, player, delta);
  if (mapState.gateOpen !== gateWasOpen) playShutter(player, mapState.floor.gate.cells[0], mapState.gateOpen);
  checkTriggers(mapState, player.x, player.y, text => { fired.add(text); addEntry(log, text); });

  const target = interactable();
  if (target && keys.has('KeyE')) {
    if (target.doc) {
      openDoc = target.doc;
      playPaper();
      if (!read.has(openDoc.id)) { read.add(openDoc.id); addEntry(log, `${openDoc.title}\n${openDoc.text}`); }
      state = 'READING';
      InputState.scanHeld = false;
      save();
    } else {
      enterFloor(target.lift.to);
      playLift();
      save();
    }
    return;
  }
  updateScan(delta);

  if (player.signal <= 0) {
    state = 'DISPLACED';
    displacedTimer = 0;
    playDisplacement();
    displace(player);
    addEntry(log, 'SIGNAL FAILURE\nReturned to your last anchor.');
  }
  saveTimer += delta;
  if (saveTimer > 5) { saveTimer = 0; save(); }
}

function update(delta) {
  const keys = new Set(InputState.pressed.splice(0));
  const click = clicked;
  clicked = false;
  const go = click || keys.has('Enter');

  switch (state) {
    case 'MENU':
      if (keys.has('KeyN')) { clearSave(); newGame(); state = 'PLAYING'; }
      else if (go) state = 'PLAYING';
      break;
    case 'PLAYING': play(delta, keys); break;
    case 'LOG':
      if (go || keys.has('KeyL') || keys.has('Escape')) state = 'PLAYING';
      break;
    case 'READING':
      if (go || keys.has('KeyE') || keys.has('Escape')) state = 'PLAYING';
      break;
    case 'PAUSED': {
      const step = (k, v, lo, hi) => { settings[k] = Math.round(Math.min(hi, Math.max(lo, settings[k] + v)) * 10) / 10; };
      if (keys.has('Minus')) step('volume', -0.1, 0, 1);
      if (keys.has('Equal')) step('volume', 0.1, 0, 1);
      if (keys.has('BracketLeft')) step('sensitivity', -0.1, 0.3, 3);
      if (keys.has('BracketRight')) step('sensitivity', 0.1, 0.3, 3);
      setVolume(settings.volume);
      if (keys.has('KeyN')) { clearSave(); newGame(); state = 'PLAYING'; }
      else if (go || keys.has('KeyP')) { save(); state = 'PLAYING'; }
      break;
    }
    case 'DISPLACED':
      displacedTimer += delta * 1000;
      if (displacedTimer >= Config.DISPLACEMENT_DURATION) state = 'PLAYING';
      break;
    case 'WIN':
      if (go) { clearSave(); hasSave = false; newGame(); state = 'MENU'; }
      break;
  }
  updateSoundscape(player, anomalies, delta, state === 'PLAYING');
  if (state !== 'PLAYING') { InputState.mouseDX = 0; InputState.mouseDY = 0; InputState.scanHeld = false; }
}

function render() {
  if (state === 'MENU') return drawMenu(ctx, hasSave);
  if (state === 'PAUSED') return drawPause(ctx, settings);
  if (state === 'READING') return drawDocument(ctx, openDoc);

  const { documents, lift } = mapState.floor;
  castWalls(player, mapState, textures);
  applyResonatorPulse(anomalies, player);
  drawSpritesToBuffer(player, [
    ...buildAnomalySprites(anomalies, player, textures, totalTime),
    ...documents.map(d => ({ x: d.x, y: d.y, texture: textures.document, scale: 0.5, lift: 0.2 })),
    { x: lift.x, y: lift.y, texture: textures.lift, scale: 0.95 },
  ]);
  commitFrame(ctx);
  drawHUD(ctx, player, anomalies, mapState, scanProgress, scanTarget, log.entries.length, scanned);
  const target = interactable();
  if (target && state === 'PLAYING') drawPrompt(ctx, target.label);
  if (state === 'LOG') drawLogOverlay(ctx, log);
  if (state === 'DISPLACED') drawDisplacedOverlay(ctx, displacedTimer / Config.DISPLACEMENT_DURATION);
  if (state === 'WIN') drawWin(ctx);
}

function loop(timestamp) {
  const delta = Math.min(Config.DELTA_CAP, Math.max(0.001, (timestamp - lastTime) / 1000));
  lastTime = timestamp;
  try {
    update(delta);
    render();
  } catch (err) {
    console.error('[LIMINAL] loop error:', err);
  }
  requestAnimationFrame(loop);
}

initInput(canvas);
initAudio();
canvas.addEventListener('click', () => { window.focus(); clicked = true; });
textures = loadTextures();
hasSave = restore();
if (!hasSave) newGame();
setVolume(settings.volume);
requestAnimationFrame(loop);
