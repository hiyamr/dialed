import json
from pathlib import Path

import pytest

from dialed_train.train import MIN_SHOTS, baseline, load, main, predict, run

FIXTURES = Path(__file__).parent / "fixtures"


def test_too_little_data_trains_nothing(tmp_path):
    metrics = main(["--data", str(FIXTURES / "synthetic_too_few.jsonl"), "--out", str(tmp_path), "--run-id", "t"])
    assert metrics["status"] == "insufficient_data"
    assert metrics["n_total"] == 8 < MIN_SHOTS
    assert not (tmp_path / "model.json").exists()
    assert json.loads((tmp_path / "metrics.json").read_text())["status"] == "insufficient_data"


def test_missing_dataset_is_insufficient_not_a_crash(tmp_path):
    assert main(["--data", str(tmp_path / "nope"), "--out", str(tmp_path / "out"), "--run-id", "t"])["status"] == "insufficient_data"


def test_regression_beats_baseline_when_duration_is_linear():
    metrics, model = run(load(FIXTURES / "synthetic_linear.jsonl"), "t")
    assert metrics["status"] == "ok"
    assert metrics["n_train"] == 60 and metrics["holdout_total"] == 20 and metrics["n_holdout"] >= 5
    assert metrics["candidate_mae"] < metrics["baseline_mae"] - 0.5
    assert model["coef"]["grind"] > 0  # finer grind, longer shot


def test_candidate_that_loses_to_the_baseline_is_reported_as_losing():
    metrics, _ = run(load(FIXTURES / "synthetic_groups.jsonl"), "t")
    assert metrics["status"] == "ok"
    assert metrics["candidate_mae"] > metrics["baseline_mae"]  # the gate in acceptModel keeps the baseline


def test_holdout_is_the_newest_shots_and_never_leaks_into_the_baseline():
    rows = load(FIXTURES / "synthetic_linear.jsonl")
    train = rows[:60]
    newest = dict(rows[-1], seconds=999)  # an absurd held-out value must not move the baseline
    assert baseline(train, newest) == baseline(train, rows[-1])


def test_model_cannot_speak_for_an_unseen_grinder():
    rows = load(FIXTURES / "synthetic_linear.jsonl")
    _, model = run(rows, "t")
    assert predict(model, dict(rows[0], setup_id="another-grinder")) is None
    assert predict(model, dict(rows[0], finer=None, grind="2B")) is None


def test_selfcheck_matches_predictions_and_committed_fixture():
    rows = load(FIXTURES / "synthetic_linear.jsonl")
    _, model = run(rows, "t")
    committed = json.loads((FIXTURES / "synthetic_model.json").read_text())
    for fresh, saved in zip(model["selfcheck"], committed["selfcheck"]):
        assert fresh["seconds"] == pytest.approx(saved["seconds"], abs=1e-4)
