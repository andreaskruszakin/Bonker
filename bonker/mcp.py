"""MCP stdio for a trusted app. Clicks can follow links out of the app."""

import json
import sys
from contextlib import ExitStack

from . import BonkError, Session, __version__
from .session import MAX_CHECKS, validate_checks

VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
INSTANT = "Skip asset and motion checks for a known static viewport. Cannot use with region."
FLAGS = {"reset", "instant"}
CHECKS = {
    "type": "array",
    "minItems": 1,
    "maxItems": MAX_CHECKS,
    "items": {
        "type": "object",
        "additionalProperties": False,
        "required": ["selector"],
        "dependentRequired": {"exact": ["text"]},
        "properties": {
            "selector": {"type": "string", "pattern": r"\S"},
            "text": {"type": "string", "description": "Text to find in the element"},
            "exact": {"type": "boolean", "description": "Match the entire visible text"},
        },
    },
}
TOOLS = {
    "inspect": ("List control IDs, labels and CSS bounds in the current page.", {}, []),
    "click": (
        "Click a current control ID or unique CSS selector.",
        {"target": "ID or selector"},
        ["target"],
    ),
    "scroll": (
        "Bring an element to the middle of the viewport.",
        {"target": "ID or selector"},
        ["target"],
    ),
    "fill": (
        "Fill a text or date field, or choose a dropdown option. Checks that the page kept it.",
        {"target": "ID or selector", "value": "New text, or the option's label"},
        ["target", "value"],
    ),
    "wait": (
        "Wait for a visible element and optional text.",
        {"selector": "CSS selector", "text": "Text to find"},
        ["selector"],
    ),
    "wait_all": (
        "Wait until all checks hold together. Each selector must match one visible element.",
        {"checks": CHECKS},
        ["checks"],
    ),
    "capture": (
        "Return a PNG of the viewport or one element. Optional checks must hold and be on screen. "
        + "Omit instant with checks.",
        {"region": "CSS selector", "instant": INSTANT, "checks": CHECKS},
        [],
    ),
    "changes": (
        "Return the changed rectangle since the last changes call. Use reset for a full image.",
        {"reset": "Start with a full frame", "instant": INSTANT},
        [],
    ),
    "park": ("Pause presentation while idle. The next tool resumes it.", {}, []),
    "release": (
        "Close the browser and discard its storage. The next page action starts a fresh session.",
        {},
        [],
    ),
    "reopen": (
        "Return to the configured starting page after navigation. Discards page edits.",
        {},
        [],
    ),
}


def catalog():
    return [
        {
            "name": name,
            "description": desc,
            "inputSchema": {
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    k: v
                    if isinstance(v, dict)
                    else {"type": "boolean" if k in FLAGS else "string", "description": v}
                    for k, v in props.items()
                },
                "required": required,
            },
        }
        for name, (desc, props, required) in TOOLS.items()
    ]


def validate(name, args):
    _, props, required = TOOLS[name]
    if (
        not isinstance(args, dict)
        or set(args) - props.keys()
        or set(required) - args.keys()
        or not all(
            isinstance(v, bool if k in FLAGS else str) for k, v in args.items() if k != "checks"
        )
    ):
        raise ValueError(f"Invalid arguments for {name}. Check tools/list.")
    if "checks" in args:
        validate_checks(args["checks"], instant=args.get("instant", False))
    if name == "capture" and args.get("instant") and args.get("region"):
        raise ValueError("Instant capture requires the full viewport.")


def call(session, name, args):
    if name == "changes":
        result = session.changes(**args)
        image = result.pop("png", None)
        parts = [{"type": "text", "text": json.dumps(result)}]
        if image:
            parts.append({"type": "image", "mimeType": "image/png", "data": image})
        return parts
    if name == "capture":
        return [{"type": "image", "mimeType": "image/png", "data": session.request("png", **args)}]
    result = session.request(name, **args)
    return [{"type": "text", "text": json.dumps(result, ensure_ascii=False)}]


def serve(source, **settings):
    """Tool discovery and invalid calls must not start WebKit or visit the app."""
    with ExitStack() as resources:
        session = None
        loaded = False
        generation = 0

        def invoke(name, args):
            nonlocal session, loaded, generation
            validate(name, args)
            if session is not None and session.process.returncode is not None:
                # The last call reported that the worker died. Start over.
                resources.close()
                session = None
                loaded = False
            if name == "release":
                resources.close()
                session = None
                loaded = False
                return [{"type": "text", "text": '{"released":true}'}]
            if name == "park" and not loaded:
                return [{"type": "text", "text": '{"parked":true}'}]
            if session is None:
                session = resources.enter_context(Session(**settings))
            if not loaded or name == "reopen":
                loaded = False
                page = session.open(source)
                loaded = True
                if name == "reopen":
                    return [{"type": "text", "text": json.dumps(page, ensure_ascii=False)}]
            if name == "inspect":
                # A new worker must never reuse the previous worker's IDs.
                generation += 1
                args = {"generation": generation}
            return call(session, name, args)

        _serve(invoke)


def _serve(invoke):
    initialized = False
    for line in sys.stdin:
        reply = {"jsonrpc": "2.0", "id": None}
        try:
            request = json.loads(line)
            if (
                not isinstance(request, dict)
                or request.get("jsonrpc") != "2.0"
                or not isinstance(request.get("method"), str)
            ):
                raise ValueError("Invalid request")
            if "id" not in request:
                continue
            reply["id"] = request["id"]
            method = request["method"]
            params = request.get("params", {})
            if not isinstance(params, dict):
                raise TypeError("Expected object parameters")
            if method == "initialize":
                version = params.get("protocolVersion")
                reply["result"] = {
                    "protocolVersion": version if version in VERSIONS else VERSIONS[0],
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "bonker", "version": __version__},
                }
                initialized = True
            elif method == "ping":
                reply["result"] = {}
            elif not initialized:
                raise ValueError("Initialize first")
            elif method == "tools/list":
                reply["result"] = {"tools": catalog()}
            elif method == "tools/call":
                name = params.get("name")
                if not isinstance(name, str) or name not in TOOLS:
                    raise ValueError("Unknown tool")
                try:
                    reply["result"] = {"content": invoke(name, params.get("arguments", {}))}
                except (BonkError, OSError) as exc:
                    reply["result"] = {
                        "isError": True,
                        "content": [{"type": "text", "text": str(exc)}],
                    }
            else:
                reply["error"] = {"code": -32601, "message": "Unknown method"}
        except json.JSONDecodeError:
            reply["error"] = {"code": -32700, "message": "Invalid JSON"}
        except (ValueError, TypeError) as exc:
            reply["error"] = {"code": -32602, "message": str(exc)}
        print(json.dumps(reply), flush=True)
