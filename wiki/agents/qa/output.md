---
type: qa-report
agent: qa
status: fail
createdAt: 2026-12-19T17:53:38.466Z
updatedAt: 2026-12-19T17:53:38.466Z
runId: 49859a54-ef51-4633-b19a-e3fbd0fcdb2a
---

# QA Report — FAIL

## Summary

The VOW preview serves its HTML and JavaScript assets, but the application fails during startup because the required Supabase build-time URL and key are absent. This prevents the authentication UI from rendering and blocks browser verification of onboarding, the first-goal completion gate, dashboard navigation, Proof of Progress, notification and quiet-hours settings, Google Calendar connection, account deletion, Premium, and weekly review. The Calendar OAuth callback path is also non-functional under the same startup failure, while preview-local route checks return the generic SPA HTML shell. Static source inspection confirms the requested UI components exist, but no backend, native-device, OAuth, purchase, or authenticated account integration was verified.

## Severity Counts

- Critical: 1
- High: 1
- Medium: 0
- Low: 1
- Info: 2

## Routes Tested

- `/`
- `/dashboard`
- `/profile`
- `/review`
- `/upgrade`
- `/calendar-oauth-callback.html`
- `/api`

See `findings.md` for the per-issue log.
