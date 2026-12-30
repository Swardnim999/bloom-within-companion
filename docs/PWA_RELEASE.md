# Bloom Within PWA release checklist

## Prepare
1. Confirm the intended branch, commit, clean working tree and any deployment workflows. Review migrations separately. The notification guard changes require no schema migration.
2. Use the lockfile and the repository's Bun toolchain. Run `bun test`, `bun x tsc --noEmit`, `bun run build` and `git diff --check`. Supply the intended public build variables before building. Check emitted client assets for the intended Supabase host and VAPID public key, with no private keys, local addresses or staging credentials.
3. Record the current Worker version, traffic, bindings and cron configuration in a private release log. Confirm access to protected recovery copies. Never store credentials or user identifiers in this document.

## Canary
- Inspect generated `.output/server/wrangler.json` after every build. The previous release added the cron to generated output. Reapply the approved schedule through your deployment process only after confirming the Worker target. Never assume a rebuild retained it.
- Keep developer test pushes disabled. For restricted testing, require explicit canary mode and an allowlist with only the intended disposable user. A deployment with scheduling off should skip work. Verify effective settings in runtime logs before permitting delivery. Check the actual trigger separately.
- With approval, verify a scheduled run during an eligible window. The previous schedule ran every 15 minutes. Delivery depends on activity, quiet hours, device state, spacing and the daily limit. Compare logs with aggregate delivery records and a physical receipt. An accepted push does not establish screen display.
- Sign out on the test device while reminders are active. Confirm revocation of that device's row, plus no further sends to that endpoint. Other devices may remain subscribed. Test an offline sign-out and account switch locally.
- Confirm installed launch and theme tint. Launch online once, close the app, go offline, reopen, reconnect and retry. Inspect cache contents for only the static fallback. Check that sign-in, onboarding, notification taps and existing subscriptions still work after updates.

## Rollout and recovery
- Treat any unexpected recipient as a stop condition. Disable scheduling, detach the trigger and verify no new dispatches. Investigate ambiguous sends without replaying them automatically.
- A wider rollout requires explicit approval. Use an explicit false canary mode only after that decision. Monitor opted-in delivery counts and failures. Keep a tested kill switch.
- For application rollback, identify the last known-good version from the live history. Verify its environment and trigger behavior before restoring traffic. Keep scheduling disabled until isolation is confirmed again. Leave existing additive notification tables in place.
