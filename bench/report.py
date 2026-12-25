"""Draw the README chart directly from the three benchmark logs."""

import json
from pathlib import Path
from statistics import median


def rows(name):
    return [json.loads(line) for line in Path(f"bench/{name}.jsonl").read_text().splitlines()]


def draw():
    browsers, patches, clips = rows("results"), rows("patches"), rows("film")
    engines = {
        "scene": "Dormer Scene",
        "cruncher": "Cruncher",
        "chromium-fast": "Tuned Chromium",
        "webkit": "Playwright WebKit",
        "chromium": "Playwright Chromium",
    }
    groups = {name: [r for r in browsers if r["engine"] == name] for name in engines}
    parts = [
        (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 710" role="img" '
            'aria-label="Linux benchmark medians. Shorter bars are better.">'
        ),
        '<rect width="800" height="710" fill="#fafafa" rx="18"/>',
        '<g font-family="Inter,system-ui,sans-serif" font-size="18" fill="#222">',
    ]

    def group(y, title, values, unit):
        peak = max(value for _, value in values)
        parts.append(f'<text x="28" y="{y}" font-weight="600" font-size="21">{title}</text>')
        for label, value in values:
            y += 36
            color = "#1859de" if label.startswith("Cruncher") else "#b9bdc6"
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
    group(
        478,
        "PNG data for ten counter images",
        [
            (label, median(r[k]["png_bytes"] for r in patches) / 1000)
            for k, label in [("full", "Full frames"), ("patch", "Cruncher patches")]
        ],
        "kB",
    )
    group(
        606,
        "48 frames to FFmpeg at 1920 × 1080",
        [
            (label, median(r["elapsed_ms"] for r in clips if r["path"] == k))
            for k, label in [("png", "PNG pipe"), ("raw", "Cruncher raw pipe")]
        ],
        "ms",
    )
    parts.append("</g></svg>")
    return "\n".join(parts) + "\n"


if __name__ == "__main__":
    Path("assets/benchmarks.svg").write_text(draw())
