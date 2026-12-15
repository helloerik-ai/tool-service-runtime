const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export function record(value) {
    if (value === null || Array.isArray(value) || typeof value !== 'object')
        return undefined;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null ? value : undefined;
}
export function assertSafeJson(value, label, options) {
    let bytes;
    try {
        bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
    }
    catch {
        throw new TypeError(`${label} must be JSON`);
    }
    if (bytes > options.maxBytes)
        throw new TypeError(`${label} is too large`);
    const visit = (item, depth) => {
        if (depth > (options.maxDepth ?? 20))
            throw new TypeError(`${label} is too deeply nested`);
        if (item === null || typeof item === 'string' || typeof item === 'boolean')
            return;
        if (typeof item === 'number') {
            if (!Number.isFinite(item))
                throw new TypeError(`${label} must contain finite numbers`);
            return;
        }
        if (Array.isArray(item)) {
            for (const child of item)
                visit(child, depth + 1);
            return;
        }
        const object = record(item);
        if (!object)
            throw new TypeError(`${label} must be JSON`);
        for (const [key, child] of Object.entries(object)) {
            if (FORBIDDEN_KEYS.has(key))
                throw new TypeError(`${label} contains a reserved key`);
            visit(child, depth + 1);
        }
    };
    visit(value, 0);
}
