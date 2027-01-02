"""Isolated OSWorld operator. Import the pinned upstream checkout on PYTHONPATH."""
import argparse
import base64
import re
import contextlib
import ipaddress
import io
import json
import os
from pathlib import Path
import sys
import time
import uuid
from unittest.mock import patch

if __package__:
    from .osworld import cohort, pilot
else:
    from osworld import cohort, pilot

IMAGE = "happysixd/osworld-docker@sha256:0e6497a9295647cf05bf2b2af522fdd79bdeba2737595259cab310a3bcf6baa9"


def private_endpoint(provider, network):
    """Reach the dedicated QEMU container from the Linux operator only."""
    network.reload()
    provider.container.reload()
    settings = provider.container.attrs["NetworkSettings"]
    links = list(settings["Networks"].values())
    if (network.attrs.get("Internal") is not True or len(links) != 1
            or links[0]["NetworkID"] != network.id or any(settings["Ports"].values())
            or set(network.attrs["Containers"]) != {provider.container.id}):
        raise RuntimeError("Unexpected guest network")
    host = ipaddress.IPv4Address(links[0]["IPAddress"])
    if not host.is_private or host.is_loopback or host.is_unspecified:
        raise RuntimeError("Expected a dedicated bridge address")
    provider.server_host = str(host)
    provider.server_port, provider.chromium_port = 5000, 9222
    provider.vnc_port, provider.vlc_port = 8006, 8080
    os.environ["NO_PROXY"] = os.environ["no_proxy"] = "localhost,127.0.0.1," + str(host)


@contextlib.contextmanager
def desktop(disk, ram, isolated=False):
    from desktop_env.desktop_env import DesktopEnv
    from desktop_env.providers.docker.provider import DockerProvider
    if not disk.is_file() or disk.stat().st_mode & 0o222:
        raise ValueError("Use a verified read-only base image")
    # The upstream Docker provider publishes on all host interfaces. Bind
    # only loopback inside the dedicated Linux runner and retain the original
    # Docker manager, guest, setup, observation, action and evaluator code.
    create = DockerProvider._create_container
    wait = DockerProvider._wait_for_vm_ready
    network = None

    def local(provider, **options):
        options["environment"]["RAM_SIZE"] = ram
        if isolated:
            options.pop("ports")
            options["network"] = network.id
        else:
            options["ports"] = {p: ("127.0.0.1", n) for p, n in options["ports"].items()}
        return create(provider, **options)

    def ready(provider, **options):
        private_endpoint(provider, network)
        return wait(provider, **options)

    envvars = dict(OSWORLD_DOCKER_NETWORK="user", OSWORLD_DOCKER_LOCAL_IMAGE=IMAGE,
                   OSWORLD_DOCKER_READY_TIMEOUT="120",
                   NO_PROXY="localhost,127.0.0.1", no_proxy="localhost,127.0.0.1")
    envvars["OSWORLD_VM_SECRET_MOUNTS"] = ""
    with contextlib.ExitStack() as stack:
        stack.enter_context(patch.dict(os.environ, envvars))
        stack.enter_context(patch.object(DockerProvider, "_create_container", local))
        if isolated:
            import docker
            client = docker.from_env()
            stack.callback(client.close)
            network = client.networks.create("flagdive-" + uuid.uuid4().hex, driver="bridge", internal=True)
            stack.callback(network.remove)
            if network.attrs.get("Internal") is not True:
                raise RuntimeError("Guest isolation not available")
            stack.enter_context(patch.object(DockerProvider, "_wait_for_vm_ready", ready))
        session = DesktopEnv(provider_name="docker", path_to_vm=str(disk.resolve()),
                             action_space="computer_13", os_type="Ubuntu", headless=True,
                             require_a11y_tree=False, require_terminal=False, recording_update="off",
                             screen_size=(1920, 1080))
        try:
            yield session
        finally:
            session.close()


def inspect_frame(image):
    from PIL import Image
    with Image.open(io.BytesIO(image)) as data:
        if data.size != (1920, 1080):
            raise ValueError(f"Unexpected desktop resolution {data.size}")
        data.verify()


def ready_screen(controller):
    """Wait for the clean desktop before allowing the upstream setup to run."""
    from PIL import Image
    for _ in range(30):
        image = controller.get_screenshot()
        if image:
            inspect_frame(image)
            with Image.open(io.BytesIO(image)) as im:
                colors = im.convert("RGB").resize((160, 90)).getcolors(128)
            if colors is None:
                return image
        time.sleep(2)
    raise RuntimeError("Desktop remained blank")


def screenshot(image):
    from PIL import Image
    inspect_frame(image)
    with Image.open(io.BytesIO(image)) as im:
        rgb = im.convert("RGB")
        for quality in (92, 85, 75, 60, 40):
            out = io.BytesIO()
            rgb.save(out, "JPEG", quality=quality, subsampling=0)
            if out.tell() <= 524288:
                return base64.b64encode(out.getvalue()).decode()
    raise ValueError("Screenshot exceeds input budget")


def command(msg):
    """The actor can request one screen-level input, never a command string."""
    verb = msg.get("action")
    args = {k:v for k,v in msg.items() if k != "action"}
    if verb in ("DONE", "WAIT", "FAIL") and not args:
        return verb
    if verb in ("CLICK", "DOUBLE_CLICK", "RIGHT_CLICK", "MOVE_TO", "DRAG_TO"):
        if set(args) != {"x", "y"} or not all(type(v) is int for v in args.values()) or not (
                0 <= args["x"] < 1920 and 0 <= args["y"] < 1080):
            raise ValueError("Invalid coordinates")
    elif verb == "SCROLL":
        if set(args) != {"dy"} or type(args["dy"]) is not int or not 1 <= abs(args["dy"]) <= 12:
            raise ValueError("Invalid scroll")
    elif verb == "TYPING":
        if set(args) != {"text"} or not isinstance(args["text"], str) or not re.fullmatch(
                r"[ -~]{1,256}", args["text"]):
            raise ValueError("Invalid text")
    elif verb in ("PRESS", "HOTKEY"):
        keys = [args.get("key")] if verb == "PRESS" else args.get("keys")
        if (set(args) != ({"key"} if verb == "PRESS" else {"keys"}) or
                not isinstance(keys, list) or not 1 <= len(keys) <= 3 or
                any(not isinstance(k,str) for k in keys) or
                not set(keys[:-1]) <= {"ctrl", "shift", "alt"} or
                not re.fullmatch(r"[a-z0-9]|left|right|up|down|enter|space|backspace|tab|esc|delete|home|end|"
                                 r"pageup|pagedown|f[1-9]|f1[01]", keys[-1]) or
                {"ctrl", "alt"} <= set(keys) or ("alt" in keys and keys[-1] == "f2")):
            raise ValueError("Invalid key")
    else:
        raise ValueError("Unsupported input")
    return {"action_type":verb, "parameters":args}


def locator_png(jpeg):
    """Change only the format and scale of the actor's existing observation."""
    from PIL import Image
    with Image.open(io.BytesIO(base64.b64decode(jpeg, validate=True)), formats=["JPEG"]) as im:
        if im.size != (1920, 1080):
            raise ValueError("Unexpected input size")
        out = io.BytesIO()
        im.resize((1600, 900), Image.Resampling.LANCZOS).save(out, "PNG", compress_level=1)
    return base64.b64encode(out.getvalue()).decode()


def receive_step(env, message, send, incoming, check_pointer, locator, check_typing=False, *, reobserve=False, check_finish=False):
    # Out-of-band checks never advance the guest or supply new pixels.
    checked = False
    stale = False
    sealing = False
    for reads in range(9):  # up to eight read-only requests before an input
        raw = incoming.readline(4096)
        if not raw:
            raise EOFError("Actor disconnected")
        proposal = json.loads(raw)
        if not isinstance(proposal, dict) or type(proposal.get("step")) is not int or proposal["step"] != message["step"]:
            raise ValueError("Out of order")
        if sealing:
            if set(proposal) == {"step", "stop"} and proposal["stop"] is True:
                return proposal
            if checked and proposal == dict(step=message["step"], input={"action":"DONE"}):
                return proposal
            raise ValueError("Finish verdict only permits a confirmed DONE or stop")
        if stale:
            if set(proposal) == {"step", "stop"} and proposal["stop"] is True:
                return proposal
            # A failed comparison never authorizes input. An explicitly
            # requested passive step consumes the ordinary upstream budget.
            if (reobserve and set(proposal) == {"step", "input"}
                    and proposal["input"] == {"action": "WAIT"}):
                return dict(proposal, refreshed=True)
            raise ValueError("Stale observation requires stop")
        if "view" in proposal:
            if reads >= 8 or not check_pointer or set(proposal) != {"step", "view"}:
                raise ValueError("Invalid view request")
            checked = False
            if proposal["view"] == "png" and locator:
                send(dict(type="png", step=proposal["step"], png=locator_png(message["jpeg"])))
            elif proposal["view"] == "match" or (check_finish and proposal["view"] == "finish"):
                sealing = proposal["view"] == "finish"
                checked = screenshot(env.controller.get_screenshot()) == message["jpeg"]
                stale = not checked
                send(dict(type=proposal["view"], step=proposal["step"], same=checked))
            else:
                raise ValueError("Unregistered view request")
            continue
        if check_finish and proposal.get("input", {}).get("action") == "DONE":
            raise ValueError("Missing finish view confirmation")
        if check_pointer and proposal.get("input", {}).get("action") in (
                "CLICK", "RIGHT_CLICK", "DOUBLE_CLICK", "MOVE_TO", "DRAG_TO") and not checked:
            raise ValueError("Missing pointer view confirmation")
        if check_typing and proposal.get("input", {}).get("action") == "TYPING":
            # Check at the writer, after the fresh proposal has arrived.
            # A past pointer check does not prove the field is still there.
            command(proposal["input"])
            same = None if reads >= 8 else screenshot(env.controller.get_screenshot()) == message["jpeg"]
            send(dict(type="typing.checked", step=message["step"], same=same))
            if same is not True:
                return None  # Writer refusal, never an actor-authorized stop.
        return proposal
    raise ValueError("View budget exhausted")


class OperatorClock:
    """Elapsed phases on the guest clock. Never sent in an observation."""
    def __init__(self):
        self.previous = time.monotonic_ns()
        self.ms = {}

    def end(self, phase):
        now = time.monotonic_ns()
        self.ms[phase] = (now - self.previous) // 1_000_000
        self.previous = now


def episode(env, spec, send, incoming, check_pointer=False, locator=False, mark=lambda _: None, check_typing=False, *,
            reobserve=False, check_finish=False, timeout_audit=False):
    # Match lib_run_single.run_single_example at the pinned OSWorld revision.
    # The observation returned by reset may predate the first application paint.
    env.reset(task_config=spec)
    time.sleep(60)
    observation = env._get_obs()
    steps = 0
    acted = False
    while steps < 30:
        image = observation["screenshot"]
        message = dict(type="observation", step=steps, jpeg=screenshot(image))
        if not steps:
            message["instruction"] = spec["instruction"]
            mark("setup")
        send(message)
        proposal = receive_step(env, message, send, incoming, check_pointer, locator, check_typing,
                                reobserve=reobserve, check_finish=check_finish)
        if proposal is None:
            mark("interaction")
            return dict(reward=0, steps=steps, status="timeout")
        if proposal.get("refreshed"):
            reobserve = False
        if proposal.get("stop") is True:
            if set(proposal) != {"step", "stop"}:
                raise ValueError("Ambiguous stop request")
            mark("interaction")
            result = dict(reward=0, steps=steps, status="timeout")
            if timeout_audit and acted:
                if incoming.read(1):
                    raise ValueError("Trailing data after stop")
                # An upstream evaluator may run postconfig. Never return to
                # the actor, synthesize a step or credit this as completion.
                time.sleep(20)
                mark("settlement")
                try:
                    value = float(env.evaluate())
                    result["timeout_check"] = value if 0 <= value <= 1 else "error"
                except Exception:
                    result["timeout_check"] = "error"
                mark("evaluation")
            return result
        observation, _, done, _ = env.step(command(proposal["input"]), 2)
        acted |= proposal["input"]["action"] not in ("WAIT", "DONE", "FAIL")
        steps += 1
        if done:
            break
    send(dict(type="ended", step=steps))
    mark("interaction")
    # No actor round-trip after evaluation. Never synthesize FAIL on exhaustion.
    time.sleep(20)
    mark("settlement")
    reward = float(env.evaluate())
    mark("evaluation")
    return dict(reward=reward, steps=steps, status="evaluated")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("disk", type=Path)
    parser.add_argument("--ram", choices=["2G", "2560M", "3G", "4G"], default="4G")
    run = parser.add_mutually_exclusive_group(required=True)
    run.add_argument("--probe", action="store_true")
    run.add_argument("--case", help="Operator-selected domain/uuid")
    parser.add_argument("--full", action="store_true")
    parser.add_argument("--isolated", action="store_true", help="No external guest route or published ports")
    parser.add_argument("--check-pointer", action="store_true")
    parser.add_argument("--check-finish", action="store_true")
    parser.add_argument("--reobserve", action="store_true")
    parser.add_argument("--check-typing", action="store_true")
    parser.add_argument("--locator", action="store_true")
    parser.add_argument("--timeout-audit", action="store_true")
    parser.add_argument("--probe-output", type=Path)
    args = parser.parse_args()
    if args.timeout_audit and not (args.case and args.isolated):
        parser.error("Timeout audit requires an isolated assignment")
    if args.locator and not args.check_pointer:
        parser.error("Point localization requires a view check")
    if args.reobserve and not args.check_pointer:
        parser.error("Observation renewal requires a view check")
    if args.check_finish and not args.check_pointer:
        parser.error("Finish comparison requires a view check")
    if args.probe_output and not args.probe:
        parser.error("Only --probe can save a startup image")
    output = sys.stdout

    def send(message):
        print(json.dumps(message), file=output, flush=True)

    spec = None
    if args.case:
        import desktop_env
        root = Path(desktop_env.__file__).resolve().parents[1]
        cases = cohort(root)
        if not args.full:
            cases = pilot(cases)
        domain, uid = args.case.split("/")
        if uid not in cases[domain]:
            raise ValueError("Unassigned case")
        spec = json.loads((root/"evaluation_examples"/"examples"/domain/(uid+".json")).read_bytes())
    clock = OperatorClock()
    with contextlib.redirect_stdout(sys.stderr), desktop(args.disk, args.ram, args.isolated) as session:
        image = ready_screen(session.controller)
        if spec:
            result = episode(session, spec, send, sys.stdin, args.check_pointer, args.locator, clock.end,
                             reobserve=args.reobserve, check_finish=args.check_finish,
                             check_typing=args.check_typing,
                             timeout_audit=args.timeout_audit)
            result.update(domain=domain, id=uid)
        else:
            if args.probe_output:
                fd = os.open(args.probe_output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                with os.fdopen(fd, "wb") as capture:
                    capture.write(image)
            result = dict(probe=True, screen=[1920,1080], image_bytes=len(image))
    if spec:
        clock.end("cleanup")
        result["operator_ms"] = clock.ms
    result["ram"] = args.ram
    result["guest_network"] = "internal" if args.isolated else "user"
    send(result)


if __name__ == "__main__":
    main()
