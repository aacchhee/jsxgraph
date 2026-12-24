const assert = require('node:assert/strict');
const test = require('node:test');
const { plain } = require('./scenes.cjs');

function picture(id, target = id, stroke = 'red', definition = false) {
    const gradient = 'boardP' + target + '_gradient';
    return [
        '<svg>',
        definition ? '<linearGradient id="' + gradient + '"/>' : '',
        '<ellipse id="boardP' + id + '" stroke="' + stroke + '" fill="url(#' + gradient + ')"/>',
        '<ellipse id="boardP' + (id + 1) + '"/></svg>'
    ].join('');
}

test('a gradient URL can outlive its definition after removal', () => {
    const first = plain(picture(848));
    assert.notEqual(first, plain(picture(849, 850)));
    assert.notEqual(first, plain(picture(849, 849, 'blue')));
    assert.notEqual(first, plain(picture(849, 849, 'red', true)));
    assert.notEqual(plain(picture(848, 1000)), plain(picture(849, 1001)));
    assert.equal(first, plain(picture(849)));
});
