---
type: qa-findings
agent: qa
status: active
createdAt: 2026-12-19T17:53:31.671Z
updatedAt: 2026-12-19T17:53:31.671Z
tags: []
---

# QA Findings

Append-only log of findings across QA runs. Most-recent appended at bottom.

## Run 49859a54-ef51-4633-b19a-e3fbd0fcdb2a — 2026-12-19T17:53:31.671Z

- [CRITICAL/flow] Live preview cannot start because required Supabase build-time configuration is missing (route: /)
  - Suggested fix: Configure VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) in the preview build environment, rebuild the preview, and rerun the full authenticated QA suite.
- [HIGH/flow] Google Calendar OAuth callback entry point renders the startup failure instead of completing callback handling (route: /calendar-oauth-callback.html)
  - Suggested fix: After restoring preview configuration, verify the callback deployment path and confirm that callback query parameters are persisted and the user is returned to the app without exposing or authorizing a real Google account during QA.
- [LOW/a11y] Startup failure state has semantic structure but no actionable recovery control (route: /)
  - Suggested fix: Add a keyboard-accessible Retry action and a support link with a clear accessible name to the fatal startup screen.
- [INFO/api] Preview-local route checks return the SPA HTML shell; backend integrations were not verifiable (route: /api)
  - Suggested fix: Once the preview boots, validate authenticated Edge Function responses for Calendar status, entitlement/review data, and account lifecycle using non-destructive test data.
- [INFO/flow] Targeted product surfaces exist in source but their live UI visibility is unverified (route: /)
  - Suggested fix: Do not treat source presence as integration proof; rerun browser QA with a safe pre-provisioned test account after preview configuration is fixed.
