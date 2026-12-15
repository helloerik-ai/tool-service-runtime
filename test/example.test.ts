import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    connectionToolManifest,
    handleConnectionToolRequest,
    registerConnectionToolService,
} from '../examples/connection-tool-service.js';

const credential = 'a'.repeat(43);
const deadline = new Date(Date.now() + 30_000).toISOString();
const connectionId = '11111111-1111-4111-8111-111111111111';

function invocation(body: unknown): Request {
    return new Request('https://connection-tools.example/erik/tool-service/tools/disconnect_connection', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${credential}`,
            'Content-Type': 'application/json',
            'X-Erik-Tool-Service': 'connection-tools',
            'X-Erik-Tool': 'disconnect_connection',
            'X-Erik-Invocation': 'tool-call-1',
            'X-Erik-Deadline': deadline,
        },
        body: JSON.stringify(body),
    });
}

test('instantiates discovery, registration, claim and the existing connection route', async () => {
    const calls: string[] = [];
    const config = {
        apiUrl: 'https://api.helloerik.ai',
        publicDomain: 'connection-tools.example',
        registrationSecret: 'r'.repeat(43),
        fetcher: async (input, init) => {
            const url = String(input);
            calls.push(url);
            if (url.endsWith('/api/tool-service/register')) {
                return Response.json({
                    id: 'connection-tools', domain: 'connection-tools.example',
                    lastSeenAt: new Date().toISOString(), manifestRevision: 1, manifestDigest: 'd'.repeat(43),
                });
            }
            if (url.endsWith('/api/tool-service/invocation/claim')) {
                return Response.json({ invocation: {
                    serviceId: 'connection-tools',
                    toolName: 'disconnect_connection',
                    invocationId: 'tool-call-1',
                    actorId: 'alice',
                    organizationId: 'acme-studio',
                    conversationId: 'conversation-1',
                    manifestRevision: 1,
                    deadline,
                    api: [{ method: 'POST', path: '/api/connections/{connectionId}/disconnect' }],
                } });
            }
            assert.equal(url, `https://api.helloerik.ai/api/connections/${connectionId}/disconnect`);
            assert.equal(init?.method, 'POST');
            const headers = new Headers(init?.headers);
            assert.equal(headers.get('Authorization'), `Bearer ${credential}`);
            assert.equal(headers.has('X-Erik-Org'), false);
            return new Response(null, { status: 204 });
        },
    } satisfies Parameters<typeof handleConnectionToolRequest>[1];
    const manifestResponse = await handleConnectionToolRequest(new Request(
        'https://connection-tools.example/.well-known/erik-tool-service.json'), config);
    assert.deepEqual(await manifestResponse.json(), connectionToolManifest);
    await registerConnectionToolService(config);
    const response = await handleConnectionToolRequest(invocation({ connectionId }), config);
    assert.deepEqual(calls, [
        'https://api.helloerik.ai/api/tool-service/register',
        'https://api.helloerik.ai/api/tool-service/invocation/claim',
        `https://api.helloerik.ai/api/connections/${connectionId}/disconnect`,
    ]);
    assert.deepEqual(await response.json(), {
        result: { disconnected: true, connectionId },
    });
    assert.equal(connectionToolManifest.tools[0]!.api[0]!.path, '/api/connections/{connectionId}/disconnect');
});

test('does no work when Erik refuses the invocation claim', async () => {
    let apiCalls = 0;
    const response = await handleConnectionToolRequest(invocation({ connectionId }), {
        apiUrl: 'https://api.helloerik.ai',
        publicDomain: 'connection-tools.example',
        registrationSecret: 'r'.repeat(43),
        fetcher: async () => {
            apiCalls += 1;
            return new Response(null, { status: 401 });
        },
    });
    assert.equal(apiCalls, 1);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
        error: { code: 'invalid_invocation', message: 'Invocation authentication required.', outcome: 'not-started' },
    });
});

test('refuses model arguments that try to choose an organization', async () => {
    let calls = 0;
    const response = await handleConnectionToolRequest(invocation({
        connectionId, organizationId: 'another-organization',
    }), {
        apiUrl: 'https://api.helloerik.ai',
        publicDomain: 'connection-tools.example',
        registrationSecret: 'r'.repeat(43),
        fetcher: async () => { calls += 1; return new Response(null, { status: 500 }); },
    });
    assert.equal(calls, 0);
    assert.equal(response.status, 400);
});

test('reports an unknown outcome when Erik fails after mutation dispatch', async () => {
    let calls = 0;
    const response = await handleConnectionToolRequest(invocation({ connectionId }), {
        apiUrl: 'https://api.helloerik.ai',
        publicDomain: 'connection-tools.example',
        registrationSecret: 'r'.repeat(43),
        fetcher: async input => {
            calls += 1;
            if (String(input).endsWith('/claim')) {
                return Response.json({ invocation: {
                    serviceId: 'connection-tools', toolName: 'disconnect_connection', invocationId: 'tool-call-1',
                    actorId: 'alice', organizationId: 'acme-studio', manifestRevision: 1, deadline,
                    api: [{ method: 'POST', path: '/api/connections/{connectionId}/disconnect' }],
                } });
            }
            return Response.json({ error: 'cleanup failed' }, { status: 500 });
        },
    });
    assert.equal(calls, 2);
    assert.deepEqual(await response.json(), {
        error: { code: 'outcome_unknown', message: 'The connection may have been disconnected.', outcome: 'unknown' },
    });
});
