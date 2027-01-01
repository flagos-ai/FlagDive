"""Collect two isolated, unscored focus controls. No model or live agent."""
import json
import secrets
import sys
import time

from x11_transfer import fixture, main, now, prepare, screen


def collect(folder, state):
    seed = sys.stdin.readline().strip()
    seat, grant, editor, dest, _, _ = prepare(folder, state, seed)
    # The source is a static local page with no editable controls.
    _, source = screen(seat)
    if seat.check()[0] == editor or dest.read_bytes():
        raise RuntimeError("unexpected source state")
    fixture.call('windowactivate', '--sync', editor)
    time.sleep(.35)
    fixture.check_editor(editor)
    stamp, document = screen(seat)
    # Check actual text reception and persistence AFTER both captures.
    # No action is selected by the reader and nothing is sent to the browser.
    marker = secrets.token_hex(5)
    for command in [dict(action='type', text=marker), dict(action='key', key='ctrl+s')]:
        if seat.check()[:2] != (editor, stamp) or seat.input(dict(
                command, seen=now(), stamp=stamp, requireFocus=True)) is not True:
            raise RuntimeError("editor did not retain focus")
        time.sleep(.3)
    grant.unlink()
    if dest.read_bytes() not in (marker.encode(), (marker+'\n').encode()):
        raise RuntimeError("marker did not reach the saved file")
    print(json.dumps(dict(source=source, document=document)))


if __name__ == '__main__':
    main(collect)
