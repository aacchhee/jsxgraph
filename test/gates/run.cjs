const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const inventory = require('./replaced.cjs');
const metrics = require('./metrics.cjs');

const { values: opts } = parseArgs({
    options: Object.fromEntries(
        ['base', 'head', 'out', 'only', 'core', 'dim', 'renderer', 'calls'].map((k) => [
            k,
            { type: 'string' }
        ])
    )
});
if (!opts.base || !opts.head) throw Error('Supply --base and --head with paths to built checkouts');
const out = opts.out || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'jsxgraph-gates-'));
fs.mkdirSync(out, { recursive: true });
const table = [['Check', 'Result', 'Details']];
const show = (key, n, detail = '') => table.push([key, String(n), detail]);

async function run() {
    for (const dir of new Set([opts.base, opts.head])) require('./build.cjs')(dir, opts.core);
    const info = metrics(opts.base, opts.head);
    for (const [k, v] of Object.entries(info.totals))
        show(k + ' files', v.files, '+' + v.added + ' -' + v.removed);
    show('Core bytes', info.coreBytes[1], 'base ' + info.coreBytes[0]);
    const privateNames = Object.keys(info.dependencies).sort();
    show('Private core names', privateNames.length, privateNames.join(', '));
    const instance = Object.keys(info.instanceFields).sort();
    show('Other instance fields', instance.length, instance.join(', '));
    info.inventory = await inventory(opts.head);
    for (const phase of ['load', 'run', 'explicit', 'scene']) {
        const names = info.inventory[phase].replaced;
        show('Replaced at ' + phase, names.length, names.join(', '));
    }
    fs.writeFileSync(path.join(out, 'inventory.json'), JSON.stringify(info, null, 2) + '\n');
    let failed = false;
    for (const dim of opts.dim ? [opts.dim] : ['3', '2']) {
        for (const renderer of opts.renderer ? [opts.renderer] : ['svg', 'canvas']) {
            const title = dim + 'D ' + renderer;
            const file = path.join(out, dim + renderer + '.jsonl');
            const args = ['--base', opts.base, '--head', opts.head, '--dim', dim, '--out', file];
            if (renderer === 'canvas') args.push('--renderer', 'canvas');
            if (dim === '2' || opts.calls === '1') args.push('--calls', '1');
            for (const k of ['only', 'core']) if (opts[k]) args.push('--' + k, opts[k]);
            const result = spawnSync(process.execPath, [path.join(__dirname, 'scenes.cjs'), ...args], {
                encoding: 'utf8',
                maxBuffer: 8 * 1024 * 1024
            });
            if (result.error || result.signal || result.stderr || !fs.existsSync(file)) {
                throw result.error || Error(result.stderr || result.signal || 'Missing comparison results');
            }
            const rows = fs
                .readFileSync(file, 'utf8')
                .trim()
                .split('\n')
                .map((l) => JSON.parse(l));
            const skipped = rows.filter(
                (r) => r.fail && r.fail[0] === r.fail[1] && /^(ERROR |no board)/.test(r.fail[0])
            );
            const changed = rows.filter((r) => (r.fail ? !skipped.includes(r) : r.changed.length));
            const calls = rows.filter((r) => r.calls);
            const ids = rows.filter((r) => !r.changed?.length && r.idsOnly);
            const add = (key, a) => show(title + ' ' + key, a.length, a.map((r) => r.id).join(', '));
            show(title + ' compared', rows.length - skipped.length, rows.length + ' examples');
            add('not run', skipped);
            add('pictures changed', changed);
            add('other ids only', ids);
            add('call changes', calls);
            for (const row of calls) show(row.id, 'calls', JSON.stringify(row.calls));
            for (const row of rows) if (row.errors?.length) show(row.id, 'errors', row.errors.join(', '));
            if (
                !rows.length ||
                skipped.length === rows.length ||
                changed.length ||
                (dim === '2' && calls.length)
            )
                failed = true;
        }
    }
    console.log(table.map((row) => row.join('\t')).join('\n'));
    console.log('Details in ' + out);
    if (failed) process.exitCode = 1;
}
run().catch((err) => {
    console.error(err);
    process.exitCode = 2;
});
