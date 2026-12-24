// Keep the standalone GL3D build and add the two linked application bundles.
const gl3d = require("./webpack.config.gl3d.js");

module.exports = {
    ...gl3d,
    entry: {
        ...gl3d.entry,
        "jsxgraph-surface": "./extensions/surface/index-surface.js",
        "jsxgraph-time": "./extensions/surface/index-time.js"
    }
};
