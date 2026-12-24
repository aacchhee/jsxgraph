// Shader sources and program linking with cached locations (C7). Owner WP2.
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
//   uRamp[5] vec3         the 5 ramp stops, 0..1
//   uColor vec4           rgb 0..1; w = colour source: 0 ramp, 1 uniform rgb, 2 per-vertex aColor
//   uBack vec4            back-face colour rgb 0..1; w = on (FEATURES §5.2). The front is the side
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
//
// Readback formats (mode 1 and 2; decoded by depth.unpackGPU):
//   mode 1: RGB = floor(window depth · (2^24 − 1)) big-endian, A = id/255
//   mode 2: RG = round(u · 65535) big-endian, BA = round(v · 65535) big-endian (u, v normalised params)

// Interpolate signed distances, so a triangle on a clip face stays exactly
// on it even under perspective division. Both passes use the same test.
const VS_CLIP = `
uniform vec3 uClip;
varying vec2 vClip;
varying vec2 vClipXY;
vec2 jxgClipDistances(float z) {
    return uClip.z > 0.5 ? vec2(z - uClip.x, uClip.y - z) : vec2(0.0);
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
#ifdef JXG_PEEL
uniform float uRow;
#endif
// Vertex snapping perturbs the depth of a sloping triangle by a different
// amount on each raster grid. Project the interpolated position back into
// this viewport and move its depth to the pixel centre along the depth slope.
float jxgDepth() {
    vec2 pos = (vClipXY * gl_FragCoord.w + 1.0) * uHalfViewport;
#ifdef JXG_PEEL
    pos.y -= uRow;
#endif
    vec2 slope = vec2(dFdx(gl_FragCoord.z), dFdy(gl_FragCoord.z));
    float z = clamp(gl_FragCoord.z + dot(gl_FragCoord.xy - pos, slope), 0.0, 1.0);
    JXG_DEPTH = z;
    return z;
}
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
#ifdef JXG_PEEL
uniform float uRank;
uniform float uSpacing;
#endif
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
void main() {
    vZ = aPosition.z;
    vClip = jxgClipDistances(aPosition.z);
    vDisplay = aPosition * uDisplay;
    vParam = aParam;
    // Normals transform with the inverse display scale.
    vNormal = aNormal / uDisplay;
    vColor = aColor;
    gl_Position = uMatrix * vec4(aPosition, 1.0);
#ifdef JXG_PEEL
    // Resolve depth ties in creation order, even without fragment depth
    // writes. Separate coincident turns of the same parametric surface
    // within its slot. The picking and opaque passes keep the true depth.
    if (uRank > 0.0) {
        float rank = uRank + dot(clamp(aParam, 0.0, 1.0), vec2(0.5, 0.25));
        gl_Position.z -= uSpacing * rank * gl_Position.w;
    }
#endif
    vClipXY = gl_Position.xy;
}
`;

// Compare in window depth directly. A small margin covers storage rounding
// when a previous layer was written to a normalised depth texture.
const PEEL = `
#ifdef JXG_PEEL
uniform highp sampler2D uPrev;
uniform vec2 uSize;
uniform bool uFirst;
uniform float uFine;
bool alreadyDrawn(float depth) {
    return !uFirst && depth <= texture2D(uPrev, gl_FragCoord.xy / uSize).r + 3.0e-7;
}
#endif
`;

const SURFACE_FS =
    `
varying float vZ;
varying vec3 vDisplay;
varying vec2 vParam;
varying vec3 vNormal;
varying vec3 vColor;
uniform vec2 uColorRange;
uniform vec3 uRamp[5];
uniform vec4 uColor;
uniform vec4 uBack;
uniform float uWinding;
uniform vec3 uWire;
uniform vec4 uLight;
uniform float uOpacity;
` +
    FS_COMMON + PEEL +
    `
vec3 jxgRamp(float t) {
    // Piecewise linear through the 5 stops without dynamic indexing (GLSL ES 1.00).
    vec3 c = mix(uRamp[0], uRamp[1], clamp(t, 0.0, 1.0));
    c = mix(c, uRamp[2], clamp(t - 1.0, 0.0, 1.0));
    c = mix(c, uRamp[3], clamp(t - 2.0, 0.0, 1.0));
    return mix(c, uRamp[4], clamp(t - 3.0, 0.0, 1.0));
}
void main() {
    float depth = jxgDepth();
    if (jxgClipped()) discard;
#ifdef JXG_PEEL
    if (alreadyDrawn(depth)) discard;
#endif
    if (uMode != 0) {
        gl_FragColor = jxgReadback(vParam, depth);
        return;
    }
    vec3 c;
    if (uColor.w < 0.5) {
        float span = uColorRange.y - uColorRange.x;
        c = jxgRamp(span > 0.0 ? 4.0 * (vZ - uColorRange.x) / span : 0.0);
    } else if (uColor.w < 1.5) {
        c = uColor.rgb;
    } else {
        c = vColor;
    }
    // Two-sided colouring: the side opposite F_u × F_v takes the flat back colour.
    if (uBack.w > 0.5 && (gl_FrontFacing == (uWinding > 0.5))) c = uBack.rgb;
    float light = 1.0;
#ifdef NO_DERIVATIVES
    float len = length(vNormal);
    if (uLight.w > 0.5 && len > 0.0) light = 0.80 + 0.26 * abs(dot(vNormal / len, uLight.xyz));
#else
    if (uLight.w > 0.5) {
        vec3 n = normalize(cross(dFdx(vDisplay), dFdy(vDisplay)));
        light = 0.80 + 0.26 * abs(dot(n, uLight.xyz));
    }
    if (uWire.z > 0.5) {
        vec2 uv = vParam * uWire.x;
        vec2 width = fwidth(uv);
#ifdef JXG_PEEL
        width *= uFine;
#endif
        vec2 d = abs(fract(uv - 0.5) - 0.5) / max(width, vec2(0.0001));
        c *= 1.0 - uWire.y * (1.0 - smoothstep(0.1, 0.88, min(d.x, d.y)));
    }
#endif
    gl_FragColor = vec4(c * light * uOpacity, uOpacity);
}
`;

const LINES_VS = `
attribute vec3 aPosition;
uniform mat4 uMatrix;
#ifdef JXG_PEEL
attribute vec4 aOther;
uniform vec2 uWindowSize;
uniform float uWidth;
#endif
void main() {
    gl_Position = uMatrix * vec4(aPosition, 1.0);
#ifdef JXG_PEEL
    if (uWidth > 0.0) {
        vec4 b = uMatrix * vec4(aOther.xyz, 1.0);
        vec2 dir = (b.xy * gl_Position.w - gl_Position.xy * b.w) * uWindowSize;
        float len = length(dir);
        if (len > 0.0) {
            vec2 normal = vec2(-dir.y, dir.x) / len;
            gl_Position.xy += normal * (aOther.w * uWidth / uWindowSize) * gl_Position.w;
        }
    }
#endif
}
`;

const LINES_FS = `
${PEEL}
uniform vec4 uColor;
uniform float uOpacity;
void main() {
#ifdef JXG_PEEL
    if (alreadyDrawn(gl_FragCoord.z)) discard;
#endif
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
 */
export function prelude(stage, { webgl2 = false, derivatives = false, mrt = false, fragDepth = false } = {}) {
    const fragment = stage === 'fs' || stage === 'fragment';
    if (webgl2) {
        if (!fragment) return '#version 300 es\nprecision highp float;\n#define attribute in\n#define varying out\n';
        return (
            '#version 300 es\nprecision highp float;\nprecision highp int;\n' +
            (fragDepth ? '#define JXG_DEPTH gl_FragDepth\n' : '') +
            '#define varying in\n#define texture2D texture\n' +
            (mrt
                ? '#define MRT 1\nlayout(location = 0) out highp vec4 jxgFragColor;\n' +
                  'layout(location = 1) out highp vec4 jxgFragData1;\n#define FRAG_DATA1 jxgFragData1\n'
                : 'out highp vec4 jxgFragColor;\n') +
            '#define gl_FragColor jxgFragColor\n'
        );
    }
    if (!fragment) return 'precision highp float;\n';
    return (
        (fragDepth ? '#extension GL_EXT_frag_depth : enable\n#define JXG_DEPTH gl_FragDepthEXT\n' : '') +
        (derivatives
            ? '#extension GL_OES_standard_derivatives : enable\n'
            : '#define NO_DERIVATIVES 1\n') +
        '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n'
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
export function link(gl, vsSource, fsSource, { webgl2 = false, derivatives = false, mrt = false, fragDepth = false } = {}) {
    const caps = { webgl2: !!webgl2, derivatives: !!webgl2 || !!derivatives };
    const vs = compile(gl, gl.VERTEX_SHADER, prelude('vs', caps) + vsSource),
        fs = compile(gl, gl.FRAGMENT_SHADER, prelude('fs', { ...caps, mrt: !!webgl2 && !!mrt, fragDepth }) + fsSource),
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
