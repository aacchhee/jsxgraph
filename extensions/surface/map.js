(function () {
    'use strict';
    const { color } = SurfaceView;
    function contour(node, domain, fmt, select, turn, movable) {
        const [[a, b], [c, d]] = domain,
            w = b - a,
            h = d - c;
        // Keep the two coordinate scales equal so perpendiculars remain perpendicular.
        node.style.aspectRatio = w + ' / ' + h;
        if (w < h) node.style.maxWidth = (86.2069 * w) / h + '%';
        const canvas = node.querySelector('canvas');
        const graph = LinkedBoards.board(node.querySelector('div'), [
            a - 0.12 * w,
            d + 0.09 * h,
            b + 0.09 * w,
            c - 0.12 * h
        ]);
        const ctrl = new AbortController();
        const on = (name, fn) => node.addEventListener(name, fn, { signal: ctrl.signal });
        let handle, origin, active, side;
        function user(e) {
            const r = node.getBoundingClientRect(),
                board = graph.b;
            return [
                (e.clientX - r.left - board.origin.scrCoords[1]) / board.unitX,
                (board.origin.scrCoords[2] - e.clientY + r.top) / board.unitY
            ];
        }
        function move(e) {
            if (!active || !e.isPrimary) return;
            const [x, y] = user(e);
            if (active.side)
                turn(
                    (Math.atan2((y - origin[1]) * active.side, (x - origin[0]) * active.side) * 180) /
                        Math.PI
                );
            else select([Math.min(b, Math.max(a, x)), Math.min(d, Math.max(c, y))]);
        }
        on('pointerdown', (e) => {
            if (!e.isPrimary || e.button !== 0) return;
            const [x, y] = user(e),
                { unitX, unitY } = graph.b;
            if (handle && Math.hypot((x - handle[0]) * unitX, (y - handle[1]) * unitY) < 23)
                active = { side };
            else if (movable && x >= a && x <= b && y >= c && y <= d) active = 'point';
            else return;
            node.setPointerCapture(e.pointerId);
            move(e);
        });
        on('pointermove', move);
        on('pointerup', () => (active = null));
        on('pointercancel', () => (active = null));
        function load(grid) {
            const { hi, lo, n, triangles, vertices } = grid;
            // Cache the colour field underneath the native vector curves.
            const size = (canvas.width = canvas.height = n * 5);
            const ctx = canvas.getContext('2d');
            const bitmap = ctx.createImageData(size, size);
            const palette = Array.from({ length: 256 }, (_, i) =>
                color(i / 255).map((x) => x * 0.77 + 255 * 0.23)
            );
            for (const [i, j, k] of triangles) {
                const col = i % (n + 1),
                    row = Math.floor(i / (n + 1));
                const z = vertices[i][2],
                    s = vertices[j][2] - z,
                    t = vertices[k][2] - z;
                const second = j === i + n + 1;
                for (let dx = 0; dx < 5; dx++)
                    for (let dy = 0; dy < 5; dy++) {
                        const u = (dx + 0.5) / 5,
                            v = (dy + 0.5) / 5;
                        if (second ? u + v < 1 : u + v > 1) continue;
                        const value = second ? z + s * (u + v - 1) + t * (1 - u) : z + s * u + t * v;
                        const index =
                            4 * ((size - 1 - row * 5 - dy) * size + (col - (second ? 1 : 0)) * 5 + dx);
                        const rgb =
                            palette[
                                Math.max(0, Math.min(255, Math.round((255 * (value - lo)) / (hi - lo))))
                            ];
                        bitmap.data.set(rgb, index);
                        bitmap.data[index + 3] = 255;
                    }
            }
            ctx.putImageData(bitmap, 0, 0);
            graph.replace('base', ({ curve, label }) => {
                const raw = (hi - lo) / 12,
                    base = 10 ** Math.floor(Math.log10(raw));
                const step = [1, 2, 2.5, 5, 10].find((m) => m * base >= raw) * base;
                const placed = [];
                for (let i = 0; i <= 15; i++) {
                    const z = (Math.ceil(lo / step) + i) * step;
                    if (z >= hi) break;
                    const pts = grid.contour(z);
                    if (!pts.length) continue;
                    curve(pts, '#14385c', 1.05);
                    const p = pts.find(
                        (q) =>
                            q &&
                            q[0] > a + w * 0.08 &&
                            q[0] < b - w * 0.08 &&
                            q[1] > c + h * 0.08 &&
                            q[1] < d - h * 0.08 &&
                            placed.every((r) => Math.hypot((r[0] - q[0]) / w, (r[1] - q[1]) / h) > 0.16)
                    );
                    if (p) {
                        placed.push(p);
                        label(p, fmt(z, Math.max(2, 1 - Math.floor(Math.log10(step)))), {
                            fontSize: 11,
                            cssStyle: 'paint-order:stroke;stroke:#fff;stroke-width:3px;font-weight:600;'
                        });
                    }
                }
                curve(
                    [
                        [a, c],
                        [b, c],
                        [b, d],
                        [a, d],
                        [a, c]
                    ],
                    '#486980',
                    1
                );
                for (let i = 0; i <= 4; i++) {
                    const x = a + (w * i) / 4,
                        y = c + (h * i) / 4;
                    label([x, c - 0.055 * h], fmt(x));
                    label([a - 0.055 * w, y], fmt(y));
                    if (i > 0 && i < 4) {
                        curve([[x, c], [x, d], null, [a, y], [b, y]], '#ffffff7a', 0.9, 1);
                    }
                }
                label([b + 0.05 * w, c], 'x', {
                    fontSize: 15,
                    cssStyle: 'font-style:italic;font-weight:bold'
                });
                label([a, d + 0.05 * h], 'y', {
                    fontSize: 15,
                    cssStyle: 'font-style:italic;font-weight:bold'
                });
            });
        }
        function update({ p, u, g, rim, road }) {
            handle = null;
            origin = p;
            graph.replace('motion', ({ make, curve, point, label }) => {
                if (road) curve(road, '#172545', 3, 2);
                if (rim) curve(rim, '#fff', 3);
                if (!p) return;
                const length = Math.min(w, h);
                function offset(v, k) {
                    return [p[0] + k * v[0], p[1] + k * v[1]];
                }
                const outside = ([x, y]) =>
                    x < a - w * 0.03 || x > b + w * 0.03 || y < c - h * 0.03 || y > d + h * 0.03;
                function arrow(dir, k, col) {
                    const end = offset(dir, k);
                    make('arrow', [p, end], {
                        strokeWidth: 3,
                        strokeColor: col,
                        lastArrow: { size: 4, type: 2 }
                    });
                }
                let radius = 0.22 * length;
                if (u) {
                    side = outside(offset(u, radius)) ? -1 : 1;
                    while (outside(offset(u, side * radius)) && radius > 0.075 * length) radius *= 0.85;
                    handle = offset(u, side * radius);
                }
                if (g && Math.hypot(...g) > 1e-12) {
                    const v = g.map((x) => x / Math.hypot(...g)),
                        normal = [v[1], -v[0]];
                    const r = length * 0.045,
                        corner = offset(v, r);
                    curve([offset(normal, -3 * r), offset(normal, 3 * r)], '#19324b', 2, 2);
                    curve(
                        [corner, [corner[0] + normal[0] * r, corner[1] + normal[1] * r], offset(normal, r)],
                        '#19324b',
                        1.6
                    );
                    // Give aligned arrows distinct tips and keep the gradient
                    // label clear of the draggable handle.
                    const k = handle && !outside(offset(v, 0.345 * length)) ? 0.3 * length : 0.19 * length;
                    arrow(v, k, '#132347');
                    const pos = offset(v, k + r);
                    if (handle && Math.hypot(pos[0] - handle[0], pos[1] - handle[1]) < 0.1 * length) {
                        const shift =
                            (pos[0] - handle[0]) * normal[0] + (pos[1] - handle[1]) * normal[1] < 0
                                ? -1
                                : 1;
                        pos[0] += shift * normal[0] * 0.11 * length;
                        pos[1] += shift * normal[1] * 0.11 * length;
                    }
                    label(pos, '∇f', {
                        strokeColor: '#132347',
                        fontSize: 15,
                        cssStyle: 'paint-order:stroke;stroke:white;stroke-width:3px;font-weight:bold'
                    });
                }
                if (handle) {
                    if (side === 1) arrow(u, radius * 0.82, '#9b1445');
                    else {
                        curve([handle, p], '#9b1445', 2, 2);
                        arrow(u, 0.065 * length, '#9b1445');
                    }
                    point(handle, { fillColor: 'white', strokeColor: '#9b1445', size: 6 });
                    label(handle, side === 1 ? 'u' : '−u', { fontSize: 10, strokeColor: '#8a153e' });
                }
                point(p);
                label([p[0] - 0.043 * w, p[1] + 0.04 * h], 'P', {
                    fontSize: 15,
                    strokeColor: '#a20c40',
                    cssStyle: 'paint-order:stroke;stroke:#fff;stroke-width:3px;font-weight:bold'
                });
            });
        }
        return {
            load,
            update,
            destroy() {
                ctrl.abort();
                graph.destroy();
            }
        };
    }

    function profile(node, fmt) {
        const graph = LinkedBoards.board(node, [-1.25, 1.3, 1.25, -1.3]);
        return {
            destroy: graph.destroy,
            clear: () => graph.replace('profile', () => {}),
            update({ path, range, lo, hi, z, slope }) {
                const [a, b] = range;
                const v = (z) => ((z - lo) * 2) / (hi - lo) - 1,
                    t = (x) => ((x - a) * 2) / (b - a) - 1;
                graph.replace('profile', ({ curve, point, label }) => {
                    for (let i = 0; i <= 4; i++) {
                        const x = -1 + i * 0.5;
                        curve([[x, -1], [x, 1], null, [-1, x], [1, x]], '#d9e4eb', 1);
                        label([x, -1.12], fmt(a + (i * (b - a)) / 4, 2));
                        label([-1.11, x], fmt(lo + (i * (hi - lo)) / 4, 2));
                    }
                    label([1.13, -1], 't');
                    label([-1, 1.14], 'z');
                    curve([[-1, v(0)], [1, v(0)], null, [t(0), -1], [t(0), 1]], '#52677b', 1);
                    curve(
                        path.map((p) => p && [t(p[3]), v(p[2])]),
                        '#007c83',
                        3
                    );
                    if (slope != null) {
                        // Keep the tangent inside the profile's labelled height range.
                        const limits = slope === 0 ? [a, b] : [(lo - z) / slope, (hi - z) / slope];
                        const ends = [Math.max(a, Math.min(...limits)), Math.min(b, Math.max(...limits))];
                        curve(
                            ends.map((x) => [t(x), v(z + x * slope)]),
                            '#c12a56',
                            2.5,
                            2
                        );
                    }
                    if (Number.isFinite(z)) point([t(0), v(z)]);
                });
            }
        };
    }
    window.SurfacePlots = { contour, profile };
})();
