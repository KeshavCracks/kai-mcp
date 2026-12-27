# Contributing

Thanks for improving the KAI MCP connector.

## Ground rules

- Do not add KAI template source, private blueprints, customer data, tokens, or production exports.
- Keep the connector thin: authentication and transport belong here; website compilation stays in KAI.
- Do not log bearer tokens or tool arguments that may contain private website copy.
- Preserve HTTPS enforcement and owner-scoped behavior.

## Local checks

```bash
npm install
npm test
npm run test:package
npm audit --audit-level=high
```

Please include a test for any transport, authentication, or tool-forwarding change.
