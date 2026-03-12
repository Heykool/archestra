"use client";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { useEffect, useRef } from "react";

/**
 * Returns an MCP SDK client connected to Archestra's MCP Gateway for the given agentId.
 * Used by McpAppRenderer to fetch MCP App resources (resources/read).
 */
export function useMcpClient(agentId?: string) {
  const clientRef = useRef<Client | undefined>(undefined);

  useEffect(() => {
    if (!agentId) return;

    const transport = new StreamableHTTPClientTransport(
      new URL(`/v1/mcp/${agentId}`, window.location.origin),
    );

    const client = new Client(
      { name: "archestra-chat-ui", version: "1.0.0" },
      { capabilities: {} },
    );

    client.connect(transport).catch((err) => {
      console.error("[useMcpClient] Failed to connect:", err);
    });

    clientRef.current = client;

    return () => {
      client.close().catch(() => {});
      clientRef.current = undefined;
    };
  }, [agentId]);

  return clientRef.current;
}
