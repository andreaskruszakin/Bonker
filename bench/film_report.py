"""Draw the full-film measurements only after checking equivalent output."""

import json
from pathlib import Path
from statistics import median

NAMES = {"png": "PNG pipe", "raw": "Raw pipe", "socket": "Unix stream", "hidden": "Hidden view"}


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
