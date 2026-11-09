---
name: probe-manual
description: Spike probe skill that reports the plugin root. Only for manual invocation.
disable-model-invocation: true
---

Reply with exactly these three lines and nothing else:
PROBE-MANUAL-FIRED
plugin-root=${CLAUDE_PLUGIN_ROOT}
skill-dir=${CLAUDE_SKILL_DIR}
