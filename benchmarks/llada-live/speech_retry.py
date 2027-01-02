"""One independent Live read of a rejected control. No tools or stored goals."""
import time

# One user utterance only. Never roll a window over a dropped negation.
LIMIT = 12
ELIGIBLE = (['unclosed_delegation_at_turn_end'], ['Unsettled endpoint'])


class ControlBuffer:
    def __init__(self):
        self.blocks = []

    def append(self, buf):
        if self.blocks is None:
            return
        if len(self.blocks) >= LIMIT:
            self.blocks = None
        else:
            self.blocks.append(buf.copy())

    def finish(self, first, new_lane, project):
        blocks, self.blocks = self.blocks, None
        if not (blocks and first['protocol_errors'] in ELIGIBLE and not first['delegations']):
            return first
        # Discard the first lane entirely. Never complete a partial tag,
        # replay the initial job or forward speech text. The only accepted
        # result is a fresh closed delegation no earlier than the endpoint.
        started = time.monotonic()
        cause = 'limit' if first['protocol_errors']==ELIGIBLE[1] else 'unclosed'
        with new_lane() as lane:
            out, status = read(lane, blocks, project)
        elapsed = round((time.monotonic()-started)*1000, 2)
        return dict(out if status=='closed' else first,
                    reread=dict(cause=cause, status=status, blocks=len(blocks), ms=elapsed))


def read(lane, blocks, project):
    silent = blocks[-1].copy()
    silent[:] = 0
    for index, block in enumerate([*blocks, silent, silent]):
        event = project(lane.step(block))
        if event['protocol_errors'] or len(event['delegations'])>1:
            return None, 'invalid'
        if event['delegations']:
            if index<len(blocks)-1:
                return None, 'early'
            if event['state'] not in ('response', 'backchannel') or not event['delegations'][0].strip():
                return None, 'invalid'
            return event, 'closed'
    return None, 'missing'


def branch_endpoint(lane, buf, hint, project, drain):
    """Snapshot only before the endpoint hint, never after malformed output."""
    from speech_branch import checkpoint
    count = lane.audio.seen + 1
    if count>LIMIT:
        return drain(lane, buf, project(lane.step(buf, prefix=hint)), project)
    child, prep = checkpoint(lane)
    with child:
        first = drain(lane, buf, project(lane.step(buf, prefix=hint)), project)
        event = first
        if first['protocol_errors'] in ELIGIBLE and not first['delegations']:
            started = time.monotonic()
            out, status = read(child, [buf], project)
            elapsed = round((time.monotonic()-started)*1000, 2)
            cause = 'limit' if first['protocol_errors']==ELIGIBLE[1] else 'unclosed'
            event = dict(out if status=='closed' else first,
                         reread=dict(cause=cause, status=status, blocks=count, ms=elapsed))
        return dict(event, branch=dict(blocks=count, prep_ms=prep))
