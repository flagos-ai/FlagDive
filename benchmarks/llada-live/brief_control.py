"""Experimental Live control policies. No input transcript or desktop tools."""
import time

BRIEF = ('请仅委派用户本轮说的内容，完整保留对播报和工作的不同要求、否定与条件。'
         '即使只是简短回应也要忠实传达。没有听清则不要委派。')
HANDOFF = ('你正在倾听用户对进行中工作的反馈。后台听不到声音。'
           '听完后用一条委派传达用户这次的完整意思，不解释背景，不编造新任务。'
           '短暂附和也要委派，表示用户在听。'
           '对发声和对工作的要求要分别保留，禁止省略任何一项。'
           '没有听到人声时保持静默。')


def profile(gui, query, mode):
    if mode in ('cue','clean','agent','prompt'):
        # No assertion about the current state of the device.
        cue = '（语音结束）'
        clean = query[query.index('请根据'):]
        if mode == 'prompt':
            return gui, '请复述我刚刚这句话。'
        if mode == 'agent':
            return gui.replace('只委派本轮需要执行的操作，不重复执行之前的步骤。',
                               '只委派本轮听到的原话，包括附和与对播报的要求。'), clean
        return gui, cue if mode == 'cue' else clean
    if mode in ('query', 'brief'):
        return gui, query if mode == 'query' else BRIEF
    if mode not in ('handoff', 'both'):
        raise ValueError('Unknown control policy')
    paragraphs = gui.split('\n\n')
    if len(paragraphs) != 5:
        raise ValueError('Unexpected GUI instructions')
    return '\n\n'.join([*paragraphs[:2], HANDOFF, *paragraphs[3:]]), BRIEF if mode == 'both' else ''


def endpoint(lane, buf, event, project):
    """Bounded flush of an isolated, gated control. Trace only failure types."""
    if event['state'] != 'response' or event['delegations'] or event['protocol_errors']:
        return event
    silence = buf.copy()
    silence[:] = 0
    started = time.monotonic()
    for count in (1, 2):
        event = project(lane.step(silence))
        if event['protocol_errors'] or event['delegations']:
            break
    else:
        event['protocol_errors'] = ['Unsettled endpoint']
    event.update(tail=count, tail_ms=round((time.monotonic()-started)*1000, 2))
    return event
