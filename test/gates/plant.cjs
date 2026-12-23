// Copies of the unminified core, each with one planted change, for gate G2. No build is needed.
//   node plant.cjs <built checkout> <new folder>
//   node scenes.cjs --base <new folder>/same --head <new folder>/colour --core jsxgraphsrc.js --calls 1 --only 3d/sphere3d.js
// Expected: colour and node change the text, call changes only the list of calls, number changes only ids.
const fs = require('fs'),
    path = require('path');
const root = path.resolve(process.argv[2]),
    out = path.resolve(process.argv[3]),
    src = fs.readFileSync(root + '/distrib/jsxgraphsrc.js', 'utf8');
const put = (name, text) => {
    if (name !== 'same' && text === src) throw Error(name + ': the place was not found');
    fs.mkdirSync(`${out}/${name}/distrib`, { recursive: true });
    fs.writeFileSync(`${out}/${name}/distrib/jsxgraphsrc.js`, text);
    fs.copyFileSync(root + '/distrib/jsxgraph.css', `${out}/${name}/distrib/jsxgraph.css`);
    for (const d of ['src', 'examples'])
        if (!fs.existsSync(`${out}/${name}/${d}`)) fs.symlinkSync(`${root}/${d}`, `${out}/${name}/${d}`);
};
const at = (i, text) => {
    if (i < 0) throw Error('the place was not found');
    return src.slice(0, i) + text + src.slice(i);
};
put('same', src);
put(
    'colour',
    src.replace(
        "gradient: 'radial',\n        gradientSecondColor: '#00ff80',",
        "gradient: 'radial',\n        gradientSecondColor: '#00ff81',"
    )
);
put(
    'call',
    at(
        src.indexOf('            return this;\n', src.indexOf('updateElements: function (drag) {')),
        '            this.renderer.suspendRedraw(this); this.renderer.unsuspendRedraw();\n'
    )
);
const head = 'appendChildPrim: function (node, level) {\n',
    svg = [...src.matchAll(/appendChildPrim: function \(node, level\) \{\n/g)]
        .map((m) => m.index + head.length)
        .find((p) => /this\.layer\[level\]/.test(src.slice(p, p + 900)));
put(
    'node',
    at(svg ?? -1, '            this.__n = (this.__n || 0) + 1; if (this.__n === 12) { return node; }\n')
);
put('number', src.replace('this.numObjects = 0;', 'this.numObjects = 1;'));
