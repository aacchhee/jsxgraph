import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rasterHeat, heatPalette } from '../heat.js';
import { RAMP } from '../gl3d/colors.js';

// A grid in math.sample's layout: row-major vertices (y rows, x columns) and two
// triangles per cell, (p, p+1, p+n+1) and (p+1, p+n+2, p+n+1).
function grid(f, n, [[a, b], [c, d]], keep = () => true) {
    const vertices = [];
    for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
            const x = a + ((b - a) * i) / n,
                y = c + ((d - c) * j) / n;
            vertices.push([x, y, f(x, y)]);
        }
    const triangles = [];
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            const p = j * (n + 1) + i;
            if (keep(i, j, 0)) triangles.push([p, p + 1, p + n + 1]);
            if (keep(i, j, 1)) triangles.push([p + 1, p + n + 2, p + n + 1]);
        }
    const zs = vertices.map((v) => v[2]);
    return { n, vertices, triangles, lo: Math.min(...zs), hi: Math.max(...zs) };
}
const domain = [
    [-2, 2],
    [-1, 3]
];

test('palette: the ramp lightened towards white', () => {
    const palette = heatPalette();
    assert.equal(palette.length, 256);
    assert.deepEqual(
        palette[0],
        RAMP[0].map((x) => x * 0.77 + 255 * 0.23)
    );
    assert.deepEqual(
        palette[255],
        RAMP[4].map((x) => x * 0.77 + 255 * 0.23)
    );
});

test('size is sub·n and every pixel of a full grid is opaque', () => {
    const g = grid((x, y) => x * y, 6, domain);
    const r = rasterHeat(g);
    assert.equal(r.width, 30);
    assert.equal(r.height, 30);
    assert.equal(r.rgba.length, 4 * 30 * 30);
    for (let i = 3; i < r.rgba.length; i += 4) assert.equal(r.rgba[i], 255);
    const r3 = rasterHeat(g, 3);
    assert.equal(r3.width, 18);
});

test('a linear function rasterises to the analytic ramp per subpixel (rows flipped)', () => {
    const f = (x, y) => 0.7 * x - 0.3 * y + 0.1;
    for (const [n, sub] of [
        [8, 5],
        [5, 4]
    ]) {
        const g = grid(f, n, domain);
        const { width, rgba } = rasterHeat(g, sub);
        const palette = heatPalette();
        const [[a, b], [c, d]] = domain;
        let checked = 0;
        for (let py = 0; py < width; py++)
            for (let px = 0; px < width; px++) {
                // Row 0 is the top of the domain (y = d).
                const rr = width - 1 - py;
                const x = a + ((Math.floor(px / sub) + ((px % sub) + 0.5) / sub) * (b - a)) / n;
                const y = c + ((Math.floor(rr / sub) + ((rr % sub) + 0.5) / sub) * (d - c)) / n;
                const t = (255 * (f(x, y) - g.lo)) / (g.hi - g.lo);
                const allowed = new Set([Math.round(t)]);
                // Only an exact .5 tie may round either way after interpolation.
                if (Math.abs(t - Math.floor(t) - 0.5) < 1e-9)
                    allowed.add(Math.floor(t)).add(Math.ceil(t));
                const at = 4 * (py * width + px);
                const rgb = Array.from(rgba.slice(at, at + 3));
                const ok = [...allowed].some((k) =>
                    Uint8ClampedArray.from(palette[Math.max(0, Math.min(255, k))]).every(
                        (v, i) => v === rgb[i]
                    )
                );
                assert.ok(ok, `pixel ${px},${py}: ${rgb} vs index ${[...allowed]}`);
                assert.equal(rgba[at + 3], 255);
                checked++;
            }
        assert.equal(checked, width * width);
    }
});

test('dropped triangles leave transparent holes', () => {
    const n = 4,
        sub = 5;
    // Drop the lower-left triangle of cell (1, 2) and the whole cell (3, 0).
    const keep = (i, j, k) => !(i === 1 && j === 2 && k === 0) && !(i === 3 && j === 0);
    const { width, rgba } = rasterHeat(
        grid((x, y) => x + y, n, domain, keep),
        sub
    );
    const alpha = (px, py) => rgba[4 * (py * width + px) + 3];
    const pixel = (i, j, dx, dy) => [i * sub + dx, width - 1 - (j * sub + dy)];
    // Cell (1, 2): u + v ≤ 1 belongs to the dropped first triangle, u + v > 1 is kept.
    assert.equal(alpha(...pixel(1, 2, 0, 0)), 0);
    assert.equal(alpha(...pixel(1, 2, 1, 2)), 0);
    assert.equal(alpha(...pixel(1, 2, 4, 4)), 255);
    assert.equal(alpha(...pixel(1, 2, 3, 2)), 255);
    // The diagonal u + v = 1 belongs to both triangles, so the kept one paints it.
    assert.equal(alpha(...pixel(1, 2, 2, 2)), 255);
    for (let dx = 0; dx < sub; dx++)
        for (let dy = 0; dy < sub; dy++) assert.equal(alpha(...pixel(3, 0, dx, dy)), 0);
    assert.equal(alpha(...pixel(0, 0, 2, 2)), 255);
    let holes = 0;
    for (let i = 3; i < rgba.length; i += 4) if (!rgba[i]) holes++;
    // A whole cell (25) plus the subpixels with u + v < 1 (u, v ∈ {.1, …, .9}: 10).
    assert.equal(holes, 25 + 10);
});
