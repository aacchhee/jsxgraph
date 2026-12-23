// Count changes between committed trees. Keep test fixtures separate from production code.
const fs = require('node:fs'),
    path = require('node:path');
const { execFileSync } = require('node:child_process');

function metrics(base, head) {
    const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    const old = git(base, 'rev-parse', 'HEAD'),
        current = git(head, 'rev-parse', 'HEAD');
    const totals = {};
    for (const name of ['core', 'extension', 'tests', 'other'])
        totals[name] = { files: 0, added: 0, removed: 0 };
    for (const entry of git(head, 'diff', '--numstat', '--no-renames', old, current)
        .split('\n')
        .filter(Boolean)) {
        const [add, del, file] = entry.split('\t');
        const group = /(^|\/)test\//.test(file)
            ? 'tests'
            : file.startsWith('src/')
              ? 'core'
              : file.startsWith('extensions/')
                ? 'extension'
                : 'other';
        totals[group].files++;
        totals[group].added += Number(add) || 0;
        totals[group].removed += Number(del) || 0;
    }
    const bytes = (dir) => fs.statSync(path.join(dir, 'distrib', 'jsxgraphcore.js')).size;
    return {
        base: old,
        head: current,
        totals,
        coreBytes: [bytes(base), bytes(head)],
        dependencies: dependencies(head)
    };
}

// References to implementation details, including the typed pixel fields that
// the projection uses. This is a source inventory, not a claim of reachability.
// Restrict ambiguous member names to their core receivers.
function dependencies(root) {
    const { createRequire } = require('node:module');
    const parser = createRequire(require.resolve('eslint'))('espree');
    const dir = path.join(root, 'extensions/surface'),
        found = {};
    const fields = new Set(
        (
            'matrix3D matrix3DRot matrix3DRotShift viewPortTransform projectionType llftCorner ' +
            'getCameraDistance defaultAxes x_internalkeydown _trackball bank_slide angles ' +
            '_change3DView pointerUpHandler keyDownHandler isSuspendedUpdate inUpdate ' +
            'svgRoot resolveShortcuts copyPrototypeMethods element2D ' +
            'element3d _set fullUpdate endpoints getPointCoords unitX unitY canvasWidth canvasHeight'
        ).split(' ')
    );
    function file(name) {
        const code = fs.readFileSync(path.join(dir, name), 'utf8');
        const tree = parser.parse(code, { ecmaVersion: 'latest', sourceType: 'module', loc: true });
        function walk(node) {
            if (!node || !node.type) return;
            const key =
                node.type === 'MemberExpression'
                    ? node.property
                    : node.type === 'Property'
                      ? node.key
                      : null;
            if (key) {
                const k = key.name || key.value;
                const obj = node.object ? code.slice(node.object.start, node.object.end) : '';
                const member =
                    fields.has(k) ||
                    (k === 'updateRenderer' && /\bboard$/.test(obj)) ||
                    (/^(size|objects|elementsByName)$/.test(k) && /\bview$/.test(obj)) ||
                    (/^(renderer|origin)$/.test(k) && /\b(board|b)$/.test(obj)) ||
                    (k === 'layer' && /\b(renderer|r)$/.test(obj)) ||
                    (k === 'points' && /\b(el|curve)$/.test(obj));
                if (member) {
                    const refs = (found[k] ??= {});
                    (refs[name] ??= []).push(key.loc.start.line);
                }
            }
            for (const child of Object.values(node)) {
                if (Array.isArray(child)) child.forEach(walk);
                else if (child && typeof child.type === 'string') walk(child);
            }
        }
        walk(tree);
    }
    for (const name of fs.readdirSync(dir, { recursive: true }).sort()) {
        if (name.endsWith('.js') && !/^(test|node_modules|distrib)\//.test(name)) file(name);
    }
    return found;
}

module.exports = metrics;
if (require.main === module) console.log(JSON.stringify(metrics(...process.argv.slice(2)), null, 2));
