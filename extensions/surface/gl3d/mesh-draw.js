// A free mesh has independent corners (flat normals, face colours and a
// triangle number). Sequential batches need no element buffer or uint extension.
import { link, SHADERS } from './programs.js';

export function meshProgram(gl, programs, opts) {
    if (!programs.mesh) {
        // Select the normal attribute path even on hardware with derivatives.
        const { vs, fs } = SHADERS.surface;
        programs.mesh = link(gl, vs, '#define NO_DERIVATIVES 1\n' + fs, opts);
    }
    return programs.mesh;
}

export function drawCorners(gl, count, uint32) {
    const step = uint32 ? count : 65535;
    for (let first = 0; first < count; first += step)
        gl.drawArrays(gl.TRIANGLES, first, Math.min(count - first, step));
}

export function drawEdges(gl, program, attributes, rec, style, matrix) {
    gl.useProgram(program.program);
    gl.uniformMatrix4fv(program.u.uMatrix, false, matrix);
    gl.uniform1f(program.u.uOpacity, 1);
    gl.uniform4f(program.u.uColor, ...style.lineColor, 1);
    attributes(program, [['aPosition', rec.edges, 3]]);
    gl.lineWidth(1);
    gl.drawArrays(gl.LINES, 0, rec.edgeCount);
}
