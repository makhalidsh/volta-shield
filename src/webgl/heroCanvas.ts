// Procedural WebGL2 Electrostatic Field & Fine Diamond Mesh Contour Shader
export function initHeroCanvas(canvas: HTMLCanvasElement | null): () => void {
  if (!canvas) return () => {};
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    powerPreference: 'low-power',
  });
  if (!gl) return () => {};

  const vsSource = `#version 300 es
  in vec2 a_pos;
  out vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }`;

  const fsSource = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 outColor;

  uniform float u_time;
  uniform vec2 u_mouse;
  uniform vec2 u_res;
  uniform float u_isDark;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec2 uv = v_uv;
    float aspect = u_res.x / max(u_res.y, 1.0);
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

    // Subtle organic wave contours reminiscent of harmonic UV wavelengths
    float n1 = noise(p * 2.2 + vec2(u_time * 0.035, -u_time * 0.02));
    float n2 = noise(p * 4.8 - vec2(u_time * 0.025, u_time * 0.015));
    float field = n1 * 0.65 + n2 * 0.35;

    float contour = abs(fract(field * 8.0) - 0.5);
    float line = smoothstep(0.472, 0.496, contour);

    // Delicate architectural diamond mesh whisper near pointer
    vec2 mPos = (u_mouse - 0.5) * vec2(aspect, 1.0);
    float dist = length(p - mPos);
    float glow = exp(-dist * dist * 2.5);

    vec2 rotP = vec2(p.x + p.y, p.x - p.y) * 18.0;
    float meshA = smoothstep(0.46, 0.495, abs(fract(rotP.x) - 0.5));
    float meshB = smoothstep(0.46, 0.495, abs(fract(rotP.y) - 0.5));
    float mesh = max(meshA, meshB) * exp(-dist * dist * 4.2);

    vec3 darkBg = vec3(0.047, 0.055, 0.078);
    vec3 darkAccent = vec3(0.365, 0.400, 0.690);
    vec3 lightBg = vec3(0.953, 0.961, 0.976);
    vec3 lightAccent = vec3(0.247, 0.275, 0.471);

    vec3 baseCol = mix(lightBg, darkBg, u_isDark);
    vec3 uvCol = mix(lightAccent, darkAccent, u_isDark);

    vec3 col = baseCol;
    col = mix(col, uvCol, glow * (u_isDark > 0.5 ? 0.24 : 0.11));
    col += uvCol * line * (u_isDark > 0.5 ? 0.08 : 0.045);
    col += uvCol * mesh * (u_isDark > 0.5 ? 0.09 : 0.045);

    outColor = vec4(col, 1.0);
  }`;

  const compile = (type: number, src: string): WebGLShader | null => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  };

  const prog = gl.createProgram();
  if (!prog) return () => {};
  const vs = compile(gl.VERTEX_SHADER, vsSource);
  const fs = compile(gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    gl.deleteProgram(prog);
    return () => {};
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    gl.deleteProgram(prog);
    return () => {};
  }

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW
  );

  const aPos = gl.getAttribLocation(prog, 'a_pos');
  const uTime = gl.getUniformLocation(prog, 'u_time');
  const uMouse = gl.getUniformLocation(prog, 'u_mouse');
  const uRes = gl.getUniformLocation(prog, 'u_res');
  const uIsDark = gl.getUniformLocation(prog, 'u_isDark');

  let mouseX = 0.68;
  let mouseY = 0.48;
  let targetX = 0.68;
  let targetY = 0.48;
  let rafId = 0;
  let rafPending = false;
  let destroyed = false;
  let isVisible =
    typeof IntersectionObserver === 'undefined' ? true : false;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(canvas.clientWidth * dpr);
    const h = Math.floor(canvas.clientHeight * dpr);
    if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    targetX = (e.clientX - rect.left) / rect.width;
    targetY = 1.0 - (e.clientY - rect.top) / rect.height;
  };

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start = performance.now();
  let rafIdRef = rafId;

  const requestDraw = () => {
    if (destroyed || rafPending) return;
    if (!isVisible || document.hidden) return;
    rafPending = true;
    rafIdRef = requestAnimationFrame(render);
  };

  const render = (now: number) => {
    rafPending = false;
    if (destroyed) return;
    if (!isVisible || document.hidden) return;

    mouseX += (targetX - mouseX) * 0.08;
    mouseY += (targetY - mouseY) * 0.08;

    const isDark =
      document.documentElement.getAttribute('data-theme') !== 'light' ? 1.0 : 0.0;
    const t = prefersReduced ? 0.0 : (now - start) * 0.001;

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(prog);
    gl.enableVertexAttribArray(aPos);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    gl.uniform1f(uTime, t);
    gl.uniform2f(uMouse, mouseX, mouseY);
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uIsDark, isDark);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (!prefersReduced) {
      requestDraw();
    }
  };

  const onResize = () => {
    resize();
    requestDraw();
  };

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

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);
  const themeObserver = new MutationObserver(() => requestDraw());
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  io?.observe(canvas);
  resizeObserver?.observe(canvas);
  resize();

  if (!io) isVisible = true;
  requestDraw();

  return () => {
    destroyed = true;
    cancelAnimationFrame(rafIdRef);
    io?.disconnect();
    resizeObserver?.disconnect();
    themeObserver.disconnect();
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
