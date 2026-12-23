// Reads the interface files (.stl) and makes up values of their types, so that tests cover what is added there by themselves.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repository } from './harness.js';

// Numbers that repeat for the same seed (mulberry32).
export function dice(seed) {
    const next = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return { next, between: (least, most) => least + (most - least) * next(), pick: list => list[Math.floor(next() * list.length)] };
}

const INTEGERS = { u8: [0, 255], u16: [0, 65535], u32: [0, 4294967295], u64: [0, 2 ** 53], i8: [-128, 127], i16: [-32768, 32767], i32: [-(2 ** 31), 2 ** 31 - 1], i64: [-(2 ** 53), 2 ** 53] };

// types: name with package -> { kind, ... }; classes: name with package -> { base, properties, methods }
export function readStl(...files) {
    const types = new Map(), classes = new Map();
    for (const file of files) {
        const text = readFileSync(join(repository, file), 'utf8').replace(/\/\/.*$/gm, '');
        const home = /package\s+([\w.]+)\s*;/.exec(text)[1];
        const named = name => (/^([ui]\d+|f32|f64|bool|string)$/.test(name) || name.includes('.') ? name : `${home}.${name}`);
        const fields = body => [...body.matchAll(/(\w+)\s*:\s*([\w.]+)/g)].map(([, name, type]) => ({ name, type: named(type) }));
        const words = body => body.split(',').map(word => word.trim()).filter(Boolean);
        for (const [, base, name, limits = ''] of text.matchAll(/quantity<\s*([\w.]+)\s*,[^>]*>\s*(\w+)\s*(?:\[([^\]]*)\])?\s*;/g)) {
            const end = key => { const found = new RegExp(`${key}:\\s*([-\\d.]+)`).exec(limits); return found ? Number(found[1]) : undefined; };
            types.set(named(name), { kind: 'number', base, min: end('min'), max: end('max') });
        }
        for (const [, kind, element, name] of text.matchAll(/(sequence|optional)<\s*([\w.]+)[^>]*>\s*(\w+)\s*;/g)) types.set(named(name), { kind, element: named(element) });
        for (const [, name, body] of text.matchAll(/enum\s+(\w+)\s*:\s*\w+\s*\{([^}]*)\}/g)) types.set(named(name), { kind: 'enum', values: words(body) });
        for (const [, name, body] of text.matchAll(/variant\s+(\w+)\s*\{([^}]*)\}/g)) types.set(named(name), { kind: 'variant', options: words(body).map(named) });
        for (const [, name, body] of text.matchAll(/struct\s+(\w+)\s*\{([^}]*)\}/g)) types.set(named(name), { kind: 'struct', fields: fields(body) });
        for (const [, name, base, body] of text.matchAll(/class\s+(\w+)\s*(?::\s*extends\s+([\w.]+)\s*)?\{([^}]*)\}/g)) {
            classes.set(named(name), {
                base: base && named(base),
                properties: [...body.matchAll(/var\s+(\w+)\s*:\s*([\w.]+)/g)].map(([, property, type]) => ({ name: property, type: named(type) })),
                methods: [...body.matchAll(/fn\s+(\w+)\s*\(([^)]*)\)(?:\s*->\s*([\w.]+))?/g)].map(([, method, parameters, result]) => ({ name: method, parameters: fields(parameters), result: result && named(result) })),
            });
        }
    }
    return { types, classes };
}

// A value of this type that its limits allow. `string(field)` gives the texts, `number` numbers without two limits.
export function valueOf(types, name, random, { string = () => 'text', number = (min, max) => random.between(min ?? -1000, max ?? (min ?? 0) + 1000) } = {}, field = '') {
    const again = (type, of) => valueOf(types, type, random, { string, number }, of);
    if (name === 'string') return string(field);
    if (name === 'bool') return random.next() < 0.5;
    if (name === 'f32') return Math.fround(number());
    if (name === 'f64') return number();
    if (INTEGERS[name]) return Math.floor(random.between(0, Math.min(INTEGERS[name][1], 1000)));
    const type = types.get(name);
    if (!type) throw new Error(`no type ${name}`);
    if (type.kind === 'number') {
        const value = number(type.min, type.max);
        return INTEGERS[type.base] ? Math.floor(value) : type.base === 'f32' ? Math.fround(value) : value;
    }
    if (type.kind === 'enum') return random.pick(type.values);
    if (type.kind === 'struct') return Object.fromEntries(type.fields.map(f => [f.name, again(f.type, f.name)]));
    if (type.kind === 'variant') { const option = random.pick(type.options); return { type: option, value: again(option, field) }; }
    if (type.kind === 'optional') return random.next() < 0.3 ? null : again(type.element, field);
    return Array.from({ length: Math.floor(random.between(0, 4)) }, () => again(type.element, field)); // sequence
}

// Values that are wrong for this type, or at the very edge of it: [what, JSON]
// Two are left out because they end sen 0.7.2 itself, before anything of ours sees them: the name of a value that an enum does not
// have, and a number too big for a double, such as 1e999. The page and the commander never send them.
export function oddValuesOf(types, name) {
    const type = types.get(name);
    const always = [['nothing', 'null'], ['a list in a list', '[[]]'], ['an object', '{"a":1}']];
    if (name === 'string') return [...always, ['no text', '""'], ['a long text', JSON.stringify('x'.repeat(5000))], ['odd letters', JSON.stringify('ñ "\'\\ <b>\u0000 飛')], ['a number', '7']];
    if (name === 'bool') return [...always, ['a text', '"perhaps"'], ['a number', '7']];
    if (/^[uif]\d+$/.test(name) || type?.kind === 'number')
        return [...always, ...['0', '-1', '1e6', '-1e6', '1e300', '-1e300', '1e-300', '1.5', '4294967296', '18446744073709551616'].map(n => [n, n]), ['a text', '"seven"']];
    if (type.kind === 'enum') return [...always, ['a number', '200'], ['-1', '-1']];
    if (type.kind === 'sequence') return [...always, ['an empty list', '[]'], ['a list of nothing', '[null]'], ['a text', '"abc"'], ['a long list', `[${'null,'.repeat(300)}null]`]];
    return [...always, ['an empty list', '[]'], ['a text', '"abc"'], ['an unknown type', '{"type":"fleet.Nonsense","value":{}}']];
}
