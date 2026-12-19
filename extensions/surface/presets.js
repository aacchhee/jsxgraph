// Lesson definitions, deliberately independent of JSXGraph core.
(function () {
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
            locale: 'nb',
            labels: {
                'Choose a point in either plot or enter coordinates.': 'Velg et punkt for å svare.',
                'Press Enter or Set point to apply these coordinates.':
                    'Trykk Enter eller Velg punkt for å bruke koordinatene.',
                'Choose a point in the domain with a finite height.':
                    'Velg et punkt i området der funksjonen har en endelig verdi.',
                'Surface. Arrow keys rotate. Plus and minus zoom.':
                    'Flate. Bruk piltastene til å rotere og pluss og minus til å zoome.',
                'The surface needs WebGL 2. Enable graphics acceleration.':
                    'Flaten krever WebGL 2. Slå på grafikkakselerasjon.',
                Height: 'Høyde',
                Surface: 'Flate',
                'Reset view': 'Tilbakestill visning',
                Clear: 'Fjern valg',
                'Set point': 'Velg punkt',
                'Contour map': 'Nivåkurvekart',
                'Point P': 'Punkt P',
                'Drag to rotate · Tap to select': 'Dra for å rotere · Trykk for å velge',
                'P is hidden · Drag to rotate': 'P er skjult · Dra for å rotere',
                'Drag or tap to select': 'Dra eller trykk for å velge'
            }
        }
    };
    window.mountSurfaceLesson = function (node, name, attrs = {}) {
        const options = { ...scenes[name] };
        const number = (key) => {
            const value = Number(attrs[key]);
            if (!String(attrs[key]).trim() || !Number.isFinite(value))
                throw Error('Expected a finite number for ' + key + '.');
            return value;
        };
        if (options.slider) {
            const s = options.slider,
                k = s.angle ? 'angle' : s.label;
            if (attrs[k] != null) {
                let value = number(k);
                if (s.angle && (value < 0 || value > 360)) value = ((value % 360) + 360) % 360;
                options.slider = { ...s, value };
            }
        }
        if (name === 'explorer') {
            if (attrs.expression) options.expression = attrs.expression;
            if (attrs.overlays) options.overlays = attrs.overlays.split(',').map((name) => name.trim());
            if (attrs.angle != null) options.angle = number('angle') % 360;
            if ((attrs.x == null) !== (attrs.y == null))
                throw Error('Provide both x and y for the initial point.');
            if (attrs.x != null) options.point = [number('x'), number('y')];
        }
        return SurfaceExplorer.mount(node, options);
    };
})();
