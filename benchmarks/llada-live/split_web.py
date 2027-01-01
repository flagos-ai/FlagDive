"""Experimental wrapper for the pinned Live Web server. No executor here."""
import asyncio
from collections import deque
from contextlib import ExitStack
import hashlib
import json
from brief_control import endpoint
from pathlib import Path
from types import SimpleNamespace

PROFILE = 'flagdive-split/1'
FEEDBACK = 'flagdive-split/2'
CONTEXT = 'flagdive-split/3'
NATIVE = 'flagdive-split/native'
ALIGNED = 'flagdive-split/aligned'
AMEND = 'flagdive-split/amend'
DRAIN = AMEND+'/literal/drain'
PLAY = DRAIN+'/play'
REREAD = DRAIN+'/reread'
BRANCH = REREAD+'/branch'
GUARD = BRANCH+'/guard'
OPENINGS = {AMEND+'/'+p: p for p in ('stock', 'literal', 'quote')}
QUERY = ('桌面状态：用户刚才在任务进行中插话，执行已冻结。请根据本轮语音向后台委派且只委派一个控制词。'
         '仅表示在听或赞同用“附和”，要求停止播报但继续工作用“静音继续”，其余用“暂停”、“取消”、“修改”或“待确认”。'
         '没有听清或不确定用“待确认”。')
GUI_HASH = '72a9bd878b850285e9b851066d33cb8b2ffe4d08bff6971f151ba85851cda5ee'
CONTROL = """你是一个实时全双工语音助手，正在通过语音协助用户控制桌面任务。
你只负责把刚刚听到的插话分类并委派给后台。助手正在播报，原任务已临时冻结。无论用户说什么，都要听完后委派一个控制词。
仅表示认同、在听或催促对方接着说用“附和”。要求停止说话但继续做事用“静音继续”。
暂缓工作用“暂停”。终止工作用“取消”。要求变更内容用“修改”。意图不清用“待确认”。
直接输出 <delegation>控制词</delegation>，不加开场白、口头确认或其他说明。"""


def project(event):
    # Only complete structured requests. No raw speech, text or tool execution.
    return dict(state=event['state'], delegations=[x['content'] for x in event['delegations']],
                protocol_errors=event.get('protocol_errors', []))


def guard_control(event, delta, hint):
    # This can only remove a delegation or retire a silent lane. Never
    # turn absent evidence into a user intent. Ignore the speech channel.
    if delta < 0 or event['protocol_errors']:
        return event
    calls = event['delegations']
    if not calls and delta >= 2:
        return dict(event, veto='expired')
    if len(calls)==1:
        clean = lambda s: ''.join(c for c in s if c.isalnum())
        cue, label = clean(hint), clean(calls[0])
        if any(cue[i:i+10] in label for i in range(len(cue)-9)):
            return dict(event, delegations=[], veto='overlap')
    return event


class Split(ExitStack):
    """Shared weights, independent ordered KV state, same inference worker."""
    def __init__(self, model, tokenizer, options, gui, feedback=False, context=False, native=False, aligned=False, amend=False, opening=None, drain=False, reread=False, branch=False, guard=False, play=False):
        super().__init__()
        self.start = lambda prompt: self.enter_context(model.new_duplex_session(
            tokenizer, system_prompt=prompt, **options))
        try:
            if drain and not (amend and aligned and feedback and not context and not native):
                raise ValueError('Invalid endpoint drain')
            if reread and not drain:
                raise ValueError('Missing endpoint gate')
            if branch:
                if not reread:
                    raise ValueError('Branch requires bounded reread')
                from speech_branch import check_source
                check_source()
            if guard and not branch:
                raise ValueError('Missing guarded branch')
            if play and (not drain or reread):
                raise ValueError('Active playback requires a single endpoint')
            self.play = play
            self.guard = guard
            self.branch = branch
            self.reread = reread
            self.buffer = None
            self.fresh = lambda: model.new_duplex_session(tokenizer, system_prompt=gui, **options)
            self.drain = drain
            self.pending = deque() if context else None
            self.control_prompt = gui if feedback else CONTROL
            self.feedback = feedback
            self.native = native
            self.aligned = aligned
            self.amend = amend
            self.turns = 0
            self.previous = None
            self.delay = 0
            self.endpoint = None
            self.voice = self.start(None)
            self.opening = opening
            if opening:
                from literal_prompt import initial
                goal_prompt = initial(gui, opening)
            else:
                goal_prompt = gui
            self.goal = self.start(goal_prompt)
            self.goal_sha = hashlib.sha256(goal_prompt.encode()).hexdigest()
            self.control = None
            self.control_started = False
            self.prompt = self.voice.prompt
            self.boundary = None
            self.seq = 0
            self.events = {}
        except BaseException:
            self.close()
            raise

    def mark(self, seq, offset):
        low = -320 if self.aligned and seq else 0
        if (type(seq) is not int or seq < self.seq or type(offset) is not int
                or not low <= offset < 6400 or self.aligned and offset % 320):
            raise ValueError('Unexpected audio boundary')
        if self.boundary:
            # Re-arm only after the preceding GUI lanes have both closed.
            if (not self.amend or not self.aligned or not self.control_started
                    or self.turns >= 4 or self.control or self.goal
                    or self.endpoint is None or self.seq <= self.endpoint):
                raise ValueError('Unsettled or expired control')
            self.endpoint = None
            self.control_started = False
        if self.reread and not self.branch:
            from speech_retry import ControlBuffer
            self.buffer = ControlBuffer()
        self.blocks = 0
        self.cue = QUERY
        self.turns += 1
        self.boundary = (seq, offset)
        if self.aligned:
            self.delay = (-offset) % 6400

    def quiet(self, seq, offset=None):
        if (not self.feedback or not self.boundary or self.endpoint is not None
                or type(seq) is not int or seq < max(self.seq, self.boundary[0])):
            raise ValueError('Unexpected speech endpoint')
        if self.aligned:
            if type(offset) is not int or not 0 <= offset < 6400 or offset % 320:
                raise ValueError('Missing endpoint sample')
            seq += (offset + self.delay) // 6400
        self.endpoint = seq

    def step(self, audio, *, prefix=''):
        seq = self.seq
        self.seq += 1
        voice = self.voice.step(audio, prefix=prefix)
        a, b = audio.copy(), None
        if self.boundary and seq >= self.boundary[0]:
            offset = self.boundary[1] if seq == self.boundary[0] else 0
            b = audio.copy()
            b[:max(0,offset)] = 0
            a[max(0,offset):] = 0
            if self.aligned and self.delay:
                if offset > 0:
                    b = None  # Need part of the next packet. Never synthesize speech.
                else:
                    if self.previous is None or len(audio) != 6400:
                        raise ValueError('Missing control samples')
                    b[:self.delay] = self.previous[-self.delay:]
                    b[self.delay:] = audio[:-self.delay]
            if self.pending is not None:
                if len(self.pending) >= 10:
                    raise RuntimeError("Unresolved handoff backlog")
                if self.goal or self.control:
                    self.pending.append((seq, b))
                b = None
            elif not self.control_started:
                self.control = self.start(self.control_prompt)
                self.control_started = True
        if self.aligned:
            self.previous = audio.copy()
        parts = {}
        for name, buf in [('goal', a), ('control', b)]:
            lane = getattr(self, name)
            if lane is None or buf is None:
                continue
            hint = QUERY if not self.native and name == 'control' and seq == self.endpoint else ''
            if self.play and name == 'control':
                self.blocks += 1
                if hint:
                    from playback_hint import select, message
                    self.cue = hint = message(select(self.blocks), QUERY)
            if name == 'control' and self.buffer:
                self.buffer.append(buf)
            if self.branch and hint:
                from speech_retry import branch_endpoint
                event = branch_endpoint(lane, buf, hint, project, endpoint)
            else:
                event = project(lane.step(buf, prefix=hint))
            if self.drain and not self.branch and name == 'control' and seq == self.endpoint:
                event = endpoint(lane, buf, event, project)
                if self.buffer:
                    event = self.buffer.finish(event, self.fresh, project)
                    self.buffer = None
            if (self.guard or self.play) and name=='control' and self.endpoint is not None:
                event = guard_control(event,seq-self.endpoint,self.cue)
            if self.play and hint:
                event.update(profile=select(self.blocks), blocks=self.blocks)
            parts[name] = event
            if event['delegations'] or event['protocol_errors'] or 'veto' in event:
                if name == 'control':
                    self.buffer = None
                setattr(self, name, None)
                if (self.pending is not None and name == 'goal' and
                        len(event['delegations']) == 1 and not event['protocol_errors']):
                    # Keep Live's own GUI cache. Never re-inject text or replay an edit.
                    self.control = lane
        if self.pending is not None and self.control:
            # Drain at most two inputs per voice step, preserving original sample order.
            for _ in range(min(2, len(self.pending))):
                origin, buf = self.pending.popleft()
                hint = QUERY if origin == self.endpoint else ''
                result = project(self.control.step(buf, prefix=hint))
                parts['control'] = dict(result, origin=origin)
                if result['delegations'] or result['protocol_errors']:
                    self.control = None
                    self.pending.clear()
                    break
        self.events[seq] = parts
        return voice


class BoundarySocket:
    def __init__(self, owner, sock):
        self.owner = owner
        self.sock = sock

    def __getattr__(self, name):
        return getattr(self.sock, name)

    async def __aiter__(self):
        async for data in self.sock:
            if isinstance(data, str):
                msg = json.loads(data)
                if msg.get('type') == 'quiet':
                    if self.owner.split is None or msg.get('seq') != self.owner.accepted:
                        raise ValueError('Unbound speech endpoint')
                    self.owner.split.quiet(msg['seq'], msg.get('offset'))
                    continue
                if msg.get('type') == 'boundary':
                    if self.owner.split is None or msg.get('seq') != self.owner.accepted:
                        raise ValueError('Unbound turn')
                    self.owner.split.mark(msg['seq'], msg['offset'])
                    continue
            yield data


def install(web, gui):
    class Conversation(web.Conversation):
        def __init__(self, ws, *args):
            self.split = None
            self.accepted = 0
            super().__init__(BoundarySocket(self, ws), *args)

        async def run(self, model, options):
            def create(tokenizer, *, system_prompt, **kwargs):
                guard = system_prompt == GUARD
                branch = guard or system_prompt == BRANCH
                reread = branch or system_prompt == REREAD
                play = system_prompt == PLAY
                drain = play or reread or system_prompt == DRAIN
                opening = 'literal' if drain else OPENINGS.get(system_prompt)
                if opening:
                    system_prompt = AMEND
                elif str(system_prompt).startswith(AMEND+'/'):
                    raise ValueError('Unsupported opening')
                if system_prompt not in (PROFILE, FEEDBACK, CONTEXT, NATIVE, ALIGNED, AMEND):
                    return model.new_duplex_session(tokenizer, system_prompt=system_prompt, **kwargs)
                self.split = Split(model, tokenizer, kwargs, gui, system_prompt != PROFILE,
                                   context=system_prompt == CONTEXT, native=system_prompt == NATIVE,
                                   aligned=system_prompt in (ALIGNED, AMEND), amend=system_prompt == AMEND,
                                   opening=opening, drain=drain, reread=reread, branch=branch, guard=guard, play=play)
                return self.split
            await super().run(SimpleNamespace(new_duplex_session=create), options)

        async def send(self, kind, **fields):
            if kind == 'ready' and self.split and self.split.opening:
                fields.update(opening=self.split.opening, goal_sha=self.split.goal_sha, drain=self.split.drain,
                              reread=self.split.reread, branch=self.split.branch, guard=self.split.guard, play=self.split.play)
            if kind == 'accepted':
                self.accepted += 1
            if kind == 'chunk' and self.split:
                fields['lanes'] = self.split.events.pop(fields['seq'])
            await super().send(kind, **fields)
    web.Conversation = Conversation


if __name__ == '__main__':
    base = Path(__file__).resolve().parent
    if hashlib.sha256((base/'serve_web.py').read_bytes()).hexdigest() != 'f9643a06d0ef29197cb883b4c13839ab64539361b1af1e4b95e34cfc84be52aa':
        raise RuntimeError('Live Web source drift')
    import serve_web as web
    root = Path('/weights')
    gui = json.loads((root/'thinker'/'config.json').read_text())['duplex']['additional_system_prompts']['gui']
    if hashlib.sha256(gui.encode()).hexdigest() != GUI_HASH:
        raise RuntimeError('GUI preset drift')
    install(web, gui)
    asyncio.run(web.main(SimpleNamespace(model_root=root, port=18884, sample=None, mode='ar', sampling='greedy')))
