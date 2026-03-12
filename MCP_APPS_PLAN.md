# Archestra MCP Apps Support — Implementation Plan

## Bounty: $900 USD (Algora) | Issue #1301

---

## 1. Overview

The goal is to implement full [MCP Apps](https://modelcontextprotocol.io/docs/extensions/apps) support in Archestra. MCP Apps is an extension to the Model Context Protocol that allows MCP servers to return interactive HTML UIs (via `text/html;profile=mcp-app` MIME type resources) alongside tool results. The host fetches the resource and renders it in a sandboxed iframe.

**The four deliverables:**
1. **Archestra Chat UI** — detect `_meta.ui.resourceUri` in tool results, fetch the resource, render it inline via `@mcp-ui/client`'s `AppRenderer`.
2. **MCP Gateway passthrough** — forward `_meta` fields and resource reads from 3rd-party MCP clients through Archestra's gateway.
3. **LLM Gateway passthrough** — preserve `_meta.ui.resourceUri` in tool call/result payloads passing through the LLM proxy.
4. **Catalog entries** — add n8n-mcp and excalidraw-mcp as catalog items with MCP Apps support noted.

---

## 2. MCP Apps Spec Summary

Key concepts from `@modelcontextprotocol/ext-apps` and `@mcp-ui/client`:

- **Server side**: A tool returns a result with `_meta.ui.resourceUri` pointing to a resource URI (e.g., `ui://server/widget`). A resource handler serves `text/html;profile=mcp-app` content.
- **Host/Client side**: After calling a tool, if `_meta.ui.resourceUri` is set, the client calls `resources/read` with that URI, gets back HTML content, and renders it in a sandboxed iframe.
- **`AppRenderer`** (from `@mcp-ui/client`): A React component that:
  - Takes `client` (optional MCP client), `toolName`, `toolInput`, `toolResult`, `sandbox.url` (a proxy/sandbox URL for iframe)
  - Fetches the resource via the MCP client
  - Renders it in an iframe with postMessage communication

### UIResource payload:
```ts
interface UIResource {
  type: 'resource';
  resource: {
    uri: string;           // e.g., ui://component/id
    mimeType: 'text/html;profile=mcp-app';
    text?: string;         // HTML content
    blob?: string;         // Base64-encoded HTML content
  };
}
```

### Tool response with MCP Apps:
```json
{
  "content": [{ "type": "text", "text": "result text" }],
  "_meta": {
    "ui": {
      "resourceUri": "ui://my-server/widget"
    }
  }
}
```

---

## 3. Codebase Analysis

### Frontend structure
- **Framework**: Next.js (App Router), React, TypeScript
- **Chat UI location**: `platform/frontend/src/`
  - App routes: `src/app/chat/` (page), `src/app/mcp/` (registry, gateways, etc.)
  - Chat components: `src/components/chat/` — `chat-messages.tsx` is the main message renderer
  - Tool UI: `src/components/ai-elements/tool.tsx` — `ToolOutput` component renders tool results
  - Panels: `right-side-panel.tsx` shows artifact/browser panels alongside chat

### Backend structure  
- **Framework**: Fastify (Node.js), TypeScript
- **MCP Gateway**: `platform/backend/src/routes/mcp-gateway.ts` + `mcp-gateway.utils.ts`
  - Stateless MCP server that creates a fresh server per request
  - `createAgentServer()` handles `tools/list` and `tools/call`
  - Currently exposes `_meta: {}` (empty) in `ListTools` response — needs to forward actual `_meta`
  - Currently handles `CallTool` — result needs to preserve `_meta`
  - **Missing**: `resources/list` and `resources/read` handlers — needed for MCP Apps
- **LLM Proxy**: `platform/backend/src/routes/proxy/llm-proxy-handler.ts`
  - Processes LLM requests, strips/transforms tool calls
  - Needs to preserve `_meta` fields in tool results returned to clients

### Database
- **MCP Catalog**: `internal_mcp_catalog` table — stores MCP server entries
  - Fields: `name`, `description`, `serverType`, `serverUrl`, `localConfig`, `icon`, etc.
  - No MCP-Apps-specific field needed — the catalog just stores server metadata; MCP Apps capability is detected at runtime

---

## 4. Implementation Plan

### 4.1 Backend: MCP Gateway — Add Resources Support

**File**: `platform/backend/src/routes/mcp-gateway.utils.ts`

**Problem**: The stateless `createAgentServer()` only registers handlers for `tools/list` and `tools/call`. It does not expose `resources/list` or `resources/read`, which are required for MCP Apps.

**Changes needed**:

1. **Add `resources` capability to server**:
```ts
const server = new Server(
  { name: `archestra-agent-${agentId}`, version: config.api.version },
  {
    capabilities: {
      tools: { listChanged: false },
      resources: { listChanged: false },  // ADD THIS
    },
  },
);
```

2. **Import resource schemas**:
```ts
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,  // ADD
  ReadResourceRequestSchema,    // ADD
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
```

3. **Proxy `resources/list` through to the actual MCP server**:
```ts
server.setRequestHandler(ListResourcesRequestSchema, async (request) => {
  // Get all connected MCP servers for this agent
  const connectors = await AgentConnectorAssignmentModel.findByAgentId(agentId);
  const allResources = [];
  
  for (const connector of connectors) {
    try {
      const result = await mcpClient.listResources(connector.connectionConfig);
      allResources.push(...result.resources.map(r => ({
        ...r,
        uri: `${connector.serverName}:${r.uri}`, // namespace by server
      })));
    } catch (e) {
      // Server doesn't support resources, skip
    }
  }
  
  return { resources: allResources };
});
```

4. **Proxy `resources/read` through to the actual MCP server**:
```ts
server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  const { uri } = request.params;
  
  // Determine which MCP server owns this resource
  // Route based on URI prefix or server namespace
  const connectors = await AgentConnectorAssignmentModel.findByAgentId(agentId);
  
  for (const connector of connectors) {
    try {
      const result = await mcpClient.readResource(connector.connectionConfig, uri);
      if (result) return result;
    } catch (e) {
      continue;
    }
  }
  
  throw new Error(`Resource not found: ${uri}`);
});
```

5. **Preserve `_meta` in `tools/list` response** — currently stripping it:
```ts
// CURRENT (strips _meta):
_meta: {},

// CHANGE TO (preserve from source):
_meta: tool._meta || {},
```

6. **Preserve `_meta` in `tools/call` response** — check how CallToolResult is forwarded. The MCP SDK's `CallToolResult` type includes `_meta` as optional — ensure it's not stripped.

**File**: `platform/backend/src/clients/mcp-client.ts`

- Add `listResources(config, cursor?)` method
- Add `readResource(config, uri)` method
These will call the upstream MCP server's `resources/list` and `resources/read`.

---

### 4.2 Backend: LLM Gateway — Preserve `_meta` in Tool Results

**File**: `platform/backend/src/routes/proxy/llm-proxy-handler.ts` and related files

The LLM proxy intercepts OpenAI-format requests. When an LLM calls a tool and the tool result comes back, the proxy processes it. We need to ensure that `_meta` fields in tool call results are preserved and passed back to the requesting client.

**Audit needed**: Check `llm-proxy-helpers.ts` and `normalizeToolCallsForPolicy()` — these functions transform tool data and may be stripping `_meta`.

**File**: `platform/backend/src/routes/proxy/llm-proxy-helpers.ts`

Search for places where tool results are transformed. Any place that constructs a `ToolResultPart` or similar should preserve `_meta`:

```ts
// When forwarding tool call results back to external clients,
// ensure _meta is preserved:
const toolResult = {
  ...originalResult,
  _meta: originalResult._meta,  // ensure not stripped
};
```

**For LLM Gateway specifically**: When a 3rd-party AI app (e.g., Claude Desktop, Cursor) connects via the LLM Gateway and makes a request, the tool call results from Archestra need to include `_meta.ui.resourceUri` so the 3rd-party client can render the MCP App UI.

The key flow:
1. External client → Archestra LLM Gateway (OpenAI-format)
2. LLM Gateway calls tools via MCP client
3. MCP tool result has `_meta.ui.resourceUri`
4. LLM Gateway returns result to external client WITH `_meta` preserved

---

### 4.3 Frontend: Chat UI — Render MCP App UIs

This is the most visible change. When the Archestra Chat UI receives a tool result that has `_meta.ui.resourceUri`, it should:
1. Detect the `_meta.ui.resourceUri` 
2. Fetch the resource from the MCP server
3. Render it inline in the message using `AppRenderer` from `@mcp-ui/client`

#### 4.3.1 Install Dependencies

```bash
cd platform/frontend
pnpm add @mcp-ui/client @modelcontextprotocol/ext-apps
```

#### 4.3.2 New Component: `McpAppRenderer`

**New file**: `platform/frontend/src/components/chat/mcp-app-renderer.tsx`

```tsx
"use client";

import { AppRenderer } from "@mcp-ui/client";
import { useCallback } from "react";
import { useMcpClient } from "@/lib/mcp-client.hook";

interface McpAppRendererProps {
  toolName: string;
  toolInput: unknown;
  toolResult: unknown;
  resourceUri: string;
  agentId?: string;
  conversationId?: string;
}

export function McpAppRenderer({
  toolName,
  toolInput,
  toolResult,
  resourceUri,
  agentId,
}: McpAppRendererProps) {
  const mcpClient = useMcpClient(agentId);
  
  const handleOpenLink = useCallback(async ({ url }: { url: string }) => {
    window.open(url, "_blank");
  }, []);
  
  const handleMessage = useCallback(async (params: unknown) => {
    console.log("MCP App message:", params);
    // Handle tool calls initiated from the MCP App UI
    // This could trigger new tool calls in the conversation
  }, []);

  return (
    <div className="mt-2 rounded-md border overflow-hidden" style={{ minHeight: 200 }}>
      <AppRenderer
        client={mcpClient}
        toolName={toolName}
        sandbox={{ url: `/api/mcp-app-sandbox` }}  // sandbox proxy URL
        toolInput={toolInput}
        toolResult={toolResult}
        onOpenLink={handleOpenLink}
        onMessage={handleMessage}
      />
    </div>
  );
}
```

#### 4.3.3 Hook for MCP Client

**New file**: `platform/frontend/src/lib/mcp-client.hook.ts`

The `AppRenderer` accepts an MCP `client` for automatic resource fetching. We need to create/return an MCP client connected to Archestra's MCP Gateway:

```ts
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { useMemo } from "react";
import { useCurrentAgent } from "@/lib/agent.query";

export function useMcpClient(agentId?: string) {
  return useMemo(() => {
    if (!agentId) return undefined;
    
    const transport = new StreamableHTTPClientTransport(
      new URL(`/v1/mcp/${agentId}`, window.location.origin)
    );
    
    const client = new Client(
      { name: "archestra-chat-ui", version: "1.0.0" },
      { capabilities: { roots: {}, sampling: {} } }
    );
    
    // Note: we don't connect here since AppRenderer manages the lifecycle
    // We pass the unconnected client and let AppRenderer connect it
    return { client, transport };
  }, [agentId]);
}
```

#### 4.3.4 Modify `chat-messages.tsx` to detect and render MCP Apps

**File**: `platform/frontend/src/components/chat/chat-messages.tsx`

In the tool rendering section where `ToolOutput` is rendered, add detection for `_meta.ui.resourceUri`:

```tsx
// Add import at top:
import { McpAppRenderer } from "./mcp-app-renderer";

// In the tool part rendering (around line 1165):
// After rendering ToolOutput, check if the tool has an MCP App UI

{/* Existing ToolOutput render */}
{toolResultPart && (
  <ToolOutput
    output={toolResultPart.output}
    // ...
  />
)}

{/* NEW: MCP App UI renderer */}
{toolResultPart?.output && (() => {
  // Parse the tool result to check for _meta.ui.resourceUri
  const mcpMeta = extractMcpAppMeta(toolResultPart.output);
  if (!mcpMeta?.ui?.resourceUri) return null;
  
  return (
    <McpAppRenderer
      toolName={part.toolName || ""}
      toolInput={part.input}
      toolResult={toolResultPart.output}
      resourceUri={mcpMeta.ui.resourceUri}
      agentId={agentId}
    />
  );
})()}
```

Add helper function:
```ts
function extractMcpAppMeta(output: unknown): { ui?: { resourceUri?: string } } | null {
  try {
    if (typeof output === "string") {
      const parsed = JSON.parse(output);
      return parsed?._meta || null;
    }
    if (typeof output === "object" && output !== null) {
      return (output as Record<string, unknown>)._meta as { ui?: { resourceUri?: string } } || null;
    }
  } catch {}
  return null;
}
```

#### 4.3.5 Sandbox Proxy for AppRenderer

The `AppRenderer` needs a `sandbox.url` — a URL that acts as a proxy/sandbox for loading MCP App HTML content safely. The `@mcp-ui/client` package uses this to load HTML in a sandboxed iframe via a proxy.

**New Next.js API route**: `platform/frontend/src/app/api/mcp-app-sandbox/route.ts`

This route acts as the sandbox proxy that `@mcp-ui/client` requires. Check the `@mcp-ui/client` docs for exact proxy requirements — typically it just needs to serve a blank sandbox page that can receive postMessage content.

Alternatively, use the hosted sandbox from mcp-ui: `https://sandbox.mcpui.dev` (if allowed by CSP).

---

### 4.4 Catalog: Add n8n-mcp and excalidraw-mcp

**File**: `platform/backend/src/database/seed.ts` (or the catalog initialization logic)

We need to add two catalog entries. Based on the `internal_mcp_catalog` schema:

#### n8n-mcp catalog entry:
```ts
{
  name: "n8n-mcp",
  version: "latest",
  description: "Comprehensive MCP server for n8n workflow automation. Provides AI assistants with access to 1,084+ n8n nodes, workflow templates, and live n8n instance management.",
  repository: "https://github.com/czlonkowski/n8n-mcp",
  serverType: "local",
  localConfig: {
    command: "npx",
    args: ["n8n-mcp"],
    env: {
      MCP_MODE: "stdio",
      LOG_LEVEL: "error",
      DISABLE_CONSOLE_OUTPUT: "true",
    }
  },
  requiresAuth: false,
  icon: "🔄",
  // n8n-mcp itself doesn't expose MCP Apps UI natively,
  // but this gets it into the catalog
}
```

#### excalidraw-mcp catalog entry:
```ts
{
  name: "excalidraw-mcp",
  version: "latest", 
  description: "MCP App that streams interactive Excalidraw diagrams with viewport control and fullscreen editing. Supports MCP Apps spec — renders interactive drawing canvas directly in chat.",
  repository: "https://github.com/excalidraw/excalidraw-mcp",
  serverType: "remote",
  serverUrl: "https://excalidraw-mcp.vercel.app/mcp", // hosted version
  docsUrl: "https://github.com/excalidraw/excalidraw-mcp",
  requiresAuth: false,
  icon: "✏️",
  // This server IS a proper MCP App — it returns _meta.ui.resourceUri
  // so when the Chat UI calls its tools, the AppRenderer will display
  // the interactive Excalidraw canvas
}
```

**Where to add**: The catalog is managed via the UI/API (`/api/internal_mcp_catalog`). For the PR, we can either:
1. Add to the seed data in `platform/backend/src/database/seed.ts`  
2. Add to a built-in catalog list in `platform/shared/built-in-agents.ts` or similar
3. Create a migration/seed that inserts these on startup

Check `platform/backend/src/routes/internal-mcp-catalog.env.test.ts` for how built-in catalog items are managed. The `isBuiltInCatalogId` function in `@shared` suggests there's a concept of built-in items.

---

### 4.5 Add `supportsApps` Field to Catalog Schema (Optional Enhancement)

To make MCP Apps capability discoverable in the catalog UI, add a boolean field:

**File**: `platform/backend/src/database/schemas/internal-mcp-catalog.ts`

```ts
supportsApps: boolean("supports_apps").notNull().default(false),
```

**Migration**: Create a new Drizzle migration file in `platform/backend/src/database/migrations/`.

Update the catalog UI to show an "MCP Apps" badge for servers that support it.

---

## 5. File Change Summary

### New Files:
| File | Purpose |
|------|---------|
| `platform/frontend/src/components/chat/mcp-app-renderer.tsx` | React component wrapping `@mcp-ui/client`'s `AppRenderer` |
| `platform/frontend/src/lib/mcp-client.hook.ts` | Hook to create MCP SDK client for AppRenderer |
| `platform/frontend/src/app/api/mcp-app-sandbox/route.ts` | Sandbox proxy endpoint for AppRenderer |

### Modified Files:
| File | Change |
|------|--------|
| `platform/frontend/src/components/chat/chat-messages.tsx` | Detect `_meta.ui.resourceUri` and render `McpAppRenderer` |
| `platform/frontend/package.json` | Add `@mcp-ui/client`, `@modelcontextprotocol/ext-apps` |
| `platform/backend/src/routes/mcp-gateway.utils.ts` | Add `resources/list` + `resources/read` handlers; preserve `_meta` in tools |
| `platform/backend/src/clients/mcp-client.ts` | Add `listResources()` + `readResource()` methods |
| `platform/backend/src/routes/proxy/llm-proxy-helpers.ts` | Preserve `_meta` in tool results |
| `platform/backend/src/database/schemas/internal-mcp-catalog.ts` | Add `supportsApps` field |
| `platform/backend/src/database/seed.ts` | Add n8n-mcp + excalidraw-mcp catalog entries |
| `platform/backend/package.json` | Add `@modelcontextprotocol/ext-apps` if needed |

---

## 6. Flow Diagrams

### Archestra Chat UI Flow:
```
User message → LLM → tool call → MCP Gateway → upstream MCP server
                                                      ↓
                                            tool result with _meta.ui.resourceUri
                                                      ↓
                              Chat UI detects _meta.ui.resourceUri
                                                      ↓
                              AppRenderer fetches resource via resources/read
                              (goes through MCP Gateway → upstream server)
                                                      ↓
                              HTML content rendered in sandboxed iframe
                                                      ↓
                              User interacts → postMessage → tool calls → ...
```

### 3rd-party via MCP Gateway:
```
3rd-party MCP client (e.g., Claude Desktop)
  → POST /v1/mcp/{profileId} tools/call
  → Archestra MCP Gateway (stateless)
  → upstream MCP server tools/call
  → result with _meta.ui.resourceUri returned to 3rd-party client
  → 3rd-party client calls resources/read on Archestra Gateway
  → Gateway proxies to upstream server resources/read
  → HTML content returned to 3rd-party client for rendering
```

### 3rd-party via LLM Gateway:
```
3rd-party AI app (OpenAI-compat client)
  → POST /v1/chat/completions (LLM Gateway)
  → Archestra makes LLM call + tool calls
  → Tool results with _meta preserved in response
  → 3rd-party app receives tool result with _meta.ui.resourceUri
  → 3rd-party app calls MCP Gateway resources/read to get HTML
  → Renders MCP App UI
```

---

## 7. Testing Strategy

### Manual Testing:
1. Add excalidraw-mcp to Archestra registry (remote server: `https://excalidraw-mcp.vercel.app/mcp`)
2. Assign it to a test agent
3. In Archestra Chat UI: "Draw a diagram of a user → API → database architecture"
4. Verify Excalidraw canvas renders inline in the chat
5. Interact with the canvas (move elements, etc.)

For n8n-mcp (doesn't have MCP Apps UI natively):
1. Add to registry with `npx n8n-mcp` command
2. Assign to agent, test workflow search/documentation tools work

### 3rd-party MCP Gateway test:
1. Connect Claude Desktop to Archestra MCP Gateway
2. Use excalidraw-mcp tool via Claude Desktop
3. Verify Claude Desktop renders the Excalidraw MCP App UI

### LLM Gateway test:
1. Connect Cursor/VS Code to Archestra LLM Gateway 
2. Make request that triggers excalidraw-mcp tool
3. Verify `_meta` is preserved in tool result response

---

## 8. Risks & Considerations

1. **CSP (Content Security Policy)**: The iframe sandbox for MCP Apps HTML needs appropriate CSP headers. The HTML runs in an isolated iframe but postMessage must be allowed.

2. **`AppRenderer` sandbox URL**: Need to either self-host a sandbox proxy or use the `@mcp-ui/client` hosted sandbox. Check what URL format the package expects.

3. **MCP client authentication**: The `useMcpClient` hook connects to `/v1/mcp/{agentId}` which requires auth. Need to pass the current auth token in the client.

4. **Stateless gateway**: The Archestra MCP Gateway is stateless (new server per request). The `resources/read` call needs to route to the right upstream server. This requires knowing which server "owns" a given `ui://` URI — likely done by querying all servers or caching a URI-to-server mapping.

5. **Tool `_meta` propagation through AI SDK**: The Vercel AI SDK (`ai` package) may strip custom fields from tool results. Need to check if `_meta` survives the streaming pipeline from Archestra backend → Next.js → React state. May need to embed `_meta` in the tool result content (as a special JSON key) so the AI SDK doesn't lose it.

6. **`@mcp-ui/client` version compatibility**: Ensure the version supports the standard MCP Apps spec (not just legacy mcp-ui format). Check for `AppRenderer` vs `UIResourceRenderer` — we want `AppRenderer` (MCP Apps standard).

---

## 9. Dependency Versions

```json
// frontend/package.json additions:
{
  "@mcp-ui/client": "^1.0.0",
  "@modelcontextprotocol/ext-apps": "^1.0.0",
  "@modelcontextprotocol/sdk": "^1.0.0"  // may already be present via shared
}

// backend/package.json — already has:
{
  "@modelcontextprotocol/sdk": "^1.26.0"
}
// May need to add:
{
  "@modelcontextprotocol/ext-apps": "^1.0.0"
}
```

---

## 10. PR Description Template

```
## Support MCP Apps (Issue #1301)

Implements [MCP Apps](https://modelcontextprotocol.io/docs/extensions/apps) support across Archestra's stack.

### Changes

#### Chat UI
- Added `McpAppRenderer` component using `@mcp-ui/client`'s `AppRenderer`
- `chat-messages.tsx` detects `_meta.ui.resourceUri` in tool results and renders interactive HTML UIs
- Added `useMcpClient` hook for AppRenderer's MCP client

#### MCP Gateway
- Added `resources/list` and `resources/read` handlers to stateless gateway
- Preserved `_meta` fields in `tools/list` and `tools/call` responses
- Extended `mcp-client.ts` with resource methods

#### LLM Gateway
- Preserved `_meta` in tool results flowing through LLM proxy

#### Catalog
- Added excalidraw-mcp (MCP App with interactive drawing canvas)
- Added n8n-mcp (n8n workflow automation documentation server)

### Demo
[Link to video showing all 4 requirements]

Closes #1301
```
