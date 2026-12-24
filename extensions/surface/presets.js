// Lesson definitions, deliberately independent of JSXGraph core.
import { mount } from './explorer.js';
import { mount as mountScene } from './scene.js';
import data from './scenes.json' with { type: 'json' };

const fixed = { editable: false, movable: false, controls: [] };
const angle = { label: 'θ', min: 0, max: 360, step: 1, unit: '°', angle: true };
const slider = { label: 'x', min: 0, max: 2, step: 0.05 };
const scenes = {
    explorer: {},
    road: {
        ...fixed,
        expression: 'x^2+y^2',
        formulaLabel: 'x² + y²',
        domain: [
            [-2.2, 2.2],
            [-2.2, 2.2]
        ],
        slider: { ...slider, value: 0.8, unit: ' km' },
        path: (x) => [x, 2 - x],
        level: ({ z }) => z,
        units: 'km²',
        describe: ({ p, z, fmt }, text) =>
            text.readout.replace('{distance}', fmt(Math.sqrt(z))).replace('{squared}', fmt(z)) +
            (p[0] === 1 ? '    ' + text.tangent : '')
    },
    slope: {
        ...fixed,
        expression: 'sin(x*y)',
        formulaLabel: 'sin(xy)',
        domain: [
            [-3, 3],
            [-3, 3]
        ],
        point: [2, -1],
        camera: { azimuth: 1.2, elevation: 0.8 },
        slider: { ...angle, value: 45 },
        overlays: ['direction'],
        linked: 'profile',
        profileRange: [-1, 1]
    },
    saddle: {
        ...fixed,
        expression: 'x^2-y^2',
        formulaLabel: 'x² − y²',
        point: [0, 0],
        slider: { ...angle, value: 0 },
        overlays: ['direction'],
        linked: 'profile',
        describe: (_, text) => text.readout
    },
    plane: {
        ...fixed,
        expression: 'sqrt(9-x^2-y^2)',
        camera: { azimuth: 1.1, elevation: 0.45 },
        formulaLabel() {
            const label = document.createElement('template');
            label.innerHTML = `<math><msqrt><mspace height="0.85em"></mspace><mn>9</mn><mo>−</mo>
                <msup><mi>x</mi><mn>2</mn></msup><mo>−</mo>
                <msup><mi>y</mi><mn>2</mn></msup></msqrt></math>`;
            return label.content;
        },
        domain: [
            [-3, 3],
            [-3, 3]
        ],
        slider: { ...slider, label: 'a', value: 1 },
        path: (a) => [a, a],
        angle: 45,
        linked: 'profile',
        profileRange: [-4, 3],
        overlays: ['plane', 'direction'],
        describe: ({ gradient, fmt }, text) => {
            const slope = gradient[0] + gradient[1];
            return text.readout.replace('{slope}', fmt(slope)).replace('{unit}', fmt(slope / Math.SQRT2));
        }
    },
    level: {
        ...fixed,
        expression: 'x^2+y^2',
        formulaLabel: 'x² + y²',
        point: null,
        slider: { ...slider, label: 'c', value: 1 },
        level: ({ parameter }) => parameter,
        levelPoint: (h) => (h === 0 ? [0, 0] : null),
        describe: ({ parameter, fmt }, text) => text.readout.replace('{radius}', fmt(Math.sqrt(parameter)))
    },
    horizontal: {
        editable: false,
        expression: '(x^2-1)^2+y^2',
        formulaLabel: '(x² − 1)² + y²',
        domain: [
            [-1.5, 1.5],
            [-1.5, 1.5]
        ],
        point: null,
        controls: [],
        clear: true,
        locale: data.scenes.horizontal.locale,
        labels: data.scenes.horizontal.labels
    },
    // U4: critical points of f(x, y), classified by the second-derivative test (FEATURES §8.3).
    critical: {
        expression: 'x^3-3x-y^3+3y',
        domain: [
            [-2, 2],
            [-2, 2]
        ],
        point: [0.5, 0.25],
        controls: ['critical', 'gradient', 'plane'],
        overlays: ['critical'],
        // The slider for a appears only for the examples that use it (Fold family).
        params: [{ name: 'a', min: -1, max: 1, value: 0.5, step: 0.05 }],
        autoParams: true,
        examples: {
            'Two saddles': 'x^3-3x-y^3+3y',
            Hills: '7xy/e^(x^2+y^2)',
            'Egg crate': 'sin(x)cos(y)',
            'Monkey saddle': 'x^3-3xy^2',
            'Flat bowl': 'x^4+y^4',
            'Fold family': 'x^3-3a*x+y^2'
        }
    },
    // U5: extrema of f on the constraint g(x, y) = c with Lagrange multipliers (FEATURES §8.3).
    lagrange: {
        expression: 'xy',
        domain: [
            [-1.6, 1.6],
            [-1.6, 1.6]
        ],
        point: [1, 0],
        constraint: { g: 'x^2+y^2', c: 1, cRange: [0.25, 2], label: 'x² + y² = c' },
        controls: ['constraint', 'levelf', 'gradients', 'extrema'],
        overlays: ['constraint', 'levelf', 'gradients'],
        editable: true,
        movable: true
    }
};

// Scene specs for SurfaceScene (C12). Expressions go through the restricted parser.
const plot3d = {
    box: 'auto',
    boxAspect: 'box',
    camera: { azimuth: -0.55, elevation: 0.52, projection: 'parallel', trackball: true },
    resolution: 'auto',
    zClip: false,
    controls: ['resolution', 'zclip', 'opacity', 'projection'],
    objects: [
        { id: 'S', type: 'graph', z: 'sin(x)*cos(y)', x: [-3, 3], y: [-3, 3], opacity: 1, color: 'ramp' },
        { id: 'L', type: 'levels', of: 'S', levels: 9, on: 'both', color: '#14385c' },
        { id: 'C', type: 'curve', x: 'cos(t)', y: 'sin(t)', z: 't/4-1', t: [0, '4pi'], color: '#a10e48', width: 2.5 },
        { id: 'n', type: 'vector', at: [0, 0, 0], v: [0, 0, 1.2], color: '#16304f' }
    ]
};
const parametric = {
    box: 'auto',
    boxAspect: 'equal',
    camera: { azimuth: -0.55, elevation: 0.52, projection: 'parallel', trackball: true },
    resolution: 'auto',
    zClip: false,
    controls: ['opacity', 'projection'],
    objects: [
        {
            id: 'T',
            type: 'parametric',
            x: '(2+cos(v))*cos(u)',
            y: '(2+cos(v))*sin(u)',
            z: 'sin(v)',
            u: [0, '2pi'],
            v: [0, '2pi'],
            opacity: 0.6,
            resolution: [96, 48]
        },
        { id: 'H', type: 'curve', x: '3cos(t)', y: '3sin(t)', z: 't/12', t: [0, '6pi'], color: '#a10e48', width: 2.5 },
        { id: 'n1', type: 'vector', at: [3, 0, 0], v: [1, 0, 0], color: '#16304f' },
        { id: 'n2', type: 'vector', at: [0, 3, 0], v: [0, 1, 0], color: '#16304f' },
        { id: 'n3', type: 'vector', at: [-1, 0, 0], v: [0, 0, 1], color: '#16304f' }
    ]
};
// CalcPlot3D-style windows (FEATURES §8.2). The common camera unless a preset sets its own.
const camera = { azimuth: -0.55, elevation: 0.52, projection: 'parallel', trackball: true };
// W1: a one-sided surface, two-sided shading, curves across the seam.
const mobius = {
    box: 'auto',
    boxAspect: 'equal',
    zClip: false,
    resolution: 'auto',
    controls: ['resolution', 'opacity', 'projection'],
    camera: { azimuth: -0.9, elevation: 0.62, projection: 'parallel', trackball: true },
    objects: [
        {
            id: 'M',
            type: 'parametric',
            x: '(2+v*cos(u/2))*cos(u)',
            y: '(2+v*cos(u/2))*sin(u)',
            z: 'v*sin(u/2)',
            u: [0, '2pi'],
            v: [-0.8, 0.8],
            resolution: [144, 24],
            color: '#4f7cc4',
            backColor: '#e08a3c',
            seam: 'auto'
        },
        { id: 'edge', type: 'curve', on: 'M', u: 't', v: '0.8', t: [0, '4pi'], color: '#a10e48', width: 2.5 },
        { id: 'mid', type: 'curve', on: 'M', u: 't', v: '0', t: [0, '2pi'], color: '#16304f', width: 2, dash: true },
        { id: 'P', type: 'point', at: { on: 'M', uv: [1, 0.4] }, name: 'P' }
    ]
};
// W2: two graphs in one scene and the curve where they meet.
const intersect = {
    box: [
        [-1.6, 1.6],
        [-1.6, 1.6],
        [0, 2.6]
    ],
    boxAspect: 'box',
    zClip: [0, 2.6],
    resolution: 'auto',
    camera,
    controls: ['opacity', 'zclip', 'projection'],
    objects: [
        { id: 'A', type: 'graph', z: 'x^2+y^2', x: [-1.6, 1.6], y: [-1.6, 1.6], color: '#4f7cc4' },
        { id: 'B', type: 'graph', z: '1+x/2', x: [-1.6, 1.6], y: [-1.6, 1.6], color: '#e08a3c', opacity: 0.85 },
        { id: 'AB', type: 'intersection', of: ['A', 'B'], color: '#a10e48', width: 3 },
        { id: 'P', type: 'point', at: { on: 'A', uv: [0.5, -0.8] }, name: 'P' }
    ]
};
// W3: gradient and normal at a glider, and a small vector set.
const vectors = {
    box: 'auto',
    boxAspect: 'box',
    zClip: false,
    resolution: 'auto',
    camera,
    controls: ['opacity', 'projection'],
    objects: [
        { id: 'S', type: 'graph', z: '1.5exp(-(x^2+y^2)/2)', x: [-2, 2], y: [-2, 2] },
        { id: 'P', type: 'point', at: { on: 'S', uv: [0.6, -0.4] }, name: 'P' },
        { id: 'g', type: 'gradient', of: 'S', at: 'P', position: 'floor', scale: 0.8, name: '∇f' },
        { id: 'n', type: 'normal', of: 'S', at: 'P', length: 0.8, name: 'n' },
        { id: 'a', type: 'vector', at: [-1.5, -1.5, 0.55], v: [1, 0.5, 0], color: '#4aa36c', name: 'a' },
        { id: 'b', type: 'vector', at: [-1.5, -1.5, 0.55], v: [0.2, 1, 0.4], color: '#9467bd', name: 'b' },
        { id: 'axb', type: 'vector', at: [-1.5, -1.5, 0.55], v: [0.2, -0.4, 0.9], color: '#8c8c3a', name: 'a×b' }
    ]
};
// U1: a parameter slider with Play.
const wave = {
    box: [
        [-3, 3],
        [-3, 3],
        [-2, 2]
    ],
    boxAspect: 'box',
    zClip: false,
    resolution: 'auto',
    camera,
    controls: ['resolution', 'projection'],
    params: [{ name: 'a', min: 0, max: 2, value: 1, step: 0.05, label: 'a', animate: { mode: 'bounce', period: 4 } }],
    objects: [
        { id: 'S', type: 'graph', z: 'a*sin(x)*cos(y)', x: [-3, 3], y: [-3, 3], colorRange: [-2, 2] },
        // Fixed heights (not a count, whose nice step changes with a): as a changes, the floor
        // curves sin x cos y = level/a move, and levels above |a| disappear (SITE-2).
        { id: 'L', type: 'levels', of: 'S', levels: [-1.5, -1, -0.5, 0, 0.5, 1, 1.5], on: 'floor' }
    ]
};
// U2: spherical, cylindrical and x = f(y, z), y = f(x, z) graphs.
const coordinates = {
    box: [
        [-2.5, 2.5],
        [-2.5, 2.5],
        [-1.5, 2]
    ],
    boxAspect: 'equal',
    zClip: false,
    resolution: 'auto',
    camera,
    controls: ['opacity', 'projection'],
    objects: [
        {
            id: 'ball',
            type: 'spherical',
            rho: '0.9+0.12sin(4theta)sin(3phi)',
            theta: [0, '2pi'],
            phi: [0, 'pi'],
            resolution: [96, 48]
        },
        { id: 'dish', type: 'cylindrical', z: '-1.4+0.12r^2+0.08r*cos(3theta)', r: [0.3, 2.2], theta: [0, '2pi'] },
        { id: 'wx', type: 'graph', axis: 'x', x: '2.4+0.1sin(2y)cos(2z)', y: [-2.2, 2.2], z: [-1.4, 1.8] },
        { id: 'wy', type: 'graph', axis: 'y', y: '2.4+0.1cos(2x)sin(2z)', x: [-2.2, 2.2], z: [-1.4, 1.8], opacity: 0.7 }
    ]
};
// U3: a plane by point and normal, a line by point and direction, and the trace curve.
const planes = {
    box: [
        [-2, 2],
        [-2, 2],
        [-1, 4]
    ],
    boxAspect: 'box',
    zClip: [-1, 4],
    resolution: 'auto',
    camera,
    controls: ['opacity', 'zclip', 'projection'],
    objects: [
        { id: 'S', type: 'graph', z: '4-x^2-y^2', x: [-2, 2], y: [-2, 2], color: '#4f7cc4' },
        { id: 'Pi', type: 'plane', point: [0, 0, 2], normal: [1, 1, 2], color: '#e08a3c', opacity: 0.6 },
        { id: 'T', type: 'intersection', of: ['S', 'Pi'], color: '#a10e48', width: 3 },
        { id: 'Q', type: 'point', at: [0.5, 0.5, 1.5], name: 'Q' },
        { id: 'nl', type: 'line', point: [0.5, 0.5, 1.5], direction: [1, 1, 2], color: '#16304f', dash: true }
    ]
};
// U6: a space curve with its moving Frenet frame, osculating circle and κ/τ readout.
const frenet = {
    box: [
        [-1, 3],
        [-2, 2],
        [-2.5, 2.5]
    ],
    boxAspect: 'equal',
    zClip: false,
    resolution: 'auto',
    camera,
    controls: ['projection'],
    params: [{ name: 's', min: 0, max: '4pi', value: 1, step: 0.01, label: 't', animate: { mode: 'loop', period: 16 } }],
    objects: [
        { id: 'C', type: 'curve', x: '1+cos(t)', y: 'sin(t)', z: '2sin(t/2)', t: [0, '4pi'], color: '#a10e48', width: 2.5 },
        { id: 'F', type: 'frame', of: 'C', at: 's', length: 0.7 }
    ]
};
const sceneSpecs = { plot3d, parametric, mobius, intersect, vectors, wave, coordinates, planes, frenet };
const MAX_SPEC = 8192;

function number(attrs, key) {
    const value = Number(attrs[key]);
    if (!String(attrs[key]).trim() || !Number.isFinite(value))
        throw Error('Expected a finite number for ' + key + '.');
    return value;
}

function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
}

// The UI strings of a language other than English (scenes.json `labels`), or null.
function labelsFor(lang) {
    const all = data.labels ?? {};
    return typeof lang === 'string' && lang !== 'en' && hasOwn(all, lang) ? all[lang] : null;
}

// Resolve a lesson name and Quarto attributes to explorer or scene options.
// Pure. Unknown names fall back to the default explorer. `attrs.lang` (from the Quarto block or
// document) selects the translated UI strings of scenes.json `labels` (fix c); the preset's own
// labels win. For scene specs with `params`, an attribute named like a parameter sets its
// initial value (the scene clamps and snaps it to the slider).
export function lessonOptions(name, attrs = {}) {
    const lang = attrs.lang,
        labels = labelsFor(lang);
    if (hasOwn(sceneSpecs, name)) {
        let spec = structuredClone(sceneSpecs[name]);
        if (name === 'plot3d' && attrs.spec != null && String(attrs.spec).trim()) {
            const text = String(attrs.spec);
            if (text.length > MAX_SPEC) throw Error('The spec attribute is limited to 8 KB.');
            try {
                spec = JSON.parse(text);
            } catch (e) {
                throw Error('The spec attribute is not valid JSON: ' + e.message);
            }
            if (!spec || typeof spec !== 'object' || Array.isArray(spec))
                throw Error('The spec attribute must be a JSON object.');
        }
        if (Array.isArray(spec.params))
            spec.params = spec.params.map((p) =>
                p && typeof p.name === 'string' && hasOwn(attrs, p.name) && attrs[p.name] != null
                    ? { ...p, value: number(attrs, p.name) }
                    : p
            );
        if (labels) {
            spec.locale = lang;
            spec.labels = { ...labels, ...(spec.labels && typeof spec.labels === 'object' ? spec.labels : {}) };
        }
        return { kind: 'scene', options: spec };
    }
    const options = { ...(hasOwn(scenes, name) ? scenes[name] : undefined) };
    if (options.describe) {
        const lesson = data.scenes[name], describe = options.describe;
        const text = labels ? { ...lesson, ...lesson.i18n?.[lang] } : lesson;
        options.describe = (values) => describe(values, text);
    }
    if (labels) {
        options.locale ??= lang;
        options.labels = { ...labels, ...options.labels };
    }
    if (options.slider) {
        const s = options.slider,
            k = s.angle ? 'angle' : s.label;
        if (attrs[k] != null) {
            let value = number(attrs, k);
            if (s.angle && (value < 0 || value > 360)) value = ((value % 360) + 360) % 360;
            options.slider = { ...s, value };
        }
    }
    if (name === 'explorer') {
        if (attrs.expression) options.expression = attrs.expression;
        if (attrs.overlays) options.overlays = attrs.overlays.split(',').map((name) => name.trim());
        if (attrs.angle != null) options.angle = number(attrs, 'angle') % 360;
        if ((attrs.x == null) !== (attrs.y == null))
            throw Error('Provide both x and y for the initial point.');
        if (attrs.x != null) options.point = [number(attrs, 'x'), number(attrs, 'y')];
    }
    return { kind: 'explorer', options };
}

export function mountSurfaceLesson(node, name, attrs = {}) {
    const { kind, options } = lessonOptions(name, attrs);
    return kind === 'scene' ? mountScene(node, options) : mount(node, options);
}

export const sceneNames = [...Object.keys(scenes), ...Object.keys(sceneSpecs)];
