"""Paired conditioning experiment. The clock and deployed server never change."""
from contextlib import contextmanager
from datetime import datetime
from hashlib import sha256
from unittest.mock import patch
from zoneinfo import ZoneInfo


@contextmanager
def session(model, tok, gui, mode):
    from llada_live_thinker import duplex_llada_live as live
    from llada_live_thinker.system_prompt import session_prompt
    if live.session_prompt is not session_prompt:
        raise RuntimeError('Unexpected prompt resolver')
    when = datetime(2027, 1, int(mode[-1]), 12, tzinfo=ZoneInfo('Asia/Shanghai'))

    def dated(value, default):
        return session_prompt(value,default,now=when)

    # Single-process probe only. Override one date argument for construction,
    # restoring the binding before the first audio input.
    with patch.object(live,'session_prompt',dated):
        context = model.new_duplex_session(tok,system_prompt=gui,mode='ar',sampling='greedy')
    with context as lane:
        text = dated(gui,gui)['text']
        if lane.prompt['text']!=text or live.session_prompt is not session_prompt:
            raise RuntimeError('Unexpected prompt stamp')
        yield lane,sha256(text.encode()).hexdigest()
