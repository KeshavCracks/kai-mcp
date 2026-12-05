# KAI MCP protocol reference

KAI exposes a stateless Streamable HTTP MCP endpoint:

```text
POST https://kai-website-builder.pages.dev/mcp
Authorization: Bearer <KAI agent token>
Accept: application/json, text/event-stream
```

The connector in this repository translates a local stdio MCP session to this endpoint. Native Streamable HTTP clients can call it directly.

## Required agent behavior

1. Call `kai_search_templates` before creating a project.
2. Choose an exact `designSystemId` from the results.
3. Call `kai_get_template_contract` for that architecture.
4. Write the website copy in the external agent, within each slot's `maxChars` budget.
5. Call `kai_create_project` with the explicit `designSystemId` and authored `slotValues`.
6. Read the returned `version`. Pass it as `expectedVersion` when updating.

KAI's external-agent tools do not call a KAI-hosted LLM. They return `aiMode: "external"` and `inference: "none"` where applicable.

## Scopes

| Scope | Used for |
|---|---|
| `templates:read` | Search the catalog and read editable contracts |
| `projects:read` | Get and list owned projects |
| `projects:write` | Create and update owned projects |
| `exports:read` | Create short-lived export links |

## Tools

### `kai_search_templates`

Search the live design catalog. No KAI-hosted inference.

```json
{
  "query": "minimal architecture studio",
  "category": "Creative",
  "limit": 5
}
```

- `query`: optional string, maximum 240 characters
- `category`: optional exact category string, maximum 120 characters
- `limit`: optional integer from 1 to 30; default 10

The response includes exact `designSystemId` values, aesthetics, categories, page lists, thumbnail URLs, and hosted preview URLs.

### `kai_get_template_contract`

Read the editable contract for one exact architecture.

```json
{
  "designSystemId": "kai-ds-example-123abc"
}
```

The response contains text/media slots, current values, character budgets, media guidance, and page information. This is an editing contract, not the template's source code.

### `kai_create_project`

Create a website using caller-authored content.

```json
{
  "prompt": "Build a warm, editorial website for an independent architecture studio.",
  "designSystemId": "kai-ds-example-123abc",
  "brandName": "Northline Studio",
  "slotValues": {
    "hero.headline": "Spaces for slower living.",
    "hero.body": "Independent architecture for homes, retreats, and thoughtful workplaces."
  },
  "accentColor": "#C46A3A",
  "idempotencyKey": "northline-studio-create-001"
}
```

- `prompt`: required string, 3–6,000 characters
- `designSystemId`: required exact ID matching `^kai-ds-[a-z0-9-]+$`
- `brandName`: optional string, 1–120 characters
- `slotValues`: optional string map; at most 400 entries
- `accentColor`: optional `#RRGGBB` color
- `mediaOverrides`: optional string map; at most 80 entries
- `confirmBorderlineFit`: optional boolean used only after the user approves an adaptation
- `idempotencyKey`: optional stable retry key, 8–128 characters

The response includes a project ID, version, live preview URL, external `copySource`, and short-lived export links.

### `kai_get_project`

Read one owned project.

```json
{
  "projectId": "proj_example_123"
}
```

Another owner's project ID returns not-found.

### `kai_list_projects`

List only the authenticated user's projects.

```json
{
  "limit": 20,
  "cursor": "0"
}
```

- `limit`: optional integer from 1 to 50
- `cursor`: optional numeric pagination cursor

### `kai_update_project`

Apply caller-authored slot patches. Natural-language refinement is not executed by KAI in external-agent mode.

```json
{
  "projectId": "proj_example_123",
  "expectedVersion": 1,
  "slotPatches": {
    "hero.headline": "Architecture for unhurried living."
  }
}
```

- `projectId`: required owned project ID
- `expectedVersion`: optional current version; prevents overwriting concurrent edits
- `slotPatches`: optional string map
- `accentColor`: optional `#RRGGBB` color
- `mediaOverrides`: optional string map

A successful update increments the project version.

### `kai_export_project`

Create short-lived authorized download links for an owned project.

```json
{
  "projectId": "proj_example_123",
  "kind": "both"
}
```

- `kind`: `html`, `zip`, or `both`; default `both`
- Links expire after 15 minutes and are owner-bound.

## Legacy aliases

For older clients, KAI also exposes:

- `kai_propose_directions`
- `kai_search_architectures`
- `kai_get_design_schema`
- `kai_build_website`
- `kai_refine_website`

These aliases preserve external-agent, zero-KAI-inference behavior. New integrations should use the seven primary tools above.

## Error handling

An invalid or expired token receives HTTP 401 with a `WWW-Authenticate: Bearer realm="kai-mcp"` header. Tool-level failures are returned as MCP tool errors where possible. Clients should show the safe error message, avoid retrying non-idempotent writes blindly, and reuse the original `idempotencyKey` when retrying a create.
