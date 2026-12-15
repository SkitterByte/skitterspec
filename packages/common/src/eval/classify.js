'use strict'

/**
 * Whether a stop was NEEDED (feat-run-evals, decision 2).
 *
 * Each rule is named, and the first that matches decides. A stop no rule
 * matches is `unclassed`, never `avoidable`: this score accuses the workflow,
 * and cannot-tell goes to the harmless bucket
 * (`.claude/rules/negative-checks.md` rule 4).
 *
 * WHAT WOULD FOOL THIS: a steps stop is judged against the spec's manual
 * steps as they are NOW. A step ticked since the stop is gone from the list,
 * so a stop whose steps were all done since reads as no steps — and no steps
 * is `unclassed`, not `avoidable`. The error runs toward silence.
 */

const RULES = [
  {
    name: 'red-test',
    cls: 'needed',
    when: (s) => s.signals.redTests || s.signals.verdict === '❌',
  },
  {
    name: 'open-decision',
    cls: 'needed',
    when: (s) => s.kind === 'question' || (s.kind === 'handback' && s.signals.asks),
  },
  {
    name: 'manual-step',
    cls: 'needed',
    when: (s, steps) => isSteps(s) && Array.isArray(steps) && steps.length > 0 && steps.every((x) => x.whyPerson),
  },
  {
    name: 'could-self-check',
    cls: 'avoidable',
    when: (s, steps) => isSteps(s) && Array.isArray(steps) && steps.some((x) => !x.whyPerson),
  },
  {
    // The run was told to end on a page (`--then pause`), and this is that
    // page: the one stop an autonomous run is supposed to make.
    name: 'run-end',
    cls: 'needed',
    when: (s) => s.kind === 'review' && s.signals.paused,
  },
  {
    name: 'verdict-on-green',
    cls: 'avoidable',
    when: (s) => s.kind === 'review' && s.signals.verdict === '✅' && !s.signals.authoring && !s.signals.manual,
  },
]

function isSteps(s) {
  return s.kind === 'steps' || ((s.kind === 'review' || s.kind === 'handback') && s.signals.manual)
}

/**
 * @param {object} stop          from `transcript.readStops`
 * @param {object} [o]
 * @param {(spec: string, phase: number|null) => object[]|null} [o.stepsFor]
 *   the spec's open manual steps (`manual.openSteps`), null when unreadable
 * @returns {{ cls: 'needed'|'avoidable'|'unclassed', rule: string }}
 */
function classify(stop, { stepsFor = () => null } = {}) {
  let steps
  const lookup = () => {
    if (steps === undefined) {
      const all = stop.signals.spec ? stepsFor(stop.signals.spec) : null
      steps = Array.isArray(all) && stop.signals.phase ? all.filter((x) => x.phase === stop.signals.phase) : all
    }
    return steps
  }
  for (const r of RULES) {
    if (r.when(stop, isSteps(stop) ? lookup() : null)) return { cls: r.cls, rule: r.name }
  }
  return { cls: 'unclassed', rule: stop.kind }
}

module.exports = { classify, RULES }
