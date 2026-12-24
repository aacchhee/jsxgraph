// Reuse the standalone settings for the two linked application bundles.
const gl3d = require("./webpack.config.gl3d.js");

module.exports = {
    ...gl3d,
    // Let the application report missing Object.hasOwn before generated code uses it.
    target: ["web", "es2021"],
    entry: {
        "jsxgraph-surface": "./extensions/surface/index-surface.js",
        "jsxgraph-time": "./extensions/surface/index-time.js"
    }
};
