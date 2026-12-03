# Roko Learning Harness

A local teaching mode for engineers who no longer write code by hand. It notices what a learner could learn while they work with their coding agent, teaches it later, and tracks what they know.

## Language

### Knowledge graph

**Concept**:
One idea that can be taught in one sitting and checked with one to three questions. Finer details live inside it.
_Avoid_: Skill, topic (when you mean one concept), node

**Subject**:
A broad field of knowledge in the generic and stack graphs, such as data, api or messaging. Subjects hold topics, and topics hold concepts.
_Avoid_: Area (that word means a part of the repo), domain

**Topic**:
A group of related concepts inside a subject, such as transactions inside data.

**Area**:
A part of one project's repo, such as orders or the overview, with the project concepts that live there.
_Avoid_: Module, component, subject

**Track**:
What a learner learns, such as backend, frontend or operations. One project can serve several tracks, so learners on the same project can learn different things.
_Avoid_: Stack, role, discipline

**Stack**:
A technology a project is built with, such as node or dotnet. Each stack belongs to one track.
_Avoid_: Track, platform, framework (when you mean the whole stack)

**Generic graph**:
The shared concepts of one track that apply to any project, whatever the stack.

**Stack layer**:
Concepts and additions for one stack, on top of its track's generic graph.

**Project graph**:
The concepts of one project, split into areas, drafted by the agent and validated by area experts. It lives in the project's repo.

**Project concept**:
A concept that exists only in one project, such as "our transactional outbox". It builds on generic or stack concepts.

**Domain concept**:
A project concept about the business, not about engineering. It is taught last.

**Personal graph**:
What one learner knows about the concepts of one project. It never leaves their machine.

**Teaching preferences**:
How a project wants one area, or the whole project, taught: its terms, what to stress, what to keep brief, and its conventions. An area expert sets or approves them; the learner's own questions still win.
_Avoid_: Settings, rules, style guide

**Term**:
A word the team uses for something, with the general name it stands for. The agent explains it on first use.
_Avoid_: Team word, jargon, alias

**Stress**:
Something a newcomer to an area must get right, so lessons give it extra weight.

**Keep brief**:
Something the team wants explained only briefly unless the learner asks about it.
_Avoid_: Skip (that word is a learner's own change to their path)

**Convention**:
How the team writes code in an area. The agent follows it during work and points it out in lessons.
_Avoid_: Rule, standard, guideline

**Proposed** and **approved**:
The two states of a preference item. A proposed item is a candidate nobody uses yet; an approved item is one the area expert accepted.

**Discovered concept**:
A concept that a task needed but no graph had. It belongs to one learner until someone adds it to a shared graph.

### Knowledge model

**Evidence**:
One observed result about what a learner can do with a concept: an answer to a check, something they did in real work, a preceptor's confirmation, or their own rating. Everything the harness says about a learner comes from evidence.
_Avoid_: Score, grade, result

**Applied in real work**:
Evidence from what the learner did themselves during work: a decision they made and defended, an agent mistake they caught, or a step they explained. Code the agent wrote and proposals the learner only accepted do not count.

**Self-rating**:
The learner's own answer to "do you know this?": I know it well, I've heard of it, or never heard of it. It is the weakest evidence, and "never heard of it" marks a gap without a check.
_Avoid_: Triage (that word is for issues)

**Weak sign**:
A hint from real work that the learner understands a concept wrongly. It counts against them a little, but alone it never makes a concept a gap.

**Level**:
How deep the learner has shown they know a concept: Recognizes, Can explain, Can apply, Can decide.
_Avoid_: Introduced (for level 1), stage, band

**Confidence**:
How sure the harness is that the learner knows a concept, computed from the evidence and never set by hand.
_Avoid_: Score, mastery

**Band**:
The plain label the learner sees for a concept: not assessed, gap, introduced, familiar or proficient.

**Gap**:
The band of a concept for which the learner has only "I don't know", "never heard of it" or wrong answers. Only evidence the learner produced can make a gap.
_Avoid_: Unknown (that is a moment kind), weakness

### Learning path

**Learning path**:
The order in which a learner meets the concepts of their track, from how the project is organized to advanced topics. Onboarding, learning sessions and offers all follow it.
_Avoid_: Curriculum, roadmap

**Stage**:
One step of the learning path: orientation, foundations, core or advanced.
_Avoid_: Level, phase

**Gate**:
The rule that a stage opens only when the learner has passed the gate concepts of the stages before it. A concept behind a closed gate is **locked**.

**Pin**, **skip**, **move**:
A learner's own changes to their path: teach this concept next, leave it out, or put it (or a whole area) in another stage.

**Onboarding**:
The first round of checks that builds a learner's personal graph, run in short parts when the learner has time.
_Avoid_: Interview, assessment, test

**Focus area**:
One of the one or two areas of a project that a learner works in and picks for onboarding.

**Required and extra**:
The two halves of onboarding: required concepts must be covered; extra concepts are useful or optional and the learner may skip them.
_Avoid_: Core (that is a stage), mandatory

**Learning map**:
A page on the learner's machine that shows their path: the stages and every concept with its band.
_Avoid_: Progress page, dashboard, report

### People

**Learner**:
The person who learns: a developer who works with a coding agent and builds up knowledge of a track in one project. The same person can be an expert in another part.
_Avoid_: Developer, user, student (when you mean the person who learns)

**Expert**:
A person who knows part of the knowledge well, checks that its graph is right, and says how it should be taught. An **area expert** does this for one area of a project.
_Avoid_: Lead, backend lead, stack lead, area's lead, reviewer

**Preceptor**:
A person who guides one learner: confirms what the learner can do and writes review exercises for them. The expert of an area is often also the preceptor, but the two are different roles.
_Avoid_: Mentor, manager

### Work

**Work item**:
The task a learner works on: a Chorus CR or a ticket. Several work sessions can belong to one work item.
_Avoid_: Task, story, issue (when you mean the work item)

**Design state**:
How much of a work item's technical design is already decided: decided, partly decided or open. It sets how the agent teaches during the work.

**Work session**:
One conversation with the coding agent in which the learner does real work. Clearing or restarting the conversation starts a new work session.
_Avoid_: Session (alone), task

**Learning moment**:
A note the agent records during a work session about something worth teaching later: a decision, a concept that came up, a project pattern, an unknown (something the learner did not know), or a mistake the agent fixed. A moment is not evidence.
_Avoid_: Event, note, insight; "gap" for the unknown kind (gap is a band)

**Design question**:
An open question the agent asks before it builds something whose design is open: how would the learner approach it, and why. The learner's answer often becomes a decision moment.
_Avoid_: Design moment

**Stable**:
Said of a decision the learner agreed to or a step that was verified. Only stable things may be explained during work; everything else waits for the learning session.

### Learning

**Learning session**:
A conversation with the agent that the learner starts to learn, separate from work. It turns work sessions into lessons, teaches them and checks what the learner knows.
_Avoid_: Lesson (for the whole sitting), training

**Handoff**:
The lessons drawn from one work session, ready for a learning session to teach.
_Avoid_: Summary, digest

**Lesson**:
One concept, or a few, taught to the learner in a learning session, followed by one check. A **lesson from work** comes from a handoff and starts from what happened in the learner's work. A **path lesson** teaches the next concept of the learning path.
_Avoid_: Lecture, module, tutorial

**Check**:
A question that tests what the learner can do with a concept, at their next level, and writes evidence. A **quick check** is a short check the learner accepts during work.
_Avoid_: Quiz, test, exam

**Offer**:
The agent's one-time proposal during work to check a concept the learner was never checked on. The learner can take the check, say they know it, or put it off to a learning session.
_Avoid_: Prompt, nudge, reminder

**Walkthrough**:
A top-down explanation of one change (a branch, a pull request, or an area's recent history), stop by stop in the order of the project's flow, with the reasoning from the work sessions that made it. It writes no evidence.
_Avoid_: Code review, tour
