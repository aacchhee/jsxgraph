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
        describe: ({ p, z, fmt }) =>
            'Road  y = 2 − x    Distance = ' +
            fmt(Math.sqrt(z)) +
            ' km    Squared distance = ' +
            fmt(z) +
            ' km²' +
            (p[0] === 1 ? '    The circle touches the road.' : '')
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
        describe: () => 'z(t) = t² cos(2θ)'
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
        describe: ({ gradient, fmt }) =>
            'Diagonal parameter slope ≈ ' +
            fmt(gradient[0] + gradient[1]) +
            '    Unit slope ≈ ' +
            fmt((gradient[0] + gradient[1]) / Math.SQRT2)
    },
    level: {
        ...fixed,
        expression: 'x^2+y^2',
        formulaLabel: 'x² + y²',
        point: null,
        slider: { ...slider, label: 'c', value: 1 },
        level: ({ parameter }) => parameter,
        levelPoint: (h) => (h === 0 ? [0, 0] : null),
        describe: ({ parameter, fmt }) => 'Radius = ' + fmt(Math.sqrt(parameter))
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
const sceneSpecs = { plot3d, parametric };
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

// Resolve a lesson name and Quarto attributes to explorer or scene options.
// Pure. Unknown names fall back to the default explorer.
export function lessonOptions(name, attrs = {}) {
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
        return { kind: 'scene', options: spec };
    }
    const options = { ...(hasOwn(scenes, name) ? scenes[name] : undefined) };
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
