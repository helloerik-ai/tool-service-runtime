import { readLimitedJson } from './http.js';
import { assertSafeJson, record } from './json.js';
import { parseToolServiceManifest } from './manifest.js';
import { TOOL_SERVICE_HEADERS, TOOL_SERVICE_INVOCATION_CLAIM_PATH } from './protocol.js';
export class ToolServiceInvocationError extends Error {
    code;
    field;
    status;
    constructor(code, field, status) {
        super(code === 'expired' ? 'Tool-service invocation expired' : 'Tool-service invocation authentication required');
        this.code = code;
        this.field = field;
        this.name = 'ToolServiceInvocationError';
        this.status = status ?? (code === 'expired' ? 408 : code === 'invalid' ? 400 : 401);
    }
}
function values(source, name) {
    if (source instanceof Headers) {
        const value = source.get(name);
        return value === null ? [] : [value];
    }
    return Object.entries(source)
        .filter(([key]) => key.toLowerCase() === name.toLowerCase())
        .flatMap(([, value]) => value === undefined ? [] : Array.isArray(value) ? value : [value]);
}
function header(source, name) {
    const found = values(source, name);
    if (found.length === 0)
        throw new ToolServiceInvocationError('missing', name);
    if (found.length !== 1 || found[0].includes(','))
        throw new ToolServiceInvocationError('multiple', name);
    if (!found[0].trim())
        throw new ToolServiceInvocationError('empty', name);
    return found[0];
}
function identity(value, field) {
    if (typeof value !== 'string' || value.length > 200 || !/^[\x21-\x7e]+$/.test(value)) {
        throw new ToolServiceInvocationError('invalid', field);
    }
    return value;
}
export function parseToolServiceInvocationRequest(source, expected, options = {}) {
    const serviceId = header(source, TOOL_SERVICE_HEADERS.service);
    const toolName = header(source, TOOL_SERVICE_HEADERS.tool);
    if (serviceId !== expected.serviceId || toolName !== expected.toolName) {
        throw new ToolServiceInvocationError('wrong-identity', TOOL_SERVICE_HEADERS.service);
    }
    const authorization = header(source, 'Authorization');
    const match = /^Bearer ([A-Za-z0-9._~-]{32,2048})$/.exec(authorization);
    if (!match)
        throw new ToolServiceInvocationError('invalid', 'Authorization');
    const deadlineValue = header(source, TOOL_SERVICE_HEADERS.deadline);
    const deadline = new Date(deadlineValue);
    if (!Number.isFinite(deadline.getTime()) || deadline.toISOString() !== deadlineValue) {
        throw new ToolServiceInvocationError('invalid', TOOL_SERVICE_HEADERS.deadline);
    }
    const remaining = deadline.getTime() - (options.now ?? Date.now)();
    if (remaining <= 0)
        throw new ToolServiceInvocationError('expired', TOOL_SERVICE_HEADERS.deadline);
    if (remaining > 60_000)
        throw new ToolServiceInvocationError('invalid', TOOL_SERVICE_HEADERS.deadline);
    const deadlineSignal = AbortSignal.timeout(remaining);
    return {
        serviceId,
        toolName,
        invocationId: identity(header(source, TOOL_SERVICE_HEADERS.invocation), TOOL_SERVICE_HEADERS.invocation),
        credential: match[1],
        deadline,
        signal: options.signal ? AbortSignal.any([options.signal, deadlineSignal]) : deadlineSignal,
    };
}
function exactApiOrigin(value) {
    try {
        const url = new URL(value);
        return url.origin === value && !url.username && !url.password && !url.hostname.includes('*')
            && (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)));
    }
    catch {
        return false;
    }
}
export async function claimToolServiceInvocation(input) {
    if (!exactApiOrigin(input.apiUrl))
        throw new ToolServiceInvocationError('invalid', 'apiUrl');
    const request = input.request;
    const response = await (input.fetcher ?? fetch)(`${input.apiUrl}${TOOL_SERVICE_INVOCATION_CLAIM_PATH}`, {
        method: 'POST',
        redirect: 'error',
        signal: request.signal,
        headers: {
            Authorization: `Bearer ${request.credential}`,
            [TOOL_SERVICE_HEADERS.service]: request.serviceId,
            [TOOL_SERVICE_HEADERS.tool]: request.toolName,
            [TOOL_SERVICE_HEADERS.invocation]: request.invocationId,
            [TOOL_SERVICE_HEADERS.deadline]: request.deadline.toISOString(),
            Accept: 'application/json',
        },
    });
    if (!response.ok)
        throw new ToolServiceInvocationError('claim-failed', 'response', response.status);
    const root = record(await readLimitedJson(response, 16 * 1024, () => new ToolServiceInvocationError('claim-failed', 'response', 502)));
    const invocation = record(root?.invocation);
    if (!root || Object.keys(root).some(key => key !== 'invocation') || !invocation
        || Object.keys(invocation).some(key => ![
            'serviceId', 'toolName', 'invocationId', 'actorId', 'organizationId', 'conversationId',
            'manifestRevision', 'deadline', 'api',
        ].includes(key)) || invocation.serviceId !== request.serviceId || invocation.toolName !== request.toolName
        || invocation.invocationId !== request.invocationId || invocation.deadline !== request.deadline.toISOString()
        || !Number.isInteger(invocation.manifestRevision) || invocation.manifestRevision < 1
        || !Array.isArray(invocation.api)) {
        throw new ToolServiceInvocationError('claim-failed', 'response', 502);
    }
    let api;
    try {
        api = parseToolServiceManifest({
            version: 1,
            service: { id: request.serviceId, name: 'Claimed service', description: 'Claimed service authority.' },
            tools: [{
                    name: request.toolName,
                    title: 'Claimed tool',
                    description: 'Claimed invocation authority.',
                    inputSchema: { type: 'object', properties: {} },
                    api: invocation.api,
                }],
        }).tools[0].api;
    }
    catch {
        throw new ToolServiceInvocationError('claim-failed', 'response', 502);
    }
    return {
        ...request,
        actorId: identity(invocation.actorId, 'actorId'),
        organizationId: identity(invocation.organizationId, 'organizationId'),
        ...(invocation.conversationId !== undefined && { conversationId: identity(invocation.conversationId, 'conversationId') }),
        manifestRevision: invocation.manifestRevision,
        api,
    };
}
export function parseToolServiceArguments(value) {
    const argumentsValue = record(value);
    if (!argumentsValue)
        throw new ToolServiceInvocationError('invalid', 'arguments');
    try {
        assertSafeJson(argumentsValue, 'Tool-service arguments', { maxBytes: 256 * 1024 });
    }
    catch {
        throw new ToolServiceInvocationError('invalid', 'arguments');
    }
    return structuredClone(argumentsValue);
}
export function parseToolServiceResult(status, value) {
    const envelope = record(value);
    try {
        assertSafeJson(value, 'Tool-service result', { maxBytes: 1024 * 1024 });
    }
    catch {
        throw new TypeError('Invalid tool-service result');
    }
    if (status >= 200 && status < 300) {
        if (!envelope || !Object.hasOwn(envelope, 'result') || Object.keys(envelope).some(key => key !== 'result')) {
            throw new TypeError('Invalid tool-service result');
        }
        return { result: structuredClone(envelope.result) };
    }
    const error = record(envelope?.error);
    if (!envelope || Object.keys(envelope).some(key => key !== 'error') || !error
        || Object.keys(error).some(key => !['code', 'message', 'outcome'].includes(key))
        || typeof error.code !== 'string' || !/^[a-z][a-z0-9_]{1,63}$/.test(error.code)
        || typeof error.message !== 'string' || !error.message.trim() || error.message.length > 500
        || (error.outcome !== 'not-started' && error.outcome !== 'unknown')) {
        throw new TypeError('Invalid tool-service error');
    }
    return { error: { code: error.code, message: error.message, outcome: error.outcome } };
}
export function delegatedErikApiHeaders(credential) {
    if (!/^[A-Za-z0-9._~-]{32,2048}$/.test(credential))
        throw new TypeError('Invalid delegated Erik credential');
    return { Authorization: `Bearer ${credential}`, Accept: 'application/json' };
}
