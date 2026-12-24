describe("Two fingers on two elements", function () {
    var div, board, p, q, log;

    function start(attr) {
        board = JXG.JSXGraph.initBoard(div, Object.assign({
            renderer: "svg", boundingbox: [-5, 5, 5, -5], showCopyright: false, showNavigation: false
        }, attr));
        p = watch(board.create("point", [-3, 0], { name: "P" }));
        q = watch(board.create("point", [3, 0], { name: "Q" }));
    }

    function watch(el) {
        el.on("down", function () { log.push(el.name + " down"); });
        el.on("up", function () { log.push(el.name + " up"); });
        return el;
    }

    // Finger 1 is the primary one. 40 pixels are one unit.
    function fire(type, id, x, y, primary) {
        var r = div.getBoundingClientRect();

        board.touchMoveLast = 0; // No move is dropped by the frame rate
        div.dispatchEvent(new PointerEvent("pointer" + type, {
            bubbles: true, cancelable: true, pointerId: id, pointerType: "touch",
            isPrimary: primary || id === 1, buttons: type === "up" ? 0 : 1,
            clientX: r.left + 200 + 40 * x, clientY: r.top + 200 - 40 * y
        }));
    }

    beforeEach(function () {
        log = [];
        div = document.createElement("div");
        div.style.cssText = "width: 400px; height: 400px;";
        document.body.appendChild(div);
    });

    afterEach(function () {
        JXG.JSXGraph.freeBoard(board);
        div.remove();
    });

    [[1, 2], [2, 1]].forEach(function (order) {
        it("goes on with finger " + order[1] + " after finger " + order[0] + " is lifted", function () {
            var x = [0, -3, 3],
                other = order[1],
                el;

            start();
            el = [null, p, q][other];
            fire("down", 1, -3, 0);
            fire("down", 2, 3, 0);
            fire("up", order[0], x[order[0]], 0);
            fire("move", other, x[other], 1);
            fire("move", other, x[other], 2);
            expect(el.X()).toBeCloseTo(x[other], 8);
            expect(el.Y()).toBeCloseTo(2, 8);
            fire("up", other, x[other], 2);

            expect(log).toEqual(["P down", "Q down", order[0] === 1 ? "P up" : "Q up", el.name + " up"]);
            expect(board.downObjects.length).toBe(0);
            expect(board.mode).toBe(board.BOARD_MODE_NONE);
        });
    });

    it("applies the last move of the second finger, even if the frame rate held it back", function () {
        start();
        fire("down", 1, -3, 0);
        fire("down", 2, 3, 0);
        fire("move", 2, 3, 1);
        spyOn(board, "checkFrameRate").and.returnValue(false);
        fire("move", 2, 3, 2);
        fire("up", 1, -3, 0);
        fire("up", 2, 3, 2);
        expect(q.Y()).toBeCloseTo(2, 8);
    });

    it("snaps the second line to the grid", function () {
        var attr = { snapToGrid: true, snapSizeX: 1, snapSizeY: 1 },
            line;

        start();
        line = board.create("segment", [[-2, -3], [2, -3]], attr);
        fire("down", 1, -3, 0);
        fire("down", 2, 0, -3);
        fire("up", 1, -3, 0);
        fire("move", 2, 0, -3.6);
        fire("up", 2, 0, -3.6);
        expect(line.point1.Y()).toBeCloseTo(-4, 8);
    });

    it("ends the drag at the next press if a release was lost", function () {
        start();
        fire("down", 1, -3, 0);
        fire("down", 2, 3, 0);
        fire("up", 1, -3, 0); // Finger 2 is lifted above an iframe, for example
        fire("down", 3, 0, 4, true);
        expect(board.mode).not.toBe(board.BOARD_MODE_DRAG);
        fire("up", 3, 0, 4, true);
        expect(board.mode).toBe(board.BOARD_MODE_NONE);
        expect(board.touches.length).toBe(0);
        expect(board.hasPointerUp).toBe(false);
    });

    it("ends the drag if a handler failed at the first release", function () {
        var fail = true;

        // Exceptions in event listeners do not reach dispatchEvent()
        spyOn(window, "onerror").and.stub();
        start();
        board.on("up", function () {
            if (fail) {
                fail = false;
                throw new Error("Test");
            }
        });
        fire("down", 1, -3, 0);
        fire("down", 2, 3, 0);
        fire("up", 1, -3, 0);
        fire("up", 2, 3, 0);
        expect(board.mode).toBe(board.BOARD_MODE_NONE);
        expect(board.touches.length).toBe(0);
        expect(board.hasPointerUp).toBe(false);
    });

    it("does not start a drag that is disabled", function () {
        start({ drag: { enabled: false } });
        fire("down", 1, -3, 0);
        fire("down", 2, 3, 0);
        fire("up", 1, -3, 0);
        fire("move", 2, 2, 1);
        fire("up", 2, 2, 1);
        expect(q.X()).toBeCloseTo(3, 8);
        expect(q.Y()).toBeCloseTo(0, 8);
    });

    it("keeps the place where an element is held", function () {
        var img;

        start();
        img = board.create("image", ["data:image/gif;base64,R0lGODlhAQABAAAAACw=", [-4, -4], [2, 2]]);
        fire("down", 1, -3, -3);
        fire("down", 2, 3, 3); // Nothing there
        fire("up", 2, 3, 3);
        fire("move", 1, -3, -2);
        fire("move", 1, -3, -1);
        expect(img.X()).toBeCloseTo(-4, 8);
        expect(img.Y()).toBeCloseTo(-2, 8);
        fire("up", 1, -3, -1);
        expect(board.mode).toBe(board.BOARD_MODE_NONE);
    });

    it("ends the drag if one finger held two elements", function () {
        start();
        p.on("down", function (evt) { board.pointerDownListener(evt, q); });
        fire("down", 1, -3, 0);
        fire("up", 1, -3, 0);
        expect(board.mode).toBe(board.BOARD_MODE_NONE);
        expect(board.hasPointerUp).toBe(false);
    });

    it("an element that is handed over in a down handler does not jump", function () {
        var copy;

        start();
        fire("down", 1, -3.1, 0.1);
        fire("up", 1, -3.1, 0.1);
        q.on("down", function (evt) {
            copy = board.create("point", [3, 0], { name: "", size: 10 });
            board.pointerDownListener(evt, copy);
        });
        fire("down", 2, 3, 0);
        fire("move", 2, 3, -1);
        expect(copy.X()).toBeCloseTo(3, 5);
        expect(copy.Y()).toBeCloseTo(-1, 5);
        fire("up", 2, 3, -1);
    });

    it("does not make the view jump if two fingers held no element", function () {
        var box;

        start();
        fire("down", 1, 0, -3);
        fire("move", 1, 0.03, -3);
        spyOn(board, "checkFrameRate").and.returnValue(false);
        fire("move", 1, 0.2, -3); // Held back
        fire("down", 2, 2, -3);
        box = board.getBoundingBox();
        fire("up", 1, 0.2, -3);
        expect(board.getBoundingBox()).toEqual(box);
        fire("up", 2, 2, -3);
    });

    it("stops as before if both fingers held the same element", function () {
        start();
        fire("down", 1, -3, 0);
        fire("down", 2, -2.8, 0);
        fire("up", 2, -2.8, 0);
        fire("move", 1, -3, 2);
        expect(p.X()).toBeCloseTo(-3, 8);
        expect(p.Y()).toBeCloseTo(0, 8);
        expect(board.mode).toBe(board.BOARD_MODE_NONE);
    });
});
