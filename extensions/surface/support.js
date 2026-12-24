// The browser baseline of the extension bundles (CRIT-7).
//
// webpack does not transpile (config/webpack.config.surface.js, target es2022): the bundles keep
// ES2021 syntax (??=, ||=), and jsxgraph-surface.js calls ES2022 built-ins (Object.hasOwn,
// Array.prototype.at) and structuredClone. That is Safari 15.4, Chrome and Edge 98, Firefox 94 or
// newer. An engine without the syntax cannot parse a bundle at all; one with the syntax but
// without the built-ins gets a readable message from every entry point instead of a TypeError
// deep inside a mount. Nothing here runs at import time (A1).
export const BASELINE = 'Safari 15.4, Chrome 98, Edge 98 or Firefox 94';

const FEATURES = [
    ['Object.hasOwn', (g) => typeof g.Object?.hasOwn === 'function'],
    ['Array.prototype.at', (g) => typeof g.Array?.prototype?.at === 'function'],
    ['structuredClone', (g) => typeof g.structuredClone === 'function']
];

/** Names of the built-ins of the baseline that `g` lacks ([] when it has them all). */
export function missingFeatures(g = globalThis) {
    return FEATURES.filter(([, has]) => !has(g)).map(([name]) => name);
}

/** The message a figure shows on a browser below the baseline. */
export function unsupportedMessage(missing) {
    return (
        'This browser is too old for this interactive figure. Please use ' +
        BASELINE +
        ' or newer' +
        (missing && missing.length ? ' (missing: ' + missing.join(', ') + ').' : '.')
    );
}

/**
 * `api` (the globals of a bundle: functions, or objects of functions) with every function
 * replaced by one that throws Error(message). Called with an element first (a mount root), it
 * shows the message there first, as `.sx-error[role=alert]`, so the figure itself says why.
 */
export function refuse(api, message) {
    const fail = function (root) {
        if (root && root.nodeType === 1 && root.ownerDocument) {
            const note = root.ownerDocument.createElement('div');
            note.className = 'sx-error';
            note.setAttribute('role', 'alert');
            note.textContent = message;
            while (root.firstChild) root.removeChild(root.firstChild);
            root.appendChild(note);
        }
        throw Error(message);
    };
    const out = {};
    for (const [name, value] of Object.entries(api)) {
        if (typeof value === 'function') out[name] = fail;
        else if (value && typeof value === 'object' && !Array.isArray(value)) {
            out[name] = {};
            for (const [key, v] of Object.entries(value)) out[name][key] = typeof v === 'function' ? fail : v;
        } else out[name] = value;
    }
    return out;
}
