export const TOOL_SERVICE_MANIFEST_PATH = '/.well-known/erik-tool-service.json';
export const TOOL_SERVICE_REGISTRATION_PATH = '/api/tool-service/register';
export const TOOL_SERVICE_INVOCATION_CLAIM_PATH = '/api/tool-service/invocation/claim';
export const TOOL_SERVICE_INVOCATION_PREFIX = '/erik/tool-service/tools/';

export const TOOL_SERVICE_HEADERS = {
    service: 'X-Erik-Tool-Service',
    tool: 'X-Erik-Tool',
    invocation: 'X-Erik-Invocation',
    deadline: 'X-Erik-Deadline',
} as const;

export function toolServiceInvocationPath(toolName: string): string {
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(toolName)) throw new TypeError('Invalid tool-service tool name');
    return `${TOOL_SERVICE_INVOCATION_PREFIX}${encodeURIComponent(toolName)}`;
}
