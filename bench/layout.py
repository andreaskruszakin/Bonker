"""Compare CSS geometry on Daniel White's 15 fixtures. See LICENSE.dashboard."""

import json
import math
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from cruncher import CrunchError, Session


def fixtures(root):
    cases = json.loads(Path("bench/layout_cases.json").read_text())
    paths = {}
    for name, case in cases.items():
        paths[name] = root / f"{name}.html"
        paths[name].write_text(
            "<!doctype html><meta charset=utf-8><style>*{box-sizing:border-box}"
            "body{margin:0;font:16px/20px system-ui}" + case["css"] + "</style>" + case["body"]
        )
    ids = iter(range(60))
    paths["dashboard"] = root / "dashboard.html"
    paths["dashboard"].write_text(
        re.sub(
            "<article>",
            lambda _: f"<article id=card{next(ids)}>",
            Path("bench/dashboard.html").read_text(),
        )
    )
    return paths


def query(command, requests):
    lines = "".join(json.dumps(item) + "\n" for item in requests)
    out = subprocess.check_output(command, input=lines, text=True, timeout=60)
    replies = [json.loads(line)["result"] for line in out.splitlines()]
    if len(replies) != len(requests) + 1:
        raise ValueError(f"Incomplete responses from {command[0]}")
    return replies[1:]


def reference(engine, pages):
    requests = []
    for path in pages.values():
        requests.extend([{"op": "open", "source": str(path)}, {"op": "layout"}])
    replies = query(["node", "bench/driver.cjs", engine, pages["sizing"]], requests)
    return dict(zip(pages, replies[1::2], strict=True))


def compare(actual, expected):
    if actual.keys() != expected.keys():
        raise ValueError("Missing or unexpected fixture")
    # Avoid comparing two pages that both ignored the requested scroll.
    if expected["scroll"]["bar"][1] != 8 or expected["scroll"]["flow"][1] != -62:
        raise ValueError("Reference did not scroll to the sticky-header test position")
    errors = []
    differences = {}
    for case, boxes in expected.items():
        if boxes.keys() != actual[case].keys():
            raise ValueError(f"{case}: mismatched element IDs")
        for element, target in boxes.items():
            values = actual[case][element]
            if len(values) != 4 or not all(map(math.isfinite, [*values, *target])):
                raise ValueError(f"{case} #{element}: invalid coordinates")
            delta = max(abs(a - b) for a, b in zip(target, values, strict=True))
            errors.append(delta)
            if delta:
                differences[case] = differences.get(case, 0) + 1
    if len(expected) != 15 or len(errors) != 110:
        raise ValueError("Expected 110 boxes across 15 fixtures")
    return {
        "boxes": len(errors),
        "exact": errors.count(0),
        "max_css_px": max(errors),
        "over_one_px": sum(error > 1 for error in errors),
        "nonexact_by_case": differences,
    }


def check_clicks(page, pages):
    # Run after measuring so the event witness cannot affect the layout inputs.
    with pages["pointer"].open("a") as fixture:
        fixture.write("""<script>
          document.querySelector('#button').onclick = function(event) {
            if (event.isTrusted) this.dataset.clicked = 'yes'
          }
        </script>""")
    page.open(pages["pointer"])
    page.click("#button")
    page.wait("#button[data-clicked=yes]")
    for case, target in [("stack", "#below"), ("seeded", "#blocked")]:
        page.open(pages[case])
        try:
            page.click(target)
        except CrunchError as error:
            if "covered" not in str(error):
                raise
        else:
            raise ValueError(f"{case}: accepted a click on covered target {target}")


def run(root):
    pages = fixtures(root)
    measurements = {}
    if library := os.environ.get("DORMER_SCENE"):
        measurements["scene"] = {
            case: query(
                [sys.executable, "bench/scene.py", library, path],
                [{"op": "layout", "scroll": 110 if case == "scroll" else 0}],
            )[0]
            for case, path in pages.items()
        }
    # Apply the same scroll as Scene before measuring sticky and fixed content.
    with pages["scroll"].open("a") as fixture:
        fixture.write("<script>window.onload=()=>scrollTo(0,110)</script>")
    references = {name: reference(name, pages) for name in ("chromium", "webkit")}
    with Session(800, 450, 2) as page:
        measurements["cruncher"] = {}
        for case, path in pages.items():
            page.open(path)
            measurements["cruncher"][case] = {
                key: page.wait("#" + key)["bounds"] for key in references["chromium"][case]
            }
        check_clicks(page, pages)
    for engine, actual in measurements.items():
        for ref, expected in references.items():
            result = compare(actual, expected)
            print(json.dumps({"engine": engine, "reference": ref, **result}))
            if engine == "cruncher" and result["over_one_px"]:
                raise ValueError(f"Layout outside one CSS pixel against {ref}: {result}")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        run(Path(folder))
