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
        ...dependencies(head)
    };
}

// Static name matches, not an inference about the receiver or reachability.
// Keep documented or unmarked instance fields separate from private names.
function dependencies(root) {
    const { createRequire } = require('node:module');
    const parser = createRequire(require.resolve('eslint'))('espree');
    const privateNames = new Set();
    const fields = new Set();
    const dependencies = Object.create(null);
    const instanceFields = Object.create(null);

    function scan(folder, core) {
        const dir = path.join(root, folder);
        for (const name of fs.readdirSync(dir, { recursive: true }).sort()) {
            if (!name.endsWith('.js') || /(^|\/)(test|node_modules|distrib)\//.test(name)) continue;
            const code = fs.readFileSync(path.join(dir, name), 'utf8');
            const tree = parser.parse(code, {
                ecmaVersion: 'latest',
                sourceType: 'module',
                loc: true,
                comment: core,
                tokens: core
            });
            // Match a tag to the next declaration, even across line comments.
            const tagged = new Set();
            if (core) {
                let index = 0;
                for (const c of tree.comments) {
                    if (c.type !== 'Block' || !/@private\b/.test(c.value)) continue;
                    while (index < tree.tokens.length && tree.tokens[index].start < c.end) index++;
                    if (tree.tokens[index]) tagged.add(tree.tokens[index].start);
                }
            }
            function visit(node, parent) {
                const key =
                    node.type === 'MemberExpression'
                        ? node.property
                        : node.type === 'Property' || node.type === 'MethodDefinition'
                          ? node.key
                          : null;
                const field = key && (node.computed || key.type !== 'Identifier' ? key.value : key.name);
                if (typeof field === 'string') {
                    if (core) {
                        const assignment = parent.type === 'AssignmentExpression' && parent.left === node;
                        if (field.startsWith('_') || (tagged.has(node.start) && (assignment || !node.object)))
                            privateNames.add(field);
                        if (assignment && node.object.type === 'ThisExpression') fields.add(field);
                    } else if (privateNames.has(field) || fields.has(field)) {
                        const target = privateNames.has(field) ? dependencies : instanceFields;
                        const refs = (target[field] ??= Object.create(null));
                        (refs[name] ??= []).push(key.loc.start.line);
                    }
                }
                if (core && tagged.has(node.start) && node.id?.name) privateNames.add(node.id.name);
                for (const child of Object.values(node)) {
                    if (Array.isArray(child)) {
                        for (const item of child) if (item?.type) visit(item, node);
                    } else if (child && typeof child.type === 'string') visit(child, node);
                }
            }
            for (const node of tree.body) visit(node, tree);
        }
    }
    scan('src', true);
    scan('extensions/surface', false);
    return { dependencies, instanceFields };
}

module.exports = metrics;
if (require.main === module) console.log(JSON.stringify(metrics(...process.argv.slice(2)), null, 2));
