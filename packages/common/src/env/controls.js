'use strict'

/**
 * Run controls (feat-hub-run-controls phase 2): Pause after this phase, Stop
 * now and Resume, offered in the thread's reply box beside the message you
 * can already send.
 *
 *   pause        the run's mode switch to supervised (decision 2): the loop
 *                re-reads it twice per phase, so it ends the phase in hand on
 *                its review page
 *   stop         the hold on every session working the spec (phase 1), plus
 *                the host's `/stop` for a hosted one (decision 4)
 *   resume       lift the hold, then the host's resume for a hosted session,
 *                or `/spec-next` in a CLI tab's inbox (decision 6)
 *   resume-auto  the same, with the mode switched back to auto first
 *
 * WHICH CHIPS, AND EVERY RECEIPT, ARE DERIVED (feat-hub-thread decision 4):
 * from the agent's liveness, the host's record, the hold and the run record,
 * read at render time. Nothing here asserts a state it has not read. A
 * read that fails offers fewer controls, never a wrong one.
 *
 * PAIRED ONLY. The route that takes a control is not one a link grant admits
 * (`serve.js`, `hub/server.js`): like the run-mode toggle, it changes how a
 * run behaves, which is more than answering a review.
 */

const CONTROLS = Object.freeze({
  pause: 'Pause after this phase',
  stop: 'Stop now',
  resume: 'Resume',
  'resume-auto': 'Resume on auto',
})

const HOSTED_BUSY = new Set(['working', 'queued', 'waiting'])

/**
 * The state the chips and receipts are drawn from. Pure.
 *
 *   agent   the liveness row's agent (`{ state, session, name }`), or null
 *   hosted  the host's record of the spec's session, or null
 *   held    whether a hold is on the spec
 *   run     the run record, or null
 */
function runState({ agent = null, hosted = null, held = false, run = null } = {}) {
  const hostedBusy = Boolean(hosted && HOSTED_BUSY.has(hosted.state) && hosted.state !== 'waiting')
  const working = hostedBusy || Boolean(agent && agent.state === 'working')
  const active = Boolean(run && run.active === true)
  return {
    working,
    held: Boolean(held),
    auto: active && run.mode === 'auto',
    paused: active && run.mode === 'supervised',
    hosted: Boolean(hosted),
  }
}

/**
 * The control chips for a state, `[{ value, label }]`. Pure.
 *
 *   stopped (held)   Resume · Resume on auto
 *   working          Pause after this phase (an auto run only) · Stop now
 *   paused           Resume on auto
 */
function controlsFor(s) {
  if (!s) return []
  const chip = (v) => ({ value: v, label: CONTROLS[v] })
  if (s.held) return [chip('resume'), chip('resume-auto')]
  if (s.working) return [...(s.auto ? [chip('pause')] : []), chip('stop')]
  if (s.paused) return [chip('resume-auto')]
  return []
}

/**
 * A control's receipt, derived: `{ state, label }` or null when the control
 * has nothing to say past Sent. Pure.
 *
 *   stop   Stopping while the hold is on and the agent still works; Stopped,
 *          with the uncommitted file count, once it does not (decision 8)
 *   pause  Pausing after phase N while the run is supervised and the agent
 *          works; Paused on its review once it does not
 *
 * A control the state has since moved past (a Stop resumed, a Pause put back
 * on auto) is history: Sent alone.
 */
function controlReceipt(control, s, { phase = null, uncommitted = null } = {}) {
  if (!s) return null
  if (control === 'stop') {
    if (!s.held) return null
    if (s.working) return { state: 'stopping', label: 'Stopping' }
    const files = Number.isInteger(uncommitted) ? ` · ${uncommitted === 0 ? 'nothing uncommitted' : `${uncommitted} uncommitted ${uncommitted === 1 ? 'file' : 'files'}, kept`}` : ''
    return { state: 'stopped', label: `Stopped${files}` }
  }
  if (control === 'pause') {
    if (!s.paused) return null
    if (s.working) return { state: 'pausing', label: `Pausing after ${Number.isInteger(phase) ? `phase ${phase}` : 'this phase'}` }
    return { state: 'paused', label: 'Paused on its review' }
  }
  return null
}

/** The fixed prompt a stopped CLI tab is resumed with (decision 6). Pure. */
function resumePrompt(note) {
  const why = typeof note === 'string' && note.trim() ? ` The operator said: ${note.trim().split('\n')[0].slice(0, 300)}` : ''
  return `/spec-next\n\nThe operator stopped this run from the skitterspec hub and has resumed it.${why} Carry on from the spec files and git log.`
}

/**
 * Apply one control. Async; resolves `{ ok: true, state }` or `{ error }`.
 * Everything outside is injected, so the routing is tested without a host,
 * a hub or git:
 *
 *   spec           the spec's folder name
 *   note           the note typed with it, or null
 *   state          `runState(...)` as the page drew it
 *   sessions()     the session ids working the spec (bound, hosted)
 *   hosted         the host's record of the spec's session, or null
 *   setMode(mode)  the run's mode switch: `{ ok }` or `{ ok: false, reason }`
 *   hold / release (sessions, note) -> count held or released
 *   host(route, body)  the host's control route: `{ status, json }`
 *   queue(session, text)  an inbox message: `{ ok }` or `{ ok: false, why }`
 *   log(entry)     the thread's copy of the control
 */
async function applyControl(control, ctx) {
  if (!Object.prototype.hasOwnProperty.call(CONTROLS, control)) return { error: `${control || 'nothing'} is not a control — pause, stop, resume or resume-auto` }
  const { spec, note = null, state, sessions, hosted, setMode, hold, release, host, queue, log } = ctx
  const offered = controlsFor(state).map((c) => c.value)
  if (!offered.includes(control)) return { error: `${CONTROLS[control]} is not offered now — the page was out of date, so nothing was done` }
  const said = () => log({ control, chip: CONTROLS[control], note })

  if (control === 'pause') {
    const r = setMode('supervised')
    if (!r || !r.ok) return { error: `the run could not be paused: ${(r && r.reason) || 'its record could not be written'}` }
    said()
    return { ok: true, state: 'pausing' }
  }

  if (control === 'stop') {
    const ids = sessions()
    if (!ids.length && !hosted) return { error: 'no session works this spec, so there is nothing to stop' }
    hold(ids, note)
    said()
    // The host's `/stop` takes the target alone (no free text reaches a
    // session through it); the note is on the hold, written above. The hold
    // stands whatever the host answers: the session's hook refuses its next
    // tool call and nothing wakes it. A host that did not end the process is
    // said, never passed off as stopping.
    if (hosted) {
      const r = await host('/stop', { target: spec })
      if (!r || r.status !== 200) return { error: `the session is held and will run no more tools, but the host did not end its process: ${(r && r.json && r.json.error) || 'it could not be reached'}` }
    }
    return { ok: true, state: 'stopping' }
  }

  // resume / resume-auto
  if (control === 'resume-auto') {
    const r = setMode('auto')
    if (!r || !r.ok) return { error: `the run could not be put back on auto: ${(r && r.reason) || 'its record could not be written'}` }
  }
  if (!state.held) {
    // Paused, not stopped: the mode switch is the whole of it. The agent
    // carries on from its review page with Commit & Continue.
    said()
    return { ok: true, state: 'resumed' }
  }
  const ids = sessions()
  release(ids)
  if (hosted) {
    const r = await host('/run', { target: spec, verb: 'resume' })
    if (!r || (r.status !== 202 && r.status !== 200)) {
      said()
      return { error: `the hold is lifted, but the host did not resume the session: ${(r && r.json && r.json.error) || 'it could not be reached'}` }
    }
    said()
    return { ok: true, state: 'resumed' }
  }
  const tab = ids[0] || null
  if (!tab) {
    said()
    return { ok: true, state: 'released' }
  }
  const q = queue(tab, resumePrompt(note))
  said()
  if (!q || !q.ok) return { error: `the hold is lifted, but the message could not be queued: ${(q && q.why) || 'the inbox could not be written'}` }
  return { ok: true, state: 'resumed' }
}

module.exports = { CONTROLS, runState, controlsFor, controlReceipt, resumePrompt, applyControl }
