/*
    Copyright 2008-2026
        Matthias Ehmann,
        Carsten Miller,
        Andreas Walter,
        Alfred Wassermann

    This file is part of JSXGraph.

    JSXGraph is free software dual licensed under the GNU LGPL or MIT License.

    You can redistribute it and/or modify it under the terms of the

      * GNU Lesser General Public License as published by
        the Free Software Foundation, either version 3 of the License, or
        (at your option) any later version
      OR
      * MIT License: https://github.com/jsxgraph/jsxgraph/blob/master/LICENSE.MIT

    JSXGraph is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Lesser General Public License for more details.

    You should have received a copy of the GNU Lesser General Public License and
    the MIT License along with JSXGraph. If not, see <https://www.gnu.org/licenses/>
    and <https://opensource.org/licenses/MIT/>.
 */
/*global JXG:true, define: true*/

import JXG from "../jxg.js";
import Const from "../base/constants.js";
import Type from "../utils/type.js";
import Mat from "../math/math.js";

/**
 * Sample the mesh before constructing its projected curves and on each data update.
 * @param {Object} def Mesh definition shared by the faces.
 * @private
 */
function sampleVertices(def) {
    var i, j, le, p;

    for (i in def.vertices) {
        p = def.vertices[i];
        if (Type.isFunction(p)) {
            p = Type.evaluate(p);
            def.coords[i] = Type.isArray(p) ? p.slice() : p;
        } else if (Type.isArray(p)) {
            def.coords[i] = [];
            le = p.length;
            for (j = 0; j < le; j++) {
                def.coords[i][j] = Type.evaluate(p[j]);
            }
        } else {
            p = def.view.select(p);
            if (Type.isPoint3D(p)) {
                def.coords[i] = p.coords;
            } else {
                throw new Error('Polyhedron3D.updateCoords: unknown vertices type!');
            }
        }
        if (def.coords[i].length === 3) {
            def.coords[i].unshift(1);
        }
    }
}

/**
 * Compare completed face values, including their creation order.
 * @param {Array} a Previous faces.
 * @param {Array} b New faces.
 * @returns {Boolean} True if a painter can keep the old mesh and paint.
 * @private
 */
function sameFaces(a, b) {
    var i, j, k, x, y;

    if (a.length !== b.length) {
        return false;
    }
    for (i = 0; i < a.length; i++) {
        x = a[i];
        y = b[i];
        if (x.id !== y.id || x.visible !== y.visible || x.depth !== y.depth ||
            x.color !== y.color || x.opacity !== y.opacity || x.corners.length !== y.corners.length) {
            return false;
        }
        for (j = 0; j < x.corners.length; j++) {
            for (k = 0; k < 4; k++) {
                if (x.corners[j][k] !== y.corners[j][k]) {
                    return false;
                }
            }
        }
    }
    return true;
}

/**
 * A 3D polyhedron is a basic geometric element.
 * @class Creates a new 3D point object. Do not use this constructor to create a 3D point. Use {@link JXG.View3D#create} with
 * type {@link Polyhedron3D} instead.
 *
 * @augments JXG.GeometryElement3D
 * @augments JXG.GeometryElement
 * @param {JXG.View3D} view The 3D view the polyhedron is drawn on.
 * @param {Object} polyhedron Defining data for the polyhedron, i.e. vertice coordinates and faces, which are lists of vertex numbers or keys. The structure of this object is
 * ```
 * polyhedron = {
 *        view: view,
 *        vertices: {},
 *        coords: {},
 *        coords2D: {},
 *        zIndex: {},
 *        faces: []
 *  };
 * ```
 * @param {Array} faces List of face3d objects. These have been already generated in `createPolyhedron3D`.
 * @param {Object} attributes An object containing visual properties like in {@link JXG.Options#polyhedron3d} and {@link JXG.Options#elements},
 * and optionally a name and an id.
 */
JXG.Polyhedron3D = function (view, polyhedron, faces, attributes) {
    var e,
        genericMethods,
        generateMethod,
        that = this;

    this.constructor(view.board, attributes, Const.OBJECT_TYPE_POLYHEDRON3D, Const.OBJECT_CLASS_3D);
    this.constructor3D(view, 'polyhedron3d');

    this.board.finalizeAdding(this);

    this.elType = 'polyhedron3d';

    /**
     * List of Face3D objects.
     * @name Polyhedron3D#faces
     * @type Array
     */
    this.faces = faces;

    /**
     * Number of faces
     * @name Polyhedron3D#numberFaces
     * @type Number
     */
    this.numberFaces = faces.length;

    /**
     * Contains the defining data of the polyhedron:
     * Definitions of vertices and a list of vertices for each face. This is pretty much the input given
     * in the construction of the polyhedron plus internal data.
     * @name Polyhedron3D#def
     * @type Object
     * @example
     *  polyhedron = {
     *      view: view,
     *      vertices: {},
     *      coords: {},
     *      coords2D: {},
     *      zIndex: {},
     *      faces: []
     *  };
     */
    this.def = polyhedron;
    polyhedron.owner = this;
    if (faces.length) {
        faces[0].transformations = this.transformations;
    }

    // Simultaneous methods for all faces
    genericMethods = [
        "setAttribute",
        "setParents",
        "prepareUpdate",
        "updateRenderer",
        "update",
        "fullUpdate",
        "highlight",
        "noHighlight"
    ];

    /**
     * Generate methods like `updateRenderer` or `setAttribute` which call simultaneously
     * the method with the same name for each face3d element of the polyhedron.
     * @param {String} what Method name
     * @returns {Function} Function consisting of a loop that calls the method for each face.
     */
    generateMethod = function (what) {
        return function () {
            var i;

            for (i in that.faces) {
                if (that.faces.hasOwnProperty(i)) {
                    if (Type.exists(that.faces[i][what])) {
                        that.faces[i][what].apply(that.faces[i], arguments);
                    }
                }
            }
            return that;
        };
    };

    for (e = 0; e < genericMethods.length; e++) {
        this[genericMethods[e]] = generateMethod(genericMethods[e]);
    }

    // Board.updateElements can skip this delegate, but must still call a custom update.
    this._updateFaces = this.update;
};

JXG.Polyhedron3D.prototype = new JXG.GeometryElement();

Type.copyPrototypeMethods(JXG.Polyhedron3D, JXG.GeometryElement3D, 'constructor3D');
Type.copyMethodMap(JXG.Polyhedron3D, {
    setAttribute: "setAttribute",
    setParents: "setParents",
    addTransform: "addTransform",
    removeTransform: "removeTransform",
    clearTransforms: "clearTransforms"
});

JXG.extend(
    JXG.Polyhedron3D.prototype,
    /** @lends JXG.Polyhedron3D.prototype */ {

        // Already documented in element3d.js
        addTransform: function (el, transform) {
            if (this.faces.length > 0 && el.faces.length > 0) {
                this.addTransformGeneric(el, transform);
                this.faces[0].baseElement = this.baseElement.faces[0];
            } else {
                throw new Error("Adding transformation failed. At least one of the two polyhedra has no faces.");
            }
            return this;
        },

        // Already documented in element3d.js
        removeTransform: function (transform) {
            if (this.faces.length > 0) {
                this.removeTransformGeneric(transform);
                if (this.baseElement === null) {
                    this.faces[0].baseElement = null;
                }
            } else {
                throw new Error("Removing transformation failed. The polyhedron has no faces.");
            }
            return this;
        },

        // Already documented in element3d.js
        clearTransforms: function () {
            if (this.faces.length > 0) {
                this.clearTransformsGeneric();
                this.faces[0].transformations = this.transformations;
                this.faces[0].baseElement = null;
            } else {
                throw new Error("Removing transformation failed. The polyhedron has no faces.");
            }
            return this;
        },

        /**
         * Find the first remaining face without renumbering any of the others.
         * @returns {JXG.Face3D|undefined} The face that starts the mesh update.
         * @private
         */
        firstFace: function () {
            var i = 0, face = this.faces[i];

            while (face && this.board.objects[face.id] !== face) {
                face = this.faces[++i];
            }
            return face;
        },

        /**
         * Evaluate the original vertices once for the whole solid.
         * @returns {JXG.Polyhedron3D} This solid.
         */
        updateCoords: function () {
            sampleVertices(this.def);
            return this;
        },

        /**
         * Apply the stack in order, starting at the source solid's current coordinates.
         * @returns {JXG.Polyhedron3D} This solid.
         */
        updateTransform: function () {
            var t, c, i, j, b;

            if (this.transformations.length === 0 || this.baseElement === null) {
                return this;
            }

            t = this.transformations;
            for (i = 0; i < t.length; i++) {
                t[i].update();
            }

            b = this.baseElement.def;
            for (i in b.coords) {
                if (b.coords.hasOwnProperty(i)) {
                    c = b.coords[i];
                    for (j = 0; j < t.length; j++) {
                        c = Mat.matVecMult(t[j].matrix, c);
                    }
                    this.def.coords[i] = c;
                }
            }

            return this;
        },

        /**
         * Read the current filled faces after updating the board. Corners are
         * homogeneous world coordinates in winding order. Colours retain their
         * resolved CSS spelling for the SVG renderer. The revision increases
         * only when a published value changes. Old results remain valid.
         * @returns {Object} A read-only record with id, revision and faces.
         */
        faceSet: function () {
            var i, face, rows = [], previous = this._faceSet;

            for (i = 0; i < this.faces.length; i++) {
                face = this.faces[i];
                if (this.board.objects[face.id] === face && face._corners &&
                    face._corners.length >= 3 && Number.isFinite(face._depth)) {
                    rows.push(face._faceRecord());
                }
            }
            if (!previous || !sameFaces(previous.faces, rows)) {
                this._faceSet = Object.freeze({
                    id: this.id,
                    revision: previous ? previous.revision + 1 : 1,
                    faces: Object.freeze(rows)
                });
            }
            return this._faceSet;
        },

        /**
         * Output polyhedron in ASCII STL format.
         * Normals are ignored and output as 0 0 0.
         *
         * @param {String} name Set name of the model, overwrites property name
         * @returns String
         */
        toSTL: function(name) {
            var i, j, v, f, c, le,
                txt = 'solid ';

            if (name === undefined) {
                name = this.name;
            }

            txt += name + '\n';

            for (i = 0; i < this.def.faces.length; i++) {
                txt += ' facet normal 0 0 0\n  outer loop\n';
                f = this.def.faces[i];
                le = f.length;
                v = this.def.coords;
                for (j = 0; j < le; j++) {
                    c = v[f[j]];
                    txt += '   vertex ' + c[1] + ' ' + c[2] + ' ' + c[3] + '\n';
                }
                txt += '  endloop\n endfacet\n';
            }
            txt += 'endsolid ' + name + '\n';

            return txt;
        }
    }
);

/**
 * @class A polyhedron in a 3D view consists of faces.
 * Create a polyhedron in a 3D view consisting of faces. Faces can
 * be 0-, 1- or 2-dimensional.
 *
 * @pseudo
 * @name Polyhedron3D
 * @elementclass 3D
 * @augments JXG.GeometryElement3D
 * @constructor
 * @type Object
 * @throws {Exception} If the element cannot be constructed with the given parent objects an exception is thrown.
 */
/**
 * @jsxgraphsignature Polyhedron3D
 * @param {Array} vertices Array of vertices, given by {@link Coordinates3D} or functions returning {@link Coordinates3D}.
 * @param {Array} faces Array of faces, given by indices of vertices.
 *
 * @example
 * var box = [-4, 4];
 * var view = board.create(
 *     'view3d',
 *     [[-5, -3], [8, 8],
 *     [box, box, box]],
 *     {
 *         projection: 'parallel',
 *         trackball: { enabled: false },
 *         depthOrder: {
 *             enabled: true
 *         },
 *         xPlaneRear: { visible: false },
 *         yPlaneRear: { visible: false },
 *         zPlaneRear: { fillOpacity: 0.2 }
 *     }
 * );
 * var cube = view.create('polyhedron3d', [
 * [
 *     [-3, -3, -3],
 *     [3, -3, -3],
 *     [3, 3, -3],
 *     [-3, 3, -3],
 *
 *     [-3, -3, 3],
 *     [3, -3, 3],
 *     [3, 3, 3],
 *     [-3, 3, 3]
 * ],
 * [
 *     [0, 1, 2, 3],
 *     [0, 1, 5, 4],
 *     [[1, 2, 6, 5], { fillColor: 'black', fillOpacity: 0.5, strokeWidth: 5 }],
 *     [2, 3, 7, 6],
 *     [3, 0, 4, 7],
 *     [4, 5, 6, 7]
 * ]
 * ], {
 * fillColorArray: ['blue', 'red', 'yellow']
 * });
 *
 * </pre><div id="JXG2ab3325b-4171-4a00-9896-a1b886969e18" class="jxgbox" style="width: 300px; height: 300px;"></div>
 * <script type="text/javascript">
 *     (function() {
 *         var board = JXG.JSXGraph.initBoard('JXG2ab3325b-4171-4a00-9896-a1b886969e18',
 *             {boundingbox: [-8, 8, 8,-8], axis: false, showcopyright: false, shownavigation: false});
 *     var box = [-4, 4];
 *     var view = board.create(
 *         'view3d',
 *         [[-5, -3], [8, 8],
 *         [box, box, box]],
 *         {
 *             projection: 'parallel',
 *             trackball: { enabled: false },
 *             depthOrder: {
 *                 enabled: true
 *             },
 *             xPlaneRear: { visible: false },
 *             yPlaneRear: { visible: false },
 *             zPlaneRear: { fillOpacity: 0.2 }
 *         }
 *     );
 *     var cube = view.create('polyhedron3d', [
 *     [
 *         [-3, -3, -3],
 *         [3, -3, -3],
 *         [3, 3, -3],
 *         [-3, 3, -3],
 *
 *         [-3, -3, 3],
 *         [3, -3, 3],
 *         [3, 3, 3],
 *         [-3, 3, 3]
 *     ],
 *     [
 *         [0, 1, 2, 3],
 *         [0, 1, 5, 4],
 *         [[1, 2, 6, 5], { fillColor: 'black', fillOpacity: 0.5, strokeWidth: 5 }],
 *         [2, 3, 7, 6],
 *         [3, 0, 4, 7],
 *         [4, 5, 6, 7]
 *     ]
 *     ], {
 *     fillColorArray: ['blue', 'red', 'yellow']
 *     });
 *
 *     })();
 *
 * </script><pre>
 *
 * @example
 * var box = [-4, 4];
 * var view = board.create(
 *     'view3d',
 *     [[-5, -3], [8, 8],
 *     [box, box, box]],
 *     {
 *         projection: 'parallel',
 *         trackball: { enabled: false },
 *         depthOrder: {
 *             enabled: true
 *         },
 *         xPlaneRear: { visible: false },
 *         yPlaneRear: { visible: false },
 *         zPlaneRear: { fillOpacity: 0.2 }
 *     }
 * );
 * var s = board.create('slider', [[-4, -6], [4, -6], [0, 2, 4]], { name: 's' });
 * var cube = view.create('polyhedron3d', [
 *     [
 *         () => { let f = s.Value(); return [-f, -f, -f]; },
 *         () => { let f = s.Value(); return [f, -f, -f]; },
 *         () => { let f = s.Value(); return [f, f, -f]; },
 *         () => { let f = s.Value(); return [-f, f, -f]; },
 *
 *         () => { let f = s.Value(); return [-f, -f, f]; },
 *         () => { let f = s.Value(); return [f, -f, f]; },
 *         () => { let f = s.Value(); return [f, f, f]; },
 *         // () => { let f = s.Value(); return [-f, f, f]; }
 *         [ () => -s.Value(),  () => s.Value(), () => s.Value() ]
 *     ],
 *     [
 *         [0, 1, 2, 3],
 *         [0, 1, 5, 4],
 *         [1, 2, 6, 5],
 *         [2, 3, 7, 6],
 *         [3, 0, 4, 7],
 *         [4, 5, 6, 7],
 *     ]
 * ], {
 *     strokeWidth: 3,
 *     fillOpacity: 0.6,
 *     fillColorArray: ['blue', 'red', 'yellow'],
 *     shader: {
 *         enabled:false
 *     }
 * });
 *
 * </pre><div id="JXG6f27584b-b648-4743-a864-a6c559ead00e" class="jxgbox" style="width: 300px; height: 300px;"></div>
 * <script type="text/javascript">
 *     (function() {
 *         var board = JXG.JSXGraph.initBoard('JXG6f27584b-b648-4743-a864-a6c559ead00e',
 *             {boundingbox: [-8, 8, 8,-8], axis: false, showcopyright: false, shownavigation: false});
 *     var box = [-4, 4];
 *     var view = board.create(
 *         'view3d',
 *         [[-5, -3], [8, 8],
 *         [box, box, box]],
 *         {
 *             projection: 'parallel',
 *             trackball: { enabled: false },
 *             depthOrder: {
 *                 enabled: true
 *             },
 *             xPlaneRear: { visible: false },
 *             yPlaneRear: { visible: false },
 *             zPlaneRear: { fillOpacity: 0.2 }
 *         }
 *     );
 *     var s = board.create('slider', [[-4, -6], [4, -6], [0, 2, 4]], { name: 's' });
 *     var cube = view.create('polyhedron3d', [
 *         [
 *             () => { let f = s.Value(); return [-f, -f, -f]; },
 *             () => { let f = s.Value(); return [f, -f, -f]; },
 *             () => { let f = s.Value(); return [f, f, -f]; },
 *             () => { let f = s.Value(); return [-f, f, -f]; },
 *
 *             () => { let f = s.Value(); return [-f, -f, f]; },
 *             () => { let f = s.Value(); return [f, -f, f]; },
 *             () => { let f = s.Value(); return [f, f, f]; },
 *             // () => { let f = s.Value(); return [-f, f, f]; }
 *             [ () => -s.Value(),  () => s.Value(), () => s.Value() ]
 *         ],
 *         [
 *             [0, 1, 2, 3],
 *             [0, 1, 5, 4],
 *             [1, 2, 6, 5],
 *             [2, 3, 7, 6],
 *             [3, 0, 4, 7],
 *             [4, 5, 6, 7],
 *         ]
 *     ], {
 *         strokeWidth: 3,
 *         fillOpacity: 0.6,
 *         fillColorArray: ['blue', 'red', 'yellow'],
 *         shader: {
 *             enabled:false
 *         }
 *     });
 *
 *     })();
 *
 * </script><pre>
 *
 * @example
 * var box = [-4, 4];
 * var view = board.create(
 *     'view3d',
 *     [[-5, -3], [8, 8],
 *     [box, box, box]],
 *     {
 *         projection: 'parallel',
 *         trackball: { enabled: false },
 *         depthOrder: {
 *             enabled: true
 *         },
 *         xPlaneRear: { visible: false },
 *         yPlaneRear: { visible: false },
 *         zPlaneRear: { fillOpacity: 0.2 }
 *     }
 * );
 * let rho = 1.6180339887;
 * let vertexList = [
 *     [0, -1, -rho], [0, +1, -rho], [0, -1, rho], [0, +1, rho],
 *     [1, rho, 0], [-1, rho, 0], [1, -rho, 0], [-1, -rho, 0],
 *     [-rho, 0, 1], [-rho, 0, -1], [rho, 0, 1], [rho, 0, -1]
 * ];
 * let faceArray = [
 *     [4, 1, 11],
 *     [11, 1, 0],
 *     [6, 11, 0],
 *     [0, 1, 9],
 *     [11, 10, 4],
 *     [9, 1, 5],
 *     [8, 9, 5],
 *     [5, 3, 8],
 *     [6, 10, 11],
 *     [2, 3, 10],
 *     [2, 10, 6],
 *     [8, 3, 2],
 *     [3, 4, 10],
 *     [7, 8, 2],
 *     [9, 8, 7],
 *     [0, 9, 7],
 *     [4, 3, 5],
 *     [5, 1, 4],
 *     [0, 7, 6],
 *     [7, 2, 6]
 * ];
 * var ico = view.create('polyhedron3d', [vertexList, faceArray], {
 * fillColorArray: [],
 * fillOpacity: 1,
 * strokeWidth: 0.1,
 * layer: 12,
 * shader: {
 *     enabled: true,
 *     type: 'angle',
 *     hue: 60,
 *     saturation: 90,
 *     minlightness: 60,
 *     maxLightness: 80
 * }
 * });
 *
 * </pre><div id="JXGfea93484-96e9-4eb5-9e45-bb53d612aead" class="jxgbox" style="width: 300px; height: 300px;"></div>
 * <script type="text/javascript">
 *     (function() {
 *         var board = JXG.JSXGraph.initBoard('JXGfea93484-96e9-4eb5-9e45-bb53d612aead',
 *             {boundingbox: [-8, 8, 8,-8], axis: false, showcopyright: false, shownavigation: false});
 *     var box = [-4, 4];
 *     var view = board.create(
 *         'view3d',
 *         [[-5, -3], [8, 8],
 *         [box, box, box]],
 *         {
 *             projection: 'parallel',
 *             trackball: { enabled: false },
 *             depthOrder: {
 *                 enabled: true
 *             },
 *             xPlaneRear: { visible: false },
 *             yPlaneRear: { visible: false },
 *             zPlaneRear: { fillOpacity: 0.2 }
 *         }
 *     );
 *     let rho = 1.6180339887;
 *     let vertexList = [
 *     [0, -1, -rho], [0, +1, -rho], [0, -1, rho], [0, +1, rho],
 *     [1, rho, 0], [-1, rho, 0], [1, -rho, 0], [-1, -rho, 0],
 *     [-rho, 0, 1], [-rho, 0, -1], [rho, 0, 1], [rho, 0, -1]
 *     ];
 *     let faceArray = [
 *     [4, 1, 11],
 *     [11, 1, 0],
 *     [6, 11, 0],
 *     [0, 1, 9],
 *     [11, 10, 4],
 *     [9, 1, 5],
 *     [8, 9, 5],
 *     [5, 3, 8],
 *     [6, 10, 11],
 *     [2, 3, 10],
 *     [2, 10, 6],
 *     [8, 3, 2],
 *     [3, 4, 10],
 *     [7, 8, 2],
 *     [9, 8, 7],
 *     [0, 9, 7],
 *     [4, 3, 5],
 *     [5, 1, 4],
 *     [0, 7, 6],
 *     [7, 2, 6]
 *     ];
 *     var ico = view.create('polyhedron3d', [vertexList, faceArray], {
 *     fillColorArray: [],
 *     fillOpacity: 1,
 *     strokeWidth: 0.1,
 *     layer: 12,
 *     shader: {
 *         enabled: true,
 *         type: 'angle',
 *         hue: 60,
 *         saturation: 90,
 *         minlightness: 60,
 *         maxLightness: 80
 *     }
 *     });
 *
 *     })();
 *
 * </script><pre>
 *
 */
/**
 * @jsxgraphsignature Polyhedron3D
 * @param {Object} vertices JavaScript object containing key- value pairs of vertices. The values are {@link Coordinates3D} or functions returning {@link Coordinates3D}.
 * @param {Array} faces Array of faces, given by keys of vertices.
 *
 * @example
 * var box = [-4, 4];
 * var view = board.create(
 *     'view3d',
 *     [[-5, -3], [8, 8],
 *     [box, box, box]],
 *     {
 *         projection: 'parallel',
 *         trackball: { enabled: false },
 *         depthOrder: {
 *             enabled: true
 *         },
 *         xPlaneRear: { visible: false },
 *         yPlaneRear: { visible: false },
 *         zPlaneRear: { fillOpacity: 0.2 }
 *     }
 * );
 * var aa = view.create('point3d', [-3, -3, -3], { name: 'A', layer: 12});
 * var bb = view.create('point3d', [() => aa.X(), () => aa.Y(), 3], { name: 'B', fixed: true, layer: 12});
 * var cube = view.create('polyhedron3d', [
 *     {
 *         a: 'A',
 *         b: [3, -3, -3],
 *         c: [3, 3, -3],
 *         d: [-3, 3, -3],
 *
 *         e: bb,
 *         f: [3, -3, 3],
 *         g: [3, 3, 3],
 *         h: [-3, 3, 3]
 *     },
 *     [
 *         ['a', 'b', 'c', 'd'],
 *         ['a', 'b', 'f', 'e'],
 *         ['b', 'c', 'g', 'f'],
 *         ['c', 'd', 'h', 'g'],
 *         ['d', 'a', 'e', 'h'],
 *         ['e', 'f', 'g', 'h'],
 *
 *         ['a', 'g'], // Edge
 *         ['f']       // Vertex
 *     ]
 * ], {
 *     fillColorArray: ['blue', 'red', 'yellow'],
 *     fillOpacity: 0.4,
 *     layer: 12
 * });
 * cube.faces[6].setAttribute({ strokeWidth: 5 });
 * cube.faces[7].setAttribute({ strokeWidth: 10 });
 *
 * </pre><div id="JXG1e862f44-3e38-424b-98d5-f972338a8b7f" class="jxgbox" style="width: 300px; height: 300px;"></div>
 * <script type="text/javascript">
 *     (function() {
 *         var board = JXG.JSXGraph.initBoard('JXG1e862f44-3e38-424b-98d5-f972338a8b7f',
 *             {boundingbox: [-8, 8, 8,-8], axis: false, showcopyright: false, shownavigation: false});
 *     var box = [-4, 4];
 *     var view = board.create(
 *         'view3d',
 *         [[-5, -3], [8, 8],
 *         [box, box, box]],
 *         {
 *             projection: 'parallel',
 *             trackball: { enabled: false },
 *             depthOrder: {
 *                 enabled: true
 *             },
 *             xPlaneRear: { visible: false },
 *             yPlaneRear: { visible: false },
 *             zPlaneRear: { fillOpacity: 0.2 }
 *         }
 *     );
 *     var aa = view.create('point3d', [-3, -3, -3], { name: 'A', layer: 12});
 *     var bb = view.create('point3d', [() => aa.X(), () => aa.Y(), 3], { name: 'B', fixed: true, layer: 12});
 *     var cube = view.create('polyhedron3d', [
 *         {
 *             a: 'A',
 *             b: [3, -3, -3],
 *             c: [3, 3, -3],
 *             d: [-3, 3, -3],
 *
 *             e: bb,
 *             f: [3, -3, 3],
 *             g: [3, 3, 3],
 *             h: [-3, 3, 3]
 *         },
 *         [
 *             ['a', 'b', 'c', 'd'],
 *             ['a', 'b', 'f', 'e'],
 *             ['b', 'c', 'g', 'f'],
 *             ['c', 'd', 'h', 'g'],
 *             ['d', 'a', 'e', 'h'],
 *             ['e', 'f', 'g', 'h'],
 *
 *             ['a', 'g'], // Edge
 *             ['f']       // Vertex
 *         ]
 *     ], {
 *         fillColorArray: ['blue', 'red', 'yellow'],
 *         fillOpacity: 0.4,
 *         layer: 12
 *     });
 *     cube.faces[6].setAttribute({ strokeWidth: 5 });
 *     cube.faces[7].setAttribute({ strokeWidth: 10 });
 *
 *     })();
 *
 * </script><pre>
 *
 */
JXG.createPolyhedron3D = function (board, parents, attributes) {
    var view = parents[0],
        i, le,
        face, f,
        el,
        attr, attr_polyhedron,
        faceList = [],
        wasSuspended = board.isSuspendedUpdate,
        base = null,
        transform = null,

        polyhedron = {
            view: view,
            vertices: {},
            coords: {},
            coords2D: {},
            zIndex: {},
            faces: []
        };

    if (Type.exists(parents[1].type) && parents[1].type === Const.OBJECT_TYPE_POLYHEDRON3D) {
        // Polyhedron from baseElement and transformations
        base = parents[1];
        transform = parents[2];
        polyhedron.vertices = base.def.vertices;
        polyhedron.faces = base.def.faces;
    } else {
        // Copy vertices into a dict
        if (Type.isArray(parents[1])) {
            le = parents[1].length;
            for (i = 0; i < le; i++) {
                polyhedron.vertices[i] = parents[1][i];
            }
        } else if (Type.isObject(parents[1])) {
            for (i in parents[1]) {
                if (parents[1].hasOwnProperty(i)) {
                    polyhedron.vertices[i] = parents[1][i];
                }
            }
        }
        polyhedron.faces = Type.isArray(parents[2]) ? parents[2].slice() : parents[2];
    }

    attr_polyhedron = Type.copyAttributes(attributes, board.options, 'polyhedron3d');

    if (!wasSuspended) {
        board.suspendUpdate();
    }
    try {
        // Each curve already projects the mesh during construction.
        le = polyhedron.faces.length;
        if (le) {
            sampleVertices(polyhedron);
        }
        for (i = 0; i < le; i++) {
            attr = Type.copyAttributes(attributes, board.options, 'face3d');
            if (attr_polyhedron.fillcolorarray.length > 0) {
                attr.fillcolor = attr_polyhedron.fillcolorarray[i % attr_polyhedron.fillcolorarray.length];
            }
            f = polyhedron.faces[i];

            if (Type.isArray(f) && f.length === 2 && Type.isObject(f[1]) && Type.isArray(f[0])) {
                // Handle case that face is of type [[points], {attr}]
                Type.mergeAttr(attr, f[1]);
                // Normalize face array, i.e. don't store attributes of that face in polyhedron
                polyhedron.faces[i] = f[0];
            }

            face = view.create('face3d', [polyhedron, i], attr);
            faceList.push(face);
        }
        el = new JXG.Polyhedron3D(view, polyhedron, faceList, attr_polyhedron);
        el.setParents(el); // Sets el as parent to all faces.
        for (i = 0; i < le; i++) {
            el.inherits.push(el.faces[i]);
            // el.addChild(el.faces[i]); // This takes very long time. We avoid it with
                                         // a special treatment in removeObject
        }
        if (base !== null) {
            el.addTransform(base, transform);
            el.addParents(base);
        }
    } finally {
        if (!wasSuspended) {
            board.unsuspendUpdate();
        }
    }

    return el;
};

JXG.registerElement("polyhedron3d", JXG.createPolyhedron3D);

/**
 * A cone centred on the z axis. Its apex is at z = 1 and its base is
 * the regular 24-gon of radius 1 in the plane z = -1.
 * @param {JXG.Board} board Board containing the view.
 * @param {Array} parents The view.
 * @param {Object} attributes Polyhedron attributes.
 * @returns {JXG.Polyhedron3D} Cone with 24 sides and a single base.
 */
JXG.createCone3D = function (board, parents, attributes) {
    var vertices = [[0, 0, 1]], faces = [], base = [],
        i, angle, cone;

    for (i = 0; i < 24; i++) {
        angle = i * Math.PI / 12;
        vertices.push([Math.cos(angle), Math.sin(angle), -1]);
        faces.push([0, i + 1, (i + 1) % 24 + 1]);
        base.push(24 - i);
    }
    faces.push(base);
    cone = JXG.createPolyhedron3D(board, [parents[0], vertices, faces], attributes);
    cone.elType = "cone3d";
    return cone;
};

JXG.registerElement("cone3d", JXG.createCone3D);
