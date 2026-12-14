from pathlib import Path

from evaluator.submission import has_submission


def test_deleting_a_seeded_file_is_a_submission(tmp_path: Path) -> None:
    seed, ws = tmp_path / "seed", tmp_path / "ws"
    for root in (seed, ws):
        root.mkdir()
        (root / "keep.py").write_text("x = 1\n")
    (seed / "gone.py").write_text("y = 2\n")
    assert has_submission(ws, seed)
    (ws / "gone.py").write_text("y = 2\n")
    assert not has_submission(ws, seed)
