import { createHash } from 'node:crypto';
import { assertSafeJson, record } from './json.js';
export class ToolServiceManifestError extends Error {
    name = 'ToolServiceManifestError';
}
const SERVICE_ID = /^[a-z][a-z0-9-]{1,49}$/;
const TOOL_NAME = /^[a-z][a-z0-9_]{1,63}$/;
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const LITERAL_SEGMENT = /^[A-Za-z0-9._~-]+$/;
const PARAMETER_SEGMENT = /^\{[a-z][A-Za-z0-9]{0,63}\}$/;
function text(value, label, max) {
    if (typeof value !== 'string' || !value.trim() || value.length > max) {
        throw new ToolServiceManifestError(`Invalid tool-service manifest ${label}`);
    }
    return value;
}
function parseSchema(value, label) {
    const schema = record(value);
    if (!schema || schema.type !== 'object' || !record(schema.properties)) {
        throw new ToolServiceManifestError(`Invalid tool-service manifest ${label}`);
    }
    try {
        assertSafeJson(schema, `Tool-service manifest ${label}`, { maxBytes: 64 * 1024 });
    }
    catch (error) {
        throw new ToolServiceManifestError(error.message);
    }
    return structuredClone(schema);
}
export function validToolServiceRoutePattern(value) {
    if (typeof value !== 'string' || value.length > 300 || !value.startsWith('/api/'))
        return false;
    const segments = value.slice(1).split('/');
    if (segments.some(segment => !segment || segment === '.' || segment === '..'
        || (!LITERAL_SEGMENT.test(segment) && !PARAMETER_SEGMENT.test(segment))))
        return false;
    const parameters = segments.filter(segment => PARAMETER_SEGMENT.test(segment));
    return new Set(parameters).size === parameters.length;
}
function parseGrant(value, index) {
    const grant = record(value);
    if (!grant || Object.keys(grant).some(key => !['method', 'path'].includes(key))
        || !METHODS.has(grant.method) || !validToolServiceRoutePattern(grant.path)) {
        throw new ToolServiceManifestError(`Invalid tool-service API grant ${index + 1}`);
    }
    return { method: grant.method, path: grant.path };
}
export function parseToolServiceManifest(value) {
    const root = record(value);
    const service = record(root?.service);
    if (!root || Object.keys(root).some(key => !['version', 'service', 'tools'].includes(key))
        || root.version !== 1 || !service || Object.keys(service).some(key => !['id', 'name', 'description'].includes(key))
        || !Array.isArray(root.tools) || root.tools.length > 50) {
        throw new ToolServiceManifestError('Invalid tool-service manifest');
    }
    const parsedService = {
        id: text(service.id, 'service id', 50),
        name: text(service.name, 'service name', 120),
        description: text(service.description, 'service description', 2_000),
    };
    if (!SERVICE_ID.test(parsedService.id))
        throw new ToolServiceManifestError('Invalid tool-service manifest service id');
    const names = new Set();
    const tools = root.tools.map((value, toolIndex) => {
        const tool = record(value);
        if (!tool || Object.keys(tool).some(key => !['name', 'title', 'description', 'inputSchema', 'outputSchema', 'api'].includes(key))
            || !Array.isArray(tool.api) || tool.api.length > 30) {
            throw new ToolServiceManifestError(`Invalid tool-service manifest tool ${toolIndex + 1}`);
        }
        const name = text(tool.name, 'tool name', 64);
        if (!TOOL_NAME.test(name) || names.has(name)) {
            throw new ToolServiceManifestError('Invalid or duplicate tool-service tool name');
        }
        const api = tool.api.map(parseGrant).sort((left, right) => left.method.localeCompare(right.method) || left.path.localeCompare(right.path));
        if (new Set(api.map(grant => `${grant.method} ${grant.path}`)).size !== api.length) {
            throw new ToolServiceManifestError(`Duplicate API grant for ${name}`);
        }
        names.add(name);
        return {
            name,
            title: text(tool.title, 'tool title', 120),
            description: text(tool.description, 'tool description', 2_000),
            inputSchema: parseSchema(tool.inputSchema, `${name} input schema`),
            ...(tool.outputSchema !== undefined && { outputSchema: parseSchema(tool.outputSchema, `${name} output schema`) }),
            api,
        };
    });
    return { version: 1, service: parsedService, tools };
}
function canonical(value) {
    if (Array.isArray(value))
        return value.map(canonical);
    const object = record(value);
    if (!object)
        return value;
    return Object.fromEntries(Object.keys(object).sort().map(key => [key, canonical(object[key])]));
}
export function toolServiceManifestDigest(manifest) {
    const parsed = parseToolServiceManifest(manifest);
    return createHash('sha256').update(JSON.stringify(canonical(parsed))).digest('base64url');
}
export function toolServiceAuthorizationContracts(manifest) {
    return parseToolServiceManifest(manifest).tools.map(tool => ({
        tool: tool.name,
        api: tool.api.map(grant => ({ ...grant })),
    }));
}
export function matchesToolServiceApiGrant(grant, method, pathname) {
    if (grant.method !== method || !validToolServiceRoutePattern(grant.path) || pathname.includes('?') || pathname.includes('#')) {
        return false;
    }
    const patternSegments = grant.path.slice(1).split('/');
    const pathSegments = pathname.startsWith('/') ? pathname.slice(1).split('/') : [];
    if (patternSegments.length !== pathSegments.length)
        return false;
    return patternSegments.every((pattern, index) => {
        const encoded = pathSegments[index];
        if (!encoded)
            return false;
        let segment;
        try {
            segment = decodeURIComponent(encoded);
        }
        catch {
            return false;
        }
        if (!segment || segment === '.' || segment === '..' || segment.includes('/') || segment.includes('\\'))
            return false;
        return PARAMETER_SEGMENT.test(pattern) || pattern === segment;
    });
}
