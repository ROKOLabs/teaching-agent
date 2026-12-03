# 02 — Explain without stacking new terms

**What to build:** When the developer doesn't know something, the agent's explanation uses words
the developer already knows. It introduces at most one new term at a time, and gives each new
term a one-line gloss in plain words. The developer shouldn't have to send a follow-up message
just to decode the explanation.

Seen in the pilot onboarding: after "I don't know" on a question about a legacy background
worker, the 2-sentence explanation introduced three platform terms at once (an in-house host
SDK, a cross-runtime library target, and the split between the old and new .NET runtimes). The
developer had to ask about all three, and the answers introduced four more (host and agent
process names, a web server, containers). An explanation of "thread-safe access" went the same
way through two concurrency primitives.

Ideas to evaluate:
- Before explaining, look up the bands of the concepts the explanation leans on (the profile
  already has them) and treat terms of `not-assessed` or `gap` concepts as unknown.
- One new term per message; glossed in one line when it can't be avoided.
- End with "Which part is unclear?" instead of adding more detail.
- The same rule for answers to follow-up questions, where the stacking got worse.
- Fits M11's `terms` rule: the team's word plus the general name on first use.

**Blocked by:** None — can start immediately.

**Status:** needs-triage

- [ ] A shared explanation rule used by `learn`, `onboard`, `capture` and `walkthrough`.
- [ ] A headless replay of an "I don't know" on a platform question introduces no more than one unexplained term per message.
