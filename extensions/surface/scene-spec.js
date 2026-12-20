// Pure scene spec validation and compilation for SurfaceScene (C12). Owner WP6.
//
// normalizeSpec(spec, {parse}) checks a JSON scene spec, fills in the defaults and compiles every
// expression with the restricted parser of math.js (injected, so this module stays pure). It
// never throws for a bad spec: the answer is {ok, spec, errors: [{path, message}]}, and `spec` is
// null unless `ok`. Paths read like `objects[2].z`.

export const OBJECT_TYPES = ['graph', 'parametric', 'curve', 'vector', 'point', 'levels'];
export const CONTROLS = ['resolution', 'zclip', 'opacity', 'projection'];
export const MAX_RESOLUTION = 250;
export const MAX_OBJECTS = 32;
const BOX_ASPECT = [1, 1, 0.74];
const CAMERA = { azimuth: -0.55, elevation: 0.52, projection: 'parallel', trackball: true };
const COLORS = { curve: '#a10e48', vector: '#16304f', point: '#db285d', levels: '#14385c' };
const VARIABLES = { graph: ['x', 'y'], parametric: ['u', 'v'], curve: ['t'] };
const ID = /^[A-Za-z_][\w-]{0,63}$/;
// CSS colours: names, hex, rgb()/hsl() forms. No url(), no expressions.
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|(rgb|rgba|hsl|hsla)\([\d\s.,%/+-]{1,60}\))$/i;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (names) => names.slice(0, -1).join(', ') + ' or ' + names.at(-1);

/**
 * @param {object} spec  the author's spec (JSON)
 * @param {{parse: Function}} options  math.parse
 * @returns {{ok: boolean, spec: object|null, errors: Array<{path: string, message: string}>}}
 */
export function normalizeSpec(spec, { parse } = {}) {
    if (typeof parse !== 'function') throw Error('normalizeSpec needs the expression parser.');
    const errors = [];
    const fail = (path, message) => {
        errors.push({ path, message });
        return undefined;
    };

    // A number, or a constant expression such as '2pi' or 'sqrt(2)/2'.
    function constant(value, path) {
        if (typeof value === 'number') return Number.isFinite(value) ? value : fail(path, 'Use a finite number.');
        if (typeof value === 'string' && value.trim()) {
            let f;
            try {
                // No variable is meant: an expression that uses q evaluates to NaN.
                f = parse(value, { variables: ['q'] }).f;
            } catch (e) {
                return fail(path, e.message);
            }
            const v = f(NaN);
            return Number.isFinite(v) ? v : fail(path, 'Use a number or a constant expression such as 2pi.');
        }
        return fail(path, 'Use a number or a constant expression such as 2pi.');
    }
    function range(value, path) {
        if (!Array.isArray(value) || value.length !== 2) return fail(path, 'Use a range [a, b].');
        const a = constant(value[0], path + '[0]'),
            b = constant(value[1], path + '[1]');
        if (a === undefined || b === undefined) return undefined;
        return a < b ? [a, b] : fail(path, 'Use a range [a, b] with a < b.');
    }
    function triple(value, path) {
        if (!Array.isArray(value) || value.length !== 3) return fail(path, 'Use three numbers [x, y, z].');
        const out = value.map((v, k) => constant(v, path + '[' + k + ']'));
        return out.every((v) => v !== undefined) ? out : undefined;
    }
    function expression(value, variables, path) {
        if (typeof value === 'number' && Number.isFinite(value)) value = String(value);
        if (typeof value !== 'string' || !value.trim())
            return fail(path, 'Use an expression in ' + variables.join(' and ') + '.');
        try {
            const { f, text } = parse(value, { variables });
            return { f, text, source: value };
        } catch (e) {
            return fail(path, e.message);
        }
    }
    function resolution(value, path, { pair = false } = {}) {
        const one = (v, p) => {
            if (typeof v === 'string' && v.trim()) v = Number(v);
            if (typeof v !== 'number' || !Number.isFinite(v) || v < 2) return fail(p, "Use 'auto' or a number of steps ≥ 2.");
            return Math.min(MAX_RESOLUTION, Math.round(v));
        };
        if (value === 'auto') return 'auto';
        if (pair && Array.isArray(value)) {
            if (value.length !== 2) return fail(path, 'Use [nu, nv].');
            const out = value.map((v, k) => one(v, path + '[' + k + ']'));
            return out.every((v) => v !== undefined) ? out : undefined;
        }
        return one(value, path);
    }
    function opacity(value, path) {
        if (value === undefined) return 1;
        if (typeof value !== 'number' || !(value >= 0 && value <= 1)) return fail(path, 'Use an opacity between 0 and 1.');
        return value;
    }
    function color(value, path, fallback, { ramp = false } = {}) {
        if (value === undefined) return fallback;
        if (ramp && value === 'ramp') return 'ramp';
        if (typeof value === 'string' && COLOR.test(value.trim())) return value.trim();
        return fail(path, ramp ? "Use 'ramp' or a CSS colour." : 'Use a CSS colour.');
    }
    function unknownKeys(object, allowed, path) {
        for (const key of Object.keys(object))
            if (!allowed.includes(key)) fail(path ? path + '.' + key : key, 'Unknown property “' + key + '”.');
    }

    if (!isObject(spec)) {
        fail('', 'The scene spec must be an object.');
        return { ok: false, spec: null, errors };
    }
    unknownKeys(
        spec,
        ['box', 'boxAspect', 'camera', 'resolution', 'zClip', 'controls', 'locale', 'labels', 'objects'],
        ''
    );

    // ------------------------------------------------------------------ scene settings
    let box = 'auto';
    if (spec.box !== undefined && spec.box !== 'auto') {
        if (!Array.isArray(spec.box) || spec.box.length !== 3) fail('box', "Use 'auto' or [[x0, x1], [y0, y1], [z0, z1]].");
        else {
            const r = spec.box.map((v, k) => range(v, 'box[' + k + ']'));
            box = r.every(Boolean) ? r : undefined;
        }
    }
    let boxAspect = BOX_ASPECT.slice();
    if (spec.boxAspect === 'equal') boxAspect = 'equal';
    else if (Array.isArray(spec.boxAspect)) {
        const a = spec.boxAspect;
        if (a.length !== 3 || !a.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0))
            fail('boxAspect', 'Use three positive numbers [ax, ay, az].');
        else boxAspect = a.slice();
    } else if (spec.boxAspect !== undefined && spec.boxAspect !== 'box')
        fail('boxAspect', "Use 'box', 'equal' or [ax, ay, az].");

    const camera = { ...CAMERA };
    if (spec.camera !== undefined) {
        if (!isObject(spec.camera)) fail('camera', 'Use an object {azimuth, elevation, projection, trackball}.');
        else {
            const c = spec.camera;
            unknownKeys(c, ['azimuth', 'elevation', 'projection', 'trackball', 'zoom'], 'camera');
            for (const key of ['azimuth', 'elevation']) {
                if (c[key] === undefined) continue;
                const v = constant(c[key], 'camera.' + key);
                if (v !== undefined) camera[key] = v;
            }
            camera.elevation = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, camera.elevation));
            if (c.zoom !== undefined) {
                if (typeof c.zoom !== 'number' || !(c.zoom > 0)) fail('camera.zoom', 'Use a positive number.');
                else camera.zoom = Math.max(0.5, Math.min(2, c.zoom));
            }
            if (c.projection !== undefined) {
                if (c.projection !== 'parallel' && c.projection !== 'central')
                    fail('camera.projection', "Use 'parallel' or 'central'.");
                else camera.projection = c.projection;
            }
            if (c.trackball !== undefined) {
                if (typeof c.trackball !== 'boolean') fail('camera.trackball', 'Use true or false.');
                else camera.trackball = c.trackball;
            }
        }
    }
    const sceneResolution = spec.resolution === undefined ? 'auto' : resolution(spec.resolution, 'resolution');

    let zClip = false;
    if (spec.zClip === 'auto') zClip = 'auto';
    else if (Array.isArray(spec.zClip)) zClip = range(spec.zClip, 'zClip');
    else if (spec.zClip !== undefined && spec.zClip !== false) fail('zClip', "Use false, 'auto' or [lo, hi].");

    let controls = [];
    if (spec.controls !== undefined) {
        if (!Array.isArray(spec.controls)) fail('controls', 'Use a list of ' + list(CONTROLS) + '.');
        else
            spec.controls.forEach((c, k) => {
                const name = typeof c === 'string' ? c.toLowerCase() : c;
                if (!CONTROLS.includes(name)) fail('controls[' + k + ']', 'Unknown control “' + c + '”. Use ' + list(CONTROLS) + '.');
                else if (!controls.includes(name)) controls.push(name);
            });
    }
    let locale = 'en';
    if (spec.locale !== undefined) {
        if (typeof spec.locale !== 'string' || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(spec.locale))
            fail('locale', 'Use a language tag such as en or nb.');
        else locale = spec.locale;
    }
    let labels = {};
    if (spec.labels !== undefined) {
        if (!isObject(spec.labels) || !Object.values(spec.labels).every((v) => typeof v === 'string'))
            fail('labels', 'Use an object of strings.');
        else labels = { ...spec.labels };
    }

    // ------------------------------------------------------------------ objects
    const objects = [],
        refs = [];
    if (!Array.isArray(spec.objects) || !spec.objects.length) fail('objects', 'Add at least one object.');
    else if (spec.objects.length > MAX_OBJECTS) fail('objects', 'Use at most ' + MAX_OBJECTS + ' objects.');
    else {
        const ids = new Map();
        spec.objects.forEach((o, i) => {
            const path = 'objects[' + i + ']';
            if (!isObject(o)) return fail(path, 'Each object must be an object.');
            if (!OBJECT_TYPES.includes(o.type))
                return fail(path + '.type', 'Unknown object type “' + o.type + '”. Use ' + list(OBJECT_TYPES) + '.');
            let id = o.id;
            if (id === undefined) id = o.type + (i + 1);
            else if (typeof id !== 'string' || !ID.test(id)) {
                fail(path + '.id', 'Use an id of letters, digits, _ and -, starting with a letter.');
                id = undefined;
            } else if (ids.has(id)) {
                fail(path + '.id', 'The id “' + id + '” is used twice.');
                id = undefined;
            }
            if (id !== undefined) ids.set(id, o.type);
            const out = compile(o, path);
            if (out && id !== undefined) objects.push({ id, type: o.type, ...out });
        });
        // References (levels.of, point.at.on) must name a surface of this scene.
        for (const [ref, path] of refs) {
            const type = ids.get(ref);
            if (type === undefined) fail(path, 'No object with id “' + ref + '”.');
            else if (type !== 'graph' && type !== 'parametric') fail(path, 'The object “' + ref + '” is not a surface.');
        }
    }

    function compile(o, path) {
        const common = ['id', 'type'];
        switch (o.type) {
            case 'graph': {
                unknownKeys(o, [...common, 'z', 'x', 'y', 'opacity', 'color', 'resolution'], path);
                const z = expression(o.z, VARIABLES.graph, path + '.z'),
                    x = range(o.x ?? [-2, 2], path + '.x'),
                    y = range(o.y ?? [-2, 2], path + '.y');
                return {
                    z,
                    x,
                    y,
                    opacity: opacity(o.opacity, path + '.opacity'),
                    color: color(o.color, path + '.color', 'ramp', { ramp: true }),
                    resolution: o.resolution === undefined ? null : resolution(o.resolution, path + '.resolution', { pair: true })
                };
            }
            case 'parametric': {
                unknownKeys(o, [...common, 'x', 'y', 'z', 'u', 'v', 'opacity', 'color', 'resolution'], path);
                return {
                    x: expression(o.x, VARIABLES.parametric, path + '.x'),
                    y: expression(o.y, VARIABLES.parametric, path + '.y'),
                    z: expression(o.z, VARIABLES.parametric, path + '.z'),
                    u: range(o.u, path + '.u'),
                    v: range(o.v, path + '.v'),
                    opacity: opacity(o.opacity, path + '.opacity'),
                    color: color(o.color, path + '.color', 'ramp', { ramp: true }),
                    resolution: o.resolution === undefined ? null : resolution(o.resolution, path + '.resolution', { pair: true })
                };
            }
            case 'curve': {
                unknownKeys(o, [...common, 'x', 'y', 'z', 't', 'color', 'width', 'dash'], path);
                let dash = 0;
                if (o.dash === true) dash = [6, 4];
                else if (Array.isArray(o.dash) && o.dash.length === 2 && o.dash.every((v) => typeof v === 'number' && v > 0))
                    dash = o.dash.slice();
                else if (o.dash !== undefined && o.dash !== false && o.dash !== 0)
                    fail(path + '.dash', 'Use true, false or [on, off] in px.');
                let width = 2;
                if (o.width !== undefined) {
                    if (typeof o.width !== 'number' || !(o.width > 0 && o.width <= 20)) fail(path + '.width', 'Use a width between 0 and 20.');
                    else width = o.width;
                }
                return {
                    x: expression(o.x, VARIABLES.curve, path + '.x'),
                    y: expression(o.y, VARIABLES.curve, path + '.y'),
                    z: expression(o.z, VARIABLES.curve, path + '.z'),
                    t: range(o.t, path + '.t'),
                    color: color(o.color, path + '.color', COLORS.curve),
                    width,
                    dash
                };
            }
            case 'vector': {
                unknownKeys(o, [...common, 'at', 'v', 'color'], path);
                return {
                    at: o.at === undefined ? [0, 0, 0] : triple(o.at, path + '.at'),
                    v: triple(o.v, path + '.v'),
                    color: color(o.color, path + '.color', COLORS.vector)
                };
            }
            case 'point': {
                unknownKeys(o, [...common, 'at', 'name', 'color'], path);
                let name = '';
                if (o.name !== undefined) {
                    if (typeof o.name !== 'string' || o.name.length > 32) fail(path + '.name', 'Use a short name.');
                    else name = o.name;
                }
                const c = color(o.color, path + '.color', COLORS.point);
                if (isObject(o.at)) {
                    unknownKeys(o.at, ['on', 'uv'], path + '.at');
                    if (typeof o.at.on !== 'string') return fail(path + '.at.on', 'Name the surface the point lies on.');
                    let uv = null;
                    if (o.at.uv !== undefined) {
                        if (!Array.isArray(o.at.uv) || o.at.uv.length !== 2) fail(path + '.at.uv', 'Use [u, v].');
                        else uv = o.at.uv.map((v, k) => constant(v, path + '.at.uv[' + k + ']'));
                    }
                    refs.push([o.at.on, path + '.at.on']);
                    return { on: o.at.on, uv, name, color: c };
                }
                return { at: triple(o.at, path + '.at'), name, color: c };
            }
            case 'levels': {
                unknownKeys(o, [...common, 'of', 'levels', 'on', 'color'], path);
                if (typeof o.of !== 'string') fail(path + '.of', 'Name the surface whose levels are drawn.');
                else refs.push([o.of, path + '.of']);
                let levels = 12;
                if (Array.isArray(o.levels)) {
                    const v = o.levels.map((x, k) => constant(x, path + '.levels[' + k + ']'));
                    if (!v.length || v.length > 64) fail(path + '.levels', 'Use 1 to 64 levels.');
                    else levels = v.slice().sort((a, b) => a - b);
                } else if (o.levels !== undefined) {
                    if (typeof o.levels !== 'number' || !(o.levels >= 1 && o.levels <= 64))
                        fail(path + '.levels', 'Use a number of levels between 1 and 64 or a list of heights.');
                    else levels = Math.round(o.levels);
                }
                let on = 'surface';
                if (o.on !== undefined) {
                    if (!['surface', 'floor', 'both'].includes(o.on)) fail(path + '.on', "Use 'surface', 'floor' or 'both'.");
                    else on = o.on;
                }
                return { of: o.of, levels, on, color: color(o.color, path + '.color', COLORS.levels, { ramp: true }) };
            }
        }
        return undefined;
    }

    if (errors.length) return { ok: false, spec: null, errors };
    return {
        ok: true,
        spec: { box, boxAspect, camera, resolution: sceneResolution, zClip, controls, locale, labels, objects },
        errors
    };
}
