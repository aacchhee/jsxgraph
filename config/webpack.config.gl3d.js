// View3D WebGL extension (extensions/surface).
// Standalone on purpose: it must not reuse webpack.config.base.js, whose
// resolve.modules would let bare specifiers resolve into core. Sources use
// relative imports only and read JSXGraph from globalThis.JXG at run time.
const path = require("path");
const TerserPlugin = require("terser-webpack-plugin");

module.exports = {
    mode: "production",
    target: ["web", "es2022"],
    context: path.resolve(__dirname, ".."),
    entry: {
        "jsxgraph-gl3d": "./extensions/surface/index-gl3d.js"
    },
    output: {
        path: path.resolve(__dirname, "../distrib"),
        filename: "[name].js",
        iife: true
    },
    // Builds must be byte-identical across runs and machines.
    cache: false,
    devtool: false,
    optimization: {
        moduleIds: "deterministic",
        chunkIds: "deterministic",
        mangleExports: "deterministic",
        minimize: true,
        minimizer: [new TerserPlugin({ extractComments: false, parallel: false })]
    },
    resolve: { extensions: [".js"] },
    performance: { hints: false }
};
