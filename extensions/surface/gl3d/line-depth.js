/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Occlusion for ordinary projected segments. Only visibility belongs here.
// The SVG renderer still owns the stroke, markers and highlight. Browser hit
// testing excludes clipped fragments. JSXGraph still uses the entire segment.
import { glMatrix, toScreen } from './projection.js';
import { viewState } from './port.js';

// Project the same indexed triangles as the colour pass. Each projected
// triangle contributes +1 winding, regardless of which side we see. Opposite
// directed edges cancel. Keep the rim, folds, and both copies at a fold.
function project(mesh, m, W, H, scratch) {
    // Reuse vertex records at a fixed resolution, including across data
    // changes. Always recompute coordinates, winding and the fit. No cache
    // key for the camera, mesh, preview state or endpoints is needed.
    const positions = mesh.positions,
        size = positions.length / 3;
    if (scratch.points?.length !== size) {
        scratch.points = Array.from({ length: size }, () => ({ x: 0, y: 0, z: 0, t: 0, h: 0, d: 0 }));
        scratch.counts = new Int32Array(3 * size);
    }
    if (scratch.triangles?.length !== mesh.indices.length) {
        scratch.triangles = new Uint16Array(mesh.indices.length);
    }
    const { points, counts, triangles } = scratch;
    counts.fill(0);
    for (let i = 0, k = 0; i < size; i++, k += 3) {
        // Same order of operations as toScreen, without a typed-array
        // slice, two result arrays and a new object at every vertex.
        const x = positions[k], y = positions[k + 1], z = positions[k + 2],
            w = m[3] * x + m[7] * y + m[11] * z + m[15],
            p = points[i];
        if (!(w > 0)) return null;
        p.x = (((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2) * W;
        p.y = ((1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2) * H;
        p.z = ((m[2] * x + m[6] * y + m[10] * z + m[14]) / w + 1) / 2;
        if (!(p.z >= 0 && p.z <= 1)) return null;
    }
    // The sampler numbers neighbours one, w or w-1 apart. Count their
    // directed edges in a small dense array. Other grids can have any
    // connectivity and use a sparse map for the remaining edges.
    const w = mesh.nu + 1,
        other = new Map();
    const edge = (p, q) => {
        const j = Math.min(p, q),
            diff = Math.abs(p - q),
            sign = p < q ? 1 : -1;
        if (diff === 1) counts[3 * j] += sign;
        else if (diff === w) counts[3 * j + 1] += sign;
        else if (diff === w - 1) counts[3 * j + 2] += sign;
        else if (diff) {
            const key = j * 65536 + j + diff;
            other.set(key, (other.get(key) || 0) + sign);
        }
    };
    for (let i = 0; i < triangles.length; i += 3) {
        const p = mesh.indices[i],
            q = mesh.indices[i + 1],
            r = mesh.indices[i + 2];
        const a = points[p],
            b = points[q],
            c = points[r];
        const reverse = (b.x - a.x) * (c.y - a.y) < (b.y - a.y) * (c.x - a.x);
        const j = reverse ? r : q,
            k = reverse ? q : r;
        triangles[i] = p;
        triangles[i + 1] = j;
        triangles[i + 2] = k;
        edge(p, j);
        edge(j, k);
        edge(k, p);
    }
    const rim = [];
    function append(i, j, n) {
        const p = points[i],
            q = points[j];
        for (let k = 0; k < Math.abs(n); k++) rim.push(n > 0 ? [p, q] : [q, p]);
    }
    for (let i = 0; i < counts.length; i++) {
        if (!counts[i]) continue;
        const p = Math.floor(i / 3);
        append(p, p + (i % 3 === 0 ? 1 : i % 3 === 1 ? w : w - 1), counts[i]);
    }
    for (const [key, n] of other) append(Math.floor(key / 65536), key % 65536, n);
    return { points, triangles, rim, plane: planeGradient(points) };
}

// A line on a plane is an annotation on that plane. Match the plane's
// transverse depth slope across the ink, including at a grazing view.
// A parametric disc can have coincident corners. Choose a long baseline
// and a vertex far from it, then verify the fit against every vertex.
function planeGradient(points) {
    const a = points[0];
    let b = a, c = a, longest = 0, largest = 0;
    for (const p of points) {
        const d = (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
        if (d > longest) {
            b = p;
            longest = d;
        }
    }
    const x = b.x - a.x, y = b.y - a.y;
    for (const p of points) {
        const area = Math.abs(x * (p.y - a.y) - y * (p.x - a.x));
        if (area > largest) {
            c = p;
            largest = area;
        }
    }
    const m = c.x - a.x,
        n = c.y - a.y,
        det = x * n - y * m;
    if (!(Math.abs(det) > 1e-8)) return null;
    const dx = ((b.z - a.z) * n - (c.z - a.z) * y) / det,
        dy = ((c.z - a.z) * x - (b.z - a.z) * m) / det;
    for (const p of points) {
        if (Math.abs(p.z - a.z - dx * (p.x - a.x) - dy * (p.y - a.y)) > 1e-6) return null;
    }
    return { dx, dy };
}

// Walk the board clip in the opposite direction to a projected triangle.
// This makes the area outside the board one more occluder. Approximate the
// rounded corners to the same 0.001 px precision as the SVG depth path.
function boardRim(rect) {
    const w = rect.width.baseVal.value, h = rect.height.baseVal.value,
        rx = Math.min(w / 2, rect.rx.baseVal.value),
        ry = Math.min(h / 2, rect.ry.baseVal.value);
    if (!rx || !ry) return [[0, 0], [0, h], [w, h], [w, 0]];
    const rim = [],
        steps = Math.ceil(Math.PI / 4 * Math.sqrt(Math.max(rx, ry) / 0.002));
    for (let i = 0; i < 4; i++) {
        const x = i < 2 ? rx : w - rx, y = i === 0 || i === 3 ? ry : h - ry;
        for (let j = 0; j <= steps; j++) {
            const angle = -(i + 1 + j / steps) * Math.PI / 2;
            rim.push([x + rx * Math.cos(angle), y + ry * Math.sin(angle)]);
        }
    }
    return rim;
}

// In line coordinates t runs along the line and h across it. Clip the
// silhouette edges to positive depth difference. Add the new boundary
// where the screen-depth plane of the line cuts a triangle.
function boundaries({ points, triangles, rim, plane, board }, a, u, v, slope, pad) {
    const cross = plane ? plane.dy * u - plane.dx * v : 0,
        bias = plane ? 1e-6 : 0.002;
    for (const p of points) {
        p.t = (p.x - a[0]) * u + (p.y - a[1]) * v;
        p.h = (p.y - a[1]) * u - (p.x - a[0]) * v;
        p.d = a[2] + slope * p.t + cross * p.h - p.z - bias;
    }
    const edges = [];
    function cut(p, q) {
        const s = p.d / (p.d - q.d);
        return { t: p.t + s * (q.t - p.t), h: p.h + s * (q.h - p.h) };
    }
    function add(p, q) {
        if (p.h === q.h || Math.min(p.h, q.h) > pad || Math.max(p.h, q.h) < -pad) return;
        const down = p.h < q.h;
        edges.push({ lo: down ? p : q, hi: down ? q : p, delta: down ? 1 : -1 });
    }
    for (const [p, q] of rim) {
        if (p.d > 0) add(p, q.d > 0 ? q : cut(p, q));
        else if (q.d > 0) add(cut(p, q), q);
    }
    for (let i = 0; i < triangles.length; i += 3) {
        const p = points[triangles[i]],
            q = points[triangles[i + 1]],
            r = points[triangles[i + 2]],
            s = p.d > 0,
            t = q.d > 0,
            w = r.d > 0;
        if (s === t && s === w) continue;
        if (Math.min(p.h, q.h, r.h) > pad || Math.max(p.h, q.h, r.h) < -pad) continue;
        const e = s !== t ? cut(p, q) : cut(q, r),
            f = w !== s ? cut(r, p) : cut(q, r);
        if (s) add(e, f);
        else add(f, e);
    }
    if (edges.length && board) {
        const local = ([x, y]) => ({
            t: (x - a[0]) * u + (y - a[1]) * v,
            h: (y - a[1]) * u - (x - a[0]) * v
        });
        let p = local(board[board.length - 1]);
        for (const corner of board) {
            const q = local(corner);
            add(p, q);
            p = q;
        }
    }
    return edges;
}

// Each slab between two edge events has straight sides. Split at crossings,
// too, so overlapping foreground sheets hide the stroke only once.
function visibility(mesh, a, b, pad) {
    const dx = b[0] - a[0],
        dy = b[1] - a[1],
        length = Math.hypot(dx, dy);
    if (!(length > 1e-5)) return null;
    const u = dx / length,
        v = dy / length,
        edges = boundaries(mesh, a, u, v, (b[2] - a[2]) / length, pad);
    if (!edges.length) return null;
    const heights = [-pad, pad];
    for (const { lo, hi } of edges) {
        if (lo.h > -pad && lo.h < pad) heights.push(lo.h);
        if (hi.h > -pad && hi.h < pad) heights.push(hi.h);
        // Split before clamping to the ends of the band. Otherwise the
        // chord of a nearly parallel rim would change direction.
        for (const t of [-pad, length + pad]) {
            const f = (t - lo.t) / (hi.t - lo.t);
            if (f > 0 && f < 1) {
                const h = lo.h + f * (hi.h - lo.h);
                if (h > -pad && h < pad) heights.push(h);
            }
        }
    }
    heights.sort((x, y) => x - y);
    const point = (t, h) => (a[0] + t * u - h * v).toFixed(3) + ' ' + (a[1] + t * v + h * u).toFixed(3),
        xAt = ({ lo, hi }, h) => lo.t + (hi.t - lo.t) * ((h - lo.h) / (hi.h - lo.h));
    edges.sort((e, f) => e.lo.h - f.lo.h);
    // Chains of adjacent trapezoids share the same sides on a plate.
    // Merge each run and remove collinear vertices before giving it to SVG.
    const chains = [];
    let active = [],
        next = 0;
    function emit(left, right, h, top) {
        const at = (e, t, bound) => (e ? Math.max(-pad, Math.min(length + pad, xAt(e, t))) : bound),
            l = at(left, h, -pad),
            r = at(right, h, length + pad),
            x = at(left, top, -pad),
            y = at(right, top, length + pad);
        if (r <= l && y <= x) return;
        let chain = chains.find(
            (c) => Math.abs(c.h - h) < 1e-7 && Math.abs(c.x - l) < 1e-6 && Math.abs(c.y - r) < 1e-6
        );
        if (!chain) {
            chain = { left: [[l, h]], right: [[r, h]] };
            chains.push(chain);
        }
        chain.h = top;
        chain.x = x;
        chain.y = y;
        extend(chain.left, x, top);
        extend(chain.right, y, top);
    }
    function extend(side, t, h) {
        const n = side.length;
        if (n > 1) {
            const [a, b] = side[n - 2],
                [x, y] = side[n - 1];
            if (Math.abs((x - a) * (h - b) - (y - b) * (t - a)) < 1e-4 * Math.hypot(h - b, t - a)) side.pop();
        }
        side.push([t, h]);
    }
    for (let j = 1; j < heights.length; j++) {
        let h = heights[j - 1];
        const end = heights[j];
        if (end - h < 1e-8) continue;
        while (next < edges.length && edges[next].lo.h <= h) active.push(edges[next++]);
        active = active.filter((e) => e.hi.h > h);
        while (end - h > 1e-8) {
            let top = end;
            for (const e of active) {
                e.x = xAt(e, h);
                e.y = xAt(e, end);
            }
            active.sort((e, f) => Math.round(e.x * 1e7) - Math.round(f.x * 1e7) || e.y - f.y);
            for (let k = 1; k < active.length; k++) {
                const e = active[k - 1],
                    f = active[k],
                    gap = f.x - e.x;
                if (e.y > f.y && gap >= 1e-7) top = Math.min(top, h + ((end - h) * gap) / (gap + e.y - f.y));
            }
            let left = null,
                count = mesh.board ? -1 : 0;
            for (const e of active) {
                if (count === 0) emit(left, e, h, top);
                count += e.delta;
                if (count === 0) left = e;
            }
            if (count === 0) emit(left, null, h, top);
            if (top <= h) break;
            h = top;
        }
    }
    // An entirely exposed segment needs no clip.
    if (chains.length === 1) {
        const { left, right } = chains[0];
        if (
            left.length === 2 &&
            right.length === 2 &&
            left[0][1] === -pad &&
            left[1][1] === pad &&
            left.every(([t]) => t === -pad) &&
            right.every(([t]) => t === length + pad)
        )
            return null;
    }
    if (!chains.length) return 'M0 0Z';
    return chains
        .map(
            (c) =>
                'M' +
                c.left
                    .concat(c.right.reverse())
                    .map(([t, h]) => point(t, h))
                    .join('L') +
                'Z'
        )
        .join('');
}

function shapes(layer, camera) {
    if (
        !layer.live ||
        layer.view.visProp?.webgllines !== true ||
        layer.picture?.visProp.layer !== 0 ||
        layer.drawables.length !== 1
    )
        return null;
    const d = layer.drawables[0];
    if (d.element?.elType !== 'glsurface3d' || !d.visible || d.opacity !== 1 || d.occluder === false)
        return null;
    const style = d.style();
    if (style.clip || style.polygonOffset) return null;
    const view = layer.view,
        axes = view.defaultAxes || {},
        decorations = new Set(Object.values(axes)),
        candidates = [];
    for (const line of Object.values(view.objects)) {
        if (line.elType !== 'line3d' || !line.endpoints) continue;
        if (decorations.has(line)) {
            const name = ['xAxis', 'yAxis', 'zAxis'].find((key) => axes[key] === line);
            if (!name || view.visProp[name.toLowerCase()]?.layer !== undefined) continue;
        }
        const el = line.element2D,
            node = el?.rendNode;
        if (
            !node ||
            !el.visPropCalc.visible ||
            el.visProp.clip === false ||
            (el.visProp.layer !== 12 && !layer._backdrop?.moved.has(el))
        )
            continue;
        const clip = node.style.clipPath;
        if (
            node.style.getPropertyPriority('clip-path') ||
            (clip && !clip.includes('_ClipFull') && clip !== layer._lineClips?.get(node)?.ours)
        )
            continue;
        candidates.push(line);
    }
    if (!candidates.length) return null;
    const data = d.mesh();
    if (data.origin) return null;
    const state = viewState(view, camera),
        { W, H } = state,
        matrix = glMatrix(state, { float64: true }),
        mesh = project(data, matrix, W, H, (layer._lineScratch ??= {}));
    if (!mesh) return null;
    // The line must stay a direct child of its layer for sorting and focus.
    // WebKit cuts off strokes and markers when one clip references another.
    const rect = layer.board.renderer.defs.querySelector('clipPath[id$="_ClipFull"] rect');
    if (rect) mesh.board = boardRim(rect);
    const paths = new Map();
    for (const line of candidates) {
        const [a, b] = line.endpoints.map((p) => toScreen(matrix, p.coords.slice(1), W, H));
        if (![...a, ...b].every(Number.isFinite)) continue;
        // Allow for ordinary highlights, heads and width animations without
        // querying computed style. Bias ties slightly towards the line.
        const path = visibility(mesh, a, b, 32);
        if (path) paths.set(line.element2D.rendNode, path);
    }
    return paths;
}

export function clearLines(layer, keep) {
    if (!keep) layer._lineScratch = null;
    if (!layer._lineClips) return;
    for (const [node, entry] of layer._lineClips) {
        if (keep?.has(node)) continue;
        if (node.style.clipPath === entry.ours) node.style.clipPath = entry.old;
        entry.clip.remove();
        layer._lineClips.delete(node);
    }
    if (layer._lineClips.size) return;
    layer._lineClips = null;
    layer.board.off('update', layer._keepLines);
    layer._keepLines = null;
}

// Core reapplies its board clip in updateVisual. Keep it for restoration.
function take(node, entry) {
    if (node.style.clipPath === entry.ours) return;
    entry.old = node.style.clipPath;
    node.style.clipPath = entry.url;
    entry.ours = node.style.clipPath;
}

// The picture is drawn before the lines. Take back their clips after they have
// been drawn. The shapes were computed from the current coordinates.
export function keepLines(layer) {
    for (const [node, entry] of layer._lineClips || []) take(node, entry);
}

export function depthLines(layer, camera) {
    const paths = shapes(layer, camera);
    clearLines(layer, paths);
    if (!paths) return false;
    const renderer = layer.board.renderer;
    for (const [node, d] of paths) {
        const clips = (layer._lineClips ??= new Map());
        let entry = clips.get(node);
        if (!entry) {
            const make = (tag) => layer.document.createElementNS(node.namespaceURI, tag),
                clip = make('clipPath'),
                path = make('path');
            clip.id = node.id + '-gl-depth';
            path.setAttribute(
                'style',
                'clip-rule:nonzero!important;transform:none!important;visibility:visible!important;display:inline!important'
            );
            clip.appendChild(path);
            renderer.defs.appendChild(clip);
            entry = { clip, path, url: renderer.toURL(clip.id) };
            clips.set(node, entry);
            if (!layer._keepLines) layer.board.on('update', (layer._keepLines = () => keepLines(layer)));
        }
        take(node, entry);
        if (entry.d !== d) {
            entry.path.setAttribute('d', d);
            entry.d = d;
        }
    }
    return true;
}
