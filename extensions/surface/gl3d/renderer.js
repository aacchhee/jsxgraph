// GL draw and depth/uv readback passes (C7). Owner WP2.
//
// createRenderer(gl, caps) owns the programs, the per-drawable GPU buffers and
// one offscreen framebuffer. It knows nothing about the board: GLLayer passes
// itself (for its drawable list, occluder set, display scale and dpr) and the
// matrix from projection.glMatrix.
//
// Drawables (C7) are read through these members only:
//   id, version, kind 'surface' | 'lines', opacity, occluder, visible (optional, default true),
//   mesh()  → surface: Mesh (C2) {positions, params, indices, zRange}
//             lines:   {positions, indices /* LINES pairs */, triangles? /* optional fill, TRIANGLES */}
//   style() → {ramp, colorRange, color, colors, backColor, clip, wire, lighting, polygonOffset, lineColor, lineWidth}
// Colours are 0..1 floats; arrays whose largest value exceeds 1 are taken as 0..255.
// For a lines drawable `color` is the fill colour of `triangles`, `lineColor` the line colour.
import { createPeeler } from './peel.js';
import { link, SHADERS } from './programs.js';
import { rampFloat32 } from './colors.js';
import { vertexNormals } from './mesh.js';

// Light direction of the legacy surface shader, in display space.
const LIGHT = (() => {
    const l = [-0.5, -0.32, 1],
        n = Math.hypot(...l);
    return l.map((x) => x / n);
})();


function unit(values, length) {
    if (!values) return null;
    let max = 0;
    for (let i = 0; i < values.length; i++) if (values[i] > max) max = values[i];
    const out = new Float32Array(length ?? values.length);
    const k = max > 1 ? 1 / 255 : 1;
    for (let i = 0; i < out.length; i++) out[i] = (values[i] ?? 0) * k;
    return out;
}

// Determinant of a column-major 4×4 matrix. Its sign is the orientation of the projective map
// in front of the camera (w > 0): det < 0 for the usual right-handed world → GL clip space, where
// a triangle that winds counter-clockwise around its normal faces the viewer when it winds
// counter-clockwise in window space (gl_FrontFacing).
export function det4(m) {
    const a = (r, c) => m[c * 4 + r];
    const s0 = a(0, 0) * a(1, 1) - a(1, 0) * a(0, 1),
        s1 = a(0, 0) * a(1, 2) - a(1, 0) * a(0, 2),
        s2 = a(0, 0) * a(1, 3) - a(1, 0) * a(0, 3),
        s3 = a(0, 1) * a(1, 2) - a(1, 1) * a(0, 2),
        s4 = a(0, 1) * a(1, 3) - a(1, 1) * a(0, 3),
        s5 = a(0, 2) * a(1, 3) - a(1, 2) * a(0, 3),
        c5 = a(2, 2) * a(3, 3) - a(3, 2) * a(2, 3),
        c4 = a(2, 1) * a(3, 3) - a(3, 1) * a(2, 3),
        c3 = a(2, 1) * a(3, 2) - a(3, 1) * a(2, 2),
        c2 = a(2, 0) * a(3, 3) - a(3, 0) * a(2, 3),
        c1 = a(2, 0) * a(3, 2) - a(3, 0) * a(2, 2),
        c0 = a(2, 0) * a(3, 1) - a(3, 0) * a(2, 1);
    return s0 * c5 - s1 * c4 + s2 * c3 + s3 * c2 - s4 * c1 + s5 * c0;
}

function rgb(color, fallback) {
    if (!color) return fallback;
    const c = unit(color, 3);
    return [c[0], c[1], c[2]];
}

/** Occluders enter the depth and uv passes: occluder === true, or 'auto' with opacity ≥ 0.75. */
export function isOccluder(drawable) {
    if (!drawable || drawable.kind === 'lines' || drawable.visible === false) return false;
    const o = drawable.occluder;
    return o === true || (o === 'auto' && (drawable.opacity ?? 1) >= 0.75);
}

function centroidOf(positions) {
    let x = 0,
        y = 0,
        z = 0,
        n = 0;
    for (let i = 0; i + 2 < positions.length; i += 3) {
        const a = positions[i],
            b = positions[i + 1],
            c = positions[i + 2];
        if (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c)) {
            x += a;
            y += b;
            z += c;
            n++;
        }
    }
    return n ? [x / n, y / n, z / n] : null;
}

// Sum signed tetrahedron volumes around a nearby origin. Only the sign matters.
// Do this once per mesh, including ones that become transparent later.
function inwardWinding(p, indices, centre) {
    if (!centre || !indices) return false;
    let volume = 0, size = 0;
    for (let i = 0; i < indices.length; i += 3) {
        const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2],
            x = p[a], y = p[a + 1], z = p[a + 2],
            u = p[b] - x, v = p[b + 1] - y, w = p[b + 2] - z,
            r = p[c] - x, s = p[c + 1] - y, t = p[c + 2] - z,
            ex = v * t - w * s, ey = w * r - u * t, ez = u * s - v * r,
            term = (x - centre[0]) * ex + (y - centre[1]) * ey + (z - centre[2]) * ez;
        volume += term;
        size += Math.abs(term);
    }
    return volume < -0.01 * size;
}

// NDC z of a world point under a column-major matrix.
function ndcZ(m, p) {
    const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
        w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    return z / w;
}

/**
 * @param {WebGLRenderingContext|WebGL2RenderingContext} gl
 * @param {{webgl2:boolean, derivatives:boolean, highp:boolean}} caps
 */
export function createRenderer(gl, caps = {}) {
    const webgl2 = !!caps.webgl2,
        derivatives = webgl2 || !!caps.derivatives,
        fragDepth = webgl2 || (derivatives && caps.highp && !!gl.getExtension('EXT_frag_depth')),
        opts = { webgl2, derivatives, fragDepth },
        uint32 = webgl2 || !!gl.getExtension('OES_element_index_uint');
    const programs = {
        surface: link(gl, SHADERS.surface.vs, SHADERS.surface.fs, opts),
        lines: link(gl, SHADERS.lines.vs, SHADERS.lines.fs, { webgl2, derivatives }),
        pick: link(gl, SHADERS.pick.vs, SHADERS.pick.fs, opts)
    };
    // Keep previews of a single surface on the ordinary hardware depth path.
    if (fragDepth) programs.preview = link(gl, SHADERS.surface.vs, SHADERS.surface.fs, { webgl2, derivatives });
    // WebGL2: depth + id and uv in one pass with two colour attachments (halves the readback cost).
    let mrt = false;
    if (webgl2) {
        try {
            programs.pickMRT = link(gl, SHADERS.pick.vs, SHADERS.pick.fs, { ...opts, mrt: true });
            mrt = true;
        } catch (e) {
            mrt = false;
        }
    }
    // Match the default framebuffer used for colour. WebGL 1 exposes 24-bit
    // depth via the packed depth/stencil renderbuffer, without a texture extension.
    const depthBits = gl.getParameter(gl.DEPTH_BITS),
        packed = !webgl2 && depthBits > 16,
        depthAttachment = packed ? gl.DEPTH_STENCIL_ATTACHMENT : gl.DEPTH_ATTACHMENT;
    let depthFormat = gl.DEPTH_COMPONENT16;
    if (packed) depthFormat = gl.DEPTH_STENCIL;
    else if (depthBits === 32) depthFormat = gl.DEPTH_COMPONENT32F;
    else if (depthBits > 16) depthFormat = gl.DEPTH_COMPONENT24;
    const lineRange = gl.getParameter(gl.ALIASED_LINE_WIDTH_RANGE) || [1, 1];
    const store = new Map(),
        enabled = new Set();
    let fbo = null;

    function buffer(target, data, old) {
        const b = old || gl.createBuffer();
        gl.bindBuffer(target, b);
        gl.bufferData(target, data, gl.STATIC_DRAW);
        return b;
    }

    // WebGL 2 reserves 0xffff for primitive restart with UNSIGNED_SHORT.
    // WebGL 1 can use all 65536 vertices without OES_element_index_uint.
    function indexData(indices, vertices) {
        if (indices instanceof Uint16Array) {
            if (webgl2 && vertices >= 65536 && indices.includes(65535))
                return { data: Uint32Array.from(indices), type: gl.UNSIGNED_INT };
            return { data: indices, type: gl.UNSIGNED_SHORT };
        }
        if (indices instanceof Uint32Array && uint32) return { data: indices, type: gl.UNSIGNED_INT };
        let max = 0;
        for (const i of indices) if (i > max) max = i;
        if (max < (webgl2 ? 65535 : 65536)) return { data: Uint16Array.from(indices), type: gl.UNSIGNED_SHORT };
        if (!uint32) throw Error('GL3D: 32-bit indices need WebGL2 or OES_element_index_uint');
        return { data: Uint32Array.from(indices), type: gl.UNSIGNED_INT };
    }

    function free(rec) {
        for (const key of ['position', 'param', 'normal', 'color', 'index', 'fill', 'stroke']) {
            if (rec[key]) gl.deleteBuffer(rec[key]);
            rec[key] = null;
        }
    }

    function uploadFill(rec, triangles) {
        if (triangles?.length) {
            const fill = indexData(triangles, rec.vertices);
            rec.fill = buffer(gl.ELEMENT_ARRAY_BUFFER, fill.data, rec.fill);
            rec.fillCount = fill.data.length;
            rec.fillType = fill.type;
        } else {
            if (rec.fill) gl.deleteBuffer(rec.fill);
            rec.fill = null;
            rec.fillCount = 0;
        }
    }

    function upload(drawable) {
        let rec = store.get(drawable);
        if (rec && rec.version === drawable.version) {
            // Wall fill can be toggled without changing the grid or the depth pass.
            if (rec.kind === 'lines') {
                const triangles = drawable.mesh()?.triangles;
                if (!!triangles?.length !== !!rec.fill) uploadFill(rec, triangles);
            }
            return rec;
        }
        if (!rec) {
            rec = { version: undefined };
            store.set(drawable, rec);
        }
        const mesh = drawable.mesh() || {};
        const positions =
            mesh.positions instanceof Float32Array ? mesh.positions : Float32Array.from(mesh.positions || []);
        rec.kind = drawable.kind === 'lines' ? 'lines' : 'surface';
        rec.vertices = positions.length / 3;
        rec.position = buffer(gl.ARRAY_BUFFER, positions, rec.position);
        rec.centroid = centroidOf(positions);
        // A graph encloses no volume. The sign would turn its drawing order while it moves.
        rec.inward = rec.kind === 'surface' && mesh.kind !== 'graph' && inwardWinding(positions, mesh.indices, rec.centroid);
        // Reversing just one parameter flips triangle winding relative to
        // F_u × F_v. Keep the original UV lattice for picking and interpolation.
        rec.reversed = (mesh.uRange?.[0] > mesh.uRange?.[1]) !== (mesh.vRange?.[0] > mesh.vRange?.[1]);
        rec.zRange = mesh.zRange || null;
        if (rec.kind === 'surface' && mesh.params) {
            const params = mesh.params instanceof Float32Array ? mesh.params : Float32Array.from(mesh.params);
            rec.param = buffer(gl.ARRAY_BUFFER, params, rec.param);
        } else if (rec.param) {
            gl.deleteBuffer(rec.param);
            rec.param = null;
        }
        rec.lit = true;
        if (rec.kind === 'surface' && !derivatives) {
            const normals = vertexNormals(mesh);
            if (normals) rec.normal = buffer(gl.ARRAY_BUFFER, normals, rec.normal);
            else rec.lit = false;
        }
        const idx = indexData(mesh.indices || [], rec.vertices);
        rec.index = buffer(gl.ELEMENT_ARRAY_BUFFER, idx.data, rec.index);
        rec.count = idx.data.length;
        rec.indexType = idx.type;
        if (rec.kind === 'lines') {
            uploadFill(rec, mesh.triangles);
            rec.segments = { positions, indices: idx.data };
        }
        rec.colorsRef = undefined;
        rec.version = drawable.version;
        return rec;
    }

    function release(drawable) {
        const rec = store.get(drawable);
        if (!rec) return;
        free(rec);
        store.delete(drawable);
    }

    // Enables exactly the given attribute arrays; the others get constant values.
    function attributes(program, arrays) {
        const want = new Set();
        for (const [name, buf, size, stride = 0, offset = 0] of arrays) {
            const loc = program.a[name];
            if (loc === undefined || loc < 0 || !buf) continue;
            want.add(loc);
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
            if (!enabled.has(loc)) {
                gl.enableVertexAttribArray(loc);
                enabled.add(loc);
            }
        }
        for (const loc of [...enabled]) {
            if (!want.has(loc)) {
                gl.disableVertexAttribArray(loc);
                enabled.delete(loc);
            }
        }
        const constant = (name, values) => {
            const loc = program.a[name];
            if (loc !== undefined && loc >= 0 && !want.has(loc)) gl.vertexAttrib4f(loc, ...values);
        };
        constant('aParam', [0, 0, 0, 1]);
        constant('aNormal', [0, 0, 0, 1]);
        constant('aColor', [1, 1, 1, 1]);
    }

    // Express slope in depth per CSS pixel, independent of the backing-store
    // resolution and the smaller pick and motion buffers.
    function offset(value, scale = 1) {
        if (value) {
            gl.enable(gl.POLYGON_OFFSET_FILL);
            gl.polygonOffset(value * scale, value);
        } else gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    function clipOf(style) {
        const c = style && style.clip;
        return c && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? [c[0], c[1], 1] : [0, 0, 0];
    }

    function drawSurface(p, rec, style, matrix, display, opacity, dpr) {
        const u = p.u;
        gl.useProgram(p.program);
        gl.uniformMatrix4fv(u.uMatrix, false, matrix);
        gl.uniform3fv(u.uDisplay, display);
        gl.uniform1i(u.uMode, 0);
        gl.uniform1f(u.uId, 0);
        const ramp = style.ramp ? unit(style.ramp, 15) : rampFloat32();
        gl.uniform3fv(u.uRamp, ramp);
        const range = style.colorRange || rec.zRange || [0, 1];
        gl.uniform2f(u.uColorRange, range[0], range[1]);
        let colorBuffer = null,
            source = 0,
            c = [1, 1, 1];
        if (style.colors && style.colors.length >= rec.vertices * 3) {
            if (rec.colorsRef !== style.colors) {
                rec.color = buffer(gl.ARRAY_BUFFER, unit(style.colors, rec.vertices * 3), rec.color);
                rec.colorsRef = style.colors;
            }
            colorBuffer = rec.color;
            source = 2;
        } else if (style.color) {
            c = rgb(style.color, c);
            source = 1;
        }
        gl.uniform4f(u.uColor, c[0], c[1], c[2], source);
        const back = style.backColor ? rgb(style.backColor, null) : null;
        if (u.uBack) gl.uniform4f(u.uBack, back ? back[0] : 0, back ? back[1] : 0, back ? back[2] : 0, back ? 1 : 0);
        if (u.uWinding) gl.uniform1f(u.uWinding, (det4(matrix) > 0) !== rec.reversed ? 1 : 0);
        gl.uniform3fv(u.uClip, clipOf(style));
        // No `wire` in the style: no grid. `wire: {}` uses the glsurface3d defaults (24 lines, .29).
        const wire = style.wire || {};
        gl.uniform3f(
            u.uWire,
            wire.lines ?? 24,
            wire.strength ?? 0.29,
            style.wire && wire.visible !== false && derivatives ? 1 : 0
        );
        gl.uniform4f(u.uLight, LIGHT[0], LIGHT[1], LIGHT[2], style.lighting !== false && rec.lit ? 1 : 0);
        gl.uniform1f(u.uOpacity, opacity);
        offset(style.polygonOffset || 0, dpr);
        attributes(p, [
            ['aPosition', rec.position, 3],
            ['aParam', rec.param, 2],
            ['aNormal', rec.normal, 3],
            ['aColor', colorBuffer, 3]
        ]);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, rec.index);
        gl.drawElements(gl.TRIANGLES, rec.count, rec.indexType, 0);
    }

    // Native line width can be capped at one device sample. Expand such
    // strokes to two triangles in the peeling program. The buffer holds
    // world endpoints and a side sign, so camera moves do not rebuild it.
    function strokeBuffer(rec) {
        if (rec.segments) {
            const { positions, indices } = rec.segments, data = new Float32Array(indices.length * 21);
            let k = 0;
            for (let i = 0; i < indices.length; i += 2) {
                const a = 3 * indices[i], b = 3 * indices[i + 1];
                for (const corner of [1, -2, -1, -1, -2, 2]) {
                    const start = Math.abs(corner) === 1, u = start ? a : b, v = start ? b : a;
                    data.set(positions.subarray(u, u + 3), k);
                    data.set(positions.subarray(v, v + 3), k + 3);
                    data[k + 6] = Math.sign(corner);
                    k += 7;
                }
            }
            rec.stroke = buffer(gl.ARRAY_BUFFER, data, rec.stroke);
            rec.segments = null;
        }
        return rec.stroke;
    }

    function drawLines(p, rec, style, matrix, opacity, dpr) {
        const u = p.u;
        gl.useProgram(p.program);
        gl.uniformMatrix4fv(u.uMatrix, false, matrix);
        gl.uniform1f(u.uOpacity, opacity);
        const width = (style.lineWidth ?? 1) * dpr, wide = u.uWidth && width > lineRange[1];
        if (u.uWidth) gl.uniform1f(u.uWidth, 0);
        attributes(p, [['aPosition', rec.position, 3]]);
        if (rec.fill) {
            const fill = rgb(style.color, [1, 1, 1]);
            gl.uniform4f(u.uColor, fill[0], fill[1], fill[2], 1);
            // Offset the wall by the slope across the strip, so its nearer
            // half does not hide the edge of its own expanded grid lines.
            offset(1 + (style.polygonOffset || 0), wide ? width : 1);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, rec.fill);
            gl.drawElements(gl.TRIANGLES, rec.fillCount, rec.fillType, 0);
        }
        offset(0);
        if (rec.count) {
            const line = rgb(style.lineColor || style.color, [0, 0, 0]);
            gl.uniform4f(u.uColor, line[0], line[1], line[2], 1);
            if (wide) {
                const stroke = strokeBuffer(rec);
                gl.uniform1f(u.uWidth, width);
                attributes(p, [
                    ['aPosition', stroke, 3, 28, 0],
                    ['aOther', stroke, 4, 28, 12]
                ]);
                gl.drawArrays(gl.TRIANGLES, 0, rec.count * 3);
                return;
            }
            gl.lineWidth(Math.max(lineRange[0], Math.min(lineRange[1], width)));
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, rec.index);
            gl.drawElements(gl.LINES, rec.count, rec.indexType, 0);
        }
    }

    function drawOne(d, matrix, display, dpr, cull, surface, lines = programs.lines) {
        const rec = upload(d),
            style = d.style() || {},
            opacity = Math.max(0, Math.min(1, d.opacity ?? 1));
        if (rec.kind === 'lines') return drawLines(lines, rec, style, matrix, opacity, dpr);
        if (!cull) return drawSurface(surface, rec, style, matrix, display, opacity, dpr);
        gl.enable(gl.CULL_FACE);
        for (const face of rec.inward ? [gl.BACK, gl.FRONT] : [gl.FRONT, gl.BACK]) {
            gl.cullFace(face);
            drawSurface(surface, rec, style, matrix, display, opacity, dpr);
        }
        gl.disable(gl.CULL_FACE);
    }

    const peeler = createPeeler(gl, opts, { attributes, buffer, colorTexture, drawOne });

    /**
     * Use per-pixel depth order when translucent surfaces are visible.
     * Opaque-only and fallback paths draw into the default framebuffer: opaque drawables first, then
     * translucent ones back to front by centroid depth with depthMask(false),
     * premultiplied blending and two cull passes (back faces, then front faces).
     */
    function drawColor(layer, matrix, w, h) {
        const display = (layer.state && layer.state.displayScale) || [1, 1, 1],
            ds = display.map((s) => (Number.isFinite(s) && s !== 0 ? s : 1)),
            dpr = layer.dpr || 1;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, w, h);
        gl.colorMask(true, true, true, true);
        gl.depthMask(true);
        gl.clearColor(0, 0, 0, 0);
        gl.clearDepth(1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        // The first opaque fragment at equal depth wins, as in both pick passes.
        gl.depthFunc(gl.LESS);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        const opaque = [],
            translucent = [];
        let surfaces = 0;
        for (const d of layer.drawables) {
            if (d.visible === false) continue;
            const a = d.opacity ?? 1;
            if (a > 0 && d.kind !== 'lines') surfaces++;
            if (a >= 1) opaque.push(d);
            else if (a > 0) translucent.push(d);
        }
        peeler.info.passes = 0;
        const surface = layer.motion && surfaces <= 1 && programs.preview ? programs.preview : programs.surface;
        if (surface.u.uHalfViewport) {
            gl.useProgram(surface.program);
            gl.uniform2f(surface.u.uHalfViewport, w / 2, h / 2);
        }
        const peel = translucent.some((d) => d.kind !== 'lines');
        if (!peel) peeler.release();
        if (peel && peeler.draw(layer, opaque, translucent, matrix, ds, dpr, w, h)) {
            offset(0);
            return;
        }
        for (const d of opaque) drawOne(d, matrix, ds, dpr, false, surface);
        if (translucent.length) {
            const depth = new Map();
            for (const d of translucent) {
                const c = upload(d).centroid;
                depth.set(d, c ? ndcZ(matrix, c) : 0);
            }
            translucent.sort((a, b) => depth.get(b) - depth.get(a));
            gl.depthFunc(gl.LEQUAL);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            gl.depthMask(false);
            for (const d of translucent) drawOne(d, matrix, ds, dpr, d.kind !== 'lines', surface);
            gl.depthMask(true);
            gl.disable(gl.BLEND);
        }
        offset(0);
    }

    function colorTexture(tex, w, h) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);
    }

    // RGBA8 texture(s) + depth renderbuffer; a second colour attachment with MRT.
    function framebuffer(w, h) {
        if (fbo && fbo.w === w && fbo.h === h) return fbo;
        if (!fbo) {
            fbo = { fb: gl.createFramebuffer(), tex: gl.createTexture(), rb: gl.createRenderbuffer() };
            if (mrt) fbo.tex1 = gl.createTexture();
        }
        colorTexture(fbo.tex, w, h);
        if (fbo.tex1) colorTexture(fbo.tex1, w, h);
        gl.bindRenderbuffer(gl.RENDERBUFFER, fbo.rb);
        gl.renderbufferStorage(gl.RENDERBUFFER, depthFormat, w, h);
        gl.bindRenderbuffer(gl.RENDERBUFFER, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fbo.tex, 0);
        if (fbo.tex1) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, fbo.tex1, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, depthAttachment, gl.RENDERBUFFER, fbo.rb);
        let status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        if (status !== gl.FRAMEBUFFER_COMPLETE && fbo.tex1) {
            // No usable second attachment: fall back to two passes.
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, null, 0);
            gl.deleteTexture(fbo.tex1);
            fbo.tex1 = null;
            mrt = false;
            status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (status !== gl.FRAMEBUFFER_COMPLETE) throw Error('GL3D: incomplete pick framebuffer ' + status);
        fbo.w = w;
        fbo.h = h;
        return fbo;
    }

    function pickPass(list, matrix, mode, scale, p = programs.pick) {
        const u = p.u;
        gl.useProgram(p.program);
        gl.uniformMatrix4fv(u.uMatrix, false, matrix);
        if (u.uHalfViewport) gl.uniform2f(u.uHalfViewport, fbo.w / 2, fbo.h / 2);
        gl.uniform1i(u.uMode, mode);
        for (const d of list) {
            const rec = upload(d),
                style = d.style() || {};
            gl.uniform1f(u.uId, d.id);
            gl.uniform3fv(u.uClip, clipOf(style));
            offset(style.polygonOffset || 0, scale);
            attributes(p, [
                ['aPosition', rec.position, 3],
                ['aParam', rec.param, 2]
            ]);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, rec.index);
            gl.drawElements(gl.TRIANGLES, rec.count, rec.indexType, 0);
        }
        offset(0);
    }

    /**
     * Offscreen passes over the occluders at w × h buffer pixels:
     * depth + id: RGB = packed window depth, A = id/255 (clear (1,1,1,0));
     * uv: RG = u16, BA = v16 (clear 0).
     * WebGL2 writes both in one pass to two attachments; WebGL1 draws twice.
     * Rows are in GL order (bottom first); depth.unpackGPU flips them.
     */
    function readDepth(layer, matrix, w, h) {
        const list = layer.occluders ? layer.occluders() : layer.drawables.filter(isOccluder),
            f = framebuffer(w, h),
            rgbaDepthId = new Uint8Array(w * h * 4),
            rgbaUV = new Uint8Array(w * h * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb);
        gl.viewport(0, 0, w, h);
        gl.colorMask(true, true, true, true);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.depthMask(true);
        gl.clearDepth(1);
        if (mrt && f.tex1) {
            gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
            gl.clearBufferfv(gl.COLOR, 0, [1, 1, 1, 0]);
            gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
            gl.clear(gl.DEPTH_BUFFER_BIT);
            pickPass(list, matrix, 1, layer.pickScale, programs.pickMRT);
            gl.readBuffer(gl.COLOR_ATTACHMENT0);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgbaDepthId);
            gl.readBuffer(gl.COLOR_ATTACHMENT1);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgbaUV);
            gl.readBuffer(gl.COLOR_ATTACHMENT0);
            gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            return { rgbaDepthId, rgbaUV };
        }
        gl.clearColor(1, 1, 1, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        pickPass(list, matrix, 1, layer.pickScale);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgbaDepthId);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        pickPass(list, matrix, 2, layer.pickScale);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgbaUV);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return { rgbaDepthId, rgbaUV };
    }

    function destroy() {
        peeler.destroy();
        for (const rec of store.values()) free(rec);
        store.clear();
        for (const p of Object.values(programs)) gl.deleteProgram(p.program);
        if (fbo) {
            gl.deleteFramebuffer(fbo.fb);
            gl.deleteTexture(fbo.tex);
            if (fbo.tex1) gl.deleteTexture(fbo.tex1);
            gl.deleteRenderbuffer(fbo.rb);
            fbo = null;
        }
        enabled.clear();
    }

    return {
        gl,
        caps: { webgl2, derivatives, uint32 },
        programs,
        peelInfo: peeler.info,
        get mrt() {
            return mrt;
        },
        upload,
        release,
        drawColor,
        readDepth,
        destroy
    };
}
