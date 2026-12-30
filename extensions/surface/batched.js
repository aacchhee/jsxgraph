/**
 * Coalesces calls to one per animation frame, run with the latest arguments.
 * wrapped.flush() runs a pending call now and returns its result;
 * wrapped.cancel() drops it; wrapped.pending() tells whether one waits.
 */
export function batched(fn) {
    let args = null,
        frame = 0;
    const raf = (cb) =>
        globalThis.requestAnimationFrame
            ? globalThis.requestAnimationFrame(cb)
            : setTimeout(cb, 16);
    const caf = (id) =>
        globalThis.cancelAnimationFrame ? globalThis.cancelAnimationFrame(id) : clearTimeout(id);
    function run() {
        frame = 0;
        if (!args) return undefined;
        const next = args;
        args = null;
        return fn(...next);
    }
    function wrapped(...next) {
        args = next;
        if (!frame) frame = raf(run);
    }
    wrapped.flush = () => {
        if (frame) caf(frame);
        return run();
    };
    wrapped.cancel = () => {
        if (frame) caf(frame);
        frame = 0;
        args = null;
    };
    wrapped.pending = () => args !== null;
    return wrapped;
}
