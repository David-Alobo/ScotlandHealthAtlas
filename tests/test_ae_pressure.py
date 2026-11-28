import numpy as np
import pytest

from atlas import ae_pressure as m


def test_r2_and_residual():
    x = np.arange(10.0)
    assert m.r2(2 * x + 1, [x]) == pytest.approx(1.0)
    e = m.residual(np.array([1.0, 2, 3, 5]), [np.array([0.0, 1, 2, 3])])
    assert e.sum() == pytest.approx(0.0)


def test_bh_matches_hand_calculation():
    q = m.bh(np.array([0.01, 0.04, 0.03, 0.2]))
    assert q == pytest.approx([0.04, 0.04 * 4 / 3, 0.04 * 4 / 3, 0.2])


def test_ari_identical_and_relabelled():
    assert m.ari([1, 1, 2, 2], ["a", "a", "b", "b"]) == pytest.approx(1.0)
    assert m.ari([1, 1, 1, 1, 2, 2, 2, 2], [1, 2, 1, 2, 1, 2, 1, 2]) < 0.05


def test_shares_find_a_planted_national_and_board_signal():
    rng = np.random.default_rng(1)
    nat, b1, b2 = rng.normal(size=(3, 400))
    boards = ["A"] * 4 + ["B"] * 4 + ["C"]
    x = np.array(
        [
            nat + (b1 if b == "A" else b2 if b == "B" else 0) + 0.5 * rng.normal(size=400)
            for b in boards
        ]
    )
    s = m.shares(x, boards)
    assert np.isnan(s[-1, 1])  # the only department in its board
    assert s[-1, 0] > 0.5  # national dominates where there is no board signal
    assert (s[:8, 1] > 0.2).all()  # board signal found in boards A and B
    assert s[:8].sum(axis=1) == pytest.approx(1.0)


def test_chance_share_is_about_one_for_pure_binomial_noise():
    rng = np.random.default_rng(2)
    att = np.full((1, 2000), 500.0)
    w4 = rng.binomial(500, 0.8, size=(1, 2000)).astype(float)
    assert m.chance_share(att, w4)[0] == pytest.approx(1.0, abs=0.1)


def test_block_indices_wrap_and_have_right_length():
    idx = m.block_indices(30, np.random.default_rng(3))
    assert len(idx) == 30 and idx.min() >= 0 and idx.max() < 30
