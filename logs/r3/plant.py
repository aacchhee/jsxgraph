"""Apply a single preselected edit to a clean throwaway checkout."""
from pathlib import Path
import sys
import subprocess

root = Path(sys.argv[1])
case = int(sys.argv[2])
assert not subprocess.check_output(['git','status','--porcelain'], cwd=root)
folder = root/'src/3d'
name = 'view3d' if case in [6,7] else 'polyhedron3d' if case in [8,10] else 'face3d'
p = folder/(name + '.js')
text = p.read_text()
def edit(old, new):
    global text
    assert text.count(old) == 1, old
    text = text.replace(old, new)

if case in (1, 9):
    old = 'this._corners.push(c3d && Object.freeze(c3d.slice()));'
    value = 'c3d[1] + 0.25' if case == 1 else 'NaN'
    edit(old, '''if (this.faceNumber === 0 && j === 0 && c3d) {
                    this._corners.push(Object.freeze([c3d[0], ''' + value + ''', c3d[2], c3d[3]]));
                } else {
                    ''' + old + '''
                }''')
elif case == 2:
    old = "this._fillValue('fillcolor')"
    edit(old, '(this._oldColor || (this._oldColor = ' + old + '))')
elif case == 3:
    edit("this._fillValue('fillopacity')", '1')
elif case == 4:
    edit('phdr.owner.updateCoords().updateTransform();','phdr.owner.updateCoords();')
elif case == 5:
    # Evaluate both from the same frame, including on first construction.
    edit('depth: this._depth,', '''depth: this.faceNumber < 2 && this.polyhedron.faces.length > 1 ?
                    this.polyhedron.faces[1 - this.faceNumber].reduce(function (sum, i, _, face) {
                        return sum + Mat.innerProduct(this.view.matrix3DRotShift[3],
                            this.polyhedron.coords[i]) / face.length;
                    }.bind(this), 0) : this._depth,''')
elif case == 6:
    edit('camera: function () {\n        var b = this.board,','''camera: function () {
        if (this._oldCamera) {
            return JSON.parse(this._oldCamera);
        }
        var b = this.board,''')
    edit('return {\n            revision: this._cameraRevision,','''this._oldCamera = JSON.stringify({
            revision: this._cameraRevision,''')
    edit('box: this.bbox3D.map(function (row) { return row.slice(); })\n        };','''box: this.bbox3D.map(function (row) { return row.slice(); })
        });
        return JSON.parse(this._oldCamera);''')
elif case == 7:
    edit('sets.push(el.faceSet());','''if (!this.defaultAxes || !this.defaultAxes.xPlaneRear ||
                        this.defaultAxes.xPlaneRear.polyhedron !== el) {
                        sets.push(el.faceSet());
                    }''')
elif case == 8:
    edit('this.board.objects[face.id] === face && face._corners &&','face._corners &&')
elif case == 10:
    edit('previous.revision + 1', 'previous.revision')
else:
    raise ValueError(case)
p.write_text(text)
