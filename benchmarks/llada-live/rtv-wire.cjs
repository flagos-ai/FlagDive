'use strict';

// One per trusted pa session. "goals" and "ids" come exclusively from chunk.calls.
// Realtime-Venus uses request IDs of the form session:start_chunk:token_offset.
// Only the official ask_backend handoff can enter the FlagDive planner.
class RealtimeWire {
  #seq = -1;
  #session;
  #pending;
  #floor = 0;
  #taken = false;
  #goal = null;
  #blocked;

  // No aligning text with Talker PCM. In desktop mode use only the separate
  // confirmation channel. Preamble playback is diagnostic and may leak tool names.
  // A verified confirmation uses Duplex.confirm's independent playback path.
  // Do not restore old PCM just because a backend reply was sent.
  get allowPacket() { return !this.#blocked; }

  constructor(session, {allowPreamble = false} = {}) {
    this.#blocked = allowPreamble !== true;
    if (typeof session !== 'string' || !/^[0-9a-f]{32}$/.test(session)) throw Error('Invalid session');
    this.#session = session;
  }

  // Caller supplies the first possible chunk of the next authorized utterance.
  invalidate(first) {
    if (!Number.isSafeInteger(first) || first <= this.#seq || first < this.#floor)
      throw Error('Invalid generation boundary');
    this.#floor = first;
    this.#taken = false;
    this.#goal = null;
    this.#blocked = true;
    this.#pending = null;
  }

  receive(row) {
    if (row?.kind === 'invalid') {
      this.#blocked = true;
      this.#pending = null;
      this.#taken = true;
    }
    if (row?.kind !== 'chunk') return null;
    const {seq, ids, goals} = row;
    if (!Number.isSafeInteger(seq) || seq < 0 || seq <= this.#seq) return null;
    this.#seq = seq;
    if (ids?.length || goals?.length) {
      this.#blocked = true;
      const call = goals?.[0];
      if (this.#taken && (goals?.length !== 1 || call?.name !== 'ask_backend' ||
          call?.arguments?.task !== this.#goal)) this.#pending = null;
    }
    if (row.interrupt === true) {
      this.invalidate(Math.max(this.#floor, seq + 1));
      this.#taken = true;
      return null;
    }
    if (this.#taken || !Array.isArray(ids) || ids.length !== 1 || !Array.isArray(goals) || goals.length !== 1)
      return null;
    const [id] = ids;
    const match = typeof id === 'string' && /^([a-f0-9]{32}):(0|[1-9]\d*):(0|[1-9]\d*)$/.exec(id);
    if (!match || match[1] !== this.#session || +match[2] < this.#floor ||
        +match[2] > seq) return null;
    const call = goals[0];
    const args = call?.arguments;
    if (call?.name !== 'ask_backend' || !args || Object.keys(args).length !== 1 ||
        !Object.hasOwn(args, 'task') || typeof args.task !== 'string' ||
        !args.task.trim() || args.task.length > 4096) return null;
    // One planning admission per authorized utterance, even across distinct IDs.
    this.#taken = true;
    this.#goal = args.task;
    this.#pending = Object.freeze({seq, id, goals:Object.freeze([args.task.trim()])});
    return this.#pending;
  }

  // No free-form backend output. Take a fresh task snapshot after Duplex.confirm.
  bind(request, {task_id, revision}) {
    if (!request || request !== this.#pending || !task_id ||
        !Number.isSafeInteger(revision) || revision < 0) throw Error('Stale request');
    const token = {};
    this.#pending = token;
    return task => {
      if (token !== this.#pending) return null;
      const current = task.view();
      if (current.task_id !== task_id || current.revision !== revision || current.held ||
          !current.verified || !current.closed || current.muted || current.status !== 'complete') return null;
      this.#pending = null;
      return {reply_to:request.id, text:'<backend>任务已完成并通过核验。</backend>'};
    };
  }
}

module.exports = {RealtimeWire};
