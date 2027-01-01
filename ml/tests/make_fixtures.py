import json
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dialed_train.train import run  # noqa: E402

OUT = Path(__file__).parent / "fixtures"
GRINDS = ["11", "11.5", "12", "12.5", "13"]


def rows(n, seconds_for, seed):
    rnd = random.Random(seed)
    start = datetime(2026, 1, 1, 7, 30, tzinfo=timezone.utc)
    out = []
    for i in range(n):
        grind = GRINDS[i % len(GRINDS)]
        dose = round(18 + rnd.uniform(-0.3, 0.3), 1)
        target = round(36 + rnd.uniform(-2.5, 2.5), 1)
        out.append(
            {
                "shot_id": f"synthetic-{seed}-{i:03d}",
                "brewed_at": (start + timedelta(days=i)).isoformat().replace("+00:00", "Z"),
                "bean_id": "synthetic-bean",
                "setup_id": "synthetic-setup",
                "grind": grind,
                "finer": "lower",
                "dose_g": dose,
                "target_yield_g": target,
                "seconds": round(seconds_for(float(grind), dose, target) + rnd.gauss(0, 0.6), 1),
            }
        )
    return out


# A straight-line pattern, so the model should beat the median.
linear = rows(80, lambda g, d, t: 30 + 6 * (12 - g) + 3 * (d - 18) + 1.5 * (t - 36), seed=1)
# No straight line fits this one, so the median should win.
steps = {11.0: 38, 11.5: 24, 12.0: 31, 12.5: 22, 13.0: 35}
groups = rows(80, lambda g, d, t: steps[g], seed=2)

if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for name, data in [("synthetic_linear", linear), ("synthetic_groups", groups), ("synthetic_too_few", linear[:8])]:
        (OUT / f"{name}.jsonl").write_text("\n".join(json.dumps(r) for r in data) + "\n", encoding="utf-8")
    # Used by packages/core/test/model.test.ts.
    _, model = run(linear, "synthetic-fixture")
    model["trainedAt"] = "2026-01-01T00:00:00+00:00"
    (OUT / "synthetic_model.json").write_text(json.dumps(model, indent=2) + "\n", encoding="utf-8")
