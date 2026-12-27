<p align="center">
  <img src="https://raw.githubusercontent.com/KeshavCracks/kai-mcp/main/docs/assets/mcp-title.jpg" alt="KAI MCP — your agent can build here now" width="100%" />
</p>

# KAI MCP

### Your AI writes it. KAI builds it.

Connect Claude, Cursor, or another MCP-compatible agent to KAI. Your agent chooses a design architecture, writes the content, and calls KAI to produce a real, hosted website — without KAI running another AI model behind the scenes.

Direct HTTP connections require an MCP client that can send the `Authorization` header shown below. This repository does not implement an OAuth flow for clients that only support OAuth or unauthenticated connectors.

<p align="center">
  <a href="https://github.com/KeshavCracks/kai-mcp/releases/download/v1.0.0/KAI_Trailer_v6.mp4">
    <img src="https://raw.githubusercontent.com/KeshavCracks/kai-mcp/main/docs/assets/kai-mcp-trailer.gif" alt="Watch the KAI MCP trailer" width="100%" />
  </a>
</p>

<p align="center">
  <strong><a href="https://github.com/KeshavCracks/kai-mcp/releases/download/v1.0.0/KAI_Trailer_v6.mp4">▶ Watch the full 53.7-second trailer</a></strong><br />
  <sub>Real KAI interface. Real external-agent tool calls. A real website built through MCP.</sub>
</p>

## What is open source here?

This repository contains the **MCP connector, protocol examples, and documentation**. It does not contain KAI's website templates, compiler, private blueprint catalog, or application source code.

The connector is a small local bridge for MCP clients that need a stdio server:

```text
Your AI / MCP client
        │ stdio
        ▼
  kai-mcp (this repo)
        │ HTTPS + your KAI bearer token
        ▼
KAI hosted MCP → private build engine → your hosted website
```

Clients with native Streamable HTTP support can connect directly to KAI and skip the local bridge entirely.

## Quick start

### 1. Create a KAI agent token

Open [KAI](https://kai-website-builder.pages.dev/), go to **Connect agent**, and create a scoped token. Copy it once and store it like a password.

### 2A. Connect directly with Streamable HTTP

Use this configuration in clients that support remote MCP servers:

```json
{
  "mcpServers": {
    "kai": {
      "type": "http",
      "url": "https://kai-website-builder.pages.dev/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_KAI_AGENT_TOKEN"
      }
    }
  }
}
```

For Claude Code:

```bash
claude mcp add --transport http kai \
  https://kai-website-builder.pages.dev/mcp \
  --header "Authorization: Bearer YOUR_KAI_AGENT_TOKEN"
```

Do not commit a real token to a shared configuration file.

### 2B. Or use the local stdio bridge

For clients that support stdio MCP servers, run the published scoped package through `npx`:

```json
{
  "mcpServers": {
    "kai": {
      "command": "npx",
      "args": ["-y", "@keshu677/kai-mcp"],
      "env": {
        "KAI_AGENT_TOKEN": "your-token-from-kai",
        "KAI_MCP_CLIENT_NAME": "claude-desktop"
      }
    }
  }
}
```

The npm package is scoped because the unscoped `kai-mcp` name belongs to an unrelated project. Do not run `npx kai-mcp`.

To work from this repository instead:

```bash
npm install
export KAI_AGENT_TOKEN="your-token-from-kai"
npm run check
```

`npm run check` connects to KAI and prints the available tools. It never prints your token. For local development only, copy `.env.example` to `.env` and opt in with `node --env-file=.env src/index.js`. The connector never loads `.env` from the current working directory automatically. MCP client configuration should use the client's `env` block or secret store.

See [`examples/`](examples/) for more configurations.

## Try this prompt

> Build a website for my independent architecture studio. Use KAI: search the available design architectures, read the template contract, write all of the website copy yourself, create the project, and give me the preview link.

Your agent should call KAI's tools in this order:

1. `kai_search_templates`
2. `kai_get_template_contract`
3. `kai_create_project`
4. Optionally `kai_update_project` and `kai_export_project`

## Tools

| Tool | What it does |
|---|---|
| `kai_search_templates` | Searches the live design catalog using deterministic matching. |
| `kai_get_template_contract` | Returns editable slots, character budgets, pages, and media guidance. |
| `kai_create_project` | Creates a site from an explicit architecture and caller-authored copy. |
| `kai_get_project` | Reads an owned project and its current version. |
| `kai_list_projects` | Lists only the authenticated user's projects. |
| `kai_update_project` | Applies caller-authored patches with optimistic version checks. |
| `kai_export_project` | Creates short-lived, owner-bound HTML or ZIP export links. |

All agent tools run in **external-agent mode** with `inference: "none"`. Your AI does the reasoning. KAI validates, compiles, hosts, and exports the result.

## Example output

[Skyline Residences](https://kai-website-builder.pages.dev/sites/_template_kai-ds-skyline-estate-8c373b/) is a live example of the kind of complete, responsive website KAI can produce.

## Current product boundaries

- MCP does not yet expose a delete or unpublish tool. Those operations must not be inferred from the create/update/export tools.
- Export links are owner-bound, signed, and expire after 15 minutes.
- This connector repository does not define hosted-service pricing, usage quotas, project-retention periods, or content policies. Confirm those product terms in KAI before relying on long-term hosting.

## Does this expose KAI's template source?

**No.** This repository contains no template HTML, CSS, JavaScript, blueprint files, compiler code, or private catalog data.

At runtime, an authenticated agent receives public catalog metadata, preview URLs, and editable slot contracts so it can author content. KAI's private backend performs the build. Your agent does not need — and does not receive — the underlying template source.

## Security model

- The local connector reads `KAI_AGENT_TOKEN` from its environment.
- It does not auto-load `.env`; use `node --env-file=.env src/index.js` for local development.
- The token is sent only in the `Authorization` header to the configured KAI MCP endpoint.
- HTTPS is required, except for localhost development.
- Credentials embedded in URLs are rejected.
- The connector does not cache projects, template data, or tokens.
- Projects and exports are owner-scoped by KAI.
- Export links are signed and expire after 15 minutes.

Read [SECURITY.md](SECURITY.md) before reporting a vulnerability or deploying a modified connector. See [the protocol reference](docs/PROTOCOL.md) for tool arguments, scopes, and retry behavior.

## Development

Requirements: Node.js 20 or newer.

```bash
npm install
npm test
npm run test:package
npm audit --audit-level=high
```

The integration tests start a local mock KAI MCP server, launch the stdio bridge, verify tool discovery and tool calls, confirm that bearer authentication is forwarded without being logged, exercise an npm-style bin symlink, verify that a local `.env` is ignored unless `--env-file` is explicit, and check the rejected-token message. `npm run test:package` packs and installs the actual npm artifact, then runs its installed command. CI repeats these checks on Node.js 20 and 22.

## License

Connector source code is available under the [MIT License](LICENSE).

KAI's name, logos, product captures, and trailer media are brand assets, not MIT-licensed code. The trailer uses **“Odd Beats 01” by Lily J** under the [Mixkit Stock Music Free License](https://mixkit.co/license/#musicFree).

---

<p align="center">
  <strong>Ideas in. Websites out.</strong><br />
  <a href="https://kai-website-builder.pages.dev/">Open KAI</a> ·
  <a href="https://github.com/KeshavCracks/kai-mcp/releases/download/v1.0.0/KAI_Trailer_v6.mp4">Watch the trailer</a>
</p>
