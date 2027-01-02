'use strict';

// Offline codec for inclusionAI/LLaDA3.0-Live, examples/agent_venus at
// 4b77a081c4961773ef9ccb68ee59fcdae41bf46e. One instance per ordered stream.
// No transport, speaker, GUI, or inference. Only completed delegations are tasks.
const INPUT = 6400;                 // 400 ms of mono 16 kHz PCM
const SLICE = 480 * 4;              // 20 ms of mono 24 kHz float32
const MAX_PACKETS = 64;

function index(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('Invalid ' + field);
  return value;
}

function decode(packet) {
  const { samples, sample_rate, speech_id, audio_samples_end, pcm_f32_base64: encoded } = packet;
  if (sample_rate !== 24000 || typeof speech_id !== 'string' || !speech_id.trim() ||
      !index(samples, 'samples') || index(audio_samples_end, 'audio_samples_end') < samples ||
      typeof encoded !== 'string' || encoded.length !== 4 * Math.ceil(samples * 4 / 3) ||
      encoded.length > (4 << 20)) throw new Error('Invalid audio packet');
  // Buffer.from alone silently accepts corrupt or truncated base64.
  const pcm = Buffer.from(encoded, 'base64');
  if (pcm.length !== samples * 4 || pcm.toString('base64') !== encoded) {
    throw new Error('Invalid PCM encoding');
  }
  for (let i = 0; i < pcm.length; i += 4) {
    if (!Number.isFinite(pcm.readFloatLE(i))) throw new Error('Non-finite PCM');
  }
  return { pcm, speech_id, end: audio_samples_end, offset: 0 };
}

class LiveWire {
  #web;
  #ready = false;
  #closed = false;
  #sent = 0;
  #lastSeq = -1;
  #active = null;
  #epoch = 0;
  #queue = [];
  #part = null;

  #lead;
  #clock;
  #due = 0;
  #ends = new Map();

  constructor({ web = true, browserClock = false, clock = () => performance.now() } = {}) {
    this.#lead = browserClock ? 200 : 0;
    this.#clock = clock;
    if (typeof web !== 'boolean') throw new TypeError('Invalid web mode');
    this.#web = web;
  }

  get ready() { return this.#ready; }
  get lastSeq() { return this.#lastSeq; }
  get epoch() { return this.#epoch; }

  // Only samples still available to dispatch can demonstrate an interrupted tail.
  get pendingSamples() {
    const bytes = this.#queue.reduce((n,p) => n + p.pcm.length - p.offset, 0);
    return (bytes - (this.#part?.pcm.length ?? 0)) / 4;
  }

  current(request) { return this.#active !== null && request === this.#active; }
  cancel() { this.#active = null; }

  #fail(reason) {
    this.#ready = false;
    this.#closed = true;
    this.cancel();
    this.#queue.length = 0;
    this.#part = null;
    throw new Error(reason);
  }

  receive(event) {
    if (this.#closed) throw new Error('Live stream closed');
    if (!event || typeof event !== 'object' || Array.isArray(event)) throw new TypeError('Invalid event');
    const { type = 'chunk', seq, state, protocol_errors: errors, delegations, packet } = event;
    switch (type) {
      case 'ready': {
        const { chunk_ms, sample_rate, delegation_mode: mode, preview_only = mode === 'preview' } = event;
        if (this.#ready || chunk_ms !== 400 || sample_rate !== 16000 ||
            (this.#web && (preview_only !== true || (mode != null && mode !== 'preview')))) {
          this.#fail('Invalid Live readiness or preview mode');
        }
        this.#ready = true;
        return null;
      }
      case 'error': case 'ended': case 'stopped': case 'input_skipped':
        this.#fail('Live stream halted: ' + type);
        break;
      case 'cancel_audio':
        this.#advance(event.epoch);
        return null;
      case 'audio_packet':
        if (packet?.type === 'done') return null;
        if (packet?.type !== 'audio') throw new Error('Invalid audio packet');
        if (index(packet.epoch, 'epoch') < this.#epoch) return null;
        this.#advance(packet.epoch);
        if (this.#lead) {
          const prior = this.#ends.get(packet.speech_id) ?? 0;
          if (packet.audio_samples_end <= prior) return null;
          if (packet.audio_samples_end - packet.samples !== prior) this.#fail('Noncontiguous audio');
        }
        if (this.#queue.length >= MAX_PACKETS) this.#fail('Live playback overflow');
        const audio = decode(packet);
        if (this.#lead) {
          this.#ends.set(audio.speech_id, audio.end);
          // Upstream web/static/call.js schedules a 200 ms lead only on a cold timeline.
          if (!this.#queue.length) this.#due = this.#clock() + this.#lead;
        }
        this.#queue.push(audio);
        return null;
      case 'chunk':
        break;
      default:
        return null;
    }

    // Even a listen, invalid or empty chunk consumes its sequence number.
    if (index(seq, 'seq') <= this.#lastSeq) return null;
    this.#lastSeq = seq;
    if ((state !== 'response' && state !== 'backchannel') ||
        (errors && (!Array.isArray(errors) || errors.length)) ||
        !Array.isArray(delegations) || !delegations.length) return null;
    const goals = [];
    for (const item of delegations) {
      const content = typeof item === 'string' ? item : item?.content;
      if (typeof content !== 'string' || !content.trim()) return null;
      goals.push(content.trim());
    }
    this.#active = Object.freeze({ seq, goals: Object.freeze(goals) });
    return this.#active;
  }

  // PCM16 LE fixture bytes in, a single 400 ms float32 LE wire block out.
  input(pcm16, { final = false } = {}) {
    if (!this.#ready) throw new Error('Live input not ready');
    if (!Buffer.isBuffer(pcm16) || !pcm16.length || pcm16.length % 2 ||
        pcm16.length > INPUT * 2 || (pcm16.length !== INPUT * 2 && final !== true)) {
      throw new RangeError('Invalid PCM16 block');
    }
    if (this.#sent - this.#lastSeq > 21) this.#fail('Live input backlog');
    const block = Buffer.alloc(INPUT * 4);
    for (let i = 0; i < pcm16.length; i += 2) block.writeFloatLE(pcm16.readInt16LE(i) / 32768, i * 2);
    this.#sent++;
    return block;
  }

  #advance(epoch) {
    if (index(epoch, 'epoch') <= this.#epoch) return;
    this.#epoch = epoch;
    this.#ends.clear();
    this.#due = 0;
    this.#queue.length = 0;
    this.#part = null;
  }

  // Fence in-flight writes locally before forwarding the manual Web interrupt.
  stopAudio() {
    this.#advance(this.#epoch + 1);
    return Object.freeze({ type: 'interrupt' });
  }

  // Exactly one output write in flight. Call played only after it completed.
  nextAudio() {
    if (this.#part || !this.#queue.length || (this.#lead && this.#clock() < this.#due)) return null;
    const { pcm, speech_id, offset } = this.#queue[0];
    this.#part = Object.freeze({ epoch: this.#epoch, speech_id, pcm: pcm.subarray(offset, offset + SLICE) });
    return this.#part;
  }

  played(part) {
    if (!part || part !== this.#part || part.epoch !== this.#epoch) return null;
    this.#part = null;
    const packet = this.#queue[0];
    packet.offset += part.pcm.length;
    if (packet.offset < packet.pcm.length) return null;
    this.#queue.shift();
    return Object.freeze({ type: 'playback', speech_id: packet.speech_id, epoch: this.#epoch,
      played_samples: packet.end });
  }
}

module.exports = { LiveWire };
