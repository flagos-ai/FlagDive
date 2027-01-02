"""Initial GUI delegation profiles. Speaker and subsequent controls are separate."""
import hashlib

GUI_HASH = '72a9bd878b850285e9b851066d33cb8b2ffe4d08bff6971f151ba85851cda5ee'
PROFILES = ('stock', 'literal', 'quote')


def initial(gui, profile):
    if hashlib.sha256(gui.encode()).hexdigest() != GUI_HASH:
        raise ValueError('GUI preset drift')
    if profile == 'stock':
        return gui
    if profile == 'literal':
        return gui.replace('简明、可执行的自然语言指令',
                           '忠实、可执行的自然语言指令。凡是用户指定的文本，逐字保留完整原文、重复出现的字和单位，禁止缩写或合并')
    if profile == 'quote':
        return gui.replace('准确保留指定的文案', '用户要填写的文字必须逐项完整引用原话，不做概括，不得省略任何字。准确保留指定的文案')
    raise ValueError('Unknown delegation profile')
