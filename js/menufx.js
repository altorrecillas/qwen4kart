// Destellos del menú (capa 2D barata sobre la tarjeta): polvo dorado/azul a la
// deriva con centelleo cúbico y cruces de luz en las motas grandes. Solo se
// pinta mientras el menú es visible (setVisible) para no costiar la carrera.
export function createMenuFX(canvas) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  let w = 0, h = 0;
  const resize = () => {
    w = canvas.clientWidth || window.innerWidth;
    h = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize);

  const P = [];
  for (let i = 0; i < 46; i++) {
    P.push({
      x: Math.random(), y: Math.random(),
      r: 0.6 + Math.random() * 1.9,
      vy: -(0.0004 + Math.random() * 0.0011),
      vx: (Math.random() - 0.5) * 0.0004,
      ph: Math.random() * 6.283,
      tw: 0.7 + Math.random() * 2.2,
      gold: Math.random() < 0.62,
    });
  }

  let on = true, raf = 0;
  const tick = (ms) => {
    raf = requestAnimationFrame(tick);
    if (!on) return;
    const s = ms / 1000;
    ctx.clearRect(0, 0, w, h);
    for (const p of P) {
      p.y += p.vy; p.x += p.vx;
      if (p.y < -0.03) { p.y = 1.03; p.x = Math.random(); }
      if (p.x < -0.03) p.x = 1.03; else if (p.x > 1.03) p.x = -0.03;
      const a = Math.pow(Math.max(0, Math.sin(s * p.tw + p.ph)), 3);
      if (a < 0.03) continue;
      const px = p.x * w, py = p.y * h;
      ctx.globalAlpha = a * (p.gold ? 0.85 : 0.55);
      ctx.fillStyle = p.gold ? '#ffd54d' : '#9fc2ff';
      ctx.beginPath();
      ctx.arc(px, py, p.r, 0, 6.283);
      ctx.fill();
      if (p.r > 1.7 && a > 0.7) {   // cruz de destello en las motas grandes
        ctx.globalAlpha = a * 0.9;
        ctx.fillRect(px - p.r * 3.2, py - 0.5, p.r * 6.4, 1);
        ctx.fillRect(px - 0.5, py - p.r * 3.2, 1, p.r * 6.4);
      }
    }
    ctx.globalAlpha = 1;
  };
  raf = requestAnimationFrame(tick);

  return {
    setVisible(v) { on = v; if (!v) ctx.clearRect(0, 0, w, h); },
    dispose() { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); },
  };
}