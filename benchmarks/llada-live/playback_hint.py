"""Hints for a control session only. No examples, action names or media access."""

def message(profile, original):
    if profile=='current':
        return original
    if profile=='both':
        return '请将用户本轮插话委派给后台。对说话和对工作的要求都要逐字保留，不得遗漏任何一项。'
    if profile=='roles':
        return ('语音结束。请根据本轮语音向后台发送一条委派。用户说的每个分句都要原样保留。'
                '发声和任务进度是独立的，保留全部否定和限制。听不清不委派。')
    if profile=='faithful':
        return '请完整转达刚才用户的原话，保留顺序、否定和对助手本身的要求，不允许改写。'
    if profile=='separate':
        return ('请根据用户刚才的插话向后台委派。分别保留有关播报的原话和有关操作的原话。'
                '两者同时出现时缺一不可。未提及的部分不要补充，不要转述本提示。')
    if profile=='whole':
        return '语音输入结束，请保留用户原话。' + original[original.index('请根据'):]
    raise ValueError('Unknown control profile')


def select(blocks):
    """Keep the old acknowledgment cue for brief (<= 1.2 s) controls."""
    if type(blocks) is not int or blocks < 1:
        raise ValueError('Missing control packets')
    return 'current' if blocks < 4 else 'whole'
