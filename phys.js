/* 共用物理动效：照 iOS 的做法——弹簧（response / bounce）、橡皮筋越界、按压回弹、拖动带惯性 */
(function () {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || new URLSearchParams(location.search).has('still');
  const live = new Set(); let raf = 0, last = 0;
  function loop(now) {
    const dt = Math.min(1 / 30, (now - last) / 1000 || 1 / 60); last = now;
    for (const s of live) s._step(dt);
    raf = live.size ? requestAnimationFrame(loop) : 0;
  }
  function wake(s) { live.add(s); if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }

  /* 弹簧：response 是周期（秒），bounce 0 = 刚好不过冲，越大越弹 */
  function spring(o = {}) {
    const s = { value: o.value ?? 0, target: o.value ?? 0, velocity: 0, onUpdate: o.onUpdate || null, onRest: null };
    s.config = (response = .45, bounce = 0) => {
      const zeta = 1 - bounce, w = 2 * Math.PI / response; s.k = w * w; s.c = 2 * zeta * w; return s;
    };
    s.config(o.response, o.bounce);
    s.to = (t, v) => { s.target = t; if (v !== undefined) s.velocity = v; if (reduce) return s.set(t); wake(s); return s; };
    s.set = v => { s.value = s.target = v; s.velocity = 0; live.delete(s); s.onUpdate && s.onUpdate(v, s); return s; };
    s._step = dt => {
      const n = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / n;
      for (let i = 0; i < n; i++) { const a = -s.k * (s.value - s.target) - s.c * s.velocity; s.velocity += a * h; s.value += s.velocity * h; }
      if (Math.abs(s.value - s.target) < 1e-3 * (1 + Math.abs(s.target) * .01) && Math.abs(s.velocity) < 1e-2) {
        s.value = s.target; s.velocity = 0; live.delete(s); s.onUpdate && s.onUpdate(s.value, s); s.onRest && s.onRest(s); return;
      }
      s.onUpdate && s.onUpdate(s.value, s);
    };
    return s;
  }

  /* 橡皮筋：越界距离 x 在尺寸 d 上的阻尼位移（UIScrollView 的公式，c = 0.55） */
  const rubber = (x, d, c = .55) => Math.sign(x) * (1 - 1 / (Math.abs(x) * c / d + 1)) * d;
  /* 惯性投射：按 iOS 普通减速率估算松手后会滑多远 */
  const project = (v, rate = .998) => v / 1000 * rate / (1 - rate);

  /* 拖动追踪：返回松手时的速度（px/s），取最近 80ms 的样本 */
  function tracker() {
    let pts = [];
    return {
      reset(x, y) { pts = [{ x, y, t: performance.now() }]; },
      add(x, y) { const t = performance.now(); pts.push({ x, y, t }); while (pts.length > 2 && t - pts[0].t > 80) pts.shift(); },
      velocity() { if (pts.length < 2) return { x: 0, y: 0 }; const a = pts[0], b = pts[pts.length - 1], dt = Math.max(.008, (b.t - a.t) / 1000);
        if (performance.now() - b.t > 60) return { x: 0, y: 0 }; return { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt }; }
    };
  }

  /* 按压：按下缩小、松手带回弹放大；用独立的 scale 属性，不覆盖元素自己的 transform */
  function press(el, o = {}) {
    const to = o.scale ?? .96, sp = spring({ value: 1, response: .3, bounce: 0, onUpdate: v => { el.style.scale = v.toFixed(4); } });
    let down = false;
    el.addEventListener('pointerdown', () => { down = true; sp.config(.16, 0).to(to); });
    const up = () => { if (!down) return; down = false; sp.config(.5, .42).to(1); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', up);
    return sp;
  }

  /* 整页弹性：页面本身不滚动，用滚轮或手指往任何方向拉都会被橡皮筋拉住，松开弹回 */
  function elastic(o) {
    const axis = o.axis || 'y', dim = () => (axis === 'y' ? innerHeight : innerWidth) * (o.scale || .5);
    let raw = 0, idle = 0, drag = null; const tr = tracker();
    const sp = spring({ response: .5, bounce: .18, onUpdate: v => o.onOffset(v) });
    addEventListener('wheel', e => {
      if (o.skip && o.skip(e)) return; e.preventDefault();
      const d = axis === 'y' ? e.deltaY : (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY);
      raw -= d * (e.deltaMode === 1 ? 16 : 1); sp.set(rubber(raw, dim())); clearTimeout(idle);
      idle = setTimeout(() => { raw = 0; sp.config(.5, .18).to(0); }, 110);
    }, { passive: false });
    const el = o.el || window;
    el.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' || (o.skip && o.skip(e))) return; drag = { x: e.clientX, y: e.clientY, base: raw = 0 }; tr.reset(e.clientX, e.clientY);
    });
    addEventListener('pointermove', e => {
      if (!drag) return; tr.add(e.clientX, e.clientY);
      const d = axis === 'y' ? e.clientY - drag.y : e.clientX - drag.x; sp.set(rubber(d, dim()));
    });
    const end = () => { if (!drag) return; drag = null; const v = tr.velocity(); sp.config(.5, .18).to(0, (axis === 'y' ? v.y : v.x) * .25); };
    addEventListener('pointerup', end); addEventListener('pointercancel', end);
    return sp;
  }

  /* 六个 Pilot 的线上地址 */
  const URL = { ArtPilot: 'https://artpilot-bi3.pages.dev/', PhiloPilot: 'https://philopilot.pages.dev/', PsychoPilot: 'https://psychopilot.pages.dev/',
    DataPilot: 'https://datapilot.kunyangjiang0820.workers.dev/', SignaPilot: 'https://signapilot-ejb.pages.dev/', MarketPilot: 'https://marketpilot-51q.pages.dev/' };
  /* 进入：放完转场动画再整页跳过去；从目标站点返回时页面重新载入，不停在收起的状态 */
  function go(name, delay = 600) { const u = URL[name]; if (!u) return; setTimeout(() => { try { window.top.location.href = u; } catch (e) { location.href = u; } }, reduce ? 0 : delay); }
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

  const tick = () => { try { navigator.vibrate && navigator.vibrate(6); } catch (e) {} };
  window.Phys = { go, URL, spring, rubber, project, tracker, press, elastic, tick, reduce };
})();
