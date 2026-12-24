// Heat field raster for the contour map (EM §4.7). Pure except heatDataURL.
// Owner WP5. The raster shares the grid's triangles (EM invariant 10): a cell
// whose triangle was dropped by math.sample stays transparent.
import { rampColor } from './gl3d/colors.js';

let cached;
/** 256 RGB entries, the ramp lightened towards white: color·.77 + 255·.23. */
export function heatPalette() {
    if (!cached)
        cached = Array.from({ length: 256 }, (_, i) =>
            rampColor(i / 255).map((x) => x * 0.77 + 255 * 0.23)
        );
    return cached;
}

/**
 * Rasterises the grid's triangles into a (sub·n)² RGBA image, `sub`² subpixels per
 * cell. Row 0 is the top (largest y). Within the first triangle (p, p+1, p+n+1) of a
 * cell, u + v ≤ 1 and z = z0 + s·u + t·v; the second (p+1, p+n+2, p+n+1) covers
 * u + v ≥ 1 with z = z0 + s(u + v − 1) + t(1 − u). The colour index is
 * round(255·(z − lo)/(hi − lo)), clamped.
 */
export function rasterHeat(grid, sub = 5) {
    const { hi, lo, n, triangles, vertices } = grid;
    const size = n * sub;
    const rgba = new Uint8ClampedArray(4 * size * size);
    const palette = heatPalette();
    const range = hi - lo || 1;
    for (const [i, j, k] of triangles) {
        const second = j === i + n + 1;
        const col = (i % (n + 1)) - (second ? 1 : 0),
            row = Math.floor(i / (n + 1));
        const z = vertices[i][2],
            s = vertices[j][2] - z,
            t = vertices[k][2] - z;
        for (let dx = 0; dx < sub; dx++)
            for (let dy = 0; dy < sub; dy++) {
                const u = (dx + 0.5) / sub,
                    v = (dy + 0.5) / sub;
                if (second ? u + v < 1 : u + v > 1) continue;
                const value = second ? z + s * (u + v - 1) + t * (1 - u) : z + s * u + t * v;
                const index = 4 * ((size - 1 - row * sub - dy) * size + col * sub + dx);
                rgba.set(
                    palette[Math.max(0, Math.min(255, Math.round((255 * (value - lo)) / range)))],
                    index
                );
                rgba[index + 3] = 255;
            }
    }
    return { width: size, height: size, rgba };
}

/** PNG data URL of a raster (browser only: a detached canvas, read synchronously). */
export function heatDataURL(raster) {
    const { width, height, rgba } = raster;
    const doc = globalThis.document;
    if (!doc) throw Error('heatDataURL needs a document');
    const canvas = doc.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    // This detached canvas is only an encoder. Keep the pixels in system
    // memory so toDataURL never has to wait on the WebGL command queue.
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return '';
    ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
    return canvas.toDataURL('image/png');
}
