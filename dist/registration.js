import { TOOL_SERVICE_HEADERS, TOOL_SERVICE_REGISTRATION_PATH } from './protocol.js';
import { readLimitedJson } from './http.js';
export class ToolServiceRegistrationError extends Error {
    status;
    constructor(status) {
        super(`Tool-service registration failed with HTTP ${status}`);
        this.status = status;
        this.name = 'ToolServiceRegistrationError';
    }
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
function canonicalDomain(value) {
    if (typeof value !== 'string' || !value || value.length > 300)
        return false;
    try {
        const url = new URL(`https://${value}`);
        return url.host === value && url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password
            && !url.hostname.includes('*');
    }
    catch {
        return false;
    }
}
export async function registerToolService(input) {
    if (!exactApiOrigin(input.apiUrl) || !canonicalDomain(input.expectedDomain)
        || !/^[a-z][a-z0-9-]{1,49}$/.test(input.serviceId)
        || !/^[A-Za-z0-9_-]{32,512}$/.test(input.secret)) {
        throw new ToolServiceRegistrationError(400);
    }
    const response = await (input.fetcher ?? fetch)(`${input.apiUrl}${TOOL_SERVICE_REGISTRATION_PATH}`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: {
            Authorization: `Bearer ${input.secret}`,
            [TOOL_SERVICE_HEADERS.service]: input.serviceId,
            Accept: 'application/json',
        },
    });
    if (!response.ok)
        throw new ToolServiceRegistrationError(response.status);
    const value = await readLimitedJson(response, 16 * 1024, () => new ToolServiceRegistrationError(502));
    if (!value || Array.isArray(value) || typeof value !== 'object')
        throw new ToolServiceRegistrationError(502);
    const result = value;
    if (Object.keys(result).some(key => !['id', 'domain', 'lastSeenAt', 'manifestRevision', 'manifestDigest'].includes(key))
        || result.id !== input.serviceId || result.domain !== input.expectedDomain || !canonicalDomain(result.domain)
        || !Number.isInteger(result.manifestRevision) || result.manifestRevision < 1
        || typeof result.manifestDigest !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(result.manifestDigest)
        || typeof result.lastSeenAt !== 'string' || !Number.isFinite(Date.parse(result.lastSeenAt))
        || new Date(result.lastSeenAt).toISOString() !== result.lastSeenAt) {
        throw new ToolServiceRegistrationError(502);
    }
    return {
        id: result.id,
        domain: result.domain,
        manifestRevision: result.manifestRevision,
        manifestDigest: result.manifestDigest,
    };
}
