# From an Erik request to a remote tool service

This document explains why the tool-service protocol exists by following one concrete request from a person, through Erik, into a separately deployed service and back again.

## The situation

Alice is an administrator in Acme Studio. The organization has an old bookkeeping connection that should no longer be active. Alice opens an Erik conversation and says:

> Disconnect the old bookkeeping connection.

Erik already has an application route for this operation. The web app can send `POST /api/connections/<id>/disconnect`, and erik-api checks the signed-in person, current organization and connection-management rules before changing anything.

The missing capability is an agent tool. There are three obvious ways to add one:

1. Put a new in-process tool implementation in erik-api.
2. Add a special erik-api endpoint specifically for the model tool.
3. Let a separately deployed service expose the tool and call the existing application route.

The first choice puts every application capability and release in the central API repository. The second duplicates application behavior into model-specific endpoints. The third preserves one application API and lets independently owned services compose it. This protocol makes the third choice safe and repeatable.

## The cast

There are four participants:

1. **Alice**, the current Erik actor. Her current membership and role decide what the operation may do.
2. **Erik**, the application authority. It owns authentication, organizations, route authorization, scoped storage and the embedded agent run.
3. **Connection tools**, an operator-installed service at one fixed host. It owns tool descriptions and implementations, but no standing Erik administrator credential.
4. **The model**, which may choose a tool and propose its documented arguments. Its choice is a request, never authority.

A connector has a fifth participant: an organization's configured external-provider connection and credential. This story has none. The remote service is operating Erik itself, so it uses the acting person's current application authority instead.

## Before Alice's request

An Erik operator installs the service once. The registry fixes its id, `connection-tools`, and its host. The service cannot change either during registration.

The service publishes this reviewed tool contract:

```json
{
  "name": "disconnect_connection",
  "inputSchema": {
    "type": "object",
    "properties": { "connectionId": { "type": "string" } },
    "required": ["connectionId"],
    "additionalProperties": false
  },
  "api": [
    { "method": "POST", "path": "/api/connections/{connectionId}/disconnect" }
  ]
}
```

The complete manifest is in [`../examples/connection-tool-service.ts`](../examples/connection-tool-service.ts). Erik fetches it from the fixed well-known address, parses it with this package and records a digest and revision.

The `api` declaration does not grant Alice permission to disconnect connections. It limits what this tool's short-lived credential can attempt. Alice still needs to pass the existing route's authorization checks.

## Alice's turn

### 1. The model requests the tool

Erik shows the accepted tool definition to the embedded agent. The model requests:

```json
{ "connectionId": "11111111-1111-4111-8111-111111111111" }
```

There is deliberately no `actorId`, `organizationId`, service host, API route or credential argument. The model cannot select or replace those values.

### 2. Erik creates one invocation

Erik resolves Alice and Acme Studio from the current authenticated run. It creates a random opaque credential bound server-side to:

1. Alice's actor id.
2. Acme Studio's organization id.
3. The `connection-tools` service.
4. The `disconnect_connection` tool.
5. This tool-call id and conversation.
6. The accepted manifest revision and its one declared API grant.
7. An absolute deadline.

Erik sends the arguments and credential only to the operator-fixed service host:

```http
POST /erik/tool-service/tools/disconnect_connection
Authorization: Bearer <opaque invocation credential>
X-Erik-Tool-Service: connection-tools
X-Erik-Tool: disconnect_connection
X-Erik-Invocation: tool-call-1
X-Erik-Deadline: 2026-12-15T12:00:30.000Z
Content-Type: application/json

{ "connectionId": "11111111-1111-4111-8111-111111111111" }
```

The actor and organization are absent. An internet caller can invent headers, so unverified identity headers would not help the service.

### 3. The service claims the invocation

Before reading capability-specific state, calling Erik or starting an effect, the service presents the opaque credential back to Erik at the claim endpoint. It repeats the service, tool, invocation and deadline it observed.

Erik atomically checks the credential and returns the authoritative context:

```json
{
  "invocation": {
    "serviceId": "connection-tools",
    "toolName": "disconnect_connection",
    "invocationId": "tool-call-1",
    "actorId": "alice",
    "organizationId": "acme-studio",
    "conversationId": "conversation-1",
    "manifestRevision": 1,
    "deadline": "2026-12-15T12:00:30.000Z",
    "api": [
      { "method": "POST", "path": "/api/connections/{connectionId}/disconnect" }
    ]
  }
}
```

This extra exchange is necessary even for a tool that never calls another Erik route. It authenticates service-owned behavior. An exact retry may recover a lost claim response; a different tuple cannot rebind the credential.

### 4. The service becomes an ordinary Erik client

The implementation calls the existing route:

```http
POST /api/connections/11111111-1111-4111-8111-111111111111/disconnect
Authorization: Bearer <the same opaque invocation credential>
```

It does not send an organization selector. Erik derives Alice and Acme Studio from the claimed credential.

Two independent rules now have to allow the request:

1. The credential permits this exact HTTP method and normalized route pattern.
2. The existing connection route permits Alice, in Acme Studio, to disconnect this connection now.

The first rule prevents a compromised service from using the credential on another application route. The second preserves current product authorization, including membership or role changes after the agent chose the tool.

### 5. The service returns a tool result

After the route succeeds, the service returns:

```json
{
  "result": {
    "disconnected": true,
    "connectionId": "11111111-1111-4111-8111-111111111111"
  }
}
```

Erik validates the bounded envelope and, when declared, the output schema. It then exposes the result to the agent. The invocation settles and its credential is revoked.

The full service-side path is implemented and tested in [`../examples/connection-tool-service.ts`](../examples/connection-tool-service.ts) and [`../test/example.test.ts`](../test/example.test.ts). The test serves discovery, performs registration, claims Alice's invocation, calls the existing route and checks both refusals and an uncertain post-dispatch failure.

## Where refusals happen

The layers are intentional:

1. A malformed tool request is refused by the service parser before claim.
2. An invented, expired, settled or wrongly bound credential is refused by the claim endpoint before work.
3. A different HTTP method or undeclared route is refused by delegated authentication before ordinary route handling.
4. A valid declared route that Alice may not use is refused by that route's existing authorization.
5. A cross-organization identifier does not change the credential's organization and cannot widen scoped storage.

The model adding `organizationId` to the arguments fails schema and implementation validation before claim. Even if a buggy service forwarded such a field or an `X-Erik-Org` header, delegated authentication would continue using Acme Studio from the credential.

## Why route patterns look limited

The manifest allows exact methods and path segments, with `{parameter}` matching one decoded segment. It does not allow wildcards, regular expressions, query patterns, encoded separators or path traversal.

This is deliberately less expressive than a web router. The declaration is reviewed security policy, so two readers should reach the same answer about which routes it covers. Query values remain inputs to the existing route and its validation; they do not choose another authorization boundary.

## What may change in a revision

The service can improve labels, descriptions and schemas. Those changes create a new manifest revision and refresh the model-facing definition.

The service cannot keep the name `disconnect_connection` and silently add `DELETE /api/organizations/{id}`. Tool names retain their historical method/route contract. A materially different authority requirement gets a new tool name and explicit review.

## Service-owned state and later work

A service may store its own idempotency records, workflow state or capability-specific data. The invocation id lets it recognize a repeated mutating call and reconcile an uncertain result.

The interactive credential is not durable background authority. It expires at the deadline and is revoked when the invocation settles. A future scheduling service needs a separately issued automation identity whose owner, scope, lifecycle and revocation can be checked when scheduled work runs.

## Where MCP fits

The accepted descriptor already has the fields an MCP adapter needs: tool name, title, description, input schema and optional output schema. The arguments and result also have a transport-neutral shape.

An adapter can therefore translate the accepted contract later. It cannot replace operator review with live MCP discovery, and MCP does not become the authority for Alice, Acme Studio or API routes. Those facts remain Erik's explicit layer around the adapter.

## What this example does not prove yet

The example instantiates the complete service-side protocol exchange against a fake Erik host. It is not evidence that the host side exists. The later host task must implement and prove the real registry, atomic claim, delegated authentication, route normalization, existing authorization and cross-protocol endpoint refusals inside erik-api. The development-pipeline task will then turn this pattern into a generated and independently deployable service repository.
