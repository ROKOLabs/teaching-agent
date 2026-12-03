# 01 — Guide a partial answer before grading it

**What to build:** When a check question asks for several parts and the developer's answer covers
only some of them, the agent doesn't grade at once. It first asks 1–2 guiding questions that point
at the missing part without giving it away ("And what would the browser have to do if Angular
called the three services itself?"). It grades and explains only after the developer answers
the guiding question, or says they don't know. The developer often knows the missing part and
just didn't think of it; finding it through a question teaches more than reading it.

Seen in the pilot onboarding (four times in one onboarding and one learning session): the
question asked explicitly for every part ("a reason against each alternative", "what the task row
shows", "which layer"). The developer covered one side well. The agent replied "Partial" and
explained the missing side right away. The topics were a BFF vs its alternatives, a worker
restarting mid-task, where shared validation belongs, and why a static dictionary is unsafe for a
uniqueness check.

**Blocked by:** None — can start immediately.

**Status:** needs-triage

- [ ] The check rules in `learn` and `onboard` have a guiding step: on a partial answer, ask about the missing part first; grade after the reply.
- [ ] At most 2 guiding questions per check; "I don't know" ends the guiding at once.
- [ ] The recorded evidence notes that the answer came after guidance, and the confidence model treats it accordingly (decide how in the ticket's plan).
- [ ] A headless replay of a multi-part question answered partially asks a guiding question before any grade.
