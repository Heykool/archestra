"use client";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { useMemo } from "react";

/**
 * Returns an MCP SDK client connected to Archestra's MCP Gateway for the given agentId.
 * Used by McpAppRenderer to fetch MCP App resources (resources/read).
 */
export function useMcpClient(agentId?: string) {
  return useMemo(() => {
    if (!agentId) return undefined;

    const transport = new StreamableHTTPClientTransport(
      new URL(`/v1/mcp/${agentId}`, window.location.origin),
    );

    const client = new Client(
      { name: "archestra-chat-ui", version: "1.0.0" },
      { capabilities: {} },
    );

    return { client, transport };
  }, [agentId]);
}
