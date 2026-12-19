// These examples load only the ordinary JSXGraph runtime and board helper.
window.mountTimeLesson = function (root, name, attrs = {}) {
    const clock = name === 'clock',
        end = clock ? 5 : 2 * Math.PI;
    root.className = 'sx';
    root.innerHTML = '<div class="sx-pair"></div><div class="sx-controls"></div>';
    const plots = (
        clock ? ['Signal · t', 'Shifted signal · t − a'] : ['Voltage · V(t)', 'Phase · (V, I)']
    ).map((title, i) => {
        const section = document.createElement('section');
        section.innerHTML = '<h3>' + title + '</h3><div class="sx-map"><div></div></div>';
        root.firstChild.append(section);
        const g = LinkedBoards.board(
            section.querySelector('.sx-map div'),
            clock ? [-1.2, 5.5, 5, -1] : [-1, 7, 7, -1.5]
        );
        g.replace('axes', ({ make }) => {
            make(
                'axis',
                [
                    [0, 0],
                    [1, 0]
                ],
                { name: clock || !i ? 't' : 'V', withLabel: true }
            );
            make(
                'axis',
                [
                    [0, 0],
                    [0, 1]
                ],
                { name: clock ? 'z' : i ? 'I' : 'V', withLabel: true }
            );
        });
        return g;
    });
    const inputs = {};
    for (const key of clock ? ['a', 't'] : ['t']) {
        const label = document.createElement('label');
        label.className = 'sx-slide';
        label.innerHTML = key + '<input type="range" step="0.01" min="0"><output></output>';
        root.lastChild.append(label);
        const el = (inputs[key] = label.querySelector('input'));
        if (!clock) el.step = end / 1000;
        el.max = key === 'a' ? 3.99 : end;
        el.value = attrs[key] ?? (key === 'a' ? 1 : 2);
        el.oninput = draw;
    }
    const live = document.createElement('output');
    root.lastChild.append(live);
    function draw() {
        for (const el of Object.values(inputs)) el.nextSibling.value = (+el.value).toFixed(2);
        const t = +inputs.t.value,
            a = +inputs.a?.value;
        const voltage = (x) => 5 - 5 * Math.exp(-x) * (Math.sin(x) + Math.cos(x));
        const current = (x) => 10 * Math.exp(-x) * Math.sin(x);
        const values = [];
        plots.forEach((plot, i) =>
            plot.replace('signal', ({ curve, point }) => {
                if (clock) {
                    const offset = i ? a : 0;
                    const v = t >= a && t < 4 ? t - offset : 0;
                    curve(
                        [[-1, 0], [a, 0], null, [a, a - offset], [4, 4 - offset], null, [4, 0], [5, 0]],
                        '#077479',
                        3
                    );
                    const ring = { strokeColor: '#077479', fillColor: 'white', size: 3 };
                    point([a, 0], ring);
                    point([4, 4 - offset], ring);
                    point([a, a - offset], { ...ring, fillColor: '#077479' });
                    point([4, 0], { ...ring, fillColor: '#077479' });
                    point([t, v]);
                    values.push(v);
                } else {
                    const xy = (x) => (i ? [voltage(x), current(x)] : [x, voltage(x)]);
                    curve(
                        Array.from({ length: 251 }, (_, j) => xy((end * j) / 250)),
                        '#077479',
                        3
                    );
                    point(xy(t));
                    values.push(xy(t)[1]);
                }
            })
        );
        live.value =
            (clock ? 'Signals' : '(V, I)') + ' = (' + values.map((v) => v.toFixed(2)).join(', ') + ')';
    }
    draw();
    return {
        destroy() {
            plots.forEach((g) => g.destroy());
            root.replaceChildren();
        }
    };
};
