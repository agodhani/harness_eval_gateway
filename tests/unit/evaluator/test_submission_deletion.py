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


def test_test_run_caches_alone_are_not_a_submission(tmp_path: Path) -> None:
    """An agent that only ran `pytest` leaves caches, not work."""
    (tmp_path / ".pytest_cache" / "v").mkdir(parents=True)
    (tmp_path / ".pytest_cache" / "v" / "lastfailed").write_text("{}")
    (tmp_path / "pkg" / "__pycache__").mkdir(parents=True)
    (tmp_path / "pkg" / "__pycache__" / "m.cpython-312.pyc").write_bytes(b"\x00x")
    assert not has_submission(tmp_path)

    (tmp_path / "pkg" / "m.py").write_text("x = 1\n")
    assert has_submission(tmp_path)
