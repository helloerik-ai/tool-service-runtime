import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    claimToolServiceInvocation,
    delegatedErikApiHeaders,
    parseToolServiceArguments,
    parseToolServiceInvocationRequest,
    parseToolServiceResult,
    ToolServiceInvocationError,
} from '../src/index.js';

const now = Date.parse('2026-12-14T12:00:00.000Z');
const credential = 'a'.repeat(43);
const headers = () => ({
    Authorization: `Bearer ${credential}`,
    'X-Erik-Tool-Service': 'connection-tools',
    'X-Erik-Tool': 'list_connections',
    'X-Erik-Invocation': 'tool-call-1',
    'X-Erik-Deadline': '2026-12-14T12:00:30.000Z',
});

test('claims one actor-bound invocation before exposing authoritative context', async () => {
    const request = parseToolServiceInvocationRequest(headers(), {
        serviceId: 'connection-tools', toolName: 'list_connections',
    }, { now: () => now });
    const parsed = await claimToolServiceInvocation({
        apiUrl: 'https://api.helloerik.ai',
        request,
        fetcher: async (_url, init) => {
            assert.equal(init?.method, 'POST');
            return new Response(JSON.stringify({ invocation: {
                serviceId: 'connection-tools',
                toolName: 'list_connections',
                invocationId: 'tool-call-1',
                actorId: 'actor-1',
                organizationId: 'org-1',
                conversationId: 'conversation-1',
                manifestRevision: 3,
                deadline: '2026-12-14T12:00:30.000Z',
                api: [{ method: 'GET', path: '/api/connections' }],
            } }), { status: 200 });
        },
    });
    assert.equal(parsed.actorId, 'actor-1');
    assert.equal(parsed.organizationId, 'org-1');
    assert.equal(parsed.conversationId, 'conversation-1');
    assert.equal(parsed.invocationId, 'tool-call-1');
    assert.equal(parsed.credential, credential);
    assert.deepEqual(delegatedErikApiHeaders(parsed.credential), {
        Authorization: `Bearer ${credential}`, Accept: 'application/json',
    });
});

test('refuses missing, repeated, wrong, malformed, expired and overlong invocation authority', () => {
    const cases: Array<Record<string, string | string[] | undefined>> = [
        { ...headers(), Authorization: undefined },
        { ...headers(), Authorization: ['Bearer ' + credential, 'Bearer ' + credential] },
        { ...headers(), 'X-Erik-Tool-Service': 'other-service' },
        { ...headers(), Authorization: 'Bearer short' },
        { ...headers(), 'X-Erik-Deadline': '2026-12-14T11:59:59.000Z' },
        { ...headers(), 'X-Erik-Deadline': '2026-12-14T12:01:00.001Z' },
    ];
    for (const source of cases) assert.throws(() => parseToolServiceInvocationRequest(source, {
        serviceId: 'connection-tools', toolName: 'list_connections',
    }, { now: () => now }), ToolServiceInvocationError);
});

test('refuses claim responses that replace any invocation-bound identity', async () => {
    const request = parseToolServiceInvocationRequest(headers(), {
        serviceId: 'connection-tools', toolName: 'list_connections',
    }, { now: () => now });
    await assert.rejects(claimToolServiceInvocation({
        apiUrl: 'https://api.helloerik.ai',
        request,
        fetcher: async () => new Response(JSON.stringify({ invocation: {
            serviceId: 'connection-tools', toolName: 'other_tool', invocationId: 'tool-call-1',
            actorId: 'actor-1', organizationId: 'org-1', manifestRevision: 1,
            deadline: '2026-12-14T12:00:30.000Z', api: [],
        } }), { status: 200 }),
    }), ToolServiceInvocationError);
});

test('combines transport cancellation with the invocation deadline', () => {
    const controller = new AbortController();
    const request = parseToolServiceInvocationRequest(headers(), {
        serviceId: 'connection-tools', toolName: 'list_connections',
    }, { now: () => now, signal: controller.signal });
    assert.equal(request.signal.aborted, false);
    controller.abort();
    assert.equal(request.signal.aborted, true);
});

test('parses bounded arguments and exact success or failure envelopes', () => {
    assert.deepEqual(parseToolServiceArguments({ connectionId: 'one' }), { connectionId: 'one' });
    assert.deepEqual(parseToolServiceResult(200, { result: { connections: [] } }), { result: { connections: [] } });
    assert.deepEqual(parseToolServiceResult(409, {
        error: { code: 'outcome_unknown', message: 'The operation may have completed.', outcome: 'unknown' },
    }), { error: { code: 'outcome_unknown', message: 'The operation may have completed.', outcome: 'unknown' } });
    assert.throws(() => parseToolServiceArguments([]), ToolServiceInvocationError);
    assert.throws(() => parseToolServiceResult(200, { result: true, extra: true }), TypeError);
    assert.throws(() => parseToolServiceResult(500, { error: { code: 'failed', message: 'Failed' } }), TypeError);
});
