import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { parseConnectorManifest } from '@helloerik-ai/connector-runtime';
import { parseConnectorManifest as parseConnectorManifestV54 } from 'connector-runtime-v54';
import {
    parseToolServiceManifest,
    TOOL_SERVICE_INVOCATION_PREFIX,
    TOOL_SERVICE_MANIFEST_PATH,
    TOOL_SERVICE_REGISTRATION_PATH,
    toolServiceInvocationPath,
} from '../src/index.js';

interface ConnectorCompatibilityFixture {
    connectorManifestPath: string;
    connectorRegistrationPath: string;
    connectorInvocationPrefix: string;
    acceptedManifestShapes: unknown[];
    currentDeployments: Array<{ id: string; manifestVersion: number; browserVersion: number }>;
}

const fixture = async (): Promise<ConnectorCompatibilityFixture> => JSON.parse(await readFile(
    new URL('../fixtures/connector-compatibility.json', import.meta.url), 'utf8')) as ConnectorCompatibilityFixture;

const currentManifests = async (): Promise<Array<{ repository: string; manifest: unknown }>> => JSON.parse(await readFile(
    new URL('../fixtures/current-connector-manifests.json', import.meta.url), 'utf8')) as Array<{ repository: string; manifest: unknown }>;

test('keeps tool-service discovery, registration and invocation disjoint from connector routes', async () => {
    const connector = await fixture();
    assert.notEqual(TOOL_SERVICE_MANIFEST_PATH, connector.connectorManifestPath);
    assert.notEqual(TOOL_SERVICE_REGISTRATION_PATH, connector.connectorRegistrationPath);
    assert.equal(toolServiceInvocationPath('list_connections').startsWith(connector.connectorInvocationPrefix), false);
    assert.equal(connector.connectorInvocationPrefix.startsWith(TOOL_SERVICE_INVOCATION_PREFIX), false);
});

test('cannot reinterpret connector manifests as tool-service manifests', async () => {
    const connector = await fixture();
    for (const manifest of connector.acceptedManifestShapes) {
        assert.deepEqual(parseConnectorManifest(structuredClone(manifest)), manifest);
        assert.throws(() => parseToolServiceManifest(manifest));
    }
});

test('preserves every current connector manifest against its exact runtime pin', async () => {
    const manifests = await currentManifests();
    assert.deepEqual(manifests.map(item => item.repository), [
        'connector-fortnox', 'connector-google-drive', 'connector-slack', 'connector-ssh', 'connector-woocommerce',
    ]);
    for (const { repository, manifest } of manifests) {
        const parser = repository === 'connector-fortnox' ? parseConnectorManifest : parseConnectorManifestV54;
        assert.deepEqual(parser(structuredClone(manifest)), manifest, repository);
        assert.throws(() => parseToolServiceManifest(manifest), repository);
    }
});
