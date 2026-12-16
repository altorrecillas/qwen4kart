const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.miniCtx = $('minimap').getContext('2d');
    this.miniPath = null;
    this.toastTimer = 0;
  }

  el(id) { return $(id); }

  show(id, visible) { $(id).classList.toggle('hidden', !visible); }

  bind(cb) {
    $('btn-play').addEventListener('click', cb.play);
    $('btn-again').addEventListener('click', cb.again);
    $('btn-menu').addEventListener('click', cb.menu);
    $('btn-resume').addEventListener('click', cb.resume);
    $('btn-quit').addEventListener('click', cb.menu);
    $('btn-pause').addEventListener('click', cb.pause);
    $('btn-fs').addEventListener('click', cb.fullscreen);
    $('btn-settings').addEventListener('click', () => { this.show('menu', false); this.show('settings', true); });
    $('btn-settings-back').addEventListener('click', () => { this.show('settings', false); this.show('menu', true); });
    $('set-quality').addEventListener('change', (e) => cb.quality(e.target.value));
    $('set-sound').addEventListener('change', (e) => cb.sound(e.target.checked));
  }

  buildTracks(defs, activeIdx, cb) {
    const box = this.el('track-select');
    box.innerHTML = '';
    defs.forEach((d, i) => {
      const b = document.createElement('button');
      b.textContent = d.name;
      b.addEventListener('click', () => cb(i));
      box.appendChild(b);
    });
    this.trackBtns = [...box.children];
    this.setTrackActive(activeIdx);
  }

  setTrackActive(idx) {
    this.trackBtns.forEach((b, i) => b.classList.toggle('active', i === idx));
  }

  buildDrivers(roster, activeIdx, cb) {
    const box = this.el('driver-select');
    box.innerHTML = '';
    roster.forEach((r, i) => {
      const b = document.createElement('button');
      b.innerHTML = `<span class="dot" style="background:#${r.body.toString(16).padStart(6, '0')}"></span>${r.name}`;
      b.addEventListener('click', () => cb(i));
      box.appendChild(b);
    });
    this.driverBtns = [...box.children];
    this.setDriverActive(activeIdx);
  }

  setDriverActive(idx) {
    this.driverBtns.forEach((b, i) => b.classList.toggle('active', i === idx));
  }

  turbo(v) {
    this.el('turbo-fill').style.width = Math.round(v * 100) + '%';
  }

  standings(order) {
    const sig = order.map(k => k.name).join(',');
    if (sig === this._standSig) return;
    this._standSig = sig;
    this.el('hud-stand').innerHTML = order.map((k, i) =>
      `<div class="st${k.isPlayer ? ' me' : ''}"><i style="background:${k.colorCss}"></i><b>${i + 1}</b><span>${k.name}</span></div>`
    ).join('');
  }

  toMenu() {
    this.show('menu', true);
    this.show('hud', false);
    this.show('touch', false);
    this.show('results', false);
    this.show('pause-menu', false);
  }

  toRace() {
    this.show('menu', false);
    this.show('settings', false);
    this.show('results', false);
    this.show('pause-menu', false);
    this.show('hud', true);
  }

  pauseMenu(visible) { this.show('pause-menu', visible); }

  toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.add('hidden'), 1600);
  }

  countdown(txt) {
    const c = $('countdown');
    if (txt === null) { c.classList.add('hidden'); return; }
    c.textContent = txt;
    c.classList.remove('hidden');
  }

  lap(text) { $('hud-lap').textContent = text; }
  pos(text) { $('hud-pos').textContent = text; }
  speed(n) { $('speed').textContent = Math.round(n); }

  item(name) {
    const slot = $('item-slot');
    const icons = { turbo: '🚀', banana: '🍌' };
    slot.textContent = icons[name] || '—';
    slot.classList.toggle('empty', !name);
  }

  showResults(posText, timeText) {
    $('result-pos').textContent = posText;
    $('result-time').textContent = timeText;
    this.show('results', true);
  }

  setTrack(track) {
    const size = 140, pad = 12;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of track.pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const scale = (size - pad * 2) / Math.max(maxX - minX, maxZ - minZ);
    const map = (x, z) => [
      pad + (x - minX) * scale + (size - pad * 2 - (maxX - minX) * scale) / 2,
      pad + (z - minZ) * scale + (size - pad * 2 - (maxZ - minZ) * scale) / 2
    ];
    this.miniPath = track.pts.filter((_, i) => i % 4 === 0).map(p => map(p.x, p.z));
    this.miniMap = map;
  }

  drawMinimap(karts) {
    const ctx = this.miniCtx;
    ctx.clearRect(0, 0, 140, 140);
    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    this.miniPath.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.stroke();
    for (const k of karts) {
      const [x, y] = this.miniMap(k.pos.x, k.pos.z);
      ctx.beginPath();
      ctx.arc(x, y, k.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = k.isPlayer ? '#ffffff' : k.colorCss;
      ctx.fill();
      if (k.isPlayer) {
        ctx.strokeStyle = '#ffd54d';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }
}

export function formatTime(t) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
