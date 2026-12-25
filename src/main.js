import '@fontsource/rajdhani/500.css';
import '@fontsource/rajdhani/600.css';
import '@fontsource/rajdhani/700.css';
import '@fontsource/barlow-condensed/600.css';
import './ui/hud.css';
import { Game } from './game/Game.js';
import { BootCompileTimeout } from './render/BootCompile.js';
import { FrameRecovery } from './render/FrameRecovery.js';
import { Menu, loadSettings, saveSettings } from './ui/Menu.js';

import { initLanguage, tr, zh } from './ui/i18n.js';

if (document.documentElement) initLanguage();
const settings = loadSettings();
const canvas = document.getElementById('game');
const loading = document.getElementById('loading');
const bar = loading.querySelector('.bar i');
const msg = loading.querySelector('.msg');
if (document.documentElement) {
  loading.querySelector('.tag').textContent = tr('TACTICAL SHOOTER');
  msg.textContent = zh ? '正在加载' : 'Loading';
}
const TIPS = zh ? [
  '按住 M 查看仓库的三条路线和办公楼二层。',
  '仓库争夺模式下，双方同时站在中庭圈内时，占领计时会暂停。',
  '东侧货场的坡道通往天桥，也可以从桥下穿过。',
  '按 Z 趴下，按 C 切换到蹲姿。',
  '靠近敞开的窗户，按空格键翻越窗台。',
  '双击 Shift 加速冲刺，冲刺时按 C 滑铲。',
  '靠近矮墙时按空格键可以翻越。',
  '按住 Tab 查看记分板和靶场统计。',
  '连续击败 4 名对手且未阵亡，可获得无人机支援。',
  '按 Esc 暂停，可在菜单里调整画质和鼠标灵敏度。',
  '在主菜单点击模式或按数字键 1–4 开始游戏。',
] : [
  'Hold M to check the three lanes and upper floors on the depot map.',
  'In Depot Control, the clock stops while both teams are in the courtyard ring.',
  'Take the east yard ramps to cross above the containers, or slip underneath.',
  'Press Z to go prone. Press C to rise to a crouch.',
  'Move toward an open window and press Space to vault the sill.',
  'Double-tap Shift to tactical sprint, then press C to slide.',
  'Press Space at a waist-high wall to vault without losing speed.',
  'Wood, plaster and thin metal can be shot through. Concrete cannot.',
  'Four kills without dying calls in a UAV.',
  'Tactical reloads keep a round chambered and are faster.',
  'Bots hear footsteps and gunfire. Walk with Alt or crouch to move quietly.',
];
loading.querySelector('.tip').textContent = (zh ? '提示 · ' : 'TIP · ') + TIPS[(Math.random() * TIPS.length) | 0];

const game = new Game(canvas, settings);
window.__game = game; // debugging / automated playtests

async function boot() {
  let last;
  // Suspension and recovery both start a fresh interval, including FPS and
  // dynamic-resolution samples. Context loss can happen partway through init.
  const resetClock = () => {
    last = null;
    game.perf?.interrupt?.();
    game.perf?.timing?.reset();
    game.renderer?.resetFrameTiming();
    game.hud?.resetFrameTiming();
    if (game.adaptive) game.adaptive.last = 0;
  };
  const recovery = game.recovery = new FrameRecovery(game, resetClock);
  try {
    const ready = await game.init((p, label) => {
      bar.style.width = `${Math.round(p * 100)}%`;
      if (zh) {
        const stage = tr(label);
        msg.textContent = `${stage && stage !== label ? stage : '正在加载资源'} · ${Math.floor(p * 100)}%`;
      } else if (label) msg.textContent = String(label).split('/').pop().replace(/\.(glb|gltf|jpg|hdr|ogg)$/, '');
    });
    if (ready === false || game.renderer?.renderer?.getContext?.()?.isContextLost?.()) return;
  } catch (e) {
    console.error(e);
    if (e instanceof BootCompileTimeout) return recovery.shaderTimeout();
    msg.textContent = (zh ? '加载失败，' : 'Failed to load: ') + e.message;
    return;
  }
  if (recovery.blocked) return;
  loading.remove();
  const menu = new Menu(game);
  game.menu = menu;
  menu.open(false);

  game.onMatchEnd = (result) => {
    game.paused = true;
    game.input.unlock();
    game.hud.banner(result, game.mode.teams ? `${game.mode.score[game.player.team]} — ${game.mode.score[1 - game.player.team]}` : '', 4, result === 'VICTORY' ? 'ally' : result === 'DEFEAT' ? 'enemy' : '');
    game.audio.ui(result === 'VICTORY' ? 'streak' : 'medal');
    setTimeout(() => { game.started = false; game.hud.show(false); menu.showEnd(result); }, 2500);
  };

  // Pointer lock handling: losing lock pauses (Esc).
  game.input.onLockChange = (locked) => {
    if (recovery.blocked) {
      if (locked) game.input.unlock();
      return;
    }
    if (!locked && game.started && game.match.state === 'live' && !menu.isOpen) {
      game.paused = true;
      game.audio?.pausePendingActions?.();
      timing?.reset();
      menu.open(true);
    }
  };
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyT' && game.started && !game.paused && !game.player.alive) {
      game.paused = true;
      timing?.reset();
      game.input.unlock();
      menu.open(true, 'gunsmith');
    }
  });
  addEventListener('beforeunload', () => saveSettings(settings));

  last = performance.now();
  const timing = game.perf?.timing;
  const frame = (now) => {
    if (recovery.blocked || recovery.retrying || document.hidden) return;
    // QA harness hook: fixed simulation step so headless tests are deterministic and fast.
    const raw = Math.max(0, (now - (last ?? now)) / 1000);
    // Real-time down to 10 fps (below that the game slows rather than tunnelling); no slow-mo at 20–60 fps.
    const dt = window.__qaFixedDt ?? Math.min(0.1, raw);
    last = now;
    try {
      timing?.begin();
      if (timing) timing.phase = 'playerAndMatch';
      game.update(dt);
      if (timing) timing.phase = 'frame timing';
      timing?.finish();
      recovery.succeeded();
    } catch (e) {
      // A recoverable frame can still contain an incomplete CPU sample.
      game.perf?.interrupt?.();
      recovery.failed(e);
    }
  };
  // A callback requested before suspension might never arrive. Replace it
  // on wake. Ignore a late delivery even if it was already queued to run.
  let pending, active, probe, lastCallback = last;
  function schedule() {
    if (probe) { cancelAnimationFrame(probe.id); probe = null; }
    if (pending != null) cancelAnimationFrame(pending);
    const tick = now => {
      if (active !== tick) return;
      lastCallback = now;
      pending = requestAnimationFrame(tick);
      frame(now);
    };
    active = tick;
    pending = requestAnimationFrame(tick);
  }
  function wake() {
    resetClock();
    if (document.hidden) return;
    lastCallback = performance.now();
    schedule();
    timing?.watchFirstFrame?.();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) game.audio?.pausePendingActions?.();
    wake();
  });
  document.addEventListener('resume', wake);
  addEventListener('pageshow', event => { if (event.persisted) wake(); });

  // A machine can sleep with a visible tab. Allow one fresh input to
  // requeue a missing frame, preserving the gap in the stall report.
  const retry = (stamp = Infinity) => {
    game.perf?.interrupt?.(); // A lost profile callback can leave rendering disabled.
    lastCallback = stamp; // Never starve an input-requested replacement with more input.
    last = null;
    schedule();
  };
  const retryAudio = event => {
    if (event.isTrusted && !event.repeat && !document.hidden && !recovery.blocked &&
        game.started && !game.paused && !game.audio?.running) game.audio?.resume?.();
  };
  // A request made behind the game can only get ahead of it if its
  // callback was lost. Never replace a genuinely slow frame on a timer.
  const probeFrame = current => {
    if (recovery.blocked || recovery.retrying || probe?.pending === pending) return;
    const check = probe = { pending };
    check.id = requestAnimationFrame(() => {
      if (probe !== check) return;
      probe = null;
      if (pending !== check.pending || document.hidden || recovery.blocked || recovery.retrying) return;
      // If an automatic replacement is lost too, input can still recover it.
      if (!current) retry();
      else if (current()) retry(performance.now());
    });
  };
  if (timing) timing.onFrameWait = probeFrame;
  const retryFrame = event => {
    if (event.repeat || document.hidden || recovery.blocked || performance.now() - lastCallback < 5000) return;
    if (game._benchRunning) probeFrame();
    else retry();
  };
  // A second button pressed while holding the first only fires mousedown.
  addEventListener('mousedown', retryAudio);
  addEventListener('keydown', retryAudio);
  addEventListener('keydown', retryFrame);
  addEventListener('pointerdown', retryFrame);
  schedule();
}
boot();
