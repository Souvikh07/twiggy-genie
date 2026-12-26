import type { AuthInfo } from "@modelcontextprotocol/server";
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { resolveBearerToken } from "@/lib/auth/session";
import { registerTwiggyMcpTools } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";

const mcpHandler = createMcpHandler(
  (server) => {
    registerTwiggyMcpTools(server);
  },
  {
    serverInfo: {
      name: "twiggy-genie-mcp",
      version: "1.0.0",
    },
  }
);

async function verifyBearerToken(
  _req: Request,
  bearerToken?: string
): Promise<AuthInfo | undefined> {
  if (!bearerToken) return undefined;
  const auth = await resolveBearerToken(bearerToken);
  if (!auth) return undefined;

  return {
    token: bearerToken,
    clientId: auth.userId,
    scopes: ["mcp:tools"],
    extra: {
      userId: auth.userId,
      email: auth.email,
      name: auth.name,
    },
  };
}

const authedHandler = withMcpAuth(mcpHandler, verifyBearerToken, {
  required: true,
});

export { authedHandler as GET, authedHandler as POST, authedHandler as DELETE };
