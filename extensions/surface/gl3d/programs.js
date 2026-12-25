/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// Shader sources and program linking with cached locations.
//
// Every shader is written once, in GLSL ES 1.00. `link` prepends a prelude:
// - WebGL2: `#version 300 es` and macros that map the 1.00 keywords
//   (attribute, varying, gl_FragColor, texture2D) to GLSL ES 3.00;
// - WebGL1: `#extension GL_OES_standard_derivatives : enable` when the
//   extension is available, else `#define NO_DERIVATIVES`, which switches the
//   surface to per-vertex normals (attribute aNormal) and drops the wire grid.
// Fragment shaders use highp when the implementation has it.
//
// The z range reaches the shaders only as uniforms (uColorRange, uClip): there
// is no display constant in GLSL. Lighting works in display space, i.e. world
// coordinates multiplied by the view's display scale (uDisplay).
//
// Uniforms (all programs share the names):
//   uMatrix mat4          world [x,y,z,1] → clip space (projection.glMatrix)
//   uHalfViewport vec2    half the current target's dimensions in pixels
//   uColorRange vec2      [lo, hi]: ramp parameter t = 4(z − lo)/(hi − lo)
//   uRamp[5] vec3         the 5 ramp stops, 0..1. For source 3 the first two hold the bounds
//   uColor vec4           rgb 0..1; w = colour source: 0 ramp, 1 uniform rgb, 2 per-vertex aColor, 3 bounded vertex colour
//   uBack vec4            back-face colour rgb 0..1; w = on. The front is the side
//                         of F_u × F_v: the mesh triangles wind counter-clockwise in (u, v)
//   uWinding float        1 when uMatrix reverses orientation (det > 0: a counter-clockwise
//                         triangle in window space faces away), else 0; see renderer.js
//   uClip vec3            (zlo, zhi, enabled): fragments with world z outside are discarded
//   uWire vec3            (lines, strength, on): parameter-space grid, `lines` cells across [0, 1]
//   uLight vec4           (L.xyz in display space, normalised; w = on): light = .80 + .26·|n·L|
//   uDisplay vec3         display scale [sx, sy, sz] (view.getDisplayScale)
//   uOpacity float        alpha; colour output is premultiplied
//   uMode int             0 colour, 1 depth + id, 2 uv
//   uId float             drawable id 1..254 (written as A = id/255 in mode 1)
// Only in the programs for parts of translucent surfaces (WebGL 2; see arrange and paintOrder in renderer.js), explained
// where they are declared: uCut, uCuts, uFar, uOffset, uLayers, uPart, uSide, uSampleArea, uPoints, uUp, uLift. When n surfaces are woven into one
// draw (JXG_WOVEN = n), the uniforms of their styles are arrays: EACH is [n] in a declaration and OF picks the value of
// the surface at hand. In all other programs both are empty.
//
// Readback formats (mode 1 and 2; decoded by depth.unpackGPU):
//   mode 1: RGB = floor(window depth · (2^24 − 1)) big-endian, A = id/255
//   mode 2: RG = round(u · 65535) big-endian, BA = round(v · 65535) big-endian (u, v normalised params)

/** At so many planes one part of a translucent surface can be cut. */
export const CUTS = 8;

/** So many surfaces divide the other ones by their depth. */
export const DIVIDERS = 4;

// Interpolate signed distances, so a triangle on a clip face stays exactly
// on it even under perspective division. Both passes use the same test.
const VS_CLIP = `
uniform vec3 uClip EACH;
varying vec2 vClip;
varying vec2 vClipXY;
vec2 jxgClipDistances(float z) {
    vec3 clip = uClip OF;
    return clip.z > 0.5 ? vec2(z - clip.x, clip.y - z) : vec2(0.0);
}
`;

// Shared fragment helpers: z clip and the two readback encodings.
const FS_COMMON = `
varying vec2 vClip;
uniform int uMode;
uniform float uId;
#ifdef JXG_DEPTH
varying vec2 vClipXY;
uniform vec2 uHalfViewport;
#ifdef JXG_PART
// A cut may use the far clip plane (see the vertex shader), so the depth comes from the position, and the polygon offset
// uOffset = (factor, units) is added here. jxgSteep: how much the depth changes from one pixel to the next.
varying vec2 vZW;
uniform vec2 uOffset EACH;
float jxgSteep;
float jxgDepth() {
    vec2 pos = (vClipXY * gl_FragCoord.w + 1.0) * uHalfViewport, away = gl_FragCoord.xy - pos;
    float d = 0.5 * vZW.x / vZW.y + 0.5;
    vec2 slope = vec2(dFdx(d), dFdy(d)), shift = uOffset OF;
    jxgSteep = abs(slope.x) + abs(slope.y);
    d += shift.x * max(abs(slope.x), abs(slope.y)) + shift.y;
    // The corners of a triangle are rounded to a fraction of a pixel (see below), so in a thin one pos does not move by one pixel
    // from pixel to pixel. This finds the depth in the plane of the triangle nevertheless.
    mat2 steps = mat2(dFdx(pos), dFdy(pos));
    if (abs(determinant(steps)) > 0.2) away = inverse(steps) * away;
    float z = clamp(d + dot(away, slope), 0.0, 1.0);
    JXG_DEPTH = z;
    return z;
}
#else
// Vertex snapping perturbs the depth of a sloping triangle by a different
// amount on each raster grid. Project the interpolated position back into
// this viewport and move its depth to the pixel centre along the depth slope.
float jxgDepth() {
    vec2 pos = (vClipXY * gl_FragCoord.w + 1.0) * uHalfViewport;
    vec2 slope = vec2(dFdx(gl_FragCoord.z), dFdy(gl_FragCoord.z));
    float z = clamp(gl_FragCoord.z + dot(gl_FragCoord.xy - pos, slope), 0.0, 1.0);
    JXG_DEPTH = z;
    return z;
}
#endif
#else
float jxgDepth() { return gl_FragCoord.z; }
#endif
vec3 jxgPackDepth(float z) {
    float d = floor(clamp(z, 0.0, 1.0) * 16777215.0);
    float r = floor(d / 65536.0);
    d -= r * 65536.0;
    float g = floor(d / 256.0);
    return vec3(r, g, d - g * 256.0) / 255.0;
}
vec2 jxgPack16(float x) {
    float q = floor(clamp(x, 0.0, 1.0) * 65535.0 + 0.5);
    float h = floor(q / 256.0);
    return vec2(h, q - h * 256.0) / 255.0;
}
bool jxgClipped() {
    return vClip.x < 0.0 || vClip.y < 0.0;
}
vec4 jxgReadback(vec2 param, float z) {
    if (uMode == 1) return vec4(jxgPackDepth(z), uId / 255.0);
    return vec4(jxgPack16(param.x), jxgPack16(param.y));
}
`;

const SURFACE_VS = `
${VS_CLIP}
attribute vec3 aPosition;
attribute vec2 aParam;
attribute vec3 aNormal;
attribute vec3 aColor;
uniform mat4 uMatrix;
uniform vec3 uDisplay;
varying float vZ;
varying vec3 vDisplay;
varying vec2 vParam;
varying vec3 vNormal;
varying vec3 vColor;
#ifdef JXG_PART
// The planes that cut a part out of a surface, in display space: the side of each plane where the distance is not negative
// is kept. uFar > 0: the far clip plane makes the first cut; no distance is larger than w / uFar there.
uniform vec4 uCut[${CUTS}];
uniform float uFar;
varying vec2 vZW;
#endif
#ifdef JXG_WOVEN
// Surfaces over the same grid, woven into one draw (see paintOrder in renderer.js). The buffers hold uPoints points for
// each surface.
uniform int uPoints;
#endif
#ifdef JXG_CROSS
// They cross each other: the buffers hold all points again for each copy. A copy is cut to what lies above or below the
// surfaces that come later. aNext, aThird, aFourth: the same point of the grid on the next ones. uUp: the axis of the heights, divided
// by the largest difference of heights. uLift: a tiny height for each surface that gives them an order where they touch.
uniform vec3 uUp;
uniform float uLift[JXG_WOVEN];
attribute vec3 aNext;
#if JXG_WOVEN > 2
attribute vec3 aThird;
#endif
#if JXG_WOVEN > 3
attribute vec3 aFourth;
#endif
varying vec3 vBeside;
float jxgAbove(vec3 other, int number, int above) {
    float d = dot(aPosition - other, uUp) + uLift[jxgOne] - uLift[number];
    return above == 1 ? d : -d;
}
#endif
void main() {
#ifdef JXG_WOVEN
    jxgOne = gl_VertexID / uPoints % JXG_WOVEN;
    vOne = float(jxgOne);
#endif
#ifdef JXG_CROSS
    int copy = gl_VertexID / uPoints / JXG_WOVEN;
    vBeside = vec3(1.0);
    if (jxgOne < JXG_WOVEN - 1) vBeside.x = jxgAbove(aNext, jxgOne + 1, copy % 2);
#if JXG_WOVEN > 2
    if (jxgOne < JXG_WOVEN - 2) vBeside.y = jxgAbove(aThird, jxgOne + 2, copy / 2 % 2);
#endif
#if JXG_WOVEN > 3
    if (jxgOne < JXG_WOVEN - 3) vBeside.z = jxgAbove(aFourth, jxgOne + 3, copy / 4);
#endif
#endif
    vZ = aPosition.z;
    vClip = jxgClipDistances(aPosition.z);
    vDisplay = aPosition * uDisplay;
    vParam = aParam;
    // Normals transform with the inverse display scale.
    vNormal = aNormal / uDisplay;
    vColor = aColor;
    gl_Position = uMatrix * vec4(aPosition, 1.0);
    vClipXY = gl_Position.xy;
#ifdef JXG_PART
    vZW = gl_Position.zw;
    // What the clip plane takes away costs no fragment, and the edge of the cut is antialiased.
    if (uFar > 0.0) {
#ifdef JXG_CROSS
        gl_Position.z = gl_Position.w - uFar * vBeside.x;
        vBeside.x = 1.0;
#else
        gl_Position.z = gl_Position.w - uFar * dot(uCut[0], vec4(vDisplay, 1.0));
#endif
    }
#endif
}
`;

const SURFACE_FS =
    `
varying float vZ;
varying vec3 vDisplay;
varying vec2 vParam;
varying vec3 vNormal;
varying vec3 vColor;
#ifdef JXG_WOVEN
uniform vec3 uRamp[5 * JXG_WOVEN];
#define STOP(i) uRamp[5 * jxgOne + i]
#else
uniform vec3 uRamp[5];
#define STOP(i) uRamp[i]
#endif
uniform vec2 uColorRange EACH;
uniform vec4 uColor EACH;
uniform vec4 uBack EACH;
uniform float uWinding EACH;
uniform vec3 uWire EACH;
uniform vec4 uLight EACH;
uniform float uOpacity EACH;
` +
    FS_COMMON +
    `
vec3 jxgRamp(float t) {
    // Piecewise linear through the 5 stops without dynamic indexing (GLSL ES 1.00).
    vec3 c = mix(STOP(0), STOP(1), clamp(t, 0.0, 1.0));
    c = mix(c, STOP(2), clamp(t - 1.0, 0.0, 1.0));
    c = mix(c, STOP(3), clamp(t - 2.0, 0.0, 1.0));
    return mix(c, STOP(4), clamp(t - 3.0, 0.0, 1.0));
}
#ifdef JXG_PART
// The cuts that are made here: from number uCuts.x to the one before uCuts.y
uniform vec4 uCut[${CUTS}];
uniform ivec2 uCuts;
#endif
#ifdef JXG_CROSS
varying vec3 vBeside;
#endif
#ifdef JXG_LAYERS
// Some surfaces divide the others by their depth: uLayers holds the depth of the nearest and of the farthest layer of
// each. uPart, for each of them: what this part keeps (0 what lies behind both layers, 1 between them, 2 before both, -1
// everything), the number of layers (3: two, and it holds other surfaces; 4: two, and this is the divider itself, its far half
// for 0 and its near half for 2), below 0 if nothing is kept where there is no layer, and a margin of depth, absolute and per
// steepness.
uniform highp sampler2DArray uLayers;
// Fraction of a pixel per sample on a flat rectangular graph, zero elsewhere.
// A rectangle seen nearly edge-on can cover less than one sample. Full colour
// at the only sample hit then gives a bright streak that flashes as the view
// turns. Reduce this contribution continuously as the covered area vanishes.
uniform float uSampleArea;
float jxgCoverage() {
    // These signed distances to the four edges times 1/w are linear in screen
    // space. Divide by their change across one pixel to measure in pixels.
    vec4 edge = vec4(vParam, 1.0 - vParam) * gl_FragCoord.w;
    vec4 d = edge / max(fwidth(edge), vec4(1.e-8));
    // Estimate the fraction of the pixel that lies between each pair of edges.
    vec2 span = clamp(min(d.xy, vec2(0.5)) + min(d.zw, vec2(0.5)), 0.0, 1.0);
    // The clipped spans can be tiny even at the common edge of two broad rectangles.
    // Preserve ordinary multisampling there. Use the full projected widths to fade
    // the correction out as the narrower dimension grows from one to two pixels.
    vec2 width = d.xy + d.zw;
    float thin = 1.0 - smoothstep(1.0, 2.0, min(width.x, width.y));
    return 1.0 - thin * (1.0 - smoothstep(0.0, uSampleArea, span.x * span.y));
}
uniform vec4 uPart[${DIVIDERS}];
// uSide: 1 or -1 if this part lies on one side of the divider only, on the one to which its own normal points, or on the
// opposite one. Then the margin has the sign that belongs to the side that is seen. 0 if this is not known.
uniform float uSide[${DIVIDERS}];
bool jxgOutside(float z) {
    float seen = gl_FrontFacing == (uWinding OF > 0.5) ? -1.0 : 1.0;
    for (int i = 0; i < ${DIVIDERS}; i++) {
        vec4 part = uPart[i];
        if (part.x < 0.0) continue;
        float n = abs(part.y), near = texelFetch(uLayers, ivec3(gl_FragCoord.xy, 2 * i), 0).r, far = near;
        bool none = near == 1.0;
        if (n > 1.5) {
            far = texelFetch(uLayers, ivec3(gl_FragCoord.xy, 2 * i + 1), 0).r;
            none = none && far == 0.0;
            // An open surface may have only one of the two here. If it holds others, one sees them through the opening.
            if (near == 1.0) near = n > 2.5 ? -1.0 : far;
            if (far == 0.0) far = n > 2.5 ? 2.0 : near;
        }
        float side = uSide[i] * seen, d = part.z + part.w * jxgSteep;
        if (n > 3.5) {
            // Between its layers the divider belongs to the near half where the other surfaces are behind it.
            if ((none || z - d <= near || (side > 0.0 && z + d < far)) != (part.x > 1.0)) return true;
            continue;
        }
        d = z - (side == 0.0 ? d : d * side);
        if (none ? part.y < 0.0 : part.x != (d > far ? 0.0 : d > near ? 1.0 : 2.0)) return true;
    }
    return false;
}
#endif
void main() {
    float depth = jxgDepth(), opacity = uOpacity OF;
#ifdef JXG_LAYERS
    if (uSampleArea > 0.0) opacity *= jxgCoverage();
#endif
    if (jxgClipped()) discard;
#ifdef JXG_PART
    if (abs(vZW.x) > vZW.y) discard;
    for (int i = uCuts.x; i < uCuts.y; i++)
        if (dot(uCut[i], vec4(vDisplay, 1.0)) < 0.0) discard;
#endif
#ifdef JXG_CROSS
    if (any(lessThan(vBeside, vec3(0.0)))) discard;
#endif
#ifdef JXG_LAYERS
    if (jxgOutside(depth)) discard;
#endif
    if (uMode != 0) {
        gl_FragColor = jxgReadback(vParam, depth);
        return;
    }
    vec4 color = uColor OF, back = uBack OF, sun = uLight OF;
    vec3 c, wire = uWire OF;
    if (color.w < 0.5) {
        vec2 range = uColorRange OF;
        float span = range.y - range.x;
        c = jxgRamp(span > 0.0 ? 4.0 * (vZ - range.x) / span : 0.0);
    } else if (color.w < 1.5) {
        c = color.rgb;
    } else {
        // With multisampling a triangle can cover a sample but miss the
        // centre. Extrapolation there can invent a colour outside the map.
        c = color.w > 2.5 ? clamp(vColor, STOP(0), STOP(1)) : vColor;
    }
    // Two-sided colouring: the side opposite F_u × F_v takes the flat back colour.
    if (back.w > 0.5 && (gl_FrontFacing == (uWinding OF > 0.5))) c = back.rgb;
    float light = 1.0;
#ifdef NO_DERIVATIVES
    float len = length(vNormal);
    if (sun.w > 0.5 && len > 0.0) light = 0.80 + 0.26 * abs(dot(vNormal / len, sun.xyz));
#else
    if (sun.w > 0.5) {
        vec3 n = normalize(cross(dFdx(vDisplay), dFdy(vDisplay)));
        light = 0.80 + 0.26 * abs(dot(n, sun.xyz));
    }
    if (wire.z > 0.5) {
        vec2 uv = vParam * wire.x;
        vec2 d = abs(fract(uv - 0.5) - 0.5) / max(fwidth(uv), vec2(0.0001));
        c *= 1.0 - wire.y * (1.0 - smoothstep(0.1, 0.88, min(d.x, d.y)));
    }
#endif
    gl_FragColor = vec4(c * light * opacity, opacity);
}
`;

const LINES_VS = `
attribute vec3 aPosition;
uniform mat4 uMatrix;
void main() {
    gl_Position = uMatrix * vec4(aPosition, 1.0);
}
`;

const LINES_FS = `
uniform vec4 uColor;
uniform float uOpacity;
void main() {
    gl_FragColor = vec4(uColor.rgb * uOpacity, uOpacity);
}
`;

const PICK_VS = `
${VS_CLIP}
attribute vec3 aPosition;
attribute vec2 aParam;
uniform mat4 uMatrix;
varying vec2 vParam;
void main() {
    vClip = jxgClipDistances(aPosition.z);
    vParam = aParam;
    gl_Position = uMatrix * vec4(aPosition, 1.0);
    vClipXY = gl_Position.xy;
}
`;

const PICK_FS =
    `
varying vec2 vParam;
` +
    FS_COMMON +
    `
void main() {
    float depth = jxgDepth();
    if (jxgClipped()) discard;
#ifdef MRT
    // WebGL2: both readback targets in one pass (attachment 0 depth + id, attachment 1 uv).
    gl_FragColor = vec4(jxgPackDepth(depth), uId / 255.0);
    FRAG_DATA1 = vec4(jxgPack16(vParam.x), jxgPack16(vParam.y));
#else
    gl_FragColor = jxgReadback(vParam, depth);
#endif
}
`;

export const SHADERS = Object.freeze({
    surface: Object.freeze({ vs: SURFACE_VS, fs: SURFACE_FS }),
    lines: Object.freeze({ vs: LINES_VS, fs: LINES_FS }),
    pick: Object.freeze({ vs: PICK_VS, fs: PICK_FS })
});

/**
 * The prelude for one stage. Exported for tests and for other programs that share the conventions.
 * `mrt` (WebGL2 fragment stage only) declares two outputs, gl_FragColor (location 0) and
 * FRAG_DATA1 (location 1), and defines MRT.
 * `part` (WebGL2 only): a program for parts of translucent surfaces, {woven: number of surfaces in one draw, cross: may these
 * cross?, layers: with the rules for depth layers}.
 */
export function prelude(stage, { webgl2 = false, derivatives = false, mrt = false, fragDepth = false, part = null } = {}) {
    const fragment = stage === 'fs' || stage === 'fragment',
        woven = part?.woven > 1 && part.woven,
        parts =
            (part ? '#define JXG_PART 1\n' : '') +
            (part?.layers ? '#define JXG_LAYERS 1\n' : '') +
            (part?.cross ? '#define JXG_CROSS 1\n' : '') +
            // jxgOne: the number of the surface at hand. It comes as a float, the same at all corners of a triangle: for a
            // flat varying some graphics systems rewrite the list of triangles at every draw.
            (woven
                ? `#define JXG_WOVEN ${woven}\n#define EACH [${woven}]\n#define OF [jxgOne]\nvarying float vOne;\n${fragment ? '#define jxgOne int(vOne + 0.5)' : 'int jxgOne;'}\n`
                : '#define EACH\n#define OF\n');
    if (webgl2) {
        if (!fragment) return '#version 300 es\nprecision highp float;\n#define attribute in\n#define varying out\n' + parts;
        return (
            '#version 300 es\nprecision highp float;\nprecision highp int;\n' +
            (fragDepth ? '#define JXG_DEPTH gl_FragDepth\n' : '') +
            '#define varying in\n#define texture2D texture\n' +
            (mrt
                ? '#define MRT 1\nlayout(location = 0) out highp vec4 jxgFragColor;\n' +
                  'layout(location = 1) out highp vec4 jxgFragData1;\n#define FRAG_DATA1 jxgFragData1\n'
                : 'out highp vec4 jxgFragColor;\n') +
            '#define gl_FragColor jxgFragColor\n' +
            parts
        );
    }
    if (!fragment) return 'precision highp float;\n' + parts;
    return (
        (fragDepth ? '#extension GL_EXT_frag_depth : enable\n#define JXG_DEPTH gl_FragDepthEXT\n' : '') +
        (derivatives
            ? '#extension GL_OES_standard_derivatives : enable\n'
            : '#define NO_DERIVATIVES 1\n') +
        '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n' +
        parts
    );
}

function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        const log = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw Error('GL3D shader: ' + log);
    }
    return shader;
}

/**
 * Compiles and links one program. The uniform and attribute location caches
 * are filled once, from ACTIVE_UNIFORMS and ACTIVE_ATTRIBUTES, so drawing
 * never calls getUniformLocation. Array uniforms are stored under both
 * `name` and `name[0]`. aPosition is bound to attribute 0.
 * @returns {{program, u: Object<string, WebGLUniformLocation>, a: Object<string, number>, webgl2, derivatives}}
 */
export function link(gl, vsSource, fsSource, { webgl2 = false, derivatives = false, mrt = false, fragDepth = false, part = null } = {}) {
    const caps = { webgl2: !!webgl2, derivatives: !!webgl2 || !!derivatives };
    const vs = compile(gl, gl.VERTEX_SHADER, prelude('vs', { ...caps, part }) + vsSource),
        fs = compile(gl, gl.FRAGMENT_SHADER, prelude('fs', { ...caps, mrt: !!webgl2 && !!mrt, fragDepth, part }) + fsSource),
        program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, 'aPosition');
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
        const log = gl.getProgramInfoLog(program);
        gl.deleteProgram(program);
        throw Error('GL3D program: ' + log);
    }
    const u = {},
        a = {};
    const nu = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < nu; i++) {
        const info = gl.getActiveUniform(program, i);
        if (!info) continue;
        const location = gl.getUniformLocation(program, info.name);
        u[info.name] = location;
        if (info.name.endsWith('[0]')) u[info.name.slice(0, -3)] = location;
    }
    const na = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) || 0;
    for (let i = 0; i < na; i++) {
        const info = gl.getActiveAttrib(program, i);
        if (info) a[info.name] = gl.getAttribLocation(program, info.name);
    }
    return { program, u, a, ...caps };
}
