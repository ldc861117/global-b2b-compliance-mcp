# Global B2B Compliance MCP — AI Agent Installation Guide (`llms-install.md`)

This guide allows Cline, Claude Desktop, Cursor, and other MCP clients to install and verify `global-b2b-compliance-mcp` cleanly.

## Prerequisites

- **Node.js 20+** (zero third-party runtime dependencies required for local stdio mode).
- No API keys are required for local stdio mode (`get_brazil_bcb_ptax`, `validate_eu_vies_vat`, `search_us_federal_register` query official public government APIs directly). For hosted Apify remote MCP mode, supply your `APIFY_API_TOKEN`.

## Option 1: Local Stdio MCP Server (Zero Keys, Free)

1. Clone the repository to a local directory (for example `~/mcp-servers/global-b2b-compliance-mcp`):
   ```bash
   git clone https://github.com/ldc861117/global-b2b-compliance-mcp.git ~/mcp-servers/global-b2b-compliance-mcp
   cd ~/mcp-servers/global-b2b-compliance-mcp
   ```
2. Verify the server passes tests and responds to MCP `initialize` / `tools/list`:
   ```bash
   node --test tests/parser.test.js
   printf '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"verify","version":"1.0"}}}\n{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}\n' | node src/mcp_stdio.js
   ```
3. Add the server to your MCP client settings (`cline_mcp_settings.json` / `claude_desktop_config.json`):
   ```json
   {
     "mcpServers": {
       "global-b2b-compliance-mcp": {
         "command": "node",
         "args": ["/ABSOLUTE/PATH/TO/global-b2b-compliance-mcp/src/mcp_stdio.js"]
       }
     }
   }
   ```

## Option 2: Hosted Remote MCP via Apify

No local clone required. Point your MCP client to:
```json
{
  "mcpServers": {
    "global-b2b-compliance-mcp": {
      "url": "https://mcp.apify.com?tools=D38qmpKHwbjgfkySR",
      "headers": {
        "Authorization": "Bearer <YOUR_APIFY_API_TOKEN>"
      }
    }
  }
}
```

- Apify Store: https://apify.com/andy_lyu/global-b2b-fx-vat-regulatory-mcp
- Documentation & Web Tool: https://amazon-vat.metamirror.club/b2b-vat-ptax-api-mcp.html
- Glama Listing & Online Inspector: https://glama.ai/mcp/servers/ldc861117/global-b2b-compliance-mcp
