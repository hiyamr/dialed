import argparse
import json
import os
import statistics
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from sklearn.linear_model import Ridge

MIN_SHOTS = 20
HOLDOUT_FRACTION = 0.25
MIN_HOLDOUT = 5
# Keep in step with packages/core/src/brew.ts.
DOSE_TOLERANCE_G = 0.5
YIELD_TOLERANCE_G = 3.0
MIN_COMPARABLE = 3


def load(path):
    p = Path(path)
    files = sorted(p.rglob("*.jsonl")) if p.is_dir() else [p]
    return [json.loads(line) for f in files for line in f.read_text(encoding="utf-8").splitlines() if line.strip()]


def baseline(train, q):
    secs = [
        r["seconds"]
        for r in train
        if r["bean_id"] == q["bean_id"]
        and r["setup_id"] == q["setup_id"]
        and r["grind"] == q["grind"]
        and abs(r["dose_g"] - q["dose_g"]) <= DOSE_TOLERANCE_G
        and abs(r["target_yield_g"] - q["target_yield_g"]) <= YIELD_TOLERANCE_G
    ]
    return statistics.median(secs) if len(secs) >= MIN_COMPARABLE else None


def grind_fine(row):
    if row.get("finer") not in ("lower", "higher"):
        return None
    try:
        g = float(row["grind"])
    except ValueError:
        return None
    return g if row["finer"] == "higher" else -g


def _scale(values):
    return {"mean": float(np.mean(values)), "scale": float(np.std(values)) or 1.0}


def _z(v, s):
    return (v - s["mean"]) / (s["scale"] or 1.0)


def fit(rows, run_id):
    by_setup = {}
    for r in rows:
        g = grind_fine(r)
        if g is not None:
            by_setup.setdefault(r["setup_id"], []).append(g)
    numeric = {
        "dose": _scale([r["dose_g"] for r in rows]),
        "yield": _scale([r["target_yield_g"] for r in rows]),
        "grindBySetup": {k: _scale(v) for k, v in by_setup.items()},
    }
    beans = sorted({r["bean_id"] for r in rows})
    setups = sorted({r["setup_id"] for r in rows})
    labels = sorted({f'{r["setup_id"]}|{r["grind"]}' for r in rows if grind_fine(r) is None})

    def features(r):
        g = grind_fine(r)
        return (
            [
                _z(r["dose_g"], numeric["dose"]),
                _z(r["target_yield_g"], numeric["yield"]),
                _z(g, numeric["grindBySetup"][r["setup_id"]]) if g is not None else 0.0,
            ]
            + [1.0 if r["bean_id"] == b else 0.0 for b in beans]
            + [1.0 if r["setup_id"] == s else 0.0 for s in setups]
            + [1.0 if g is None and f'{r["setup_id"]}|{r["grind"]}' == k else 0.0 for k in labels]
        )

    reg = Ridge(alpha=1.0).fit(np.array([features(r) for r in rows]), np.array([r["seconds"] for r in rows]))
    c = [float(v) for v in reg.coef_]
    nb, ns = len(beans), len(setups)
    return {
        "version": 1,
        "runId": run_id,
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "intercept": float(reg.intercept_),
        "numeric": numeric,
        "coef": {
            "dose": c[0],
            "yield": c[1],
            "grind": c[2],
            "bean": dict(zip(beans, c[3 : 3 + nb])),
            "setup": dict(zip(setups, c[3 + nb : 3 + nb + ns])),
            "label": dict(zip(labels, c[3 + nb + ns :])),
        },
    }


def predict(model, r):
    coef, numeric = model["coef"], model["numeric"]
    if r["setup_id"] not in coef["setup"]:
        return None
    g = grind_fine(r)
    scale = numeric["grindBySetup"].get(r["setup_id"])
    label = f'{r["setup_id"]}|{r["grind"]}'
    if g is not None and scale:
        grind_term = coef["grind"] * _z(g, scale)
    elif label in coef["label"]:
        grind_term = coef["label"][label]
    else:
        return None
    return (
        model["intercept"]
        + coef["dose"] * _z(r["dose_g"], numeric["dose"])
        + coef["yield"] * _z(r["target_yield_g"], numeric["yield"])
        + grind_term
        + coef["bean"].get(r["bean_id"], 0.0)
        + coef["setup"][r["setup_id"]]
    )


def run(rows, run_id):
    rows = sorted(rows, key=lambda r: r["brewed_at"])
    if len(rows) < MIN_SHOTS:
        return {"status": "insufficient_data", "run_id": run_id, "n_total": len(rows), "min_shots": MIN_SHOTS, "n_train": 0, "n_holdout": 0}, None

    # Test on the newest shots, since the model has to predict ones it hasn't seen.
    n_hold = max(MIN_HOLDOUT, round(len(rows) * HOLDOUT_FRACTION))
    train, hold = rows[:-n_hold], rows[-n_hold:]
    candidate = fit(train, run_id)
    pairs = [(r["seconds"], baseline(train, r), predict(candidate, r)) for r in hold]
    scored = [(y, b, c) for y, b, c in pairs if b is not None and c is not None]
    metrics = {
        "status": "ok",
        "run_id": run_id,
        "n_total": len(rows),
        "n_train": len(train),
        "holdout_total": len(hold),
        "n_holdout": len(scored),
        "baseline_mae": round(float(np.mean([abs(y - b) for y, b, _ in scored])), 3) if scored else None,
        "candidate_mae": round(float(np.mean([abs(y - c) for y, _, c in scored])), 3) if scored else None,
    }
    # The final model trains on every shot. The scores above come from the test.
    model = fit(rows, run_id)
    model["metrics"] = {"n_train": len(rows), "n_holdout": metrics["n_holdout"], "baseline_mae": metrics["baseline_mae"], "candidate_mae": metrics["candidate_mae"]}
    model["selfcheck"] = [
        {
            "input": {"beanId": r["bean_id"], "setupId": r["setup_id"], "grind": r["grind"], "doseG": r["dose_g"], "yieldG": r["target_yield_g"], "finer": r.get("finer")},
            "seconds": round(predict(model, r), 6),
        }
        for r in rows[-3:]
    ]
    return metrics, model


def main(argv=None):
    ap = argparse.ArgumentParser(description="Train and evaluate the shot-time model")
    ap.add_argument("--data", default=os.environ.get("SM_CHANNEL_TRAIN"), help="shots .jsonl file, or a directory of them")
    ap.add_argument("--out", default=os.environ.get("SM_MODEL_DIR"), help="directory for model.json and metrics.json")
    ap.add_argument("--run-id", default=datetime.now(timezone.utc).strftime("local-%Y%m%dT%H%M%SZ"))
    ap.add_argument("--s3-out", default=None, help="s3://bucket/prefix to also copy the two files to (used on SageMaker)")
    args, _ = ap.parse_known_args(argv)  # SageMaker adds its own arguments
    if not args.data or not args.out:
        ap.error("--data and --out are required outside SageMaker")

    rows = load(args.data) if Path(args.data).exists() else []
    metrics, model = run(rows, args.run_id)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    files = {"metrics.json": metrics, **({"model.json": model} if model else {})}
    for name, body in files.items():
        (out / name).write_text(json.dumps(body, indent=2), encoding="utf-8")
    if args.s3_out:
        import boto3  # only needed on SageMaker

        bucket, _, prefix = args.s3_out.removeprefix("s3://").partition("/")
        for name, body in files.items():
            boto3.client("s3").put_object(Bucket=bucket, Key=f"{prefix.rstrip('/')}/{name}", Body=json.dumps(body).encode(), ContentType="application/json")
    print(json.dumps(metrics))
    return metrics


if __name__ == "__main__":
    main()
