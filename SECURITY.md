# Security

## Scope

This policy covers the `kai-mcp` connector in this repository. Vulnerabilities in the hosted KAI service should be reported through the same private channel, but do not test against another user's account or project.

## Reporting

Please report suspected vulnerabilities privately to the repository owner through GitHub's **Report a vulnerability** flow. Include:

- The affected connector version or commit
- A minimal reproduction
- The expected and actual behavior
- Any relevant logs with tokens, project IDs, and personal data removed

Do not open a public issue containing a working token, private project data, or an unpatched exploit.

## Token handling

- Never paste a KAI token into a public issue, screenshot, video, or shared MCP configuration.
- Prefer an environment variable or your MCP client's secret store.
- Revoke and rotate a token immediately if it is exposed.
- Grant only the scopes and lifetime required for the task.
- The connector never intentionally writes tokens to disk or stdout.
- The connector does not auto-load `.env` from the current working directory. Use `node --env-file=.env src/index.js` only when you explicitly trust that file.

## Network behavior

The connector sends MCP requests to `KAI_MCP_URL`, which defaults to:

```text
https://kai-website-builder.pages.dev/mcp
```

HTTPS is enforced for remote hosts. HTTP is accepted only for localhost so the connector can be tested locally. URLs containing embedded credentials, query strings, or fragments are rejected.

## Data boundary

This connector forwards tool names and arguments between your MCP client and KAI. It does not bundle or extract KAI's private template source, blueprint catalog, compiler, or other customers' projects. KAI remains responsible for authentication, owner scoping, validation, build isolation, and export authorization.
