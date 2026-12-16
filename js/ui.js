const $ = (id) => document.getElementById(id);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Paleta de medallas (círculo con degradado y brillo en SVG)
const MEDALLAS = {
  oro: { c1: '#ffe9a3', c2: '#f5b91e', c3: '#a97908' },
  plata: { c1: '#f4f7fb', c2: '#c3ccd8', c3: '#848e9d' },
  bronce: { c1: '#f2c493', c2: '#cd7f32', c3: '#84531c' }
};

function medallaSVG(medal) {
  const m = MEDALLAS[medal];
  if (!m) return '';
  return `<svg class="med" viewBox="0 0 64 64" role="img" aria-label="Medalla ${esc(medal)}">
    <defs>
      <radialGradient id="med-g" cx="35%" cy="30%" r="80%">
        <stop offset="0%" stop-color="${m.c1}"/>
        <stop offset="55%" stop-color="${m.c2}"/>
        <stop offset="100%" stop-color="${m.c3}"/>
      </radialGradient>
      <linearGradient id="med-s" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="rgba(255,255,255,.9)"/>
        <stop offset="100%" stop-color="rgba(255,255,255,0)"/>
      </linearGradient>
    </defs>
    <path d="M20 2 L28 22 L36 22 L44 2 L37 2 L32 14 L27 2 Z" fill="${m.c3}"/>
    <circle cx="32" cy="40" r="21" fill="url(#med-g)" stroke="${m.c3}" stroke-width="2"/>
    <circle cx="32" cy="40" r="15.5" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.6"/>
    <path d="M32 29.5 l3.2 6.5 7.2 1 -5.2 5.1 1.2 7.1 -6.4 -3.4 -6.4 3.4 1.2 -7.1 -5.2 -5.1 7.2 -1 Z" fill="rgba(255,255,255,.8)"/>
    <ellipse cx="24.5" cy="31.5" rx="9" ry="5" fill="url(#med-s)" transform="rotate(-34 24.5 31.5)"/>
  </svg>`;
}

export class UI {
  constructor() {
    this.miniCtx = $('minimap').getContext('2d');
    this.miniPath = null;
    this.toastTimer = 0;
  }

  el(id) { return $(id); }

  show(id, visible) { $(id).classList.toggle('hidden', !visible); }

  bind(cb) {
    this._cb = cb;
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

  // Puesto → clase de color del podium (1º oro, 2º plata, 3º bronce)
  _posClass(posStr) {
    const n = parseInt(String(posStr).replace(/\D/g, ''), 10);
    return n === 1 ? 'p1' : n === 2 ? 'p2' : n === 3 ? 'p3' : 'px';
  }

  // Pinta la tarjeta de resultados dentro de #results (index.html no se toca:
  // el contenido se genera aquí y se re-enlazan los botones #btn-again/#btn-menu)
  _renderResults({ posStr, timeStr, standings = null, bestLapStr = null, medal = null }) {
    const pos = esc(posStr);
    const n = parseInt(String(posStr).replace(/\D/g, ''), 10);
    const lema = n === 1 ? '¡Victoria!' : n === 2 ? 'Segundo puesto' : n === 3 ? 'Tercer puesto' : 'Carrera terminada';
    const filas = (standings || []).map((s, i) => {
      const t = s.finished ? esc(s.timeStr ?? '—') : '—';
      return `<tr class="${s.isPlayer ? 'me' : ''}">
        <td class="rk">${i + 1}</td>
        <td class="drv"><i style="background:${esc(s.colorCss)}"></i>${esc(s.name)}${s.isPlayer ? '<b>Tú</b>' : ''}</td>
        <td class="tm">${s.finished ? t : 'DNF'}</td>
      </tr>`;
    }).join('');
    $('results').innerHTML = `
      <div class="podio">
        <div class="podio-lema${n === 1 ? ' win' : ''}">${lema}</div>
        <div class="podio-top">
          <div class="podio-medal">${medal ? medallaSVG(medal) : ''}</div>
          <div class="podio-pos ${this._posClass(posStr)}">${pos}</div>
          <div class="podio-stats">
            <div class="stat"><span>Tiempo total</span><strong>${esc(timeStr)}</strong></div>
            ${bestLapStr ? `<div class="stat"><span>Mejor vuelta</span><strong>${esc(bestLapStr)}</strong></div>` : ''}
          </div>
        </div>
        ${filas ? `<table class="podio-tab"><tbody>${filas}</tbody></table>` : ''}
        <div class="row">
          <button id="btn-again" class="big">↻ Revancha</button>
          <button id="btn-menu">Menú</button>
        </div>
      </div>`;
    // bind() enlazó los botones originales; al regenerar el HTML hay que volver a enlazarlos
    if (this._cb) {
      $('btn-again').addEventListener('click', this._cb.again);
      $('btn-menu').addEventListener('click', this._cb.menu);
    }
    this.show('results', true);
  }

  showResults(posText, timeText) {
    this._renderResults({ posStr: posText, timeStr: timeText });
  }

  showRaceResults({ posStr, timeStr, standings = null, bestLapStr = null, medal = null } = {}) {
    this._renderResults({ posStr, timeStr, standings, bestLapStr, medal });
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
