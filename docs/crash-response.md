# Mobile crash response and safe OTA releases

Written after the December 3, 2026 iPhone crash (closing a report crashed the app
for 3 iPhone users, 20 times, from 3:46 to 5:35 p.m. Eastern). PostHog recorded every
crash with a usable stack trace, but nobody was alerted. Luke noticed first, 47
minutes later. Fix: PR jameslukebdev/litterbugs_app#167.

## How you find out

- **PostHog alert "Litterbugs app crashed"** checks the
  [Mobile app crashes (alerting)](https://us.posthog.com/project/695338/insights/SiFIc96G)
  chart every hour and emails subscribed PostHog members when it is above zero.
  It counts production app exceptions that either crashed the app (`fatal`) or were
  caught by a `CrashGuard` (`crash_guard` is set). Add more recipients by inviting
  them to the PostHog organization and subscribing them to the alert.
- Crash details: [PostHog error tracking](https://us.posthog.com/project/695338/error-tracking).

## Automatic first response (Claude routine)

The Claude routine [Litterbugs crash responder](https://claude.ai/code/routines/trig_017aFpD8kwcjJkuWKDLcpBD3)
runs in Anthropic's cloud, on Grant's Claude account. It is started two ways:

- **New mobile error-tracking issue (instant):** the PostHog error-tracking alert
  "New mobile issue · Claude crash responder (auto)" posts the issue to the routine's
  API trigger. The routine's API token is stored as the alert's secret
  `Authorization` header (live since Dec 4, 2026; tested end to end). If the token
  is ever regenerated on claude.ai, paste the new one into that header.
- **Daily at 8 a.m. Eastern (backstop):** it checks the last 24 hours and ends in
  seconds, sending nothing, when there is nothing new.

It skips crashes it already handled (it searches Grant's sent mail for the PostHog
issue id) and crashes that are already fixed.

It follows this file: it diagnoses the crash, opens a pull request with a fix and a
failing-first test, emails admin@litterbugs.app, and sends Grant a Claude app phone
notification with a one-line summary and where the fix is. Cloud runs cannot push to
this repo yet (the Claude GitHub App is not installed on it), so the routine emails
Grant the complete patch with a one-line instruction for Claude Code to apply it and
open the pull request. It only has the PostHog and
Gmail connectors, and it never merges, publishes an OTA or deploys. Skipped or
already-fixed crashes produce no email. To change its instructions, edit the routine
at claude.ai/code/routines. To pause it, turn it off there.

## Fix prompt (paste into Claude Code or Codex, opened in this folder)

> The Litterbugs app crash alert fired. Follow docs/crash-response.md: find the crash
> in PostHog, diagnose it, fix it with a failing-first test, and prepare the OTA.
> Don't publish until I approve.

One assistant should own the crash from diagnosis to release. The December 3 handoff
from Codex to Claude repeated a diagnosis that was already done and lost the patch
file, which cost about 30 minutes. If you want a second opinion, ask for a review of
the finished branch, not a second diagnosis.

## Steps for the assistant

1. **Read** `docs/agent-handoff.md` (newest entries) and this file.
2. **Find the issue** in PostHog error tracking: newest issues with level `fatal` or a
   `crash_guard` property. For each, record: platform and OS, `$app_version`,
   `$expo_update_id` (which OTA), the number of users and events, first seen, and
   the stack. `$exception_release` names the store build, not the OTA, so use
   `$expo_update_id` to find the OTA that introduced it.
3. **Decide quickly**: is it still happening, and on which platform? Would rolling
   back help? It only helps if an earlier OTA for the same runtime is free of the bug.
   Check that before relying on it.
4. **Reproduce in a test first.** Write a test that fails on the shipped code with the
   production error message, then fix the smallest thing that makes it pass.
5. **Run** `cd apps/mobile && npx vitest run && npx eslint .`. Fix any failure you
   introduced. Never let known failures pile up, because they hide new ones.
6. **Check on the platform that crashed**, and on the other one if shared code
   changed. Grant tests on Android and Luke tests on iPhone. Opening and closing
   sheets and modals behaves differently on the two (iOS keeps a closing modal's
   content rendering until the animation ends).
7. **Commit on a branch, open a PR and merge it**, so `main` matches what is live.
8. **Ask Grant before publishing.** Publish only to the platforms that need it:
   ```bash
   npm run mobile:update:production -- --platform ios --message "Fix <crash>"
   ```
   The script publishes first and uploads the crash symbols to PostHog afterwards. It
   needs `POSTHOG_CLI_API_KEY` and `POSTHOG_CLI_PROJECT_ID` in the shell. If those are
   only available in an Expo cloud job and that job is queued, don't wait. Publish the
   fix first and upload the symbols when the job runs (on December 3 the queue cost 20
   minutes). If a staged rollout is still in progress, add `--force-end-active-rollout`.
9. **Verify** in PostHog that phones report the new `$expo_update_id` and that the
   issue has no new events on that update. Phones download an OTA in the background
   and apply it on the next full restart. Expect a few more crashes from phones still
   running the old bundle. Tell people who were affected to fully close and reopen
   the app twice.
10. **Add a handoff entry** with the issue link, the fix commit, the update IDs and
    what is still pending.

## Normal (non-urgent) OTA releases: roll out gradually

Feature updates go to a share of phones first:

```bash
npm run mobile:update:production -- --platform all --rollout-percentage 20 --message "<what changed>"
```

Then watch the crash chart for about an hour. If it stays at zero, raise the
rollout to 100 with `eas update:edit` (choose the update, enter 100). If it crashes,
end the rollout with `eas update:revert-update-rollout`. Only one rollout can be
active per branch, platform and runtime. An urgent fix can replace an active rollout
by adding `--force-end-active-rollout` to the publish command.

Before any OTA that touches a sheet, modal, navigation or the map, open and close
each changed screen on the iPhone simulator *and* Android.

## Crash safety net in the app

`apps/mobile/components/CrashGuard.jsx` catches render errors so one broken
component cannot close the app:

- **Report details sheet:** if it fails, the sheet closes and the person stays on the
  map. They see "This report couldn’t open" only if the sheet was open.
- **Whole app:** a "Something went wrong / Try again" screen instead of the home screen.

Caught errors are still sent to PostHog (`crash_guard` property) and still trigger the
alert. A guarded error is a real bug, so fix it the same way.
