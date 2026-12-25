"""Talk directly to the optional Linux renderer in Native Kit PR 3."""

import base64
import ctypes as c
import json
import sys
from pathlib import Path

library, page = sys.argv[1:]
scene = c.CDLL(library)
query = scene.dormer_scene_call
query.argtypes = [c.c_char_p, c.c_size_t, c.c_char_p, c.c_size_t, c.c_void_p, c.c_size_t]
query.restype = c.c_uint64
buffer = c.create_string_buffer(2**20)


def call(method, **params):
    name = method.encode()
    args = json.dumps(params).encode()
    count = query(name, len(name), args, len(args), buffer, len(buffer))
    if not 0 < count <= len(buffer):
        raise RuntimeError(f"Unexpected Scene response length {count}")
    result = json.loads(buffer[:count])
    if "error" in result:
        raise RuntimeError(result["error"])
    return result


file = Path(page).resolve()
call(
    "preview_open",
    backend="scene",
    clock="manual",
    root=str(file.parent),
    url="kit://app/" + file.name,
    width=800,
    height=450,
)
print(json.dumps({"result": {"version": "9f6e52d"}}), flush=True)
first = True
for line in sys.stdin:
    request = json.loads(line)
    if request["op"] == "layout":
        if request["scroll"]:
            call("preview_act", action="scroll", deltaY=request["scroll"])
        nodes = call("scene_query")["nodes"]
        boxes = {
            n["nodeKey"][1:]: [n["box"][k] for k in ("x", "y", "w", "h")]
            for n in nodes
            if n["nodeKey"].startswith("#")
        }
        print(json.dumps({"result": boxes}), flush=True)
        continue
    if request["op"] != "capture":
        raise ValueError("Expected a layout query or capture.")
    if not first:
        call("clock_step", mode="manual", frames=1)
    first = False
    data = base64.b64decode(call("scene_render")["screenshot"]["data"], validate=True)
    Path(request["path"]).write_bytes(data)
    print(json.dumps({"result": {"bytes": len(data)}}), flush=True)
call("preview_close")
