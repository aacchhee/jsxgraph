// Display the parser's grouping, keeping user-supplied tokens as text nodes.
// Fractions and exponents supply their own grouping. Parentheses still matter
// for a negative or compound base and for the right side of subtraction.
function math(tag, ...children) {
    const node = document.createElementNS('http://www.w3.org/1998/Math/MathML', tag);
    node.append(...children);
    return node;
}

const operator = (op) => math('mo', op === '*' ? '·' : op === '-' ? '−' : op);
const group = (node) => math('mrow', operator('('), node, operator(')'));

function layout({ token, strength, left, right }) {
    if (!left) {
        if (/^[.\d]/.test(token)) return math('mn', token);
        return math('mi', token === 'pi' ? 'π' : token);
    }
    const a = layout(left);
    if (!right) {
        if (token === 'sqrt' || token === 'root') return math('msqrt', a);
        if (token === 'abs') return math('mrow', operator('|'), a, operator('|'));
        if (token === '-' || token === '+')
            return math('mrow', operator(token), left.strength <= strength ? group(a) : a);
        return math('mrow', math('mi', token), group(a));
    }
    const b = layout(right);
    if (token === 'root') return math('mroot', a, b);
    if (token === 'lg' || token === 'log') return math('mrow', math('msub', math('mi', 'log'), b), group(a));
    if (token === '/') return math('mfrac', a, b);
    if (token === '^') return math('msup', left.strength <= strength ? group(a) : a, b);
    const wrapRight =
        right.strength < strength ||
        (token === '-' && right.strength === strength) ||
        (!right.right && (right.token === '+' || right.token === '-'));
    return math('mrow', left.strength < strength ? group(a) : a, operator(token), wrapRight ? group(b) : b);
}

export function formulaLabel(tree, text) {
    if (!tree || typeof MathMLElement === 'undefined') return text;
    return math('math', layout(tree));
}
