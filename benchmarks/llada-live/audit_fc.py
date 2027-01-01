"""Instrument a disposable, pinned Omni copy at the closed wrapper boundary."""
from hashlib import sha256
from pathlib import Path
import sys

PIN = '410012d948ed4ebbe65069dce492656a39dfc99b036d13128511f53945a59a78'
SITE = '''                for name, arguments in self.parse_fc_tool_call_block(
                    text, state.fc_tools
                ):'''
REPLACEMENT = '''                _pairs = list(self.parse_fc_tool_call_block(text, state.fc_tools))
                import os as _os, json as _json
                with open(_os.environ["FD_LIVE_AUDIT"], "a", encoding="utf8") as _trace:
                    _trace.write(_json.dumps(dict(session=session_identity.id,
                        first=state.fc_call_serial, raw=text, parsed=_pairs),
                        ensure_ascii=False) + "\\n")
                for name, arguments in _pairs:'''


def instrument(source, compat=False):
    if sha256(source).hexdigest() != PIN:
        raise ValueError("unexpected Omni source")
    body = source.decode()
    if body.count(SITE) != 1:
        raise ValueError("ambiguous parser site")
    replacement = REPLACEMENT
    if compat:
        import inspect
        from fc_alias import normalize
        replacement = replacement.replace('_pairs = list(', '_fixed = _fd_normalize(text, state.fc_tools)\n                _pairs = list(')
        replacement = replacement.replace('block(text,', 'block(_fixed,').replace('raw=text,', 'raw=text, alias=(_fixed != text),')
        body += '\n\n' + inspect.getsource(normalize).replace('def normalize(', 'def _fd_normalize(')
    body = body.replace(SITE, replacement)
    compile(body, 'session_adapters.py', 'exec')
    return body


if __name__ == '__main__':
    if sys.argv[3:] not in ([], ['--compat']):
        raise ValueError("unknown mode")
    code = instrument(Path(sys.argv[1]).read_bytes(), bool(sys.argv[3:]))
    with Path(sys.argv[2]).open('x') as out:
        out.write(code)
