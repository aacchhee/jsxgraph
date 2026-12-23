// The type registry map, filled by scene-objects/index.js. A separate module so that type
// modules that look up other types (intersection, normal, frame) can import it without an
// import cycle through index.js.

/** Type name → definition, in registration order (filled by index.js). */
export const TYPES = new Map();

/** The definition of a type, or null. */
export function objectType(name) {
    return (typeof name === 'string' && TYPES.get(name)) || null;
}
