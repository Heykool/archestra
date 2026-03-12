"use client";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { useEffect, useState } from "react";

/**
 * Returns an MCP SDK client connected to Archestra's MCP Gateway for the given agentId.
 * Used by McpAppRenderer to fetch MCP App resources (resources/read).
 */
export function useMcpClient(agentId?: string): Client | undefined {
  const [client, setClient] = useState<Client | undefined>(undefined);

  useEffect(() => {
    if (!agentId) {
      setClient(undefined);
      return;
    }

    let cancelled = false;
    const transport = new StreamableHTTPClientTransport(
      new URL(`/v1/mcp/${agentId}`, window.location.origin),
    );

    const c = new Client(
      { name: "archestra-chat-ui", version: "1.0.0" },
      { capabilities: {} },
    );

    c.connect(transport)
      .then(() => {
        if (!cancelled) setClient(c);
      })
      .catch((err) => {
        console.error("[useMcpClient] Failed to connect:", err);
      });

    return () => {
      cancelled = true;
      c.close().catch(() => {});
      setClient(undefined);
    };
  }, [agentId]);

  return client;
}
