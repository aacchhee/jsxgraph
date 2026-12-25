/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// The JSXGraph namespace a bundle was installed into.
//
// A second jsxgraphcore.js loaded after the bundle (a CDN core, a plugin that loads JSXGraph
// lazily) replaces globalThis.JXG with a fresh namespace: no GL3D, none of the registered
// elements and an empty JXG.boards. Code that runs after load (mounts, new boards) reads JXG
// through namespace(), which keeps the namespace install() or the bundle entry bound. Nothing
// here runs at import time.
let bound = null;

/** Binds `JXG` as the namespace of this bundle (install() and the bundle entries call it). */
export function bindNamespace(JXG) {
    if (JXG) bound = JXG;
    return bound;
}

/** The bound JSXGraph namespace, else globalThis.JXG. */
export function namespace() {
    return bound || globalThis.JXG;
}
