"""CLI and newline-delimited API for agent runners."""

import argparse
import json
import shutil
import sys
from pathlib import Path

from . import BonkError, Session, __version__
from .session import runtime


def emit(value):
    print(json.dumps(value, ensure_ascii=False, allow_nan=False), flush=True)


def parser():
    cli = argparse.ArgumentParser(
        prog="bonker", description="Inspect, test and film trusted web apps on Linux."
    )
    cli.add_argument("--version", action="version", version=__version__)
    commands = cli.add_subparsers(dest="command", required=True)
    commands.add_parser("doctor", help="verify the browser and optional tools")
    compare = commands.add_parser(
        "compare", help="measure changed pixels and optionally save a pair"
    )
    compare.add_argument("before")
    compare.add_argument("after")
    compare.add_argument("-o", "--output")
    compare.add_argument("--check", action="store_true", help="exit 1 for any difference")
    for op, help_text in [
        ("inspect", "list controls as JSON"),
        ("capture", "save a settled PNG"),
        ("test", "run a JSON flow with assertions"),
        ("record", "render a page with window.render(seconds)"),
        ("session", "read one JSON action per line on stdin"),
        ("mcp", "serve one trusted app over MCP stdio"),
    ]:
        sub = commands.add_parser(op, help=help_text)
        sub.add_argument("source", help="local HTML file or trusted HTTP(S) URL")
        sub.add_argument("--width", type=int, default=1280)
        sub.add_argument("--height", type=int, default=720)
        sub.add_argument("--scale", type=int, default=1)
        sub.add_argument(
            "--reduced-motion",
            action="store_true",
            help="request reduced motion in CSS and JavaScript before loading the page",
        )
        sub.add_argument(
            "--low-memory",
            action="store_true",
            help="let WebKit allocate display layers on demand; settled captures can take longer",
        )
        sub.add_argument("--timeout", type=float, default=10, help="seconds per browser operation")
        if op in ("capture", "record"):
            sub.add_argument("-o", "--output", required=True)
            sub.add_argument("--wait", metavar="CSS", help="wait for a visible selector")
        if op == "capture":
            sub.add_argument(
                "--instant",
                action="store_true",
                help="paint the viewport now, skipping motion and asset checks",
            )
            sub.add_argument("--region", help="crop and check this visible CSS region")
        if op == "record":
            sub.add_argument("--frames", type=int, required=True)
            sub.add_argument("--fps", type=int, default=60)
            sub.add_argument("--crf", type=int, default=14)
        if op == "test":
            sub.add_argument("flow", type=Path)
    return cli


def action(session, step):
    if not isinstance(step, dict) or not isinstance(step.get("op"), str):
        raise TypeError("An action needs an op field.")
    methods = {
        "changes": session.changes,
        "inspect": session.inspect,
        "click": session.click,
        "scroll": session.scroll,
        "fill": session.fill,
        "wait": session.wait,
        "wait_all": session.wait_all,
        "capture": session.capture,
        "record": session.record,
        "open": session.open,
        "park": lambda: session.request("park"),
    }
    op = step["op"]
    if op not in methods:
        raise ValueError(f"Unknown action {op!r}.")
    return methods[op](**{k: v for k, v in step.items() if k != "op"})


def run_flow(session, path):
    steps = json.loads(path.read_text())
    if not isinstance(steps, list) or not steps:
        raise ValueError("Expected a non-empty JSON list of actions.")
    results = []
    for index, step in enumerate(steps, 1):
        try:
            result = action(session, step)
        except (BonkError, ValueError, TypeError, OSError) as exc:
            raise BonkError(f"Step {index} failed. {exc}") from exc
        results.append(result)
    return {"passed": len(steps), "results": results}


def execute(args):
    op = args.command
    if op == "doctor":
        from .png import compress_rows, zlib_ng

        with Session(320, 180) as session:
            session.request("open", url="about:blank")
            session.request("png", instant=True)
            emit(
                {
                    "version": __version__,
                    "runtime": str(runtime()),
                    "webkit": "ready",
                    "png": "libdeflate" if compress_rows else "Pillow",
                    "flat_png": bool(compress_rows and zlib_ng),
                    "ffmpeg": shutil.which("ffmpeg"),
                    "ffprobe": shutil.which("ffprobe"),
                }
            )
        return 0
    if op == "compare":
        from .media import compare

        result = compare(args.before, args.after, args.output)
        emit(result)
        return int(args.check and result["changed"] > 0)
    settings = {
        "width": args.width,
        "height": args.height,
        "scale": args.scale,
        "timeout": args.timeout,
        "reduced_motion": args.reduced_motion,
        "low_memory": args.low_memory,
    }
    if op == "mcp":
        from .mcp import serve

        serve(args.source, **settings)
        return 0
    with Session(**settings) as session:
        page = session.open(args.source)
        if getattr(args, "wait", None):
            session.wait(args.wait)
        if op == "session":
            emit({"result": page})
            for line in sys.stdin:
                try:
                    emit({"result": action(session, json.loads(line))})
                except (ValueError, TypeError, BonkError, OSError) as exc:
                    emit({"error": str(exc)})
        elif op == "inspect":
            emit(session.inspect())
        elif op == "capture":
            emit(session.capture(args.output, region=args.region, instant=args.instant))
        elif op == "record":
            emit(session.record(args.output, frames=args.frames, fps=args.fps, crf=args.crf))
        elif op == "test":
            emit(run_flow(session, args.flow))
    return 0


def main():
    args = parser().parse_args()
    try:
        return execute(args)
    except (BonkError, ValueError, TypeError, OSError) as exc:
        print(json.dumps({"error": str(exc)}), file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        return 130
