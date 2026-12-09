# Production repair checkpoint

Working branch: `repair/phase-2-safe-environment`.
Remote source baseline verified again on 2026-12-06:
`8b94e20fa8107e1ab8ed6d229accac7ff7448984`.
Original checkout is untouched. Generated Android outputs already tracked by the
upstream repository remain unstaged; never include them in a repair commit.

## Active defect register

| ID | Severity | Defect and evidence | Repair / verification |
| --- | --- | --- | --- |
| BRAND-01 | Critical per founder | Wide wordmark distorted in Android's square masked splash; white night mark on white background. See `branding/README.md`. | Full supplied PNG used for splash, proportionally padded natively. App icons preserved per explicit clarification. Runtime verification pending. |
| BRAND-02 | High | Live vowglobal.online serves a stroke-drawn replacement logo from separate vowglobalwebsite repository. | Located source; correction pending. |
| BRAND-03 | Medium | Web social metadata referenced Bolt's generic preview. | Replaced with supplied-logo preview. Deployed website verification remains separate. |
| AUTH-01 | High | Password recovery sends an email, but no PASSWORD_RECOVERY handling or password-update screen exists in this branch. | Open. Prior commit 76b19926 is a partial flow, not complete recovery. |
| AI-01 | High verification gap | Provider weights changed; no controlled full provider-response tests added by earlier repair batches. | Open; order alone does not prove successful generation or fallback. |
| NOTIFY-01 | High verification gap | Invalid-date guard exists, but actual scheduling, delivery and tap navigation lack device evidence. | Open. |
| BUILD-01 | Environment | Windows AAPT could not rewrite tracked runtime_symbol_list/debug/processDebugResources/R.txt. | Clean temporary Gradle build directory completed all 267 tasks with Java 21. Existing outputs preserved. |
| CONFIG-01 | Runtime blocker locally | No local publishable/anon client key. | Do not retrieve secrets. Use existing authorized GitHub Actions configuration for credentialed APK. |

## Checks for the branding batch

- Full Node suite before final clarification: 44 passed. Re-run after full-image splash changes, including app-icon preservation regression.
- TypeScript and ESLint: passed.
- Vite production build and Capacitor sync: passed.
- Android app-only debug build in separate output directory: passed, 267 tasks.
- Live authentication, AI generation, persistence, billing, reminder delivery,
  deployed website branding: not verified by these checks.

Do not claim production readiness. Continue the broader authorized repair mission
after the critical branding runtime gate; keep completion and verification separate.
