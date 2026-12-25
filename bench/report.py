"""Draw the README charts from the checked-in Linux benchmark logs."""

import json
from pathlib import Path
from statistics import median


def rows(name):
    return [json.loads(line) for line in Path(f"bench/{name}.jsonl").read_text().splitlines()]


def draw():
    browsers, patches, clips = rows("runtime"), rows("patches"), rows("film")
    engines = {
        "scene": "Dormer Scene",
        "cruncher": "Bonker",
        "chromium-fast": "Tuned Chromium",
        "webkit": "Playwright WebKit",
        "chromium": "Playwright Chromium",
    }
    groups = {name: [r for r in browsers if r["engine"] == name] for name in engines}
    parts = [
        (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 966" role="img" '
            'aria-label="Linux benchmark medians. Shorter bars are better.">'
        ),
        '<rect width="800" height="966" fill="#fafafa" rx="18"/>',
        '<g font-family="Inter,system-ui,sans-serif" font-size="18" fill="#222">',
    ]

    def group(y, title, values, unit):
        peak = max(value for _, value in values)
        parts.append(f'<text x="28" y="{y}" font-weight="600" font-size="21">{title}</text>')
        for label, value in values:
            y += 36
            color = "#1859de" if label.startswith("Bonker") else "#b9bdc6"
            parts.append(f'<text x="28" y="{y}">{label}</text>')
            parts.append(
                f'<rect x="250" y="{y - 13}" width="{value / peak * 385:.2f}" '
                f'height="14" rx="4" fill="{color}"/>'
            )
            parts.append(f'<text x="770" y="{y}" text-anchor="end">{value:,.1f} {unit}</text>')

    group(
        42,
        "Warm dashboard PNG at 1600 × 900, instant capture",
        [
            (engines[k], median(median(r["dashboard_ms"]) for r in runs))
            for k, runs in groups.items()
        ],
        "ms",
    )
    group(
        278,
        "Ten clicks, ten checks, one final PNG",
        [
            (engines[k], median(r["final"]["ms"] for r in runs))
            for k, runs in groups.items()
            if k != "scene"
        ],
        "ms",
    )

    def cost(runs, metric):
        values = [r[metric] for r in runs]
        return median(median(v) if isinstance(v, list) else v for v in values)

    original = [r for r in browsers if r["engine"] == "baseline"]
    for y, metric, title in [
        (478, "settled_ms", "Settled dashboard PNG, elapsed time"),
        (606, "settled_cpu_ms", "Settled dashboard PNG, CPU time"),
    ]:
        before, after = cost(original, metric), cost(groups["cruncher"], metric)
        group(
            y,
            f"{title} ({after / before - 1:+.0%})",
            [("Original alpha", before), ("Bonker", after)],
            "ms",
        )
    group(
        734,
        "PNG data for ten counter images",
        [
            (label, median(r[k]["png_bytes"] for r in patches) / 1000)
            for k, label in [("full", "Full frames"), ("patch", "Bonker patches")]
        ],
        "kB",
    )
    group(
        862,
        "48 frames to FFmpeg at 1920 × 1080",
        [
            (label, median(r["elapsed_ms"] for r in clips if r["path"] == k))
            for k, label in [("png", "PNG pipe"), ("raw", "Bonker raw pipe")]
        ],
        "ms",
    )
    parts.append("</g></svg>")
    return "\n".join(parts) + "\n"


def encoder_chart():
    samples = rows("encoder")
    labels = {
        "base": "Dashboard",
        "counter": "Counter",
        "checkout": "Checkout",
        "lab": "Docs page",
        "launch": "Film still",
    }
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 398" role="img" aria-label="PNG encoding CPU and file size">',
        '<rect width="800" height="398" rx="18" fill="#fafafa"/>',
        '<g font-family="Inter, system-ui, sans-serif" font-size="16" fill="#222">',
        '<text x="24" y="34">Original</text><text x="24" y="57" fill="#1859de">Adaptive</text>',
    ]
    for x, key, title in [(150, "cpu_ms", "Encoder CPU, ms"), (485, "bytes", "PNG size, kB")]:
        peak = max(max(row[key].values()) for row in samples)
        parts.append(f'<text x="{x}" y="44" font-weight="600">{title}</text>')
        for i, row in enumerate(samples):
            y = 94 + i * 63
            if key == "cpu_ms":
                parts.append(f'<text x="24" y="{y + 13}">{labels[row["fixture"]]}</text>')
            before, after = row[key]["original"], row[key]["adaptive"]
            for offset, value, color in [(0, before, "#a8adb6"), (22, after, "#1859de")]:
                n = value / 1000 if key == "bytes" else value
                parts.append(
                    f'<rect x="{x}" y="{y + offset - 12}" width="{172 * value / peak:.2f}" height="12" rx="3" fill="{color}"/>'
                )
                parts.append(
                    f'<text x="{x + 230}" y="{y + offset}" text-anchor="end">{n:.1f}</text>'
                )
            parts.append(
                f'<text x="{x + 288}" y="{y + 12}" text-anchor="end">{after / before - 1:+.0%}</text>'
            )
    return "\n".join([*parts, "</g></svg>", ""])


def idle_chart(*, settled=False):
    samples = rows("settled-memory" if settled else "idle-precise")
    groups = [[s for s in samples if s["build"] == k] for k in ("baseline", "current")]
    if any(len(group) != 10 for group in groups) or len({s["rgb_sha256"] for s in samples}) != 1:
        raise ValueError("Expected ten pairs with matching 4K pixels")
    if any(s.get("settled", False) != settled for s in samples):
        raise ValueError("Mixed capture modes")
    heading = "480 matching settled 4K screenshots" if settled else "480 matching 4K screenshots"
    method = "retained WebKit frame" if settled else "direct encoding"
    return paired_chart(
        heading,
        method,
        [
            (title, unit, [median(s[key] for s in group) for group in groups])
            for key, title, unit in [
                ("active_pss_mib", "Active memory", "MiB"),
                ("repeat_ms", "Repeat capture", "ms"),
                ("cpu_ms", "Process CPU", "ms"),
                ("resume_ms", "First after park", "ms"),
            ]
        ],
        "4K repeat capture measurements",
    )


def stream_chart():
    samples = rows("stream-memory")
    groups = [[s for s in samples if s["build"] == k] for k in ("baseline", "current")]
    if any(len(group) != 10 for group in groups) or not all(s["settled"] for s in samples):
        raise ValueError("Expected ten pairs of settled captures")
    if len({(s["rgb_sha256"], s["png_sha256"]) for s in samples}) != 1:
        raise ValueError("Streamed screenshots must match pixels and encoded bytes")
    metrics = [
        (title, unit, [median(s[key] for s in group) for group in groups])
        for key, title, unit in [
            ("worker_peak_rss_mib", "Worker peak", "MiB"),
            ("active_pss_mib", "Active memory", "MiB"),
            ("repeat_ms", "Repeat capture", "ms"),
            ("cpu_ms", "Process CPU", "ms"),
        ]
    ]
    return paired_chart(
        "480 byte-identical 4K screenshots",
        "streamed RGB",
        metrics,
        "Encoder worker peak RSS and active process-tree PSS",
        baseline="full RGB buffer",
    )


def region_chart():
    samples = [s for s in rows("region-live") if "build" in s]
    groups = [[s for s in samples if s["build"] == k] for k in ("baseline", "current")]
    if any(len(group) != 8 for group in groups) or any(
        s["changed_bounds"] or s["crop_sizes"] != [[1872, 71]] * 8 for s in samples
    ):
        raise ValueError("Expected 128 matching heading crops")
    metrics = [("One switch", "ms", [median(t for s in g for t in s["switch_ms"]) for g in groups])]
    for key, label, unit in [
        ("cpu_ms", "CPU for eight", "ms"),
        ("worker_peak_rss_mib", "Worker peak", "MiB"),
        ("pss_mib", "Active memory", "MiB"),
    ]:
        metrics.append((label, unit, [median(s[key] for s in group) for group in groups]))
    return paired_chart(
        "128 page switches with a 1872 × 71 heading crop",
        "selected pixels",
        metrics,
        "Cropped screenshots with three page checks and no masked pixels",
        baseline="full viewport copy",
    )


def patch_chart():
    samples = rows("patch-rows")
    metrics = []
    for settled, label in [(False, "Instant"), (True, "Settled")]:
        groups = [
            [s["patch"] for s in samples if s["build"] == build and s["settled"] == settled]
            for build in ("base", "candidate")
        ]
        if any(len(group) != 24 for group in groups):
            raise ValueError("Expected six pairs of four patch runs in each mode")
        for key, name in [("ms", "time"), ("worker_cpu_ms", "CPU")]:
            metrics.append((f"{label} {name}", "ms", [median(s[key] for s in g) for g in groups]))
    return paired_chart(
        "Ten checked clicks with a picture after each",
        "updated rows",
        metrics,
        "Time and CPU for patches in both capture modes",
    )


def diff_chart():
    samples = rows("diff")
    metrics = []
    for case, key, label, unit in [
        ("same", "peak_rss_mib", "Equal, peak RAM", "MiB"),
        ("one", "peak_rss_mib", "1 pixel, peak RAM", "MiB"),
        ("one", "ms", "1 pixel, elapsed", "ms"),
        ("pair", "peak_rss_mib", "Pair, peak RAM", "MiB"),
    ]:
        group = [s for s in samples if s["case"] == case]
        if len(group) != 6:
            raise ValueError("Expected six pairs per comparison")
        values = [median(s[build][key] for s in group) for build in ("baseline", "current")]
        metrics.append((label, unit, values))
    return paired_chart(
        "Comparing two 3840 × 2160 screenshots",
        "strips",
        metrics,
        "Peak RSS and time for 4K comparisons",
        baseline="full frames",
    )


def agent_chart():
    samples = rows("joint-agent")
    groups = [
        [row["actions"] for row in samples if row["build"] == mode]
        for mode in ("separate", "together")
    ]
    if any(len(group) != 48 for group in groups):
        raise ValueError("Expected 48 pairs of MCP sessions")
    metrics = [
        (title, unit, [median(row[key] for row in group) for group in groups])
        for key, title, unit in [
            ("calls", "Tool calls", ""),
            ("bytes", "Traffic", "B"),
            ("ms", "Elapsed", "ms"),
            ("cpu_ms", "Process CPU", "ms"),
        ]
    ]
    return paired_chart(
        "Ten MCP clicks with two checks after each",
        "joint checks",
        metrics,
        "MCP action cost for 48 pairs of sessions",
        baseline="separate checks",
    )


def paired_chart(heading, method, metrics, description, *, baseline="copied frame"):
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 340" role="img" aria-label="{description}">',
        '<rect width="800" height="340" fill="#fafafa" rx="18"/>',
        '<g font-family="Inter,system-ui,sans-serif" font-size="17" fill="#222">',
        f'<text x="26" y="38" font-size="21" font-weight="600">{heading}</text>',
    ]
    for i, (title, unit, (before, after)) in enumerate(metrics):
        top = 77 + i * 64
        parts.append(f'<text x="26" y="{top + 12}">{title}</text>')
        for row, value in enumerate((before, after)):
            y = top + row * 23
            color = "#1859de" if row else "#a8adb6"
            parts.append(
                f'<rect x="194" y="{y - 12}" width="{380 * value / max(before, after):.2f}" height="12" fill="{color}" rx="3"/>'
            )
            display = f"{value:,.0f}" if unit in ("", "B") else f"{value:.1f}"
            parts.append(f'<text x="680" y="{y}" text-anchor="end">{display} {unit}</text>')
        parts.append(
            f'<text x="770" y="{top + 12}" text-anchor="end">{after / before - 1:+.1%}</text>'
        )
    parts.append(
        f'<text x="26" y="320">Gray: {baseline}. Blue: {method}. Shorter bars are better.</text>'
    )
    return "\n".join([*parts, "</g></svg>", ""])


def live_chart(*, together=False):
    runs = [row for row in rows("joint-live" if together else "switches") if "build" in row]
    if any(row.get("together", False) != together for row in runs):
        raise ValueError("Mixed page checks")
    heading = (
        "128 switches with three simultaneous checks and a 2× PNG"
        if together
        else "128 page switches with a verified 2560 × 1440 PNG"
    )
    names = {
        "current": "Bonker",
        "chromium-fast": "Tuned Chromium",
        "chromium": "Chromium",
        "webkit": "WebKit",
    }
    groups = [[r for r in runs if r["build"] == k] for k in names]
    if any(len(g) != 4 or any(len(r["switch_ms"]) != 8 for r in g) for g in groups):
        raise ValueError("Expected 32 switches per driver")
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 482" role="img" aria-label="128 verified page switches on Linux">',
        '<rect width="800" height="482" fill="#fafafa" rx="18"/>',
        '<g font-family="Inter,system-ui,sans-serif" font-size="16" fill="#222">',
        f'<text x="24" y="40" font-size="22" font-weight="600">{heading}</text>',
    ]
    for index, (key, title, factor, unit) in enumerate(
        [
            ("switch_ms", "One switch", 1, "ms"),
            ("cpu_ms", "CPU for eight switches", 1000, "s"),
            ("pss_mib", "Memory after eight switches", 1, "MiB"),
            ("png_bytes", "Eight PNGs", 1e6, "MB"),
        ]
    ):
        x = 24 + (index % 2) * 390
        y = 85 + (index // 2) * 186
        values = [
            median(v for r in group for v in r[key])
            if key == "switch_ms"
            else median(r[key] for r in group)
            for group in groups
        ]
        parts.append(f'<text x="{x}" y="{y}" font-size="18" font-weight="600">{title}</text>')
        for label, value in zip(names.values(), values, strict=True):
            y += 32
            color = "#1859de" if label == "Bonker" else "#b9bdc6"
            display = f"{value / factor:.2f}" if factor > 1 else f"{value:.0f}"
            parts.append(f'<text x="{x}" y="{y}">{label}</text>')
            parts.append(
                f'<rect x="{x + 148}" y="{y - 12}" width="{135 * value / max(values):.2f}" height="12" rx="3" fill="{color}"/>'
            )
            parts.append(f'<text x="{x + 359}" y="{y}" text-anchor="end">{display} {unit}</text>')
    parts.append(
        '<text x="24" y="454">Median of four runs per driver. Switch times pool 32 actions each. Shorter bars are better.</text>'
    )
    return "\n".join([*parts, "</g></svg>", ""])


def session_results(names):
    for source, title, rounds in [
        ("memory-state", "Eight switches with three state checks each", 10),
        (
            "memory-verified",
            "Same checks plus a settled 2560 × 1440 PNG after every switch",
            5,
        ),
    ]:
        runs = [row for row in rows(source) if "build" in row]
        groups = [[s for s in runs if s["build"] == key] for key in names]
        if any(len(g) != rounds for g in groups) or any(
            len(r["switch_ms"]) != 8
            or not r["together"]
            or r["state_only"] != (source == "memory-state")
            or (r["png_bytes"] == 0) != r["state_only"]
            for r in runs
        ):
            raise ValueError("Incomplete or mixed memory study")
        for r in runs:
            r["total_ms"] = r["ready_ms"] + sum(r["switch_ms"])
        yield title, groups


def parallel_results(names):
    expected = {(key, trial) for key in names for trial in range(5)}
    for source, title in [
        ("parallel", "Three agents, 24 checks, final screenshots one at a time"),
        ("simultaneous", "Three agents, 24 checks, final screenshots together"),
    ]:
        runs = rows(source)
        if len(runs) != len(expected) or {(r["driver"], r["trial"]) for r in runs} != expected:
            raise ValueError("Expected five complete parallel rounds")
        if any(
            r["agents"] != 3
            or r["actions"] != 24
            or r["simultaneous"] != (source == "simultaneous")
            or not r["png_bytes"]
            for r in runs
        ):
            raise ValueError("Mixed parallel workflows")
        for r in runs:
            r["total_ms"] = r["ready_ms"] + r["checked_ms"] + r["saved_ms"]
            r["cpu_ms"] = r["checked_cpu_ms"] + r["saved_cpu_ms"]
            r["pss_mib"] = r["saved_pss_mib"]
        yield title, [[r for r in runs if r["driver"] == key] for key in names]


def memory_chart(results=session_results):
    names = {
        "current": "Bonker",
        "low-memory": "Low memory",
        "chromium": "Chromium",
        "chromium-fast": "Tuned Chromium",
        "webkit": "Playwright WebKit",
    }
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 612" role="img" aria-label="Memory and time for five Linux drivers">',
        '<rect width="920" height="612" rx="18" fill="#fafafa"/>',
        '<g font-family="Inter,system-ui,sans-serif" font-size="16" fill="#222">',
    ]
    for row, (title, groups) in enumerate(results(names)):
        top = 38 + row * 280
        parts.append(f'<text x="22" y="{top}" font-size="20" font-weight="600">{title}</text>')
        for index, (key, heading, unit) in enumerate(
            [
                ("total_ms", "Ready + actions", "ms"),
                ("cpu_ms", "Action CPU", "ms"),
                ("pss_mib", "Active RAM", "MiB"),
            ]
        ):
            values = [median(r[key] for r in group) for group in groups]
            x = 185 + index * 242
            change = values[1] / values[0] - 1
            parts.append(
                f'<text x="{x}" y="{top + 40}" font-weight="600">{heading} ({change:+.0%})</text>'
            )
            for i, (name, value) in enumerate(zip(names.values(), values, strict=True)):
                y = top + 76 + 39 * i
                if not index:
                    parts.append(f'<text x="22" y="{y}">{name}</text>')
                color = "#1859de" if i == 1 else "#b9bdc6"
                parts.append(
                    f'<rect x="{x}" y="{y - 12}" width="{130 * value / max(values):.1f}" height="12" rx="3" fill="{color}"/>'
                )
                parts.append(
                    f'<text x="{x + 223}" y="{y}" text-anchor="end">{value:,.0f} {unit}</text>'
                )
    parts.append(
        '<text x="22" y="590">Percentages compare low memory to default Bonker. Shorter bars are better.</text>'
    )
    return "\n".join([*parts, "</g></svg>", ""])


def job_chart():
    drivers = {
        "bonker-instant": ("Bonker, instant", "#1859de"),
        "bonker": ("Bonker, default", "#7ea6f2"),
        "chromium": ("Playwright Chromium", "#b9bdc6"),
    }
    jobs = {
        "job-checkout": ("Checkout, one picture", 20, 1),
        "job-counter": ("Counter, ten steps and ten pictures", 12, 10),
        "job-docs": ("Real documentation app, eight pages and pictures", 10, 8),
    }
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 552" role="img" aria-label="Time and CPU for three whole jobs. Shorter bars are better.">',
        '<rect width="800" height="552" rx="18" fill="#fafafa"/>',
        '<g font-family="Inter,system-ui,sans-serif" font-size="16" fill="#222">',
        '<text x="234" y="40" font-weight="600">Launch to exit</text>',
        '<text x="522" y="40" font-weight="600">CPU</text>',
    ]
    for index, (source, (title, rounds, pictures)) in enumerate(jobs.items()):
        groups = [[r for r in rows(source) if r["driver"] == key] for key in drivers]
        if any(len(g) != rounds or any(len(r["bytes"]) != pictures for r in g) for g in groups):
            raise ValueError(f"Incomplete rounds in {source}")
        top = 78 + index * 162
        parts.append(f'<text x="24" y="{top}" font-size="18" font-weight="600">{title}</text>')
        for column, key in enumerate(("job_ms", "cpu_ms")):
            values = [median(r[key] for r in g) for g in groups]
            x = 234 + column * 288
            for i, ((label, color), value) in enumerate(zip(drivers.values(), values, strict=True)):
                y = top + 36 + i * 32
                if not column:
                    parts.append(f'<text x="24" y="{y}">{label}</text>')
                width = 176 * value / max(values)
                parts.append(
                    f'<rect x="{x}" y="{y - 12}" width="{width:.1f}" height="12" rx="3" fill="{color}"/>'
                )
                parts.append(
                    f'<text x="{x + 250}" y="{y}" text-anchor="end">{value / 1000:.2f} s</text>'
                )
    return "\n".join([*parts, "</g></svg>", ""])


if __name__ == "__main__":
    Path("assets/jobs.svg").write_text(job_chart())
    Path("assets/benchmarks.svg").write_text(draw())
    Path("assets/encoder.svg").write_text(encoder_chart())
    Path("assets/idle.svg").write_text(idle_chart())
    Path("assets/settled-memory.svg").write_text(idle_chart(settled=True))
    Path("assets/stream-memory.svg").write_text(stream_chart())
    Path("assets/region-live.svg").write_text(region_chart())
    Path("assets/patch-rows.svg").write_text(patch_chart())
    Path("assets/switches.svg").write_text(live_chart())
    Path("assets/joint-live.svg").write_text(live_chart(together=True))
    Path("assets/joint-agent.svg").write_text(agent_chart())
    Path("assets/diff.svg").write_text(diff_chart())
    Path("assets/memory.svg").write_text(memory_chart())
    Path("assets/parallel.svg").write_text(memory_chart(parallel_results))
