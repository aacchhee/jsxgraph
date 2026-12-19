// Orthographic camera and depth-buffered surface. Coordinates in the mesh,
// overlaid curves and hit tests all use the same three rows of the projection.
(function () {
    'use strict';
    const colors = [
        [66, 62, 153],
        [51, 125, 194],
        [39, 181, 178],
        [154, 215, 139],
        [255, 200, 72]
    ];
    function color(t) {
        const v = Math.max(0, Math.min(4, t * 4)),
            i = Math.min(3, Math.floor(v));
        return colors[i].map((a, k) => Math.round(a + (colors[i + 1][k] - a) * (v - i)));
    }
    const vertex = `#version 300 es
        in vec3 p;
        uniform vec3 right, up, eye;
        out vec3 position;
        void main(){
            position=p;
            gl_Position=vec4(dot(right,p),dot(up,p),-dot(eye,p)*.4,1.);
        }`;
    const fragment = `#version 300 es
        precision highp float;
        in vec3 position;
        out vec4 pixel;
        uniform vec3 ramp[5];
        void main(){
            float t=clamp(2.+position.z*2./.74,0.,4.);
            int i=min(3,int(t));
            vec3 c=mix(ramp[i],ramp[i+1],t-float(i));
            vec3 n=normalize(cross(dFdx(position),dFdy(position)));
            float light=.80+.26*abs(dot(n,normalize(vec3(-.5,-.32,1.))));
            vec2 uv=position.xy*12.;
            vec2 d=abs(fract(uv-.5)-.5)/max(fwidth(uv),vec2(.0001));
            float line=1.-smoothstep(.1,.88,min(d.x,d.y));
            pixel=vec4(c*light*(1.-.29*line),1.);
        }`;
    function renderer(canvas) {
        const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
        if (!gl) throw Error('The surface needs WebGL 2. Enable graphics acceleration.');
        const program = gl.createProgram();
        for (const [type, src] of [
            [gl.VERTEX_SHADER, vertex],
            [gl.FRAGMENT_SHADER, fragment]
        ]) {
            const s = gl.createShader(type);
            gl.shaderSource(s, src);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
            gl.attachShader(program, s);
            gl.deleteShader(s);
        }
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
        gl.useProgram(program);
        gl.enable(gl.DEPTH_TEST);
        const buffer = gl.createBuffer(),
            ids = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ids);
        const a = gl.getAttribLocation(program, 'p');
        gl.enableVertexAttribArray(a);
        gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 0, 0);
        const uniform = (name, v) => gl.uniform3fv(gl.getUniformLocation(program, name), v);
        uniform(
            'ramp[0]',
            colors.flat().map((v) => v / 255)
        );
        let count;
        return {
            upload(xyz, triangles) {
                count = triangles.length * 3;
                gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(xyz.flat()), gl.STATIC_DRAW);
                gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(triangles.flat()), gl.STATIC_DRAW);
            },
            draw({ right, up, eye }) {
                gl.viewport(0, 0, canvas.width, canvas.height);
                gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
                uniform('right', right);
                uniform('up', up);
                uniform('eye', eye);
                gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
            },
            destroy() {
                gl.deleteBuffer(buffer);
                gl.deleteBuffer(ids);
                gl.deleteProgram(program);
            }
        };
    }

    // Sharing the picking test keeps curve visibility consistent with clicks.
    // Bin the projected triangles once per camera position, so each test only
    // needs the triangles covering a small neighbourhood of the sample.
    function depthIndex(grid, projected, width, height) {
        const size = 12,
            cols = Math.ceil(width / size),
            rows = Math.ceil(height / size),
            bins = Array.from({ length: rows * cols }, () => []);
        for (const tri of grid.triangles) {
            const a = projected[tri[0]],
                b = projected[tri[1]],
                c = projected[tri[2]];
            const left = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) / size)),
                right = Math.min(cols - 1, Math.floor(Math.max(a[0], b[0], c[0]) / size)),
                top = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) / size)),
                bottom = Math.min(rows - 1, Math.floor(Math.max(a[1], b[1], c[1]) / size));
            for (let y = top; y <= bottom; y++)
                for (let x = left; x <= right; x++) bins[y * cols + x].push(tri);
        }
        return (x, y, pick = false) => {
            if (x < 0 || y < 0 || x >= width || y >= height) return pick ? null : -Infinity;
            const candidates = bins[Math.floor(y / size) * cols + Math.floor(x / size)];
            let depth = -Infinity,
                hit;
            for (const [i, j, k] of candidates) {
                const a = projected[i],
                    b = projected[j],
                    c = projected[k];
                const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
                if (Math.abs(det) < 1e-10) continue;
                const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
                const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
                const w = 1 - u - v;
                if (Math.min(u, v, w) < 0) continue;
                const z = u * a[2] + v * b[2] + w * c[2];
                if (z > depth) {
                    depth = z;
                    if (!pick) continue;
                    const p = grid.vertices;
                    hit = [0, 1].map((m) => u * p[i][m] + v * p[j][m] + w * p[k][m]);
                }
            }
            return pick ? hit : depth;
        };
    }

    function view(container, select, format, move, camera = {}, visibility) {
        const controller = new AbortController();
        const on = (event, fn) => container.addEventListener(event, fn, { signal: controller.signal });
        const [base, canvas, front] = container.querySelectorAll('canvas');
        const gpu = renderer(canvas);
        let width,
            height,
            grid,
            normalize,
            mesh,
            rows,
            index,
            items = {},
            az,
            el,
            zoom;
        function reset() {
            az = camera.azimuth ?? -0.55;
            el = camera.elevation ?? 0.52;
            zoom = 1;
            draw();
        }
        function project([x, y, z]) {
            const mul = ([a, b, c]) => a * x + b * y + c * z;
            return [((1 + mul(rows.right)) * width) / 2, ((1 - mul(rows.up)) * height) / 2, mul(rows.eye)];
        }
        function line(ctx, path, color, size, dash = []) {
            ctx.beginPath();
            let pen = false;
            for (const p of path) {
                if (!p) {
                    pen = false;
                    continue;
                }
                const [x, y] = project(normalize(p));
                if (pen) ctx.lineTo(x, y);
                else ctx.moveTo(x, y);
                pen = true;
            }
            ctx.lineJoin = 'round';
            ctx.strokeStyle = color;
            ctx.lineWidth = size;
            ctx.setLineDash(dash);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        function axes() {
            const ctx = base.getContext('2d');
            ctx.clearRect(0, 0, width, height);
            const {
                domain: [x, y],
                lo,
                hi
            } = grid;
            const ix = rows.eye[0] > 0 ? 1 : 0,
                iy = rows.eye[1] > 0 ? 1 : 0;
            const X = x[1 - ix],
                Y = y[1 - iy];
            function label(p, s, dx, dy, bold = false) {
                const [a, b] = project(normalize(p));
                ctx.font = bold ? 'italic bold 15px Georgia' : '11px system-ui';
                ctx.fillStyle = bold ? '#263854' : '#60738a';
                ctx.textAlign = 'center';
                ctx.fillText(s, a + dx, b + dy);
            }
            for (let i = 0; i <= 8; i++) {
                const u = x[0] + (i * (x[1] - x[0])) / 8,
                    v = y[0] + (i * (y[1] - y[0])) / 8;
                const z = lo + ((hi - lo) * i) / 8;
                line(
                    ctx,
                    [
                        [u, y[iy], lo],
                        [u, Y, lo],
                        [u, Y, hi]
                    ],
                    '#d7e1ea',
                    0.85
                );
                line(
                    ctx,
                    [
                        [x[ix], v, lo],
                        [X, v, lo],
                        [X, v, hi]
                    ],
                    '#d7e1ea',
                    0.85
                );
                line(
                    ctx,
                    [
                        [x[ix], Y, z],
                        [X, Y, z],
                        [X, y[iy], z]
                    ],
                    '#d7e1ea',
                    0.85
                );
                if (i % 4 === 0) {
                    label([u, y[iy], lo], format(u), 0, 15);
                    if (v !== y[iy]) label([x[ix], v, lo], format(v), 0, 15);
                    const left = project(normalize([X, y[iy], lo]))[0] < width / 2;
                    label([X, y[iy], z], format(z, 1), left ? -13 : 13, 3);
                }
            }
            label([(x[0] + x[1]) / 2, y[iy], lo], 'x', rows.right[1] > 0 ? -16 : 16, 22, true);
            label([x[ix], (y[0] + y[1]) / 2, lo], 'y', rows.eye[0] > 0 ? 16 : -16, 22, true);
            label([X, y[iy], hi], 'z', 0, -11, true);
        }
        function frontAt(x, y, pick) {
            index ??= depthIndex(grid, mesh.map(project), width, height);
            return index(x, y, pick);
        }
        // A small tolerance in normalized coordinates accommodates differences
        // between an analytic section and the piecewise linear surface.
        function behind([x, y, depth]) {
            return frontAt(x, y) > depth + 0.006;
        }
        function trace({ path, color, dash = [] }, visible, hidden) {
            // Stroke all the disconnected pieces of a contour together to
            // avoid white outlines at the boundaries of mesh triangles.
            const solids = new Map();
            let a,
                distance = 0,
                layer,
                stroke;
            for (const point of path) {
                if (!point) {
                    a = layer = null;
                    distance = 0;
                    continue;
                }
                const b = project(normalize(point));
                if (a) {
                    const dx = b[0] - a[0],
                        dy = b[1] - a[1],
                        dz = b[2] - a[2];
                    const length = Math.hypot(dx, dy);
                    // Even a two-endpoint tangent can cross several folds.
                    const steps = Math.min(Math.ceil(length), 4 * (width + height));
                    for (let i = 0; i < steps; i++) {
                        const t = (i + 0.5) / steps;
                        const next = behind([a[0] + dx * t, a[1] + dy * t, a[2] + dz * t])
                            ? hidden
                            : visible;
                        if (layer !== next) {
                            layer = next;
                            stroke = solids.get(layer);
                            if (!stroke) {
                                stroke = new Path2D();
                                // Each dashed run resumes at its distance along
                                // the unbroken path, including obscured spans.
                                layer.push({
                                    stroke,
                                    color,
                                    dash,
                                    offset: distance + (length * i) / steps
                                });
                                if (!dash.length) solids.set(layer, stroke);
                            }
                            stroke.moveTo(a[0] + (dx * i) / steps, a[1] + (dy * i) / steps);
                        }
                        stroke.lineTo(a[0] + (dx * (i + 1)) / steps, a[1] + (dy * (i + 1)) / steps);
                    }
                    distance += length;
                }
                a = b;
            }
        }
        function curves(ctx, lines) {
            const visible = [],
                hidden = [];
            for (const item of lines) trace(item, visible, hidden);
            ctx.save();
            ctx.lineJoin = 'round';
            for (const layer of [hidden, visible]) {
                const faint = layer === hidden;
                ctx.globalAlpha = faint ? 0.38 : 1;
                for (const { color, dash, offset, stroke } of layer) {
                    ctx.lineCap = dash.length ? 'butt' : 'round';
                    ctx.setLineDash(dash);
                    ctx.lineDashOffset = offset;
                    ctx.strokeStyle = '#ffffffcc';
                    ctx.lineWidth = faint ? 3 : 4.5;
                    ctx.stroke(stroke);
                    ctx.strokeStyle = color;
                    ctx.lineWidth = faint ? 1.4 : 2.7;
                    ctx.stroke(stroke);
                }
            }
            ctx.restore();
            return hidden.length > 0;
        }
        // Section samples are ordered by signed distance t. Follow only the
        // connected piece at P, even if the rest of the curve comes back into view.
        function directionArrow(ctx, path, marker, color) {
            let origin = -1;
            for (let i = 0; i < path.length; i++) {
                if (path[i] && (origin < 0 || Math.abs(path[i][3]) < Math.abs(path[origin][3]))) origin = i;
            }
            if (origin < 0) return;
            const target = Math.max(30, Math.min(44, width * 0.08));
            // At a domain boundary the arrow can instead approach P from
            // negative t. In both cases its tip points towards increasing t.
            for (const side of [1, -1]) {
                let a = project(normalize(path[origin])),
                    head;
                for (let i = origin + side; path[i]; i += side) {
                    const b = project(normalize(path[i]));
                    const dx = b[0] - a[0],
                        dy = b[1] - a[1];
                    const distance = Math.hypot(b[0] - marker[0], b[1] - marker[1]);
                    if (distance >= 15 && Math.hypot(dx, dy) > 1e-6) {
                        const faint = behind(b);
                        if (!head || !faint || head.faint) {
                            head = { at: b, angle: Math.atan2(side * dy, side * dx), faint };
                        }
                        if (distance >= target) break;
                    }
                    a = b;
                }
                if (!head) continue;
                ctx.save();
                ctx.translate(head.at[0], head.at[1]);
                ctx.rotate(head.angle);
                ctx.globalAlpha = head.faint ? 0.5 : 1;
                ctx.beginPath();
                ctx.moveTo(8, 0);
                ctx.lineTo(-6, -6);
                ctx.lineTo(-3, 0);
                ctx.lineTo(-6, 6);
                ctx.closePath();
                ctx.lineJoin = 'round';
                ctx.lineWidth = 3;
                ctx.strokeStyle = 'white';
                ctx.stroke();
                ctx.fillStyle = color;
                ctx.fill();
                ctx.restore();
                return head.at;
            }
        }
        function overlay(data) {
            items = data;
            if (!width || !grid) return;
            const ctx = front.getContext('2d');
            ctx.clearRect(0, 0, width, height);
            if (data.plane) {
                line(ctx, data.plane, '#3344a4', 1.6);
                ctx.fillStyle = 'rgba(89,87,196,.26)';
                ctx.fill();
            }
            const hidden = curves(ctx, data.lines || []);
            const marker = data.point && project(normalize(data.point));
            const obscured = marker && behind(marker);
            visibility?.(hidden, obscured);
            if (marker) {
                ctx.save();
                const p = data.point;
                const [a, b] = marker;
                if (!obscured) line(ctx, [p, [p[0], p[1], grid.lo]], '#334158', 1.3, [4, 4]);
                const section = data.lines?.find((item) => item.directed);
                const tip = section && directionArrow(ctx, section.path, marker, section.color);
                const labelX = tip && Math.hypot(tip[0] - a - 14, tip[1] - b + 12) < 18 ? a - 20 : a + 9;
                if (obscured) ctx.globalAlpha = 0.55;
                ctx.beginPath();
                ctx.arc(a, b, 6.5, 0, 7);
                ctx.fillStyle = '#db285d';
                if (!obscured) ctx.fill();
                ctx.strokeStyle = 'white';
                ctx.lineWidth = 2.5;
                ctx.stroke();
                if (obscured) {
                    ctx.strokeStyle = '#db285d';
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                    ctx.strokeStyle = 'white';
                }
                ctx.font = 'bold 15px system-ui';
                ctx.lineWidth = 3;
                ctx.strokeText('P', labelX, b - 7);
                ctx.fillStyle = '#9b1044';
                ctx.fillText('P', labelX, b - 7);
                ctx.restore();
            }
        }
        function draw() {
            if (!grid || !width) return;
            const c = Math.cos(az),
                s = Math.sin(az),
                h = Math.cos(el),
                v = Math.sin(el);
            const scale = zoom * Math.min(width / 3.31, height / 3.05);
            rows = {
                right: [c, s, 0].map((x) => (2 * x * scale) / width),
                up: [-s * v, c * v, h].map((x) => (2 * x * scale) / height),
                eye: [s * h, -c * h, v]
            };
            index = null;
            gpu.draw(rows);
            axes();
            overlay(items);
        }
        let start, frame;
        on('pointerdown', (e) => {
            if (!e.isPrimary || e.button !== 0) {
                start = null;
                return;
            }
            container.setPointerCapture(e.pointerId);
            start = { x: e.clientX, y: e.clientY, az, el };
        });
        on('pointermove', (e) => {
            if (!start || !e.isPrimary) return;
            const dx = e.clientX - start.x,
                dy = e.clientY - start.y;
            if (Math.hypot(dx, dy) > 5) start.drag = true;
            if (!start.drag) return;
            az = start.az + dx * 0.012;
            el = Math.max(0.06, Math.min(1.56, start.el + dy * 0.01));
            if (!frame)
                frame = requestAnimationFrame(() => {
                    frame = null;
                    draw();
                });
        });
        on('pointercancel', () => {
            start = null;
        });
        on('pointerup', (e) => {
            const r = container.getBoundingClientRect();
            if (
                move &&
                grid &&
                start &&
                !start.drag &&
                e.isPrimary &&
                Math.hypot(start.x - e.clientX, start.y - e.clientY) <= 5
            ) {
                const hit = frontAt(e.clientX - r.left, e.clientY - r.top, true);
                if (hit) select(hit);
            }
            start = null;
        });
        on('keydown', (e) => {
            if (e.key === 'ArrowLeft') az -= 0.12;
            else if (e.key === 'ArrowRight') az += 0.12;
            else if (e.key === 'ArrowUp') el = Math.min(1.56, el + 0.1);
            else if (e.key === 'ArrowDown') el = Math.max(0.06, el - 0.1);
            else if (e.key === '+' || e.key === '=') zoom = Math.min(2, zoom * 1.1);
            else if (e.key === '-') zoom = Math.max(0.5, zoom / 1.1);
            else return;
            e.preventDefault();
            draw();
        });
        const resize = new ResizeObserver(() => {
            width = container.clientWidth;
            height = container.clientHeight;
            const ratio = Math.min(2, devicePixelRatio);
            for (const c of [base, canvas, front]) {
                c.width = width * ratio;
                c.height = height * ratio;
                if (c !== canvas) c.getContext('2d').scale(ratio, ratio);
            }
            draw();
        });
        resize.observe(container);
        reset();
        return {
            reset,
            overlay,
            load(data) {
                // Old curves belong to the previous height scale. Projecting
                // them onto a nearly flat mesh can create enormous segments.
                items = {};
                grid = data;
                const {
                    domain: [[a, b], [c, d]],
                    lo,
                    hi
                } = grid;
                normalize = ([x, y, z]) => [
                    (2 * (x - a)) / (b - a) - 1,
                    (2 * (y - c)) / (d - c) - 1,
                    1.48 * ((z - lo) / (hi - lo) - 0.5)
                ];
                mesh = grid.vertices.map(normalize);
                gpu.upload(mesh, grid.triangles);
                draw();
            },
            destroy() {
                cancelAnimationFrame(frame);
                controller.abort();
                resize.disconnect();
                gpu.destroy();
            }
        };
    }
    window.SurfaceView = { color, view, colors };
})();
