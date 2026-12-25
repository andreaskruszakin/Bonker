"""MCP stdio for a trusted app. Clicks can follow links out of the app."""

import json
import sys

from . import CrunchError, __version__

VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
INSTANT = "Skip asset and motion checks for a known static viewport. Cannot use with region."
FLAGS = {"reset", "instant"}
TOOLS = {
    "inspect": ("List control IDs, labels and CSS bounds in the current page.", {}, []),
    "click": (
        "Click a current control ID or unique CSS selector.",
        {"target": "ID or selector"},
        ["target"],
    ),
    "fill": (
        "Set a text field and dispatch input and change events.",
        {"target": "ID or selector", "value": "New text"},
        ["target", "value"],
    ),
    "wait": (
        "Wait for a visible element and optional text.",
        {"selector": "CSS selector", "text": "Text to find"},
        ["selector"],
    ),
    "capture": (
        "Return one settled PNG, optionally cropped to a CSS selector.",
        {"region": "CSS selector", "instant": INSTANT},
        [],
    ),
    "changes": (
        "Return the changed rectangle since the last changes call. Use reset for a full image.",
        {"reset": "Start with a full frame", "instant": INSTANT},
        [],
    ),
    "park": ("Pause presentation while idle. The next tool resumes it.", {}, []),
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
                    k: {"type": "boolean" if k in FLAGS else "string", "description": v}
                    for k, v in props.items()
                },
                "required": required,
            },
        }
        for name, (desc, props, required) in TOOLS.items()
    ]


def call(session, name, args):
    _, props, required = TOOLS[name]
    if (
        not isinstance(args, dict)
        or set(args) - props.keys()
        or set(required) - args.keys()
        or not all(isinstance(v, bool if k in FLAGS else str) for k, v in args.items())
    ):
        raise ValueError(f"Invalid arguments for {name}. Check tools/list.")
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


def serve(session, source):
    initialized = loaded = False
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
                    "serverInfo": {"name": "cruncher", "version": __version__},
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
                    if not loaded:
                        session.open(source)
                        loaded = True
                    reply["result"] = {"content": call(session, name, params.get("arguments", {}))}
                except (CrunchError, OSError) as exc:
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
