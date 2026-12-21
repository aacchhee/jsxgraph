// Use the geometry functions already installed on the page by jsxgraph-gl3d.js.
// Keep ES module imports intact for source consumers and the Karma suite.
const gl3d = require("./webpack.config.gl3d.js");

const path = require('path');
const geometry = new Map(['mesh', 'contour'].map(name => [
    path.resolve(__dirname, '../extensions/surface/gl3d', name + '.js'),
    'var (globalThis.JXG?.GL3D?.' + name + ' ?? {})'
]));

module.exports = {
    ...gl3d,
    entry: { "jsxgraph-scene": "./extensions/surface/index-scene.js" },
    externals({ context, request }, callback) {
        callback(null, geometry.get(path.resolve(context, request)));
    }
};
