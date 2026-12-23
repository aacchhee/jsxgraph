// Shareable links: scene and explorer state in the page URL hash (U10, FEATURES §4). Owner
// SCENE_CORE. Pure except attachShare, which reads location/history/DOM only when called.
//
// The hash is '#' + parts joined by '&'. A share entry is `sx.<key>=<payload>`, the payload the
// base64url (no padding) of the UTF-8 JSON of a state object {v: 1, k: 'scene' | 'explorer', …}.
// Other parts (a plain anchor) are kept in order. Decoding never throws and rejects anything
// that is not a small, plain JSON object (decodeState); every field is then validated again by
// the handle's applyShareState.
export const SHARE_VERSION = 1;
/** Longest accepted payload (base64url characters) of one entry. */
export const MAX_PAYLOAD = 4000;
/** Longest hash (characters after '#') that is read or written. */
export const MAX_HASH = 8000;
const KEY = /^[a-z0-9][a-z0-9-]{0,31}$/;
const PAYLOAD = /^[A-Za-z0-9_-]*$/;
const MAX_DEPTH = 6,
    MAX_KEYS = 256,
    MAX_STRING = 512;
const PREFIX = 'sx.';
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const dropForbidden = (key, value) => (FORBIDDEN.has(key) ? undefined : value);

function toBase64url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64url(text) {
    if (text.length % 4 === 1) throw Error('bad base64');
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
}

/**
 * The payload of a state: JSON with interaction values rounded to 6 significant digits (non-finite numbers
 * dropped), UTF-8, base64url without padding. The payload of a {v: SHARE_VERSION, …} state always
 * decodes (decodeState).
 * @throws {Error} 'share: state too large' past MAX_PAYLOAD characters or decodeState's limits
 *   (nesting, keys, string lengths)
 */
export function encodeState(state) {
    // A rounded domain can collapse at large offsets. Only compact the
    // interaction state, keeping all numbers inside the authored spec.
    const exact = new WeakSet();
    const json = JSON.stringify(state, function (key, value) {
        const authored = (this === state && key === 'spec') || exact.has(this);
        if (authored && value && typeof value === 'object') exact.add(value);
        if (typeof value !== 'number') return value;
        if (!Number.isFinite(value)) return undefined;
        return authored ? value : +value.toPrecision(6) || 0;
    });
    if (typeof json !== 'string') throw Error('share: state is not JSON');
    const payload = toBase64url(new TextEncoder().encode(json));
    // The reader's limits too: a link it rejects would open another figure (SEC-4).
    if (payload.length > MAX_PAYLOAD || !withinLimits(JSON.parse(json, dropForbidden))) throw Error('share: state too large');
    return payload;
}

// Depth, key count and string lengths of a decoded value; false when a limit is exceeded.
function withinLimits(value) {
    let keys = 0;
    const walk = (v, depth, inSpec) => {
        if (typeof v === 'string') return inSpec || v.length <= MAX_STRING;
        if (!v || typeof v !== 'object') return true;
        if (depth > MAX_DEPTH) return false;
        if (Array.isArray(v)) return v.every((x) => walk(x, depth + 1, inSpec));
        for (const [k, x] of Object.entries(v)) {
            if (++keys > MAX_KEYS || k.length > MAX_STRING) return false;
            if (!walk(x, depth + 1, inSpec || (depth === 1 && k === 'spec'))) return false;
        }
        return true;
    };
    return walk(value, 1, false);
}

/** The state object of a payload, or null (never throws). */
export function decodeState(payload) {
    if (typeof payload !== 'string' || !payload || payload.length > MAX_PAYLOAD || !PAYLOAD.test(payload)) return null;
    try {
        const json = new TextDecoder('utf-8', { fatal: true }).decode(fromBase64url(payload));
        const state = JSON.parse(json, dropForbidden);
        if (!isPlain(state) || state.v !== SHARE_VERSION || !withinLimits(state)) return null;
        return state;
    } catch {
        return null;
    }
}

// The parts of a hash ('#a&sx.k=…' or 'a&…'); null when it is longer than MAX_HASH.
function parts(hash) {
    const h = typeof hash === 'string' ? hash.replace(/^#/, '') : '';
    if (h.length > MAX_HASH) return null;
    return h ? h.split('&') : [];
}

/** The payload of entry `sx.<key>` in `hash`, or null. */
export function readShare(hash, key) {
    if (typeof key !== 'string' || !KEY.test(key)) return null;
    const list = parts(hash);
    if (!list) return null;
    const head = PREFIX + key + '=';
    const part = list.find((p) => p.startsWith(head));
    return part === undefined ? null : part.slice(head.length);
}

/**
 * `hash` with entry `sx.<key>` set to `payload` (replaced in place, else appended) or removed
 * (payload null). Returns '' or '#…'.
 * @throws {Error} for a bad key or payload, or a result longer than MAX_HASH
 */
export function writeShare(hash, key, payload) {
    if (typeof key !== 'string' || !KEY.test(key)) throw Error('share: bad key');
    if (payload !== null && (typeof payload !== 'string' || payload.length > MAX_PAYLOAD || !PAYLOAD.test(payload)))
        throw Error('share: bad payload');
    const list = parts(hash);
    if (!list) throw Error('share: hash too long');
    const head = PREFIX + key + '=',
        index = list.findIndex((p) => p.startsWith(head));
    if (payload === null) {
        if (index >= 0) list.splice(index, 1);
    } else if (index >= 0) list[index] = head + payload;
    else list.push(head + payload);
    const out = list.join('&');
    if (out.length > MAX_HASH) throw Error('share: hash too long');
    return out ? '#' + out : '';
}

/**
 * Keeps the state of a mounted figure in the page URL (or, in a frame, in the parent's URL).
 * @param {object} handle  {shareState, applyShareState, onShareChange, shareSlot}
 * @param {object} options
 *   key: the entry key; initial: undefined (read location.hash), a decoded state, or null;
 *   post: frames only, post(payload) to the parent; win/location/history: injected for tests;
 *   button: add a Copy link button to handle.shareSlot(); debounce: ms; spec: share the spec too;
 *   tr: the figure's translator (default handle.tr); onError(error | null): called when the state
 *   stops (an Error, e.g. 'share: state too large') or starts again (null) fitting in the link.
 * A state that does not fit (MAX_PAYLOAD) is never shared as a bare page URL: the Copy link button
 * says 'Too large to share' and copies nothing, and link() returns '' (CRIT-4).
 * @returns {{link(): string, error(): Error | null, detach(): void}}
 */
export function attachShare(
    handle,
    {
        key,
        initial = undefined,
        post = null,
        win = globalThis,
        location = win.location,
        history = win.history,
        button = false,
        debounce = 400,
        spec = false,
        tr = handle?.tr ?? ((s) => s),
        onError = null
    } = {}
) {
    if (typeof key !== 'string' || !KEY.test(key)) throw Error('share: bad key');
    let entry = readShare(location?.hash, key);
    let state = initial;
    if (state === undefined) state = decodeState(entry);
    if (isPlain(state)) handle.applyShareState(state);

    let timer = null,
        warned = false,
        detached = false,
        parentUrl = null; // frames: the parent's URL with our entry
    const base = () => String(location?.href ?? '').replace(/#.*$/, '');
    const warn = (e) => {
        if (warned) return;
        warned = true;
        console.warn('Shared link not updated: ' + e.message);
    };
    // The reason the current state is not in the link (null: it is).
    let failure = null;
    function setFailure(e) {
        if ((failure?.message ?? null) === (e?.message ?? null)) return;
        failure = e;
        if (e) warn(e);
        try {
            onError?.(e);
        } catch (err) {
            console.error(err);
        }
    }
    function encode() {
        try {
            const payload = encodeState(handle.shareState({ spec }));
            setFailure(null);
            return payload;
        } catch (e) {
            setFailure(e);
            return null;
        }
    }
    function write() {
        timer = null;
        if (detached) return;
        let payload = encode();
        if (post) {
            if (payload !== null) post(payload);
            return;
        }
        let hash;
        try {
            hash = writeShare(location.hash, key, payload);
        } catch (e) {
            setFailure(e);
            payload = null;
            try {
                hash = writeShare(location.hash, key, null);
            } catch {
                return;
            }
        }
        entry = payload;
        history?.replaceState?.(history.state, '', base() + hash);
    }
    // Whether the state fits is known at once (a custom spec can be too large from the start).
    encode();
    const unsubscribe = handle.onShareChange(() => {
        if (detached) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(write, debounce);
    });

    // Frames: the parent loader answers each post with the page URL that now carries the entry.
    function restore(payload) {
        const next = decodeState(payload);
        if (!next) return;
        clearTimeout(timer);
        timer = null;
        entry = payload;
        handle.applyShareState(next);
        encode();
    }
    function onHashChange() {
        const payload = readShare(location.hash, key);
        if (payload !== null) {
            if (payload !== entry) restore(payload);
        } else if (entry || timer) {
            // Keep the anchor and other figures, without adding untouched figures.
            clearTimeout(timer);
            write();
        }
    }
    const onMessage = (event) => {
        const d = event.data;
        if (event.source !== win.parent || !isPlain(d)) return;
        if (d.type === 'jsxgraph-share-restore' && d.key === key) {
            restore(d.entry);
            return;
        }
        if (d.type !== 'jsxgraph-share-url') return;
        if ((d.key !== undefined && d.key !== key) || typeof d.url !== 'string' || !/^https?:\/\//.test(d.url)) return;
        parentUrl = d.url;
    };
    const eventName = post ? 'message' : 'hashchange';
    const listener = post ? onMessage : onHashChange;
    win.addEventListener?.(eventName, listener);

    function link() {
        if (post && !parentUrl) return '';
        // Always the state as it is now: a pending debounced write may not have run yet.
        const payload = encode();
        if (payload === null) return '';
        try {
            if (post) {
                const url = new URL(parentUrl);
                return parentUrl.split('#')[0] + writeShare(url.hash, key, payload);
            }
            return base() + writeShare(location.hash, key, payload);
        } catch (e) {
            setFailure(e);
            return '';
        }
    }

    let buttonEl = null,
        status = null,
        field = null,
        reset = null;
    if (button) {
        const slot = handle.shareSlot(),
            doc = slot.ownerDocument;
        status = doc.createElement('span');
        status.className = 'sx-share-status sx-sr';
        status.setAttribute('role', 'status');
        buttonEl = doc.createElement('button');
        buttonEl.type = 'button';
        buttonEl.className = 'sx-share';
        buttonEl.textContent = tr('Copy link');
        buttonEl.addEventListener('click', async () => {
            const url = link();
            if (!url) {
                // Nothing to copy: a bare page URL would open another figure.
                buttonEl.textContent = tr('Too large to share');
                clearTimeout(reset);
                reset = setTimeout(() => {
                    if (buttonEl) buttonEl.textContent = tr('Copy link');
                }, 4000);
                return;
            }
            try {
                await doc.defaultView.navigator.clipboard.writeText(url);
                if (detached) return;
                status.textContent = buttonEl.textContent = tr('Link copied');
                clearTimeout(reset);
                reset = setTimeout(() => {
                    if (buttonEl) buttonEl.textContent = tr('Copy link');
                    status.textContent = '';
                }, 2000);
            } catch {
                if (detached) return;
                if (!field) {
                    field = doc.createElement('input');
                    field.className = 'sx-share-link';
                    field.readOnly = true;
                    field.setAttribute('aria-label', tr('Copy link'));
                    buttonEl.after(field);
                }
                field.value = url;
                field.focus();
                field.select();
            }
        });
        slot.append(buttonEl, status);
    }

    return {
        link,
        error: () => failure,
        detach() {
            if (detached) return;
            detached = true;
            if (timer) clearTimeout(timer);
            clearTimeout(reset);
            unsubscribe?.();
            win.removeEventListener?.(eventName, listener);
            buttonEl?.remove();
            status?.remove();
            field?.remove();
            buttonEl = field = null;
        }
    };
}
