import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerToolService, ToolServiceRegistrationError } from '../src/index.js';

const secret = 'r'.repeat(43);

test('registers against the exact tool-service namespace and verifies fixed identity', async () => {
    const result = await registerToolService({
        apiUrl: 'https://api.helloerik.ai',
        serviceId: 'connection-tools',
        expectedDomain: 'connection-tools.helloerik.ai',
        secret,
        fetcher: async (url, init) => {
            assert.equal(url, 'https://api.helloerik.ai/api/tool-service/register');
            assert.equal(new Headers(init?.headers).get('X-Erik-Tool-Service'), 'connection-tools');
            return new Response(JSON.stringify({
                id: 'connection-tools',
                domain: 'connection-tools.helloerik.ai',
                lastSeenAt: '2026-12-14T12:00:00.000Z',
                manifestRevision: 3,
                manifestDigest: 'd'.repeat(43),
            }), { status: 200 });
        },
    });
    assert.equal(result.manifestRevision, 3);
});

test('refuses malformed input and a registration response for another service', async () => {
    await assert.rejects(registerToolService({
        apiUrl: 'http://api.helloerik.ai', serviceId: 'connection-tools',
        expectedDomain: 'connection-tools.helloerik.ai', secret,
    }), ToolServiceRegistrationError);
    await assert.rejects(registerToolService({
        apiUrl: 'https://api.helloerik.ai', serviceId: 'connection-tools',
        expectedDomain: 'connection-tools.helloerik.ai', secret,
        fetcher: async () => new Response(JSON.stringify({
            id: 'other-service', domain: 'connection-tools.helloerik.ai',
            lastSeenAt: '2026-12-14T12:00:00.000Z', manifestRevision: 1, manifestDigest: 'd'.repeat(43),
        }), { status: 200 }),
    }), ToolServiceRegistrationError);
});

test('requires canonical liveness time and stops reading an oversized streamed response', async () => {
    await assert.rejects(registerToolService({
        apiUrl: 'https://api.helloerik.ai', serviceId: 'connection-tools',
        expectedDomain: 'connection-tools.helloerik.ai', secret,
        fetcher: async () => new Response(JSON.stringify({
            id: 'connection-tools', domain: 'connection-tools.helloerik.ai',
            lastSeenAt: '2026-12-14 12:00:00Z', manifestRevision: 1, manifestDigest: 'd'.repeat(43),
        }), { status: 200 }),
    }), ToolServiceRegistrationError);

    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
        pull(controller) { controller.enqueue(new Uint8Array(9 * 1024)); },
        cancel() { cancelled = true; },
    });
    await assert.rejects(registerToolService({
        apiUrl: 'https://api.helloerik.ai', serviceId: 'connection-tools',
        expectedDomain: 'connection-tools.helloerik.ai', secret,
        fetcher: async () => new Response(body, { status: 200 }),
    }), ToolServiceRegistrationError);
    assert.equal(cancelled, true);
});
