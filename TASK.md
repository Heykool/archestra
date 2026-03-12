Read MCP_APPS_PLAN.md first for full context.

Implement MCP Apps support for Archestra (bounty issue #1301). Here is exactly what to build:

## New Files to Create

### 1. platform/frontend/src/components/chat/mcp-app-renderer.tsx
A React component that wraps @mcp-ui/client's AppRenderer. It should:
- Accept props: toolName, toolInput, toolResult, resourceUri, agentId
- Use useMcpClient hook to get an MCP client
- Render AppRenderer with sandbox url "/api/mcp-app-sandbox"

### 2. platform/frontend/src/lib/mcp-client.hook.ts
A React hook useMcpClient(agentId) that creates an MCP SDK client connected to /v1/mcp/{agentId}.

### 3. platform/frontend/src/app/api/mcp-app-sandbox/route.ts
A Next.js API route that serves as a sandbox proxy for AppRenderer iframes.

## Files to Modify

### 4. platform/frontend/src/components/chat/chat-messages.tsx
Find where tool results are rendered (ToolOutput component). After it, add logic to:
- Check if the tool result JSON contains _meta.ui.resourceUri
- If yes, render <McpAppRenderer> with the tool details

Add this helper function:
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

### 5. platform/backend/src/routes/mcp-gateway.utils.ts
Read the existing file first. Then:
- Add resources capability to the MCP server constructor
- Import ListResourcesRequestSchema and ReadResourceRequestSchema from @modelcontextprotocol/sdk/types.js
- Add server.setRequestHandler for ListResourcesRequestSchema that proxies to upstream servers
- Add server.setRequestHandler for ReadResourceRequestSchema that proxies to upstream servers
- Preserve _meta fields in tools/call responses (don't strip them)

### 6. platform/backend/src/routes/proxy/ directory
Read files in this directory. Find where tool results flow through and ensure _meta fields are not stripped.

### 7. platform/frontend/package.json
Add "@mcp-ui/client": "^1.0.0" to dependencies.

### 8. Catalog - add n8n-mcp and excalidraw-mcp
Find where the MCP catalog is seeded or where built-in servers are defined. Add entries for:
- n8n-mcp: command "npx n8n-mcp", description about n8n workflow automation
- excalidraw-mcp: remote server at "https://excalidraw-mcp.vercel.app/mcp", description about interactive drawing

When done, run: openclaw system event --text "Done: Archestra MCP Apps implementation complete" --mode now
