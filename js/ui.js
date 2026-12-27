const $ = (id) => document.getElementById(id);

import { medal, getBest, medalFor, lapLength } from './records.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// v1.107: tiempos de vuelta y clima de la ficha de circuito
const fmtLap = (s) => {
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(3).padStart(6, '0')}`;
};
const WEATHER_UI = {
  clear: ['☀️', 'Despejado'], rain: ['🌧️', 'Lluvia'],
  dusk: ['🌇', 'Atardecer'], night: ['🌙', 'Noche'],
};

// Paleta de medallas (círculo con degradado y brillo en SVG)
const MEDALLAS = {
  oro: { c1: '#ffe9a3', c2: '#f5b91e', c3: '#a97908' },
  plata: { c1: '#f4f7fb', c2: '#c3ccd8', c3: '#848e9d' },
  bronce: { c1: '#f2c493', c2: '#cd7f32', c3: '#84531c' }
};

function medallaSVG(medKey) {
  const m = MEDALLAS[medKey];
  if (!m) return '';
  return `<svg class="med" viewBox="0 0 64 64" role="img" aria-label="Medalla ${esc(medKey)}">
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
    $('btn-fs-pause')?.addEventListener('click', cb.fullscreen);
    $('btn-settings').addEventListener('click', () => { this.show('menu', false); this.show('settings', true); });
    $('btn-settings-back').addEventListener('click', () => { this.show('settings', false); this.show('menu', true); });
    // Calidad en chips (el cableado con settings vive en main.js; aqui solo el callback)
    document.querySelectorAll('#set-quality-chips button').forEach((x) =>
      x.addEventListener('click', () => cb.quality(x.dataset.q)));
    $('set-sound').addEventListener('change', (e) => cb.sound(e.target.checked));
  }

  // Mini-mapa SVG del trazado (estilo "track outline" de los menús de racing:
  // se dibuja la silueta real del circuito desde sus puntos de control)
  trackOutlineSVG(ctrl) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of ctrl) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const w = maxX - minX || 1, h = maxY - minY || 1;
    const s = Math.min(56 / w, 40 / h); // encaja dentro del viewBox 68×52
    const ox = (68 - w * s) / 2, oy = (52 - h * s) / 2;
    const p = ctrl.map(([x, y]) => [ox + (x - minX) * s, oy + (y - minY) * s]);
    const n = p.length;
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let d = `M ${mid(p[n - 1], p[0]).map(v => v.toFixed(1)).join(' ')}`;
    for (let i = 0; i < n; i++) {
      const a = p[i], b = p[(i + 1) % n], m = mid(a, b);
      d += ` Q ${a[0].toFixed(1)} ${a[1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
    }
    const st = p[0];
    return `<svg class="tmap" viewBox="0 0 68 52" aria-hidden="true">
      <path d="${d} Z" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="6" stroke-linejoin="round"/>
      <path d="${d} Z" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round"/>
      <circle cx="${st[0].toFixed(1)}" cy="${st[1].toFixed(1)}" r="2.6" fill="#fff"/>
    </svg>`;
  }

  // v1.107: carrusel de circuitos + ficha del elegido (posición, longitud,
  // vueltas, clima y mejor vuelta/medalla). Flechas y snap al centro.
  buildTracks(defs, activeIdx, cb) {
    const box = this.el('track-select');
    box.innerHTML = '';
    const MEDICON = { oro: '🥇', plata: '🥈', bronce: '🥉' };
    const root = document.createElement('div');
    root.className = 'tsel';
    const car = document.createElement('div');
    car.className = 'car-row';
    const mkNav = (d, label) => {
      const n = document.createElement('button');
      n.className = 'car-nav';
      n.setAttribute('aria-label', label);
      n.innerHTML = `<svg class="car-ico" viewBox="0 0 24 24" aria-hidden="true">`
        + `<path d="M${d < 0 ? '15 5l-7 7 7 7' : '9 5l7 7-7 7'}" fill="none" stroke="currentColor" `
        + `stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      return n;
    };
    const prev = mkNav(-1, 'Circuito anterior');
    const track = document.createElement('div');
    track.className = 'car-track';
    // v1.109: inner rellena el carrusel (tarjetas se estiran y centradas sin cortar bordes)
    const inner = document.createElement('div');
    inner.className = 'car-inner fill';
    defs.forEach((d, i) => {
      const b = document.createElement('button');
      b.className = 'track-card';
      const med = MEDICON[medal(i)];
      b.innerHTML = `${this.trackOutlineSVG(d.controls)}<span class="tc-name">${d.name}</span>`
        + (med ? `<span class="tc-m" title="Medalla en tu mejor vuelta">${med}</span>` : '');
      b.addEventListener('click', () => cb(i));
      inner.appendChild(b);
    });
    track.appendChild(inner);
    const next = mkNav(1, 'Circuito siguiente');
    car.append(prev, track, next);
    const info = document.createElement('div');
    info.className = 'tinfo';
    root.append(car, info);
    box.appendChild(root);
    this.trackDefs = defs;
    this._trackInfo = info;
    this.trackBtns = [...inner.children];
    prev.addEventListener('click', () => this.stepTrack(-1));
    next.addEventListener('click', () => this.stepTrack(1));
    this.setTrackActive(activeIdx);
  }

  setTrackActive(idx) {
    this.trackActive = idx;
    this.trackBtns.forEach((b, i) => b.classList.toggle('active', i === idx));
    this.trackBtns[idx]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    const d = this.trackDefs?.[idx];
    if (d && this._trackInfo) {
      const n = this.trackDefs.length;
      const [wIcon, wName] = WEATHER_UI[d.weather] ?? ['🌤️', d.weather ?? '—'];
      const best = getBest(idx);
      const med = best ? medalFor(idx, best) : null;
      const bestTxt = best ? `⏱ ${fmtLap(best)}${med ? ' ' + { oro: '🥇', plata: '🥈', bronce: '🥉' }[med] : ''}` : '⏱ Sin récord';
      this._trackInfo.innerHTML =
        `<span class="ti-pos">🗺️ ${idx + 1}/${n}</span>`
        + `<span>📏 ${Math.round(lapLength(idx))} m</span>`
        + `<span>🏁 ${d.laps} vueltas</span>`
        + `<span>${wIcon} ${wName}</span>`
        + `<span class="ti-best">${bestTxt}</span>`;
    }
  }

  stepTrack(d) {
    const n = this.trackDefs?.length ?? this.trackBtns?.length ?? 0;
    if (!n) return;
    this.setTrackActive(((this.trackActive ?? 0) + d + n) % n);
  }

  buildDrivers(roster, activeIdx, cb) {
    const box = this.el('driver-select');
    box.innerHTML = '';
    // Selector v1.103: sin icons de cara — el kart grande 3D va a un lado y
    // esta ficha (nombre + especialidad + stats) al otro; el carrusel se gira
    // deslizando. cb(i) = previsualizar.
    const num = (v) => (Number.isFinite(v) ? v : 1);
    const pct = (v) => Math.round((num(v) - 1) * 100);
    const bar = (v) => Math.max(6, Math.min(100, Math.round(((num(v) - 0.90) / 0.24) * 100)));
    const trait = (s) => {
      const m = Math.max(num(s.speed), num(s.acc), num(s.grip));
      if (m < 1.05) return ['⚖', 'Equilibrado', 'eq'];
      if (num(s.speed) === m) return ['⚡', 'Velocista', 'vel'];
      if (num(s.acc) === m) return ['🚀', 'Acelerón', 'ace'];
      return ['🛞', 'Agarre', 'gra'];
    };
    this._drv = { roster, num, pct, bar, trait, cb };
    const root = document.createElement('div');
    root.className = 'dsel';
    const hero = document.createElement('div');
    hero.className = 'dhero';
    hero.innerHTML = `<div class="dhero-info"><div class="dhero-name"></div>`
      + `<span class="trait"></span><div class="dstats"></div></div>`;
    root.appendChild(hero);
    box.appendChild(root);
    this.setDriverActive(activeIdx);
  }

  setDriverActive(idx) {
    const { roster, num, pct, bar, trait } = this._drv;
    this.driverActive = idx;
    const r = roster[idx], s = r.stats ?? {};
    const [tico, tname, tcls] = trait(s);
    const hex = '#' + r.body.toString(16).padStart(6, '0');
    const root = this.el('driver-select').firstChild;
    root.style.setProperty('--dc', hex);
    const hero = root.querySelector('.dhero');
    hero.querySelector('.dhero-name').textContent = r.name;
    const tr = hero.querySelector('.trait');
    tr.className = 'trait ' + tcls;
    tr.textContent = `${tico} ${tname}`;
    const row = (lbl, cls, v) => {
      const p = pct(v);
      return `<span class="st-row"><b class="${cls}">${lbl}</b>`
        + `<span class="st-tr"><i class="${cls}" style="width:${bar(v)}%"></i></span>`
        + `<em>${p === 0 ? '±0' : (p > 0 ? '+' + p : p)}%</em></span>`;
    };
    hero.querySelector('.dstats').innerHTML =
      row('VEL', 'vel', s.speed) + row('ACE', 'ace', s.acc) + row('GAR', 'gra', s.grip);
    // Pop de entrada del hero (reinicia la animación) y carrusel sincronizado
    hero.classList.remove('pop');
    void hero.offsetWidth;
    hero.classList.add('pop');
  }

  // v1.106: lacas en carrusel horizontal con flechas y snap al centro
  buildPaint(colors, activeIdx, opts = {}) {
    const { unlocked = null, prices = [], bank = 0, swatchCss = null, onPick = () => { }, onBuy = () => { } } = opts;
    const box = this.el('paint-select');
    box.innerHTML = '';
    const root = document.createElement('div');
    root.className = 'psel';
    const bankRow = document.createElement('div');
    bankRow.className = 'bank';
    this._bankEl = bankRow;
    this.refreshBank(bank);
    root.appendChild(bankRow);
    const car = document.createElement('div');
    car.className = 'car-row';
    const mkNav = (d, label) => {
      const n = document.createElement('button');
      n.className = 'car-nav';
      n.setAttribute('aria-label', label);
      n.innerHTML = `<svg class="car-ico" viewBox="0 0 24 24" aria-hidden="true">`
        + `<path d="M${d < 0 ? '15 5l-7 7 7 7' : '9 5l7 7-7 7'}" fill="none" stroke="currentColor" `
        + `stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      return n;
    };
    const prev = mkNav(-1, 'Laca anterior');
    const track = document.createElement('div');
    track.className = 'car-track';
    // v1.109: inner centrado con márgenes auto (seguro: nunca corta el inicio)
    const inner = document.createElement('div');
    inner.className = 'car-inner';
    colors.forEach((hex, i) => {
      const b = document.createElement('button');
      b.className = 'sw';
      b.style.background = '#' + hex.toString(16).padStart(6, '0');
      if (swatchCss?.[i]) b.style.background = swatchCss[i];   // v1.120: degradados (oro/arcoíris)
      if (Array.isArray(unlocked) && !unlocked.includes(i)) {
        b.classList.add('locked');
        const badge = document.createElement('i');
        badge.textContent = '🔒' + (prices[i] ?? '?');
        b.appendChild(badge);
      }
      b.setAttribute('aria-label', 'Pintura ' + (i + 1));
      b.addEventListener('click', () => {
        if (b.classList.contains('locked')) onBuy(i); else onPick(i);
      });
      inner.appendChild(b);
    });
    track.appendChild(inner);
    const next = mkNav(1, 'Laca siguiente');
    car.append(prev, track, next);
    root.appendChild(car);
    box.appendChild(root);
    this.paintDefs = colors;
    this.paintBtns = [...inner.children];
    prev.addEventListener('click', () => this.stepPaint(-1));
    next.addEventListener('click', () => this.stepPaint(1));
    this.setPaintActive(activeIdx);
  }

  stepPaint(d) {
    const n = this.paintDefs?.length ?? this.paintBtns?.length ?? 0;
    if (!n) return;
    this.setPaintActive(((this.paintActive ?? 0) + d + n) % n);
  }

  refreshBank(n) {
    if (this._bankEl) this._bankEl.textContent = `🪙 Banco: ${n} · gana monedas en las carreras para desbloquear lacas`;
  }

  unlockPaint(i) {
    const b = this.paintBtns?.[i];
    if (!b) return;
    b.classList.remove('locked');
    b.querySelector('i')?.remove();
  }

  setPaintActive(idx) {
    if (!this.paintBtns) return;
    this.paintActive = idx;
    this.paintBtns.forEach((b, i) => b.classList.toggle('active', i === idx));
    this.paintBtns[idx]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }

  turbo(v) {
    const f = this.el('turbo-fill');
    f.style.width = Math.round(v * 100) + '%';
    // v1.117: la barra cambia de color según el nivel de carga del derrape
    f.classList.toggle('t-mini', v >= 0.35 && v < 0.81);
    f.classList.toggle('t-super', v >= 0.81);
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
    // Cola: si hay un toast activo, encola (máx. 3, se descartan los más
    // antiguos) para no perder confirmaciones (revisor v1.95: el toast de
    // cámara podía ser sobrescrito por uno de gameplay en <1.6 s)
    if (!t.classList.contains('hidden')) {
      const q = this.toastQueue ?? (this.toastQueue = []);
      q.push(msg);
      if (q.length > 3) q.shift();
      return;
    }
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      t.classList.add('hidden');
      const q = this.toastQueue;
      if (q && q.length) this.toast(q.shift());
    }, 1600);
  }

  // Vacía la cola y oculta el toast (arranque de carrera: el toast de modo
  // debe verse ya, no encolado tras uno del menú)
  resetToasts() {
    clearTimeout(this.toastTimer);
    this.toastQueue = [];
    $('toast').classList.add('hidden');
  }

  countdown(txt) {
    const c = $('countdown');
    if (txt === null) { c.classList.add('hidden'); return; }
    c.textContent = txt;
    c.classList.remove('hidden');
    c.classList.toggle('go', txt === '¡GO!');
    c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');   // v1.117: pop por número
  }

  lap(text) { $('hud-lap').textContent = text; }
  pos(text) { $('hud-pos').textContent = text; }
  coin(n) {
    const el = $('hud-coins');
    el.classList.toggle('hidden', n === null);   // TT: sin monedas, sin chip
    if (n === null) { el.textContent = ''; return; }
    el.textContent = n >= 10 ? '🪙 10 ★' : '🪙 ' + n;
    el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
  }
  speed(n) { $('speed').textContent = Math.round(n); }

  item(name) {
    const slot = $('item-slot');
    const icons = { turbo: '🚀', turbo3: '🚀×3', banana: '🍌', rayo: '⚡', escudo: '🛡️', estrella: '⭐', concha: '🔵' };
    const vals = Object.keys(icons);
    const btn = document.querySelector('.tc-item');
    const lab = btn?.querySelector('span');
    clearTimeout(this._itemT);
    const apply = (txt) => {
      slot.textContent = txt;
      if (lab) lab.textContent = txt;
      if (btn) btn.classList.toggle('has', txt !== '—' && txt !== 'OBJETO');
    };
    slot.classList.toggle('empty', !name);
    if (!name) { apply('—'); if (lab) lab.textContent = 'OBJETO'; return; }
    // Ruleta de objeto: cicla iconos ~0.5 s y aterriza en el real (sensación MK)
    let t = 0;
    const tick = () => {
      if (t++ < 6) { apply(icons[vals[(Math.random() * vals.length) | 0]]); this._itemT = setTimeout(tick, 75); }
      else apply(icons[name]);
    };
    tick();
  }

  // Puesto → clase de color del podium (1º oro, 2º plata, 3º bronce)
  _posClass(posStr) {
    const n = parseInt(String(posStr).replace(/\D/g, ''), 10);
    return n === 1 ? 'p1' : n === 2 ? 'p2' : n === 3 ? 'p3' : 'px';
  }

  // Pinta la tarjeta de resultados dentro de #results (index.html no se toca:
  // el contenido se genera aquí y se re-enlazan los botones #btn-again/#btn-menu)
  _renderResults({ posStr, timeStr, standings = null, bestLapStr = null, medal: medKey = null, extraHtml = '', coinsStr = null, statsStr = null, record = false }) {
    const pos = esc(posStr);
    const n = parseInt(String(posStr).replace(/\D/g, ''), 10);
    const lema = posStr === '⏱' ? '⏱ Contrarreloj'
      : n === 1 ? '¡Victoria!' : n === 2 ? 'Segundo puesto' : n === 3 ? 'Tercer puesto' : 'Carrera terminada';
    const filas = (standings || []).map((s, i) => {
      const t = s.finished ? esc(s.timeStr ?? '—') : '—';
      return `<tr class="${s.isPlayer ? 'me' : ''}">
        <td class="rk">${i + 1}</td>
        <td class="nm"><i style="background:${esc(s.colorCss)}"></i>${esc(s.name)}${s.isPlayer ? '<b>Tú</b>' : ''}</td>
        <td class="tm">${s.finished ? t : 'DNF'}</td>
      </tr>`;
    }).join('');
    $('results').innerHTML = `
      <div class="podio">
        <div class="podio-lema${n === 1 ? ' win' : ''}">${lema}</div>
        <div class="podio-top">
          <div class="podio-medal">${medKey ? medallaSVG(medKey) : ''}</div>
          <div class="podio-pos ${this._posClass(posStr)}">${pos}</div>
          <div class="podio-stats">
            <div class="stat"><span>Tiempo total</span><strong>${esc(timeStr)}</strong></div>
            ${coinsStr ? `<div class="stat"><span>Monedas → banco</span><strong>🪙 ×${esc(coinsStr)}</strong></div>` : ''}
            ${bestLapStr ? `<div class="stat"><span>Mejor vuelta</span><strong>${esc(bestLapStr)}</strong></div>` : ''}
            ${statsStr ? `<div class="stat"><span>Historial</span><strong>${esc(statsStr)}</strong></div>` : ''}
          </div>
        </div>
        ${record ? '<div class="record-chip">🏆 ¡NUEVO RÉCORD!</div>' : ''}
        ${filas ? `<table class="podio-tab"><tbody>${filas}</tbody></table>` : ''}
        ${extraHtml || ''}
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
    if (medKey) this._confetti(medKey);   // v1.117: lluvia de confeti en el podio con medalla
  }

  // v1.117: confeti DOM (barato, sin coste 3D) coloreado según la medalla
  _confetti(med) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = document.createElement('div');
    box.className = 'confetti';
    const N = med === 'oro' ? 90 : med === 'plata' ? 60 : 40;
    const cols = med === 'oro' ? ['#ffd54d', '#ffe9a3', '#f5b91e', '#ffffff']
      : med === 'plata' ? ['#d7dee9', '#f5f7fb', '#9fb6c8', '#ffffff']
        : ['#e6a869', '#f2c493', '#cd7f32', '#ffffff'];
    for (let i = 0; i < N; i++) {
      const s = document.createElement('i');
      s.style.left = (Math.random() * 100).toFixed(1) + '%';
      s.style.background = cols[(Math.random() * cols.length) | 0];
      s.style.animationDelay = (Math.random() * 1.4).toFixed(2) + 's';
      s.style.animationDuration = (2.2 + Math.random() * 1.8).toFixed(2) + 's';
      s.style.width = (6 + Math.random() * 6).toFixed(0) + 'px';
      s.style.height = (10 + Math.random() * 8).toFixed(0) + 'px';
      box.appendChild(s);
    }
    $('results').appendChild(box);
    setTimeout(() => box.remove(), 6000);
  }

  showResults(posText, timeText) {
    this._renderResults({ posStr: posText, timeStr: timeText });
  }

  showRaceResults({ posStr, timeStr, standings = null, bestLapStr = null, medal = null, extraHtml = '', coinsStr = null, statsStr = null, record = false } = {}) {
    this._renderResults({ posStr, timeStr, standings, bestLapStr, medal, extraHtml, coinsStr, statsStr, record });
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

  // Minimapa rotatorio (inspirado en el de gavacircuit): gira con el rumbo del
  // jugador y lo fija arriba-centro con anillo + triángulo blancos; el rumbo
  // apunta hacia arriba, así los rivales que lleva detrás quedan bajo el kart.
  // Transformado a mano en espacio de pantalla (sin ctx.rotate) para que los
  // grosores de línea y los radios de puntos no escalen con el zoom.
  drawMinimap(karts, boxes = null) {
    const ctx = this.miniCtx;
    const S = 140, AX = S / 2, AY = 50; // ancla del jugador: zona superior, centrado
    const F = 0.7; // zoom: cabe la vuelta girada dentro del lienzo
    ctx.clearRect(0, 0, S, S);
    if (!this.miniPath || !this.miniMap) return;
    const player = karts.find(k => k.isPlayer);

    // sin jugador (no debería pasar en carrera): mapa estático como antes
    let px = S / 2, py = S / 2, cos = F, sin = 0;
    if (player) {
      [px, py] = this.miniMap(player.pos.x, player.pos.z);
      const th = player.heading - Math.PI; // rumbo → screen -y
      cos = Math.cos(th) * F;
      sin = Math.sin(th) * F;
    }
    const pt = (x, y) => {
      const dx = x - px, dy = y - py;
      return [AX + cos * dx - sin * dy, AY + sin * dx + cos * dy];
    };

    // Pista: halo oscuro para contraste + línea blanca
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    this.miniPath.forEach(([x, y], i) => {
      const [sx, sy] = pt(x, y);
      i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(6, 8, 14, .65)';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, .85)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Cajas de objeto disponibles: puntos ámbar
    if (boxes) {
      ctx.fillStyle = 'rgba(255, 213, 77, .9)';
      for (const b of boxes) {
        if (b.taken) continue;
        const [mx, my] = this.miniMap(b.x, b.z);
        const [sx, sy] = pt(mx, my);
        ctx.fillRect(sx - 1.6, sy - 1.6, 3.2, 3.2);
      }
    }

    // Resto de pilotos: puntos de su color con borde oscuro
    for (const k of karts) {
      if (k.isPlayer) continue;
      const [mx, my] = this.miniMap(k.pos.x, k.pos.z);
      const [sx, sy] = pt(mx, my);
      ctx.beginPath();
      ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = k.colorCss;
      ctx.fill();
      ctx.strokeStyle = 'rgba(6, 8, 14, .85)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    if (player) {
      // Jugador destacado en el ancla: anillo blanco + triángulo del rumbo
      ctx.beginPath();
      ctx.arc(AX, AY, 7, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, .95)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(AX, AY - 5.5);
      ctx.lineTo(AX - 4, AY + 3.5);
      ctx.lineTo(AX + 4, AY + 3.5);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = 'rgba(6, 8, 14, .85)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
}

export function formatTime(t) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
