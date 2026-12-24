import React, { useEffect, useRef } from 'react';
import type { OrthoBox } from '../../core/model/types';

/** Minimal raw-WebGL solid box viewer (no three.js — keeps bundle tiny & lazy).
 *  Drag to orbit, wheel to zoom. Falls back to SVG isometric upstream if WebGL is unavailable. */
export default function WebGLView({ boxes }: { boxes: OrthoBox[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef({ yaw: -0.7, pitch: 0.55, dist: 9000, drag: null as null | { x: number; y: number } });

  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    const gl = (canvas.getContext('webgl2',{preserveDrawingBuffer:true}) || canvas.getContext('webgl',{preserveDrawingBuffer:true})) as WebGLRenderingContext | null;
    if (!gl) return; // parent fallback handles this via onFail? canvas stays blank; parent checks support separately
    const vs = `attribute vec3 aPos; attribute vec3 aCol; uniform mat4 uMVP; varying vec3 vC; void main(){ vC=aCol; gl_Position=uMVP*vec4(aPos,1.0); }`;
    const fs = `precision mediump float; varying vec3 vC; void main(){ gl_FragColor=vec4(vC,1.0); }`;
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram()!; gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog); gl.useProgram(prog);
    const aPos = gl.getAttribLocation(prog, 'aPos'), aCol = gl.getAttribLocation(prog, 'aCol'), uMVP = gl.getUniformLocation(prog, 'uMVP');
    const FACES: { idx: number[]; col: number[] }[] = [
      { idx: [4, 5, 6, 7], col: [0.16, 0.65, 0.60] }, // top
      { idx: [0, 1, 5, 4], col: [0.10, 0.45, 0.42] }, // front (-y)
      { idx: [1, 2, 6, 5], col: [0.08, 0.36, 0.34] }, // right (+x)
      { idx: [2, 3, 7, 6], col: [0.05, 0.30, 0.28] },
      { idx: [3, 0, 4, 7], col: [0.12, 0.52, 0.48] },
      { idx: [0, 3, 2, 1], col: [0.04, 0.22, 0.20] }, // bottom
    ];
    const build = () => {
      const pos: number[] = [], col: number[] = [];
      for (const b of boxes) {
        const c = [[b.x, b.y, b.z], [b.x + b.w, b.y, b.z], [b.x + b.w, b.y + b.d, b.z], [b.x, b.y + b.d, b.z], [b.x, b.y, b.z + b.h], [b.x + b.w, b.y, b.z + b.h], [b.x + b.w, b.y + b.d, b.z + b.h], [b.x, b.y + b.d, b.z + b.h]];
        for (const f of FACES) for (const i of [f.idx[0]!, f.idx[1]!, f.idx[2]!, f.idx[0]!, f.idx[2]!, f.idx[3]!]) { pos.push(c[i]![0]!, c[i]![1]!, c[i]![2]!); col.push(...f.col); }
      }
      const mk = (arr: number[]) => { const buf = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW); return buf; };
      return { pb: mk(pos), cb: mk(col), n: pos.length / 3 };
    };
    let raf = 0;
    const draw = () => {
      const { yaw, pitch, dist } = stateRef.current;
      if (boxes.length) {
        // centre & fit
        let cx = 0, cy = 0, cz = 0; boxes.forEach(b => { cx += b.x + b.w / 2; cy += b.y + b.d / 2; cz += b.z + b.h / 2; }); cx /= boxes.length; cy /= boxes.length; cz /= boxes.length;
        const maxDim = Math.max(1000, ...boxes.flatMap(b => [b.w, b.d, b.h]));
        const d = dist;
        // view matrix: rotate yaw around Z, pitch around X, translate -centre, ortho scale
        const cyaw = Math.cos(yaw), syaw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
        // ModelView (column-major) = Rz(yaw)*Rx(pitch) applied manually per-vertex in JS would be slow; build matrix:
        const m: number[] = new Array(16).fill(0);
        // R = Rz * Rx
        m[0] = cyaw; m[1] = syaw; m[2] = 0;
        m[4] = -syaw * cp; m[5] = cyaw * cp; m[6] = -sp;
        m[8] = syaw * sp; m[9] = -cyaw * sp; m[10] = cp;
        // translation: -R*centre then push back along view z by -d? Use ortho with centre at origin:
        const tx = -(m[0]! * cx + m[4]! * cy + m[8]! * cz), ty = -(m[1]! * cx + m[5]! * cy + m[9]! * cz), tz = -(m[2]! * cx + m[6]! * cy + m[10]! * cz);
        const s = 2.2 * maxDim;
        const ortho: number[] = [1 / s, 0, 0, 0, 0, 1 / (s * 0.62), 0, 0, 0, 0, -1 / (4 * maxDim), 0, 0, 0, 0, 1];
        const mv: number[] = new Array(16).fill(0);
        // mv = ortho * R|t  (column major multiply)
        const R = [m[0]!, m[1]!, m[2]!, 0, m[4]!, m[5]!, m[6]!, 0, m[8]!, m[9]!, m[10]!, 0, tx, ty, tz, 1];
        for (let cxi = 0; cxi < 4; cxi++) for (let rxi = 0; rxi < 4; rxi++) { let sum = 0; for (let k = 0; k < 4; k++) sum += ortho[k * 4 + rxi]! * R[cxi * 4 + k]!; mv[cxi * 4 + rxi] = sum; }
        const { pb, cb, n } = build();
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0.96, 0.97, 0.98, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
        gl.uniformMatrix4fv(uMVP, false, new Float32Array(mv));
        gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, cb); gl.enableVertexAttribArray(aCol); gl.vertexAttribPointer(aCol, 3, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, n);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(boxes)]);

  return <div>
    <canvas ref={ref} width={760} height={460} style={{ width: '100%', borderRadius: 12, border: '1px solid var(--border)', touchAction: 'none', cursor: 'grab' }}
      aria-label="3D viewer — drag to rotate" data-testid="webgl-canvas"
      onPointerDown={e => { stateRef.current.drag = { x: e.clientX, y: e.clientY }; (e.target as HTMLElement).setPointerCapture(e.pointerId); }}
      onPointerMove={e => { const d = stateRef.current.drag; if (!d) return; stateRef.current.yaw += (e.clientX - d.x) * 0.008; stateRef.current.pitch = Math.max(-1.4, Math.min(1.4, stateRef.current.pitch + (e.clientY - d.y) * 0.008)); d.x = e.clientX; d.y = e.clientY; }}
      onPointerUp={() => stateRef.current.drag = null}
      onWheel={e => { stateRef.current.dist = Math.max(3000, Math.min(20000, stateRef.current.dist * (e.deltaY > 0 ? 1.1 : 0.9))); e.preventDefault(); }} />
    <p className="muted small">Drag to rotate · scroll to zoom · hidden faces are removed by depth testing. This WebGL view loaded only when you opened the 3D tab.</p>
  </div>;
}
