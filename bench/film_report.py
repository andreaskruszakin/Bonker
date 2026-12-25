"""Draw the full-film measurements only after checking equivalent output."""

import json
from pathlib import Path
from statistics import median

NAMES = {"png": "PNG pipe", "raw": "Raw pipe", "socket": "Unix stream", "hidden": "Hidden view"}
DRIVERS = {
    "hidden": "Cruncher, hidden",
    "socket": "Cruncher, visible",
    "chromium-fast": "Tuned Chromium",
    "chromium": "Chromium",
    "webkit": "Playwright WebKit",
}


def browser_chart():
    samples = [
        json.loads(line) for line in Path("bench/browser-film.jsonl").read_text().splitlines()
    ]
    runs = {s["path"]: s for s in samples}
    if len(samples) != len(DRIVERS) or runs.keys() != DRIVERS.keys():
        raise ValueError("Expected one scored film per browser path")
    for s in samples:
        quality = s["quality"]
        if (s["width"], s["height"], s["fps"], s["frames"]) != (3840, 2160, 60, 480):
            raise ValueError("Expected full 4K 60 fps movies")
        if quality["frames"] != s["frames"] or quality["bytes"] != s["bytes"]:
            raise ValueError("Scored film differs from timed film")
        if not all(0.95 <= quality[key]["minimum"] <= 1 for key in ("rgb", "yuv420p")):
            raise ValueError("A frame failed the similarity threshold")
    if runs["hidden"]["decoded_sha256"] != runs["socket"]["decoded_sha256"]:
        raise ValueError("Cruncher presentation changed the decoded movie")
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 545" role="img" aria-label="4K film via Cruncher and Playwright">',
        '<rect width="880" height="545" fill="#fafafa" rx="18"/>',
        '<g font-family="Inter,system-ui,sans-serif" font-size="16" fill="#222">',
        '<text x="24" y="40" font-size="22" font-weight="600">Eight seconds of 4K film at 60 fps</text>',
    ]
    for i, (key, label, divisor, unit) in enumerate(
        [
            ("elapsed_ms", "Elapsed time", 1000, "s"),
            ("cpu_ms", "Process CPU", 1000, "s"),
            ("sampled_max_pss_mib", "Highest memory sample", 1024, "GiB"),
            ("bytes", "H.264 file size", 1e6, "MB"),
        ]
    ):
        x, y = 24 + (i % 2) * 435, 82 + (i // 2) * 220
        parts.append(f'<text x="{x}" y="{y}" font-size="18" font-weight="600">{label}</text>')
        peak = max(r[key] for r in samples)
        for name, title in DRIVERS.items():
            y += 33
            color = {"hidden": "#1859de", "socket": "#8cabef"}.get(name, "#b9bdc6")
            value = runs[name][key]
            parts.append(f'<text x="{x}" y="{y}">{title}</text>')
            parts.append(
                f'<rect x="{x + 165}" y="{y - 12}" width="{145 * value / peak:.1f}" height="12" rx="3" fill="{color}"/>'
            )
            parts.append(
                f'<text x="{x + 397}" y="{y}" text-anchor="end">{value / divisor:.2f} {unit}</text>'
            )
    parts.append(
        '<text x="24" y="521">One run per path. Playwright WebKit also copied source PNGs for verification during its run.</text>'
    )
    return "\n".join([*parts, "</g></svg>", ""])


def measurements(height):
    source = Path(f"bench/film-{height}p60.jsonl")
    rows = [json.loads(line) for line in source.read_text().splitlines()]
    counts = {mode: sum(r["path"] == mode for r in rows) for mode in NAMES}
    if not counts["png"] or len(set(counts.values())) != 1 or sum(counts.values()) != len(rows):
        raise ValueError(f"Incomplete transport comparison for {height}p")
    if any(
        (r["width"], r["height"], r["fps"], r["frames"]) != (height * 16 // 9, height, 60, 480)
        for r in rows
    ):
        raise ValueError("Expected the full eight seconds at 60 fps")
    if len({(r["decoded_sha256"], r["bytes"]) for r in rows}) != 1:
        raise ValueError(f"Movie size or decoded frames differ at {height}p")
    return rows


def chart():
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 610" role="img" aria-label="Eight seconds at 60 fps through four recording paths">',
        '<rect width="900" height="610" fill="#fafafa" rx="18"/>',
        '<g font-family="Inter,system-ui,sans-serif" fill="#222" font-size="16">',
    ]
    metrics = [
        ("elapsed_ms", "Elapsed time", 1000, "s"),
        ("cpu_ms", "Process CPU", 1000, "s"),
        ("sampled_max_pss_mib", "Sampled memory", 1, "MiB"),
    ]
    for height, top in [(1080, 38), (2160, 332)]:
        rows = measurements(height)
        title = f"{rows[0]['width']} × {height}, 480 frames, {rows[0]['bytes']:,} bytes on all four paths"
        parts.append(f'<text x="26" y="{top}" font-weight="600" font-size="20">{title}</text>')
        for i, (key, label, divisor, unit) in enumerate(metrics):
            x = 155 + i * 246
            values = [median(r[key] for r in rows if r["path"] == name) / divisor for name in NAMES]
            change = values[-1] / values[1] - 1
            parts.append(
                f'<text x="{x}" y="{top + 42}" font-weight="600">{label} ({change:+.1%})</text>'
            )
            for j, value in enumerate(values):
                y = top + 80 + j * 42
                if i == 0:
                    parts.append(f'<text x="26" y="{y}">{list(NAMES.values())[j]}</text>')
                color = ["#b9bdc6", "#b9bdc6", "#8cabef", "#1859de"][j]
                parts.append(
                    f'<rect x="{x}" y="{y - 12}" width="{125 * value / max(values):.1f}" height="12" rx="3" fill="{color}"/>'
                )
                parts.append(
                    f'<text x="{x + 225}" y="{y}" text-anchor="end">{value:.1f} {unit}</text>'
                )
    parts.append(
        '<text x="26" y="584">Percentages compare the hidden Unix stream to the raw pipe. Shorter bars are better.</text>'
    )
    return "\n".join([*parts, "</g></svg>", ""])


if __name__ == "__main__":
    Path("assets/film.svg").write_text(chart())
    Path("assets/browser-film.svg").write_text(browser_chart())
