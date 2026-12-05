#!/usr/bin/env bash
set -euo pipefail

: "${KAI_AGENT_TOKEN:?Set KAI_AGENT_TOKEN first}"

claude mcp add --transport http kai \
  https://kai-website-builder.pages.dev/mcp \
  --header "Authorization: Bearer ${KAI_AGENT_TOKEN}"
