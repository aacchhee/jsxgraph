// Page side: scenes of glsurface3d, all data for the CPU reference, raw pixels of the canvas.
window.mk = function (o) {
    const off = { visible: false },
        ax = {};
    for (const s of ['Rear', 'Front']) for (const c of 'xyz') ax[c + 'Plane' + s] = off;
    for (const a of [
        'xPlaneRearYAxis',
        'xPlaneRearZAxis',
        'yPlaneRearXAxis',
        'yPlaneRearZAxis',
        'zPlaneRearXAxis',
        'zPlaneRearYAxis'
    ])
        ax[a] = off;
    ax.axesPosition = 'none';
    const sl = (v) => ({ slider: { visible: false, start: v } });
    window.board = JXG.JSXGraph.initBoard('box', {
        boundingbox: [-5, 5, 5, -5],
        axis: false,
        showNavigation: false,
        showCopyright: false,
        keepaspectratio: true
    });
    window.view = board.create(
        'view3d',
        [
            [-4, -4],
            [8, 8],
            [
                [-3, 3],
                [-3, 3],
                [-3, 3]
            ]
        ],
        {
            projection: o.projection || 'parallel',
            az: sl(o.az ?? 0.9),
            el: sl(o.el ?? 0.55),
            bank: { slider: { visible: false } },
            ...ax
        }
    );
    const R = '#d02020',
        B = '#2050d0',
        G = '#20a040',
        r2 = [-2, 2];
    const surf = (f, color, a, more = {}) =>
        view.create('glsurface3d', [f, r2, r2], {
            colorMap: color,
            lighting: !!o.light,
            wire: { visible: !!o.wire },
            resolution: o.n || 96,
            fillOpacity: a,
            ...more
        });
    const a = o.a ?? 0.5,
        b = o.b ?? a;
    const S = {
        planes: () => {
            surf((x, y) => 0.55 * x, R, a);
            surf((x, y) => -0.55 * x + 0.15 * y, B, b);
        },
        sheet: () => {
            surf((x, y) => (x * x - y * y) / 3, R, a);
            surf((x, y) => 0.25 * y, B, b);
        },
        slab: () => {
            surf((x, y) => (x * x - y * y) / 3, R, a);
            surf((x, y) => 0.25 * y, B, b, { resolution: 1 });
        },
        three: () => {
            surf((x, y) => 0.55 * x, R, a);
            surf((x, y) => -0.55 * x + 0.15 * y, B, b);
            surf((x, y) => 0.5 * y, G, a);
        },
        stack: () => {
            for (let i = 0; i < 9; i++) surf(() => (i - 4) * 0.15, i % 2 ? B : R, a, { resolution: 2 });
        },
        wave: () => {
            surf(
                (x, y) => 1.1 * Math.sin(2.2 * x),
                (x, y, z) => (x + 0.3 * y > 0 ? [208, 32, 32] : [32, 80, 208]),
                a
            );
        },
        pale: () => {
            surf((x, y) => 0.55 * x, '#8fb8de', a);
            surf((x, y) => -0.55 * x + 0.15 * y, '#e3a45c', b);
        },
        ramp: () => {
            surf((x, y) => (x * x - y * y) / 3, 'ramp', a);
            surf((x, y) => 0.25 * y, 'ramp', b);
        }
    };
    if (o.scene === 'empty') return;
    if (!o.shape) return S[o.scene]();
    surf((x, y) => (x * x - y * y) / 3, R, a);
    const centre = view.create('point3d', [0, 0, 0], off);
    const ring = [[-2, -2, 0], [2, -2, 0], [2, 2, 0], [0, 0.5, 0], [-2, 2, 0]];
    const parents = {
        glsphere3d: [centre, 1.65],
        glplane3d: [centre, [1, 0, 0.2], [0, 1, 0.1]],
        glcircle3d: [centre, [0, -0.1, 1], 2],
        glpolygon3d: ring
    };
    // The baseline can draw these triangles as a grid, even though it
    // does not have the four constructors under test.
    window.shape = o.grid
        ? view.create('glsurface3d', [o.grid], { colorMap: B, lighting: false, wire: { visible: false }, fillOpacity: b })
        : view.create(o.shape, parents[o.shape], { fillColor: B, fillOpacity: b });
};
window.ready = async function () {
    const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
    const L = view.glLayer(false);
    for (let i = 0; i < 900 && L.mode === 'pending'; i++) await raf();
    board.fullUpdate();
    await new Promise((r) => setTimeout(r, 150));
    await raf();
    await raf();
    return L.mode;
};
const b64 = (t) => {
    const u = new Uint8Array(t.buffer, t.byteOffset, t.byteLength);
    let s = '';
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
    return btoa(s);
};
window.grab = function (withMesh = true) {
    const L = view.glLayer(false);
    L.invalidate();
    L.render();
    const gl = L.gl,
        w = gl.drawingBufferWidth,
        h = gl.drawingBufferHeight,
        px = new Uint8Array(4 * w * h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const out = {
        mode: L.mode,
        w,
        h,
        px: b64(px),
        err: gl.getError(),
        samples: gl.getParameter(gl.SAMPLES),
        passes: L.renderer.peelInfo?.passes ?? 0,
        depth: L.mode === 'webgl2' || !!gl.getExtension('WEBGL_depth_texture'),
        warnings: window.warnings
    };
    if (withMesh) {
        out.grid = window.shape?.grid;
        out.matrix = Array.from(L.matrix());
        out.display = L.state.displayScale;
        out.d = L.drawables.map((d) => {
            const m = d.mesh(),
                s = d.style();
            return {
                opacity: d.opacity,
                pos: b64(m.positions),
                par: b64(m.params instanceof Float32Array ? m.params : Float32Array.from(m.params)),
                idx: b64(Uint32Array.from(m.indices)),
                zRange: m.zRange,
                color: s.color,
                colors: s.colors ? b64(Float32Array.from(s.colors)) : null,
                ramp: Array.from(s.ramp),
                range: s.colorRange,
                light: s.lighting,
                wire: s.wire
            };
        });
    }
    return out;
};
