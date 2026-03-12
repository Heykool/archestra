"use client";

import { AppRenderer } from "@mcp-ui/client";
import { useCallback } from "react";
import { useMcpClient } from "@/lib/mcp-client.hook";

interface McpAppRendererProps {
  toolName: string;
  toolInput: unknown;
  toolResult: unknown;
  agentId?: string;
}

/**
 * Renders an MCP App UI inline in the Archestra Chat.
 * Used when a tool result contains `_meta.ui.resourceUri` (MCP Apps spec).
 * https://modelcontextprotocol.io/docs/extensions/apps
 */
export function McpAppRenderer({
  toolName,
  toolInput,
  toolResult,
  agentId,
}: McpAppRendererProps) {
  const mcpClientPair = useMcpClient(agentId);

  const handleOpenLink = useCallback(({ url }: { url: string }) => {
    window.open(url, "_blank", "noopener,noreferrer");
  }, []);

  return (
    <div
      className="mt-2 rounded-md border overflow-hidden bg-background"
      style={{ minHeight: 200 }}
    >
      <AppRenderer
        client={mcpClientPair?.client}
        toolName={toolName}
        sandbox={{ url: "/api/mcp-app-sandbox" }}
        toolInput={toolInput}
        toolResult={toolResult}
        onOpenLink={handleOpenLink}
      />
    </div>
  );
}

/**
 * Extract _meta.ui.resourceUri from a tool result output (string or object).
 */
export function extractMcpAppMeta(
  output: unknown,
): { ui?: { resourceUri?: string } } | null {
  try {
    if (typeof output === "string") {
      const parsed = JSON.parse(output);
      return (parsed as { _meta?: { ui?: { resourceUri?: string } } })?._meta ?? null;
    }
    if (typeof output === "object" && output !== null) {
      return (output as { _meta?: { ui?: { resourceUri?: string } } })?._meta ?? null;
    }
  } catch {
    // not JSON or no _meta
  }
  return null;
}
