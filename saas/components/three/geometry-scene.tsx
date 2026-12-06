"use client";

import { useEffect, useRef, useState } from "react";
import { buildScene, type Mesh, type Scene } from "@/lib/three/build-scene";
import { statusStyle, type PlanStatus } from "@/components/floorplan/plan-objects";
import type { Floor, Space } from "@/lib/workspace/types";

function rgb(hex: string): Mesh["color"] {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as Mesh["color"];
}

function upload(gl: WebGLRenderingContext, program: WebGLProgram, name: string, values: number[]) {
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error("GPU-Speicher konnte nicht reserviert werden.");
  try {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
  } catch (failure) {
    gl.deleteBuffer(buffer);
    throw failure;
  }
  return buffer;
}

export default function GeometryScene({ floor, spaces, status }: { floor: Floor; spaces: Space[]; status: (space: Space) => PlanStatus }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [angle, setAngle] = useState(-0.55), [tilt, setTilt] = useState(0.7), [zoom, setZoom] = useState(1);
  const [error, setError] = useState("");
  const drag = useRef<{ x: number; angle: number } | null>(null);
  const contextLost = useRef(false);
  const colors = Object.fromEntries(spaces.map(s => [s.id, rgb(statusStyle[status(s)].color)]));
  const signature = JSON.stringify({ floor, spaces, colors });
  useEffect(() => {
    const element = canvas.current;
    if (!element || contextLost.current) return;
    const gl = (() => {
      try { return element.getContext("webgl", { antialias: true, alpha: false }); }
      catch { return null; }
    })();
    if (!gl) { setError("WebGL ist auf diesem Gerät nicht verfügbar. Bitte die vollständig nutzbare 2D-Ansicht verwenden."); return; }
    let scene: Scene;
    const shaders: WebGLShader[] = [], buffers: WebGLBuffer[] = [];
    let program: WebGLProgram | null = null;
    let observer: ResizeObserver | null = null;
    const lost = (event: Event) => {
      event.preventDefault();
      contextLost.current = true;
      drag.current = null;
      observer?.disconnect();
      setError("Der WebGL-Kontext wurde unterbrochen. Bitte zu 2D und erneut zu 3D wechseln.");
    };
    element.addEventListener("webglcontextlost", lost);
    try {
      const input = JSON.parse(signature) as { floor: Floor; spaces: Space[]; colors: Record<string, Mesh["color"]> };
      scene = buildScene(input.floor, input.spaces, input.colors);
      function shader(type: number, source: string) {
        const shader = gl!.createShader(type);
        if (!shader) throw new Error("WebGL-Shader nicht verfügbar.");
        shaders.push(shader); gl!.shaderSource(shader, source); gl!.compileShader(shader);
        if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS)) throw new Error("WebGL-Shader konnte nicht kompiliert werden.");
        return shader;
      }
      const vertex = shader(gl.VERTEX_SHADER, "attribute vec3 position; attribute vec3 color; varying vec3 vColor; void main(){ gl_Position=vec4(position,1.0); vColor=color; }");
      const fragment = shader(gl.FRAGMENT_SHADER, "precision mediump float; varying vec3 vColor; void main(){ gl_FragColor=vec4(vColor,1.0); }");
      program = gl.createProgram();
      if (!program) throw new Error("WebGL-Programm nicht verfügbar.");
      gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("WebGL-Programm konnte nicht verbunden werden.");
      gl.useProgram(program); gl.enable(gl.DEPTH_TEST);
      const vertices: number[] = [], vertexColors: number[] = [];
      const ca = Math.cos(angle), sa = Math.sin(angle), ct = Math.cos(tilt), st = Math.sin(tilt);
      const render = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        element.width = Math.max(1, Math.round(element.clientWidth * dpr));
        element.height = Math.max(1, Math.round(element.clientHeight * dpr));
        const aspect = element.width / element.height;
        const extent = scene.radius / zoom;
        vertices.length = 0; vertexColors.length = 0;
        for (const mesh of scene.meshes) {
          for (let i = 0; i < mesh.vertices.length; i += 9) {
            const a = mesh.vertices.slice(i, i + 3), b = mesh.vertices.slice(i + 3, i + 6), c = mesh.vertices.slice(i + 6, i + 9);
            const u = b.map((v, j) => v - a[j]), v = c.map((value, j) => value - a[j]);
            const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
            const n = Math.hypot(...normal) || 1;
            const shade = 0.55 + 0.45 * Math.abs((normal[0] * 0.3 + normal[1] * 0.8 + normal[2] * 0.5) / (n * Math.sqrt(0.98)));
            for (const point of [a, b, c]) {
              const x = point[0] - scene.center[0], y = point[1] - scene.center[1], z = point[2] - scene.center[2];
              const rx = x * ca - z * sa, rz = x * sa + z * ca;
              vertices.push(rx / (extent * Math.max(1, aspect)), (y * ct - rz * st) / (extent * Math.max(1, 1 / aspect)), (-y * st - rz * ct) / (scene.radius * 5));
              vertexColors.push(...mesh.color.map(channel => channel * shade));
            }
          }
        }
        buffers.splice(0).forEach(buffer => gl.deleteBuffer(buffer));
        buffers.push(upload(gl, program!, "position", vertices));
        buffers.push(upload(gl, program!, "color", vertexColors));
        gl.viewport(0, 0, element.width, element.height); gl.clearColor(0.96, 0.97, 0.99, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 3);
      };
      render();
      observer = new ResizeObserver(() => {
        if (contextLost.current) return;
        try { render(); }
        catch {
          observer?.disconnect();
          buffers.splice(0).forEach(buffer => gl.deleteBuffer(buffer));
          setError("3D konnte nicht aktualisiert werden. Bitte 2D verwenden.");
        }
      });
      observer.observe(element);
      setError("");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "3D konnte nicht erzeugt werden. Bitte 2D verwenden."); }
    return () => {
      observer?.disconnect(); element.removeEventListener("webglcontextlost", lost);
      buffers.forEach(buffer => gl.deleteBuffer(buffer)); shaders.forEach(shader => gl.deleteShader(shader));
      if (program) gl.deleteProgram(program);
    };
  }, [signature, angle, tilt, zoom]);
  return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">Räumliche Ansicht gespeicherter Wände, Öffnungen und Platzumrisse. Kleine Markierungen zeigen Positionen, keine Möbel; eine Bodenplatte wird nicht angenommen. Zum Drehen ziehen oder Tasten verwenden. Plätze über die Liste darunter auswählen.</p>
    <div className="flex flex-wrap gap-3">
      <button type="button" className="rounded border px-3 py-1" onClick={() => setAngle(a => a - 0.2)}>Nach links drehen</button>
      <button type="button" className="rounded border px-3 py-1" onClick={() => setAngle(a => a + 0.2)}>Nach rechts drehen</button>
      <label className="flex items-center gap-2 text-sm">Neigung<input type="range" min="0.15" max="1.5" step="0.05" value={tilt} onChange={e => setTilt(Number(e.target.value))} /></label>
      <label className="flex items-center gap-2 text-sm">3D-Zoom<input type="range" min="0.4" max="3" step="0.1" value={zoom} onChange={e => setZoom(Number(e.target.value))} /></label>
    </div>
    {error && <p role="alert" className="rounded border p-4">{error}</p>}
    <canvas ref={canvas} role="img" aria-label="Geometriebasierter 3D-Grundriss; Auswahl über die Platzliste" className="h-[55vh] min-h-80 w-full touch-none rounded-xl border"
      hidden={!!error} onPointerDown={e => { drag.current = { x: e.clientX, angle }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={e => { if (drag.current) setAngle(drag.current.angle + (e.clientX - drag.current.x) * 0.008); }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
  </div>;
}
