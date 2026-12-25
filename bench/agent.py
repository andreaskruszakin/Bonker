"""Measure the installed MCP service from a fresh stdio connection to a checked result."""

import argparse
import json
import os
import subprocess
from pathlib import Path

from compare import now, processes, usage
from idle import cpu_sample


def trial(executable, source, *, checks=None):
    started = now()
    proc = subprocess.Popen(
        [executable, "mcp", source, "--width", "800", "--height", "450", "--scale", "2"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    sequence = 0
    traffic = 0

    def request(method, **params):
        nonlocal sequence, traffic
        sequence += 1
        message = {"jsonrpc": "2.0", "id": sequence, "method": method, "params": params}
        line = json.dumps(message)
        print(line, file=proc.stdin, flush=True)
        answer = proc.stdout.readline()
        traffic += len(line.encode()) + 1 + len(answer.encode())
        reply = json.loads(answer)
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
        inspected = now()
        before = cpu_sample(proc.pid) if checks else None
        initial_calls, initial_bytes = sequence, traffic
        first = now()
        for step in range(1, 11):
            call("click", target=controls[0]["id"])
            conditions = [{"selector": "#value", "text": str(step)}]
            if checks:
                conditions.append({"selector": "#next", "text": "Next step"})
            if checks == "together":
                call("wait_all", checks=conditions)
            else:
                for condition in conditions:
                    call("wait", **condition)
        finished = now()
        after = cpu_sample(proc.pid) if checks else None
        startup = ready - started + inspected - work
        result = {
            "discovery": discover,
            "startup_to_inspect_ms": round(startup, 2),
            "startup_to_result_ms": round(startup + finished - first, 2),
            "active_pss_mib": usage(proc.pid, True),
            "total_cpu_ms": usage(proc.pid),
        }
        if before and after:
            if before.keys() != after.keys():
                raise RuntimeError("Process tree changed during measurement")
            result["actions"] = {
                "ms": round(finished - first, 2),
                "cpu_ms": round(sum(after[p] - before[p] for p in before) / 1e6, 2),
                "calls": sequence - initial_calls,
                "bytes": traffic - initial_bytes,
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
    parser.add_argument("--compare-checks", action="store_true")
    args = parser.parse_args()
    builds = {"current": "cruncher"}
    if args.compare_checks:
        builds = {"separate": "cruncher", "together": "cruncher"}
    elif baseline := os.environ.get("CRUNCHER_BASELINE"):
        builds["baseline"] = baseline
    for index in range(args.rounds):
        for label in builds if index % 2 else reversed(builds):
            result = trial(
                builds[label],
                Path("examples/counter.html").resolve(),
                checks=label if args.compare_checks else None,
            )
            print(json.dumps({"trial": index, "build": label, **result}), flush=True)
