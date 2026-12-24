// A colour pass for translucent surfaces. Depth picking still uses the normal
// occluder rules. All resources here belong to one renderer (one GL context).
import { namespace } from './namespace.js';
import { link, SHADERS } from './programs.js';

const PASSES = 8,
    MAX_SAMPLES = 8 * 1024 * 1024,
    unsupported = new WeakSet(),
    full = new WeakSet();

function warnOnce(boards, board, message) {
    if (board && !boards.has(board)) {
        boards.add(board);
        namespace()?.warn(message);
    }
}

const COPY_VS = `
attribute vec3 aPosition;
varying vec2 vAt;
void main() {
    vAt = aPosition.xy * 0.5 + 0.5;
    gl_Position = vec4(aPosition, 1.0);
}
`;

const COPY_FS = `
varying vec2 vAt;
uniform sampler2D uTex;
uniform vec2 uDelta;
void main() {
    if (uDelta.x == 0.0) {
        gl_FragColor = texture2D(uTex, vAt);
    } else {
        vec2 other = vec2(uDelta.x, -uDelta.y);
        gl_FragColor = 0.25 * (texture2D(uTex, vAt - uDelta) + texture2D(uTex, vAt + uDelta) +
                              texture2D(uTex, vAt - other) + texture2D(uTex, vAt + other));
    }
}
`;

/**
 * Lazily allocate two alternating depth buffers and one premultiplied
 * accumulator. Return false on unsupported hardware, before touching the
 * default framebuffer, so the caller can use whole-object blending.
 */
export function createPeeler(gl, opts, { attributes, buffer, colorTexture, drawOne }) {
    const info = { passes: 0 },
        targets = [],
        programs = {};
    let quad = null, width = 0, height = 0, reason = null, last = null, limit = 0, checked = null;

    function clearTargets() {
        for (const t of targets) {
            gl.deleteFramebuffer(t.fb);
            gl.deleteTexture(t.color);
            if (t.depth) gl.deleteTexture(t.depth);
        }
        targets.length = 0;
        width = height = 0;
        last = null;
    }

    function release() {
        clearTargets();
        checked = null;
    }

    function destroy() {
        clearTargets();
        if (quad) gl.deleteBuffer(quad);
        quad = null;
        for (const key of Object.keys(programs)) {
            gl.deleteProgram(programs[key].program);
            delete programs[key];
        }
    }

    function target(depth) {
        const t = { fb: gl.createFramebuffer(), color: gl.createTexture(), depth: depth && gl.createTexture() };
        targets.push(t);
        if (!t.fb || !t.color || (depth && !t.depth)) throw Error('texture allocation failed');
        colorTexture(t.color, width, height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.color, 0);
        if (depth) {
            gl.bindTexture(gl.TEXTURE_2D, t.depth);
            const format = opts.webgl2 ? gl.DEPTH_COMPONENT24 : gl.DEPTH_COMPONENT;
            gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t.depth, 0);
        } else {
            // Each bilinear fetch averages a 2 by 2 block in the final reduction.
            gl.bindTexture(gl.TEXTURE_2D, t.color);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        }
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
            throw Error('incomplete depth framebuffer');
    }

    function prepare(w, h) {
        if (!quad) {
            if (!opts.webgl2 && !gl.getExtension('WEBGL_depth_texture')) throw Error('no depth texture');
            const define = '#define JXG_PEEL 1\n';
            for (const name of ['surface', 'lines']) {
                const { vs, fs } = SHADERS[name];
                programs[name] = link(gl, define + vs, define + fs, opts);
            }
            programs.copy = link(gl, COPY_VS, COPY_FS, opts);
            quad = buffer(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]));
        }
        if (width === w && height === h) return;
        clearTargets();
        width = w;
        height = h;
        target(true);
        target(true);
        target(false);
    }

    function copy(texture, destination, four = false) {
        const p = programs.copy;
        gl.bindFramebuffer(gl.FRAMEBUFFER, destination);
        gl.disable(gl.DEPTH_TEST);
        gl.useProgram(p.program);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(p.u.uTex, 0);
        gl.uniform2f(p.u.uDelta, four ? 1 / width : 0, four ? 1 / height : 0);
        attributes(p, [['aPosition', quad, 3]]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.enable(gl.DEPTH_TEST);
    }

    function draw(layer, opaque, list, matrix, display, dpr, w, h) {
        if (!limit) {
            const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
            limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), viewport[0], viewport[1]);
        }
        // Size failures are local to this draw. A smaller view can peel again.
        const side = Math.max(w, h);
        if (w * h > MAX_SAMPLES || side > limit) {
            clearTargets();
            warnOnce(unsupported, layer.board, 'GL3D: view too large. Blending translucent surfaces by centre.');
            return false;
        }
        gl.activeTexture(gl.TEXTURE0);
        // Render horizontal bands on the same 4 by 4 sample grid as
        // smaller views. Only the final resolve writes to the canvas.
        const scale = side * 4 <= limit ? 4 : side * 2 <= limit ? 2 : 1,
            rows = Math.max(1, Math.floor(MAX_SAMPLES / (w * scale * scale))),
            bands = Math.ceil(h / rows),
            band = Math.ceil(h / bands);
        if (!reason) {
            try {
                prepare(w * scale, band * scale);
            } catch (e) {
                destroy();
                reason = e.message;
                gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            }
        }
        if (reason) {
            warnOnce(unsupported, layer.board, 'GL3D: ' + reason + '. Blending translucent surfaces by centre.');
            return false;
        }

        // One check per change to the visible data. Rotation alone and
        // reduced-resolution motion previews must not read back the frame.
        const key = !layer.motion && layer.board && !full.has(layer.board)
            ? JSON.stringify(opaque.concat(list).map((d) => [d.id, d.version, d.opacity]))
            : null;
        const check = key !== null && key !== checked;
        let hits = 0;
        // A final partial band overlaps its predecessor by a few rows.
        // Its samples coincide exactly and replace those pixels unblended.
        for (let i = 0; i < bands; i++) {
            const row = Math.min(i * band, h - band);
            const skip = check ? (i * band - row) * scale : height;
            hits += renderBand(opaque, list, matrix, display, dpr, w, h, row, band, scale, skip);
        }
        if (check) {
            checked = key;
            if (hits * 10000 > w * h * scale * scale) {
                warnOnce(full, layer.board, 'GL3D: reached 8 layers. Deeper fragments are omitted.');
            }
        }
        gl.viewport(0, 0, w, h);
        gl.bindTexture(gl.TEXTURE_2D, null);
        info.passes = PASSES;
        return true;
    }

    function renderBand(opaque, list, matrix, display, dpr, w, h, row, band, scale, skip) {
        let hits = 0;
        const acc = targets[2];
        gl.bindFramebuffer(gl.FRAMEBUFFER, acc.fb);
        gl.clear(gl.COLOR_BUFFER_BIT);
        const paint = (d) => drawOne(d, matrix, display, dpr * scale, false, programs.surface, programs.lines);
        const start = (first) => {
            for (const p of [programs.surface, programs.lines]) {
                gl.useProgram(p.program);
                gl.uniform1i(p.u.uFirst, first ? 1 : 0);
            }
        };
        for (const p of [programs.surface, programs.lines]) {
            gl.useProgram(p.program);
            gl.uniform1i(p.u.uPrev, 0);
            gl.uniform2f(p.u.uSize, width, height);
            // Without fragment depth writes the depth varies with raster
            // snapping. Reserve a fraction of a sample for those drivers.
            if (p.u.uSpacing) gl.uniform1f(p.u.uSpacing, opts.fragDepth ? 8e-6 : 0.25 / Math.max(width, h * scale));
            if (p.u.uFine) gl.uniform1f(p.u.uFine, scale);
            if (p.u.uWindowSize) gl.uniform2f(p.u.uWindowSize, width, h * scale);
            if (p.u.uHalfViewport) gl.uniform2f(p.u.uHalfViewport, width / 2, h * scale / 2);
            if (p.u.uRow) gl.uniform1f(p.u.uRow, row * scale);
        }
        // The opaque backdrop is a depth stop for each pass. Composite its
        // colour once, on the same sample grid, outside the translucent budget.
        const passes = PASSES + (opaque.length ? 1 : 0);
        for (let i = 0; i < passes; i++) {
            const to = targets[i % 2], from = targets[1 - i % 2];
            gl.viewport(0, -row * scale, width, h * scale);
            gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
            gl.bindTexture(gl.TEXTURE_2D, from.depth);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            if (opaque.length) {
                start(true);
                gl.useProgram(programs.surface.program);
                gl.uniform1f(programs.surface.u.uRank, 0);
                const color = i === PASSES;
                gl.colorMask(color, color, color, color);
                for (const d of opaque) paint(d);
                gl.colorMask(true, true, true, true);
            }
            if (i < PASSES) {
                start(i === 0);
                for (let k = 0; k < list.length; k++) {
                    gl.useProgram(programs.surface.program);
                    gl.uniform1f(programs.surface.u.uRank, k + 1);
                    paint(list[k]);
                }
            }
            // Omit duplicated rows of the final band from the count.
            if (i === PASSES - 1 && skip < height) {
                last ??= new Uint8Array(4 * width * height);
                gl.readPixels(0, skip, width, height - skip, gl.RGBA, gl.UNSIGNED_BYTE, last);
                const end = 4 * width * (height - skip);
                for (let j = 3; j < end; j += 4) if (last[j]) hits++;
            }
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE_MINUS_DST_ALPHA, gl.ONE);
            gl.viewport(0, 0, width, height);
            copy(to.color, acc.fb);
            gl.disable(gl.BLEND);
        }
        gl.viewport(0, row, w, band);
        copy(acc.color, null, scale === 4);
        return hits;
    }

    return { info, draw, release, destroy };
}
