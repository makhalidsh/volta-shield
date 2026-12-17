// Interactive 3D Rotating Architectural Wireframe of Volta Shield Racket & Charging Dock with Blue UV Core Glow
export function initSpecsCanvas(canvas: HTMLCanvasElement | null): () => void {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let angle = 0.35;
  const targetSpeed = 0.009;
  let hoverBoost = 0;
  let rafId = 0;
  let rafPending = false;
  let destroyed = false;
  let isVisible =
    typeof IntersectionObserver === 'undefined' ? true : false;
  let phase = 0;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(canvas.clientWidth * dpr);
    const h = Math.floor(canvas.clientHeight * dpr);
    if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  const onEnter = () => {
    hoverBoost = 0.022;
  };
  const onLeave = () => {
    hoverBoost = 0;
  };

  const parent = canvas.parentElement;
  parent?.addEventListener('pointerenter', onEnter);
  parent?.addEventListener('pointerleave', onLeave);
  resize();

  const headPoints: { x: number; y: number }[] = [];
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const cosT = Math.cos(t);
    const sinT = Math.sin(t);
    const rx = Math.sign(cosT) * Math.pow(Math.abs(cosT), 2 / 2.8) * 0.42;
    const ry = Math.sign(sinT) * Math.pow(Math.abs(sinT), 2 / 2.8) * 0.52;
    headPoints.push({ x: rx, y: -0.34 + ry });
  }

  const dockRings = [
    { y: 0.22, r: 0.095 },
    { y: 0.36, r: 0.075 },
    { y: 0.64, r: 0.082 },
    { y: 0.72, r: 0.165 },
    { y: 0.88, r: 0.185 },
  ];

  const draw = () => {
    rafPending = false;
    if (destroyed || !isVisible || document.hidden) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    const strokeMain = isDark
      ? 'rgba(235, 238, 247, 0.26)'
      : 'rgba(17, 20, 32, 0.22)';
    const strokeAccent = isDark
      ? 'rgba(96, 165, 250, 0.85)'
      : 'rgba(37, 99, 235, 0.78)';
    const strokeGrid = isDark
      ? 'rgba(96, 165, 250, 0.34)'
      : 'rgba(59, 130, 246, 0.28)';

    const isRtl = document.documentElement.getAttribute('dir') === 'rtl';
    const isNarrow = w / (window.devicePixelRatio || 1) < 520;
    const cx = isNarrow ? w * 0.5 : isRtl ? w * 0.25 : w * 0.72;
    const cy = isNarrow ? h * 0.36 : h * 0.47;
    const scale = isNarrow ? Math.min(w, h) * 0.36 : Math.min(w, h) * 0.48;

    if (!prefersReduced) {
      angle += targetSpeed + hoverBoost;
      phase += 0.04;
    }

    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const project = (x: number, y: number, z: number) => {
      const rx = x * cosA - z * sinA;
      const rz = x * sinA + z * cosA;
      const persp = 1 / (1 - rz * 0.24);
      return {
        px: cx + rx * scale * persp,
        py: cy + y * scale * persp,
      };
    };

    // Subtle electric blue UV radial aura behind the wireframe racket head
    const headScreen = project(0, -0.34, 0);
    const glowR = scale * 0.65;
    const aura = ctx.createRadialGradient(
      headScreen.px,
      headScreen.py,
      glowR * 0.05,
      headScreen.px,
      headScreen.py,
      glowR
    );
    const auraAlpha = (isDark ? 0.26 : 0.16) * (0.85 + 0.15 * Math.sin(phase));
    aura.addColorStop(0, `rgba(59, 130, 246, ${auraAlpha.toFixed(3)})`);
    aura.addColorStop(0.55, `rgba(99, 102, 241, ${(auraAlpha * 0.45).toFixed(3)})`);
    aura.addColorStop(1, 'rgba(59, 130, 246, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(headScreen.px, headScreen.py, glowR, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = Math.max(1.2, w / 420);

    [-0.028, 0.028].forEach((zOff, idx) => {
      ctx.beginPath();
      ctx.strokeStyle = idx === 0 ? strokeMain : strokeAccent;
      headPoints.forEach((pt, i) => {
        const p = project(pt.x, pt.y, zOff);
        if (i === 0) ctx.moveTo(p.px, p.py);
        else ctx.lineTo(p.px, p.py);
      });
      ctx.stroke();
    });

    ctx.strokeStyle = strokeGrid;
    for (let d = -0.52; d <= 0.52; d += 0.13) {
      const ptsA: { px: number; py: number }[] = [];
      const ptsB: { px: number; py: number }[] = [];
      for (let s = -0.4; s <= 0.4; s += 0.04) {
        const yA = -0.34 + s * 1.15 + d * 0.45;
        const xA = s;
        if (
          Math.pow(Math.abs(xA / 0.39), 2.8) +
            Math.pow(Math.abs((yA + 0.34) / 0.49), 2.8) <=
          1
        ) {
          ptsA.push(project(xA, yA, 0));
        }

        const yB = -0.34 - s * 1.15 + d * 0.45;
        if (
          Math.pow(Math.abs(xA / 0.39), 2.8) +
            Math.pow(Math.abs((yB + 0.34) / 0.49), 2.8) <=
          1
        ) {
          ptsB.push(project(xA, yB, 0));
        }
      }

      if (ptsA.length > 1) {
        ctx.beginPath();
        ptsA.forEach((p, i) => (i === 0 ? ctx.moveTo(p.px, p.py) : ctx.lineTo(p.px, p.py)));
        ctx.stroke();
      }
      if (ptsB.length > 1) {
        ctx.beginPath();
        ptsB.forEach((p, i) => (i === 0 ? ctx.moveTo(p.px, p.py) : ctx.lineTo(p.px, p.py)));
        ctx.stroke();
      }
    }

    for (let i = 0; i < dockRings.length; i++) {
      const { y, r } = dockRings[i];
      ctx.beginPath();
      ctx.strokeStyle = i >= 3 ? strokeAccent : strokeMain;
      for (let s = 0; s <= 24; s++) {
        const theta = (s / 24) * Math.PI * 2;
        const p = project(Math.cos(theta) * r, y, Math.sin(theta) * r);
        if (s === 0) ctx.moveTo(p.px, p.py);
        else ctx.lineTo(p.px, p.py);
      }
      ctx.stroke();
    }

    const meridians = 8;
    for (let m = 0; m < meridians; m++) {
      const theta = (m / meridians) * Math.PI * 2;
      ctx.beginPath();
      ctx.strokeStyle = m % 2 === 0 ? strokeAccent : strokeMain;
      for (let i = 0; i < dockRings.length; i++) {
        const { y, r } = dockRings[i];
        const p = project(Math.cos(theta) * r, y, Math.sin(theta) * r);
        if (i === 0) ctx.moveTo(p.px, p.py);
        else ctx.lineTo(p.px, p.py);
      }
      ctx.stroke();
    }

    if (!prefersReduced) {
      requestDraw();
    }
  };

  function requestDraw() {
    if (destroyed || rafPending) return;
    if (!isVisible || document.hidden) return;
    rafPending = true;
    rafId = requestAnimationFrame(draw);
  }

  function onResize() {
    resize();
    requestDraw();
  }

  const onVisibilityChange = () => {
    if (!document.hidden) requestDraw();
  };

  const io =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            const entry = entries[0];
            if (!entry) return;
            isVisible = entry.isIntersecting;
            if (isVisible) requestDraw();
          },
          { threshold: 0 }
        )
      : null;

  const resizeObserver =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;

  window.addEventListener('resize', onResize, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);
  const themeObserver = new MutationObserver(() => requestDraw());
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  io?.observe(canvas);
  resizeObserver?.observe(canvas);

  if (!io) isVisible = true;
  requestDraw();

  return () => {
    destroyed = true;
    cancelAnimationFrame(rafId);
    io?.disconnect();
    resizeObserver?.disconnect();
    themeObserver.disconnect();
    parent?.removeEventListener('pointerenter', onEnter);
    parent?.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
