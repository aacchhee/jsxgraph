/*
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/
// View3D WebGL extension (extensions/surface).
// Standalone on purpose: it must not reuse webpack.config.base.js, whose
// resolve.modules would let bare specifiers resolve into core. Sources use
// relative imports only and read JSXGraph from globalThis.JXG at run time.
const path = require("path");
const webpack = require("webpack");
const TerserPlugin = require("terser-webpack-plugin");

module.exports = {
    mode: "production",
    // The syntax of the sources. From es2022 on, webpack's own helper needs Object.hasOwn.
    target: ["web", "es2021"],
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
    plugins: [
        new webpack.BannerPlugin({
            banner: `/*!
    Copyright 2026 Andrey Chesnokov
    GL3D is part of JSXGraph. You may use it under the GNU LGPL, version 3 or later,
    or the MIT License. See LICENSE.LGPL and LICENSE.MIT.
*/`,
            raw: true
        })
    ],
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
