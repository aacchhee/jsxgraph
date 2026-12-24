const fs = require('node:fs');
const path = require('node:path');

// Verify the actual file the comparison will load, including unminified controls.
module.exports = function checkBuild(root, core = 'jsxgraphcore.js') {
    const file = path.join(root, 'distrib', core);
    const src = path.join(root, 'src');
    const built = fs.statSync(file, { bigint: true }).mtimeNs;
    for (const name of fs.readdirSync(src, { recursive: true }).sort()) {
        const input = path.join(src, name);
        const stat = fs.statSync(input, { bigint: true });
        if (stat.isFile() && stat.mtimeNs > built) {
            throw new Error(input + ' is newer than ' + file + '. Run make core in ' + root + '.');
        }
    }
};
