"""Measure the installed MCP service from a fresh stdio connection to a checked result."""

import argparse
import json
import os
import subprocess
from pathlib import Path

from compare import now, processes, usage


def trial(executable, source):
    started = now()
    proc = subprocess.Popen(
        [executable, "mcp", source, "--width", "800", "--height", "450", "--scale", "2"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    sequence = 0

    def request(method, **params):
        nonlocal sequence
        sequence += 1
        message = {"jsonrpc": "2.0", "id": sequence, "method": method, "params": params}
        print(json.dumps(message), file=proc.stdin, flush=True)
        reply = json.loads(proc.stdout.readline())
        if reply["id"] != sequence or "error" in reply or reply["result"].get("isError"):
            raise ValueError(reply)
        return reply["result"]

    def call(name, **args):
        parts = request("tools/call", name=name, arguments=args)["content"]
        return json.loads(parts[0]["text"])

    try:
        request("initialize", protocolVersion="2025-11-25")
        print('{"jsonrpc":"2.0","method":"notifications/initialized"}', file=proc.stdin, flush=True)
        tools = request("tools/list")["tools"]
        if "inspect" not in {item["name"] for item in tools}:
            raise ValueError("Missing inspect tool")
        ready = now()
        discover = {
            "ms": round(ready - started, 2),
            "pss_mib": usage(proc.pid, True),
            "cpu_ms": usage(proc.pid),
            "children": len(set(processes(proc.pid))) - 1,
        }
        work = now()
        controls = call("inspect")["controls"]
        if [control["name"] for control in controls] != ["Next step"]:
            raise ValueError("Unexpected counter controls")
        first = now()
        for step in range(1, 11):
            call("click", target=controls[0]["id"])
            call("wait", selector="#value", text=str(step))
        finished = now()
        result = {
            "discovery": discover,
            "startup_to_inspect_ms": round(ready - started + first - work, 2),
            "startup_to_result_ms": round(ready - started + finished - work, 2),
            "active_pss_mib": usage(proc.pid, True),
            "total_cpu_ms": usage(proc.pid),
        }
        if any(tool["name"] == "release" for tool in tools):
            call("release")
            request("ping")
            result["released_pss_mib"] = usage(proc.pid, True)
            if set(processes(proc.pid)) != {proc.pid}:
                raise RuntimeError("Worker still attached after release")
        return result
    finally:
        proc.stdin.close()
        try:
            status = proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
            raise
        if status:
            raise RuntimeError("Agent server exited with an error")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--rounds", type=int, default=6)
    args = parser.parse_args()
    builds = {"current": "cruncher"}
    if baseline := os.environ.get("CRUNCHER_BASELINE"):
        builds["baseline"] = baseline
    for index in range(args.rounds):
        for label in builds if index % 2 else reversed(builds):
            result = trial(builds[label], Path("examples/counter.html").resolve())
            print(json.dumps({"trial": index, "build": label, **result}), flush=True)
