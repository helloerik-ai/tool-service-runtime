import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
    matchesToolServiceApiGrant,
    parseToolServiceManifest,
    toolServiceAuthorizationContracts,
    toolServiceManifestDigest,
    ToolServiceManifestError,
    validToolServiceRoutePattern,
    type ToolServiceManifestV1,
} from '../src/index.js';

const fixture = async (): Promise<ToolServiceManifestV1> => JSON.parse(await readFile(
    new URL('../fixtures/tool-service-manifest-v1.json', import.meta.url), 'utf8')) as ToolServiceManifestV1;

test('parses and canonicalizes the v1 fixture', async () => {
    const input = await fixture();
    const parsed = parseToolServiceManifest(structuredClone(input));
    assert.deepEqual(parsed, input);
    assert.equal(parsed.service.id, 'connection-tools');
});

test('canonicalizes API grant order and digest object-key order', async () => {
    const input = await fixture();
    input.tools[0]!.api = [
        { method: 'POST', path: '/api/connections/{connectionId}/setup' },
        { method: 'GET', path: '/api/connections' },
    ];
    const parsed = parseToolServiceManifest(input);
    assert.deepEqual(parsed.tools[0]!.api, [
        { method: 'GET', path: '/api/connections' },
        { method: 'POST', path: '/api/connections/{connectionId}/setup' },
    ]);
    const reordered: ToolServiceManifestV1 = {
        tools: parsed.tools.map(tool => ({
            api: tool.api.map(grant => ({ path: grant.path, method: grant.method })),
            inputSchema: tool.inputSchema,
            description: tool.description,
            title: tool.title,
            name: tool.name,
            ...(tool.outputSchema && { outputSchema: tool.outputSchema }),
        })),
        service: {
            description: parsed.service.description,
            name: parsed.service.name,
            id: parsed.service.id,
        },
        version: 1,
    };
    assert.equal(toolServiceManifestDigest(parsed), toolServiceManifestDigest(parseToolServiceManifest(reordered)));
});

test('extracts immutable authority separately from presentation and schemas', async () => {
    const input = await fixture();
    const original = toolServiceAuthorizationContracts(input);
    input.tools[0]!.title = 'Connections available now';
    input.tools[0]!.description = 'Updated model-facing description.';
    input.tools[0]!.inputSchema = { type: 'object', properties: { state: { type: 'string' } } };
    assert.deepEqual(toolServiceAuthorizationContracts(input), original);
    input.tools[0]!.api.push({ method: 'POST', path: '/api/connections' });
    assert.notDeepEqual(toolServiceAuthorizationContracts(input), original);
});

test('refuses malformed identities, schemas, routes and duplicate grants', async () => {
    const valid = await fixture();
    const cases: unknown[] = [
        { ...valid, version: 2 },
        { ...valid, service: { ...valid.service, id: 'Connection_Tools' } },
        { ...valid, ignored: true },
        { ...valid, service: { ...valid.service, ignored: true } },
        { ...valid, tools: [{ ...valid.tools[0], ignored: true }] },
        { ...valid, tools: [{ ...valid.tools[0], inputSchema: { type: 'string' } }] },
        { ...valid, tools: [{ ...valid.tools[0], api: [{ method: 'OPTIONS', path: '/api/connections' }] }] },
        { ...valid, tools: [{ ...valid.tools[0], api: [{ method: 'GET', path: '/api/connections/*' }] }] },
        { ...valid, tools: [{ ...valid.tools[0], api: [
            { method: 'GET', path: '/api/connections' }, { method: 'GET', path: '/api/connections' },
        ] }] },
    ];
    for (const value of cases) assert.throws(() => parseToolServiceManifest(value), ToolServiceManifestError);
});

test('matches one decoded route segment per placeholder without traversal ambiguity', () => {
    const grant = { method: 'DELETE' as const, path: '/api/connections/{connectionId}' };
    assert.equal(matchesToolServiceApiGrant(grant, 'DELETE', '/api/connections/connection-1'), true);
    assert.equal(matchesToolServiceApiGrant(grant, 'GET', '/api/connections/connection-1'), false);
    assert.equal(matchesToolServiceApiGrant(grant, 'DELETE', '/api/connections/a/b'), false);
    assert.equal(matchesToolServiceApiGrant(grant, 'DELETE', '/api/connections/%2Fadmin'), false);
    assert.equal(matchesToolServiceApiGrant(grant, 'DELETE', '/api/connections/%2e%2e'), false);
    assert.equal(matchesToolServiceApiGrant(grant, 'DELETE', '/api/connections/id?org=other'), false);
});

test('accepts only canonical public API route patterns', () => {
    assert.equal(validToolServiceRoutePattern('/api/conversations/{conversationId}/messages'), true);
    for (const value of [
        '/connections', '/api/', '/api/connections/', '/api/connections/*', '/api/connections/:id',
        '/api/connections/{id}/{id}', '/api/connections/%7Bid%7D', '/api/connections/{ID}',
        '/api/connections/.', '/api/connections/..',
    ]) assert.equal(validToolServiceRoutePattern(value), false, value);
});

test('returns schema snapshots that cannot be changed through the input object', async () => {
    const input = await fixture();
    const parsed = parseToolServiceManifest(input);
    (input.tools[0]!.inputSchema.properties as Record<string, unknown>).added = { type: 'string' };
    assert.equal(Object.hasOwn(parsed.tools[0]!.inputSchema.properties as object, 'added'), false);
});
