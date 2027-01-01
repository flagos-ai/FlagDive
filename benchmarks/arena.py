"""Skydive-Arena environment setup and offline report bookkeeping, outside the actor."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess

REV = "55382bfa4b0734debf00c2dde039a44ac342f878"
TASKS = dict(zip("A1 A2 B1 B2 B3 C1 C2 D1 D2 E1 E2 E3 E4".split(),
                 "cups penguin that chorus foley stop studio courier festival duet desk mask robot".split()))
ADVANCED = {"that", "chorus", "foley", "duet", "courier", "festival", "desk"}
VIEW = {"width": 1280, "height": 800}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def verify_checkout(root):
    def git(*args):
        return subprocess.check_output(["git", "-C", str(root), *args], text=True).strip()
    require(git("rev-parse", "HEAD") == REV, "Unexpected MiniSkydive revision")
    require(not git("status", "--porcelain", "--", "skydive-arena"), "Dirty arena checkout")
    return (root / "skydive-arena/index.html").resolve(strict=True)


def lobby(page, path, code):
    """Operator controls only. No Start click, gameplay selectors or clipboard writes."""
    page.set_default_timeout(8000)
    page.goto(path.as_uri() + "?lang=en")
    require(page.viewport_size == VIEW, "Unexpected viewport")
    if code == "A1":
        page.click('[href^="cups.html?"]')
        scope = page
        scope.locator("#btnSettings").click()
        scope.locator('#segPlayer [data-v="agent"]').click()
        scope.locator("#btnCloseSettings").click()
    else:
        page.click('[href="#' + TASKS[code] + '"]')
        scope = page
        page.click("#choose")
        page.click("#role [data-value=agent]")
        page.click("#save")
        require("AI Agent" in page.inner_text("#entrySum"), "Agent role unavailable")
    scope.locator("#agentGuide").click()
    prompt = scope.locator("#prompt").input_value()
    require("Click Start once." in prompt, "Expected English upstream agent prompt")
    scope.locator("#guideClose" if code == "A1" else "#close").click()
    return prompt


def preflight(root):
    from playwright.sync_api import sync_playwright
    path = verify_checkout(root)
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            for code in TASKS:
                page = browser.new_page(viewport=VIEW, offline=True)
                try:
                    prompt = lobby(page, path, code)
                    print(code, TASKS[code], hashlib.sha256(prompt.encode()).hexdigest(), flush=True)
                finally:
                    page.close()
        finally:
            browser.close()


def fields(record, **expected):
    for key, value in expected.items():
        require(key in record and type(record[key]) is type(value) and record[key] == value,
                "Missing or inconsistent " + key)


def detailed_score(code, report):
    """Validate official detailed export structure and arithmetic. No summaries."""
    rounds = report["rounds"]
    require(isinstance(rounds, list), "Expected detailed log")
    if code == "A1":
        fields(report, version="A1-cups v1.1", game="A1-cups", mode="ladder", level=None,
               seedBase="A1-official-v1")
        fields(report["player"], type="agent")
        require(len(rounds) == 10 and report.get("endedAt"), "Incomplete A1")
        score = 0
        for i, row in enumerate(rounds):
            level = i // 2 + 1
            fields(row, idx=i, level=level, seed=f"A1-official-v1/L{level}/R{i%2+1}")
            require(row["outcome"] in ("timeout", "correct", "wrong") and
                    all(flag == "window-blur" for flag in row["flags"]), "Invalid A1 round")
            correct = row["outcome"] == "correct"
            fields(row, correct=correct)
            points, maximum = row["points"], 40 + 20*level
            require(type(points) is int and (3*maximum//4 <= points <= maximum if correct else points == 0),
                    "Invalid A1 points")
            score += points
        fields(report, score=score)
        return score
    task = TASKS[code]
    edition = "mujoco-wasm" if task == "robot" else "advanced" if task in ADVANCED else "classic"
    meta = dict(version="0.5", id=task, role="agent", lang="en", mode="ladder",
                seed="live-01", edition=edition)
    fields(report, **meta, initialLevel=1, complete=True, valid=5)
    require(len(rounds) == 5, "Incomplete ladder")
    total = 0
    for level, row in enumerate(rounds, 1):
        fields(row, **meta, level=level, voided=False)
        require(type(row["score"]) is int and 0 <= row["score"] <= 1000, "Invalid score")
        total += row["score"]
    average = (total + 2) // 5
    fields(report, average=average)
    return average


def aggregate(entries):
    """Reject mixed tracks and retries. Eligibility still requires audit of the capture."""
    scores, config = {}, None
    for entry in entries:
        code, run = entry["task"], entry["config"]
        require(code in TASKS and code not in scores, "Unknown or duplicate task")
        fields(run, revision=REV, lang="en", viewport=[1280, 800], model="MiniCPM-o-5_5",
               input="screen+audio", actions="mouse+keyboard", policy="uniform",
               hz=10, unit_ms=1000, seconds=600)
        require(re.fullmatch("[a-f0-9]{64}", run.get("actor_sha256", "")), "Missing actor fingerprint")
        require(run["track"] in ("solo", "owl4b") and run["service"] in ("upstream", "patched"),
                "Unregistered track")
        require(config is None or config == run, "Mixed cohorts")
        config = run
        scores[code] = detailed_score(code, entry["report"])
    require(scores.keys() == TASKS.keys(), "Incomplete cohort")
    return dict(config=config, tasks=scores, overall=sum(scores.values())/13,
                audio_visual=sum(scores[k] for k in ("B1", "B2", "B3"))/3)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--preflight", type=Path, metavar="MINISKYDIVE")
    action.add_argument("--score", type=Path, nargs="+", metavar="ENTRY")
    args = parser.parse_args()
    if args.preflight:
        preflight(args.preflight)
    else:
        print(json.dumps(aggregate(json.loads(p.read_bytes()) for p in args.score), indent=2))
