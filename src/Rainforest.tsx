import { useEffect, useRef } from "react";

const fragment = `
precision highp float;
varying vec2 uv;
uniform vec2 resolution;
uniform float time;
uniform float energy;
uniform vec3 deep;
uniform vec3 water;
uniform vec3 light;

float field(vec2 p) {
  return sin(p.x * 1.7 + sin(p.y * 1.4)) * .5
    + sin(p.y * 2.1 + sin(p.x * 1.1)) * .3
    + sin(p.x * 3.3 + p.y * 2.8) * .2;
}

void main() {
  vec2 p = (uv - .5) * vec2(resolution.x / resolution.y, 1.);
  float t = time * .07;
  vec2 flow = p * 3.4 + vec2(t, -t * .6);
  float a = field(flow + field(flow * .7 - t));
  float b = field(flow * 1.24 + vec2(3.4, -2.1) - t * .5);
  float caustic = pow(max(0., 1. - abs(a + b) * .6), 16.);
  float shimmer = pow(max(0., 1. - abs(a - b) * .65), 22.);
  float river = exp(-pow((p.x + sin(p.y * 2.1 + t * .4) * .28 - .18) * 1.3, 2.));
  float pool = 1. - smoothstep(-.15, .85, uv.y);
  float shade = 1. - .48 * exp(-length(p - vec2(0., .06)) * 2.5);
  vec3 color = mix(deep, water, river * (.28 + pool * .55));
  color += light * (caustic * .19 + shimmer * .08) * river * pool * shade * (1. + energy * .55);
  color += light * exp(-length(p - vec2(.42, -.28)) * 3.1) * .055;
  color *= 1. - .4 * smoothstep(.35, 1., length(uv - .5));
  gl_FragColor = vec4(color, 1.);
}`;

export function Rainforest({ energy }: { energy: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const level = useRef(energy);
  level.current = energy;

  useEffect(() => {
    const element = canvas.current!;
    const gl = element.getContext("webgl", {
      alpha: false,
      antialias: false,
      powerPreference: "low-power",
    });
    if (!gl) return;
    const program = gl.createProgram();
    if (!program) return;
    const shaders = [
      [
        gl.VERTEX_SHADER,
        "attribute vec2 position; varying vec2 uv; void main(){uv=position*.5+.5;gl_Position=vec4(position,0.,1.);}",
      ],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const;
    for (const [type, source] of shaders) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        gl.deleteProgram(program);
        return;
      }
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }
    // biome-ignore lint/correctness/useHookAtTopLevel: WebGLRenderingContext.useProgram is not a React hook
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const style = getComputedStyle(element);
    for (const name of ["deep", "water", "light"]) {
      const hex = style.getPropertyValue(`--river-${name}`).trim().slice(1);
      gl.uniform3f(
        gl.getUniformLocation(program, name),
        ...([0, 2, 4].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255) as [
          number,
          number,
          number,
        ]),
      );
    }
    const time = gl.getUniformLocation(program, "time");
    const intensity = gl.getUniformLocation(program, "energy");
    const resolution = gl.getUniformLocation(program, "resolution");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let previous = 0;
    let smooth = 0;
    function draw(now: number) {
      if (now - previous > 32 || reduced.matches) {
        smooth += (level.current - smooth) * 0.08;
        gl!.uniform1f(time, reduced.matches ? 12 : now / 1000);
        gl!.uniform1f(intensity, smooth);
        gl!.drawArrays(gl!.TRIANGLES, 0, 3);
        previous = now;
      }
      if (!reduced.matches && !document.hidden) frame = requestAnimationFrame(draw);
    }
    function resume() {
      cancelAnimationFrame(frame);
      previous = 0;
      draw(performance.now());
    }
    const resize = new ResizeObserver(() => {
      const scale = Math.min(devicePixelRatio, 1.5, 1600 / element.clientWidth);
      element.width = Math.round(element.clientWidth * scale);
      element.height = Math.round(element.clientHeight * scale);
      gl.viewport(0, 0, element.width, element.height);
      gl.uniform2f(resolution, element.width, element.height);
      resume();
    });
    resize.observe(element);
    reduced.addEventListener("change", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      reduced.removeEventListener("change", resume);
      document.removeEventListener("visibilitychange", resume);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, []);

  return (
    <div className="rainforest" aria-hidden="true">
      <canvas ref={canvas} className="river" />
      <div className="forest-light" />
      <svg
        className="canopy"
        aria-hidden="true"
        viewBox="0 0 1440 1000"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <defs>
          <linearGradient id="leaf-tone" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="var(--leaf-lit)" />
            <stop offset="1" stopColor="var(--leaf-shadow)" />
          </linearGradient>
          <g id="rio-leaf">
            <path d="M0 0C-86-26-114-119-94-219C-26-189 32-127 0 0Z" fill="url(#leaf-tone)" />
            <path
              d="M0 0C-35-63-60-124-94-219M-11-29L-55-59M-23-60L-76-98M-36-94L-91-139M-49-126L-97-172M-11-29L8-78M-25-65L-1-121M-41-105L-23-162"
              stroke="var(--leaf-vein)"
              strokeWidth="1"
            />
          </g>
          <g id="rio-frond">
            <path d="M0 0C-15-153 40-320 113-445" stroke="var(--leaf-lit)" strokeWidth="3" />
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <g
                key={i}
                transform={`translate(${i * i * 1.9},${-i * 54 - 25}) scale(${1 - i * 0.08})`}
              >
                <path d="M0 0C-91-5-123-65-131-111C-69-92-29-54 0 0Z" fill="url(#leaf-tone)" />
                <path d="M0 0C80 3 121-34 145-82C87-74 38-43 0 0Z" fill="url(#leaf-tone)" />
              </g>
            ))}
          </g>
        </defs>
        <g className="canopy-left">
          <use href="#rio-frond" transform="translate(-60 460) rotate(107) scale(1.25)" />
          <use href="#rio-leaf" transform="translate(52 280) rotate(132) scale(1.3)" />
          <use href="#rio-frond" transform="translate(-60 1060) rotate(26) scale(1.2)" />
        </g>
        <g className="canopy-right">
          <use href="#rio-frond" transform="translate(1520 400) rotate(-114) scale(1.45)" />
          <use href="#rio-leaf" transform="translate(1415 1080) rotate(-26) scale(1.8)" />
          <use href="#rio-leaf" transform="translate(1480 1160) rotate(-62) scale(1.85)" />
        </g>
      </svg>
      <svg
        className="canopy-mobile"
        aria-hidden="true"
        viewBox="0 0 390 844"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <g className="canopy-left">
          <use href="#rio-frond" transform="translate(-80 200) rotate(120) scale(.58)" />
          <use href="#rio-leaf" transform="translate(0 850) rotate(15) scale(.72)" />
        </g>
        <g className="canopy-right">
          <use href="#rio-frond" transform="translate(490 440) rotate(-107) scale(.72)" />
          <use href="#rio-leaf" transform="translate(430 900) rotate(-34) scale(.8)" />
        </g>
      </svg>
      <div className="forest-vignette" />
      <div className="forest-grain" />
    </div>
  );
}
