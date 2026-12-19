# Prompt & UI Injection Verification (`ep-3`)

This test verifies the A2UI trust boundary implemented on branch `ep-3`:

1. **Unregistered script component injection (`ScriptTag`):** even if a prompt injection convinces the model to emit `ScriptTag(src="...")` inside `<a2ui>`, `@a2ui/agent` rejects the block with `ExpressUnknownComponentError` before any wire message leaves the server.
2. **Raw HTML / iframe component injection (`RawHtml`):** unregistered container tags attempting to embed `<iframe src=javascript:alert(1)>` are rejected at compilation time.
3. **Role-based privilege escalation (`ActionForm` under `viewer`):** `ComponentPruningTransformer` removes `ActionForm` from the `viewer` catalog, so an injected `ActionForm(...)` is rejected identically to an unknown component, and direct `POST /api/action` calls with `X-Ops-Role: viewer` receive HTTP `403 Forbidden`.

## Run locally

```bash
pnpm --filter @a2ui-ops/agent exec tsx src/security/verify-injection.ts
```
