const VERTEX_SOURCE = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAGMENT_SOURCE = `
precision mediump float;
uniform float u_time;
uniform float u_intensity;
uniform float u_fever;
uniform float u_overdrive;
varying vec2 v_uv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amplitude * noise(p);
    p = p * 2.03 + vec2(3.1, 1.7);
    amplitude *= 0.5;
  }
  return value;
}

void main() {
  vec2 uv = v_uv;
  float t = u_time * 1.2;
  float rise = fbm(vec2(uv.x * 5.5, uv.y * 2.8 - t));
  float flicker = fbm(vec2(uv.x * 12.0 + t * 0.45, uv.y * 5.5 - t * 1.7));
  float shape = mix(rise, flicker, 0.4) + (1.0 - uv.y) * 0.3;
  float body = smoothstep(0.48 - u_intensity * 0.2, 0.86, shape);
  float edge = abs(uv.x - 0.5) * 2.0;
  float edgeFade = 1.0 - smoothstep(0.55, 1.0, edge);
  float pulse = 0.94 + 0.06 * sin(t * 2.5 + uv.x * 9.0);
  vec3 orange = vec3(1.0, 0.45, 0.08);
  vec3 gold = vec3(1.0, 0.82, 0.08);
  vec3 cyan = vec3(0.0, 0.9, 1.0);
  vec3 magenta = vec3(0.92, 0.25, 0.98);
  vec3 base = mix(orange, gold, smoothstep(0.0, 1.0, uv.y));
  vec3 feverColor = mix(gold, cyan, u_fever * 0.55);
  vec3 overdriveColor = mix(cyan, magenta, smoothstep(0.0, 1.0, uv.y));
  vec3 color = mix(mix(base, feverColor, u_fever), overdriveColor, u_overdrive * u_fever);
  gl_FragColor = vec4(color, body * u_intensity * edgeFade * pulse);
}
`;

function noopGauge(canvas) {
  if (canvas) canvas.style.opacity = "0";
  return { update() {}, destroy() {} };
}

export function createFireGauge({ canvas } = {}) {
  if (!canvas || typeof canvas.getContext !== "function") return noopGauge(canvas);

  let gl = null;
  try {
    gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: false,
      premultipliedAlpha: false,
    }) || canvas.getContext("experimental-webgl");
  } catch {
    return noopGauge(canvas);
  }
  if (!gl) return noopGauge(canvas);

  let program = null;
  let buffer = null;
  let shaderA = null;
  let shaderB = null;
  let timeLocation = null;
  let intensityLocation = null;
  let feverLocation = null;
  let overdriveLocation = null;

  try {
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    shaderA = compile(gl.VERTEX_SHADER, VERTEX_SOURCE);
    shaderB = compile(gl.FRAGMENT_SHADER, FRAGMENT_SOURCE);
    if (!shaderA || !shaderB) return noopGauge(canvas);

    program = gl.createProgram();
    if (!program) return noopGauge(canvas);
    gl.attachShader(program, shaderA);
    gl.attachShader(program, shaderB);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return noopGauge(canvas);

    buffer = gl.createBuffer();
    if (!buffer) return noopGauge(canvas);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const position = gl.getAttribLocation(program, "a_position");
    if (position < 0) return noopGauge(canvas);
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    timeLocation = gl.getUniformLocation(program, "u_time");
    intensityLocation = gl.getUniformLocation(program, "u_intensity");
    feverLocation = gl.getUniformLocation(program, "u_fever");
    overdriveLocation = gl.getUniformLocation(program, "u_overdrive");
    if (
      timeLocation === null ||
      intensityLocation === null ||
      feverLocation === null ||
      overdriveLocation === null
    ) {
      return noopGauge(canvas);
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  } catch {
    return noopGauge(canvas);
  }

  const reduced =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let intensity = 0;
  let feverMode = 0;
  let overdriveMode = 0;
  let frameId = null;
  let width = 0;
  let height = 0;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(2, typeof window.devicePixelRatio === "number" ? window.devicePixelRatio : 1);
    const nextWidth = Math.max(1, Math.round((rect.width || canvas.clientWidth || 1) * ratio));
    const nextHeight = Math.max(1, Math.round((rect.height || canvas.clientHeight || 1) * ratio));
    if (nextWidth === width && nextHeight === height) return;
    width = nextWidth;
    height = nextHeight;
    canvas.width = width;
    canvas.height = height;
    gl.viewport(0, 0, width, height);
  }

  function render(timeMs) {
    resize();
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.uniform1f(timeLocation, timeMs / 1000);
    gl.uniform1f(intensityLocation, intensity);
    gl.uniform1f(feverLocation, feverMode);
    gl.uniform1f(overdriveLocation, overdriveMode);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function frame(timestamp) {
    frameId = null;
    render(timestamp);
    if (!reduced && intensity > 0.02) frameId = window.requestAnimationFrame(frame);
  }

  return {
    update({ heat = 0, fever = false, overdrive = false, active = false } = {}) {
      feverMode = fever ? 1 : 0;
      overdriveMode = overdrive ? 1 : 0;
      const level = fever
        ? 1
        : Math.max(0, Math.min(1, (Number(heat) - 15) / 85)) * 0.9;
      intensity = Number.isFinite(level) ? level : 0;
      canvas.style.opacity = intensity > 0.02 ? "1" : "0";
      const shouldAnimate = active && intensity > 0.02;
      if (!shouldAnimate) {
        if (frameId !== null) window.cancelAnimationFrame(frameId);
        frameId = null;
        if (intensity > 0.02) render(0);
        return;
      }
      if (reduced) {
        if (frameId !== null) window.cancelAnimationFrame(frameId);
        frameId = null;
        render(0);
      } else if (frameId === null) {
        frameId = window.requestAnimationFrame(frame);
      }
    },
    destroy() {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      frameId = null;
      try {
        gl.deleteProgram(program);
        gl.deleteBuffer(buffer);
        gl.deleteShader(shaderA);
        gl.deleteShader(shaderB);
      } catch {
        return;
      }
    },
  };
}
