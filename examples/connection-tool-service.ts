import {
    claimToolServiceInvocation,
    delegatedErikApiHeaders,
    parseToolServiceArguments,
    parseToolServiceInvocationRequest,
    parseToolServiceManifest,
    registerToolService,
    toolServiceInvocationPath,
    type ToolServiceErrorOutcome,
    TOOL_SERVICE_MANIFEST_PATH,
    ToolServiceInvocationError,
} from '@helloerik-ai/tool-service-runtime';

export const connectionToolManifest = parseToolServiceManifest({
    version: 1,
    service: {
        id: 'connection-tools',
        name: 'Connection tools',
        description: 'Manage Erik connections through the existing application API.',
    },
    tools: [{
        name: 'disconnect_connection',
        title: 'Disconnect connection',
        description: 'Disconnects one connection when the acting member is authorized.',
        inputSchema: {
            type: 'object',
            properties: { connectionId: { type: 'string', minLength: 1, maxLength: 200 } },
            required: ['connectionId'],
            additionalProperties: false,
        },
        outputSchema: {
            type: 'object',
            properties: {
                disconnected: { type: 'boolean' },
                connectionId: { type: 'string' },
            },
            required: ['disconnected', 'connectionId'],
            additionalProperties: false,
        },
        api: [{ method: 'POST', path: '/api/connections/{connectionId}/disconnect' }],
    }],
});

export interface ConnectionToolServiceConfig {
    apiUrl: string;
    publicDomain: string;
    registrationSecret: string;
    fetcher?: typeof fetch;
}

export async function registerConnectionToolService(config: ConnectionToolServiceConfig): Promise<void> {
    await registerToolService({
        apiUrl: config.apiUrl,
        serviceId: connectionToolManifest.service.id,
        expectedDomain: config.publicDomain,
        secret: config.registrationSecret,
        ...(config.fetcher && { fetcher: config.fetcher }),
    });
}

function error(status: number, code: string, message: string, outcome: ToolServiceErrorOutcome): Response {
    return Response.json({ error: { code, message, outcome } }, { status });
}

async function invokeConnectionTool(request: Request, config: ConnectionToolServiceConfig): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== toolServiceInvocationPath('disconnect_connection')) {
        return error(404, 'tool_not_found', 'Tool not found.', 'not-started');
    }

    let invocation;
    try {
        invocation = parseToolServiceInvocationRequest(request.headers, {
            serviceId: connectionToolManifest.service.id,
            toolName: 'disconnect_connection',
        }, { signal: request.signal });
    } catch {
        return error(401, 'invalid_invocation', 'Invocation authentication required.', 'not-started');
    }
    let args: Record<string, unknown>;
    try { args = parseToolServiceArguments(await request.json()); }
    catch { return error(400, 'invalid_arguments', 'A valid JSON object is required.', 'not-started'); }
    if (Object.keys(args).length !== 1 || typeof args.connectionId !== 'string'
        || !args.connectionId || args.connectionId.length > 200) {
        return error(400, 'invalid_arguments', 'A valid connectionId is required.', 'not-started');
    }

    let claimed;
    try {
        claimed = await claimToolServiceInvocation({
            apiUrl: config.apiUrl,
            request: invocation,
            ...(config.fetcher && { fetcher: config.fetcher }),
        });
    } catch (cause) {
        if (cause instanceof ToolServiceInvocationError && [401, 408].includes(cause.status)) {
            return error(cause.status, 'invalid_invocation', 'Invocation authentication required.', 'not-started');
        }
        return error(502, 'claim_unavailable', 'Erik could not verify the invocation.', 'not-started');
    }

    let apiResponse: Response;
    try {
        apiResponse = await (config.fetcher ?? fetch)(
            `${config.apiUrl}/api/connections/${encodeURIComponent(args.connectionId)}/disconnect`,
            {
                method: 'POST',
                redirect: 'error',
                signal: claimed.signal,
                headers: delegatedErikApiHeaders(claimed.credential),
            },
        );
    } catch {
        return error(502, 'outcome_unknown', 'The connection may have been disconnected.', 'unknown');
    }
    if (!apiResponse.ok) {
        if (apiResponse.status >= 400 && apiResponse.status < 500) {
            return error(apiResponse.status, 'api_refused', 'Erik refused the requested operation.', 'not-started');
        }
        return error(502, 'outcome_unknown', 'The connection may have been disconnected.', 'unknown');
    }
    return Response.json({ result: { disconnected: true, connectionId: args.connectionId } });
}

export async function handleConnectionToolRequest(request: Request, config: ConnectionToolServiceConfig): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === TOOL_SERVICE_MANIFEST_PATH) {
        return Response.json(connectionToolManifest);
    }
    return invokeConnectionTool(request, config);
}
