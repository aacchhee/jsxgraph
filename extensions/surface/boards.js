(function () {
    'use strict';
    let serial = 0;
    function board(node, box) {
        node.id = 'linked-jxg-' + ++serial;
        const b = JXG.JSXGraph.initBoard(node.id, {
            boundingbox: box,
            axis: false,
            showNavigation: false,
            showCopyright: false,
            pan: { enabled: false },
            zoom: { enabled: false, wheel: false },
            keyboard: { enabled: false },
            resize: { enabled: false },
            registerEvents: false
        });
        const resize = new ResizeObserver(() => {
            if (!node.clientWidth || !node.clientHeight) return;
            b.resizeContainer(node.clientWidth, node.clientHeight, true);
            b.setBoundingBox(box, false);
        });
        resize.observe(node);
        const groups = {};
        function replace(key, fn) {
            b.suspendUpdate();
            if (groups[key]) b.removeObject(groups[key]);
            const list = (groups[key] = []);
            function make(type, args, opts = {}) {
                const item = b.create(type, args, {
                    fixed: true,
                    highlight: false,
                    withLabel: false,
                    ...opts
                });
                list.push(item);
                return item;
            }
            function curve(path, strokeColor = '#263954', strokeWidth = 2, dash = 0) {
                const xs = [],
                    ys = [];
                for (const p of path) {
                    xs.push(p ? p[0] : NaN);
                    ys.push(p ? p[1] : NaN);
                }
                return make('curve', [xs, ys], { strokeColor, strokeWidth, dash, doAdvancedPlot: false });
            }
            function point(p, opts = {}) {
                return make('point', p.slice(0, 2), {
                    size: 5,
                    strokeColor: 'white',
                    strokeWidth: 2.5,
                    fillColor: '#db285d',
                    ...opts
                });
            }
            function label([x, y], text, opts = {}) {
                return make('text', [x, y, () => text], {
                    anchorX: 'middle',
                    anchorY: 'middle',
                    fontSize: 12,
                    strokeColor: '#334967',
                    display: 'internal',
                    parse: false,
                    ...opts
                });
            }
            fn({ make, curve, point, label });
            b.unsuspendUpdate();
        }
        return {
            b,
            replace,
            destroy() {
                resize.disconnect();
                JXG.JSXGraph.freeBoard(b);
            }
        };
    }
    window.LinkedBoards = { board };
})();
