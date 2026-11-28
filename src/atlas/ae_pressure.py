"""A&E pressure: national, board or local? Waits in emergency departments, July 2011 to June 2026.

Usage (from the repository root): uv run python -m atlas.ae_pressure [output folder]

The question: when one emergency department is under pressure, are the others, and its neighbours,
under pressure at the same time? If every department's waits rise and fall with Scotland's, the
causes act nationally; if they move with their health board, at board level; if on their own,
locally. The measure is the share of attendances seen within 4 hours ("All" category, Type 1
sites), monthly, at the 29 departments with every month from July 2011 (when Forth Valley Royal
opened) to June 2026. Three periods: the whole window, before March 2020, and from March 2020.

1. **National, board or own.** For each department, the share of the variance of its series
   explained by the mean of all other departments (national), the extra share explained by the
   mean of the other departments in its own board, made uncorrelated with the national mean first
   (board), and the rest (own). Leave-one-out means, so a department never explains itself.
   Done on levels (each department's own mean removed: the long decline and winters included) and
   on month-to-month changes (trends removed: the shocks). Intervals for the median shares on
   changes come from a circular moving-block bootstrap of months (blocks of 12); levels are
   described without intervals, because their trends are not stationary.
2. **Local network.** The month-to-month changes left after the national mean is removed (by
   regression, per department) are correlated between every pair of departments. Significance
   allows for each series' lag-1 autocorrelation (Bartlett's effective sample size, Fisher z) and
   the false discovery rate over all pairs (Benjamini-Hochberg, 5%). Two permutation tests ask
   whether these local correlations are higher within a board (board labels shuffled) and between
   near departments (positions shuffled, a Mantel test on Spearman's correlation with distance).
   Communities: Louvain on the significant positive links, weighted by the correlation, over 200
   seeds; the most frequent partition is reported with how often it occurred and its agreement
   with the boards (adjusted Rand index).
3. **Robustness.** The shares again with the national signal as the median of the other
   departments, as their attendance-weighted mean, and with the measure on the logit scale.

Positions: each hospital's postcode -> data zone (SIMD 2020v2 postcode look-up) -> a point inside
that data zone (British National Grid, data/derived/geo_zones.json, made by atlas.geo).
Queen Elizabeth University Hospital opened in May 2015 (that month is in two rows, added together);
its earlier months are the Southern General's, so the move shows as a local shock there.

Writes hospitals.csv, shares.csv, summary.csv, pairs.csv, tests.csv, communities.csv,
robustness.csv and the figures to the output folder.
"""

from __future__ import annotations

import csv
import json
import math
import sys
from collections import Counter
from pathlib import Path

import duckdb
import numpy as np
import openpyxl

from .stats import spearman

ACTIVITY = "data/raw/data-viz-2026/data/A&E/Level_1_Activity.csv"
POSTCODES = Path("data/external/simd2020v2_postcode_lookup_2025.xlsx")
ZONES = Path("data/derived/geo_zones.json")
START, END = 201107, 202606
PERIODS = {"all": (201107, 202606), "before": (201107, 202002), "since": (202003, 202606)}
BLOCK, BOOT, PERM, SEEDS = 12, 1000, 10000, 200
FDR = 0.05
NEAR_KM = 50.0  # "near" pairs, for comparing same-board and cross-board neighbours
RNG_SEED = 20261128
LARGE = 2000  # attendances a month: departments big enough for chance to matter little


# ------------------------------------------------------------------------------------- data


def load(con: duckdb.DuckDBPyConnection) -> tuple[list[int], list[dict], np.ndarray, np.ndarray]:
    """Monthly attendances and the number seen within 4 hours at each complete department.

    Args:
        con: A DuckDB connection.

    Returns:
        The months (YYYYMM), the hospitals (name, board, postcode), attendances and the number
        within 4 hours, each an array of hospitals x months.
    """
    rows = con.execute(f"""
        SELECT trim(HospitalName), HBName, Postcode, Month,
               sum(NumberOfAttendancesAll), sum(NumberWithin4HoursAll)
        FROM read_csv('{ACTIVITY}', header=true, sample_size=-1)
        WHERE AttendanceCategory = 'All' AND DepartmentType = 'Type 1'
              AND Month BETWEEN {START} AND {END}
        GROUP BY ALL ORDER BY 2, 1, 4""").fetchall()
    months = sorted({r[3] for r in rows})
    col = {m: i for i, m in enumerate(months)}
    found: dict[str, dict] = {}
    for name, board, pc, month, n, w in rows:
        h = found.setdefault(
            name,
            {"name": name, "board": board.replace("NHS ", ""), "postcode": pc, "att": {}, "w4": {}},
        )
        h["att"][month], h["w4"][month] = n, w
    keep = [h for h in found.values() if len(h["att"]) == len(months)]
    att = np.array([[h["att"][m] for m in months] for h in keep], dtype=float)
    w4 = np.array([[h["w4"][m] for m in months] for h in keep], dtype=float)
    hospitals = [{k: h[k] for k in ("name", "board", "postcode")} for h in keep]
    assert len(col) == len(months)
    return months, hospitals, att, w4


def positions(hospitals: list[dict]) -> np.ndarray:
    """Easting and northing (metres) of each hospital, through its postcode's data zone.

    Args:
        hospitals: The hospitals, with their postcodes.

    Returns:
        An array of hospitals x 2.
    """
    wanted = {"".join(h["postcode"].split()).upper() for h in hospitals}
    zone = {}
    ws = openpyxl.load_workbook(POSTCODES, read_only=True)["All postcodes"]
    for pc, dz, *_ in ws.iter_rows(min_row=2, values_only=True):
        if pc and "".join(pc.split()).upper() in wanted:
            zone["".join(pc.split()).upper()] = dz
    feats = json.loads(ZONES.read_text(encoding="utf-8"))["features"]
    point = {f["properties"]["DataZone"]: f["geometry"]["coordinates"] for f in feats}
    return np.array(
        [point[zone["".join(h["postcode"].split()).upper()]] for h in hospitals], dtype=float
    )


# ------------------------------------------------------------------------------ statistics


def residual(y: np.ndarray, predictors: list[np.ndarray]) -> np.ndarray:
    """Least-squares residual of y on an intercept and the predictors.

    Args:
        y: The series.
        predictors: The predictor series, each as long as y.

    Returns:
        The residual series.
    """
    design = np.column_stack([np.ones_like(y), *predictors])
    beta, *_ = np.linalg.lstsq(design, y, rcond=None)
    return y - design @ beta


def r2(y: np.ndarray, predictors: list[np.ndarray]) -> float:
    """Share of the variance of y explained by the predictors (with an intercept).

    Args:
        y: The series.
        predictors: The predictor series.

    Returns:
        R squared.
    """
    e = residual(y, predictors)
    c = y - y.mean()
    return float(1 - (e @ e) / (c @ c))


def national_signal(x: np.ndarray, h: int, how: str, weights: np.ndarray) -> np.ndarray:
    """The mean (or median) of every department except h.

    Args:
        x: Series, hospitals x months.
        h: The department left out.
        how: "mean", "median" or "weighted" (mean weighted by attendances).
        weights: Each department's attendances, used when how is "weighted".

    Returns:
        The national series without h.
    """
    others = np.delete(np.arange(len(x)), h)
    if how == "median":
        return np.median(x[others], axis=0)
    if how == "weighted":
        return np.average(x[others], axis=0, weights=weights[others])
    return x[others].mean(axis=0)


def shares(
    x: np.ndarray, boards: list[str], how: str = "mean", weights: np.ndarray | None = None
) -> np.ndarray:
    """National, board and own shares of each department's variance.

    Args:
        x: Series, hospitals x months (already transformed: levels demeaned, or changes).
        boards: Each department's health board.
        how: How the national signal is formed (see national_signal).
        weights: Attendances per department (for how="weighted").

    Returns:
        An array of hospitals x 3 (national, board, own); board is NaN for a department that is
        the only one in its board, and own is then 1 - national.
    """
    weights = np.ones(len(x)) if weights is None else weights
    out = np.full((len(x), 3), np.nan)
    for h in range(len(x)):
        nat = national_signal(x, h, how, weights)
        r2n = r2(x[h], [nat])
        same = [k for k in range(len(x)) if k != h and boards[k] == boards[h]]
        if same:
            board = residual(x[same].mean(axis=0), [nat])
            r2nb = r2(x[h], [nat, board])
            out[h] = (r2n, r2nb - r2n, 1 - r2nb)
        else:
            out[h] = (r2n, np.nan, 1 - r2n)
    return out


def chance_share(att: np.ndarray, w4: np.ndarray) -> np.ndarray:
    """Share of the variance of each department's month-to-month change expected from chance.

    Each month's percentage is treated as a binomial proportion: its chance variance is
    p(1 - p) / n (in percentage points squared, x 10,000), and a change adds two months' worth.
    Patients are not independent (a bad night delays many), so this is a floor for chance, not
    an estimate of all noise.

    Args:
        att: Attendances, hospitals x months.
        w4: Seen within 4 hours, hospitals x months.

    Returns:
        Expected chance variance over observed variance of the changes, per department.
    """
    p = w4 / att
    v = 1e4 * p * (1 - p) / att
    expected = (v[:, 1:] + v[:, :-1]).mean(axis=1)
    return expected / np.diff(100 * p, axis=1).var(axis=1)


def group_test(r: np.ndarray, members: list[int], rng: np.random.Generator) -> dict:
    """Is the local correlation among a group of departments higher than among random sets?

    Args:
        r: Local correlation matrix.
        members: Indices of the group.
        rng: Random generator.

    Returns:
        The group's mean pairwise r, the mean over all other pairs, and a permutation p-value
        (random sets of the same size).
    """
    iu = np.triu_indices(len(r), 1)

    def mean_within(idx: list[int]) -> float:
        sub = r[np.ix_(idx, idx)]
        return float(sub[np.triu_indices(len(idx), 1)].mean())

    observed = mean_within(members)
    inside = np.isin(iu[0], members) & np.isin(iu[1], members)
    null = [mean_within(list(rng.choice(len(r), len(members), replace=False))) for _ in range(PERM)]
    return {
        "within": observed,
        "others": float(r[iu][~inside].mean()),
        "p": (1 + sum(v >= observed for v in null)) / (1 + PERM),
    }


def medians(s: np.ndarray) -> tuple[float, float, float]:
    """Median national share over all departments; board and own over those with board partners.

    Args:
        s: Shares, hospitals x 3.

    Returns:
        The three medians.
    """
    paired = ~np.isnan(s[:, 1])
    return (
        float(np.median(s[:, 0])),
        float(np.median(s[paired, 1])),
        float(np.median(s[paired, 2])),
    )


def block_indices(n: int, rng: np.random.Generator) -> np.ndarray:
    """Month indices for one circular moving-block bootstrap sample.

    Args:
        n: Number of months.
        rng: Random generator.

    Returns:
        n indices, in blocks of BLOCK consecutive months (wrapping round).
    """
    starts = rng.integers(0, n, size=math.ceil(n / BLOCK))
    return (starts[:, None] + np.arange(BLOCK)[None, :]).ravel()[:n] % n


def lag1(e: np.ndarray) -> float:
    """Lag-1 autocorrelation of a series.

    Args:
        e: The series.

    Returns:
        The autocorrelation.
    """
    c = e - e.mean()
    return float((c[1:] @ c[:-1]) / (c @ c))


def bh(p: np.ndarray) -> np.ndarray:
    """Benjamini-Hochberg adjusted p-values (q-values).

    Args:
        p: P-values.

    Returns:
        Adjusted values, in the same order.
    """
    order = np.argsort(p)
    ranked = p[order] * len(p) / np.arange(1, len(p) + 1)
    q = np.minimum.accumulate(ranked[::-1])[::-1].clip(max=1)
    out = np.empty_like(q)
    out[order] = q
    return out


def ari(a: list[int], b: list[int]) -> float:
    """Adjusted Rand index between two labellings of the same items.

    Args:
        a: First labels.
        b: Second labels.

    Returns:
        The index (1 = identical partitions, about 0 = chance agreement).
    """

    def pairs(n: int) -> float:
        return n * (n - 1) / 2

    table = Counter(zip(a, b, strict=True))
    index = sum(pairs(v) for v in table.values())
    rows = sum(pairs(v) for v in Counter(a).values())
    cols = sum(pairs(v) for v in Counter(b).values())
    expected = rows * cols / pairs(len(a))
    top = (rows + cols) / 2
    return float((index - expected) / (top - expected)) if top != expected else 1.0


# ------------------------------------------------------------------------------- analysis


def local_network(
    d: np.ndarray,
    boards: list[str],
    xy: np.ndarray,
    rng: np.random.Generator,
) -> tuple[list[dict], list[dict], np.ndarray]:
    """Correlations between departments' month-to-month changes after the national part.

    Args:
        d: Month-to-month changes, hospitals x months.
        boards: Health board of each department.
        xy: Positions (metres).
        rng: Random generator for the permutation tests.

    Returns:
        The pair rows, the test rows and the matrix of local correlations.
    """
    n_h, n = d.shape
    e = np.array(
        [residual(d[h], [national_signal(d, h, "mean", np.ones(n_h))]) for h in range(n_h)]
    )
    r = np.corrcoef(e)
    rho = np.array([lag1(x) for x in e])
    km = np.linalg.norm(xy[:, None, :] - xy[None, :, :], axis=2) / 1000
    iu = np.triu_indices(n_h, 1)
    ra, rb = rho[iu[0]], rho[iu[1]]
    n_eff = np.minimum(n, n * (1 - ra * rb) / (1 + ra * rb))
    z = np.arctanh(r[iu]) * np.sqrt(n_eff - 3)
    p = np.array([math.erfc(abs(v) / math.sqrt(2)) for v in z])
    q = bh(p)
    same = np.array([boards[i] == boards[j] for i, j in zip(*iu, strict=True)])
    pair_rows = [
        {
            "a": int(i),
            "b": int(j),
            "same_board": bool(s),
            "distance_km": round(float(km[i, j]), 1),
            "r": round(float(r[i, j]), 4),
            "n_eff": round(float(ne), 1),
            "p": float(pv),
            "q": float(qv),
            "link": bool(qv < FDR and r[i, j] > 0),
        }
        for i, j, s, ne, pv, qv in zip(*iu, same, n_eff, p, q, strict=True)
    ]

    def board_gap(labels: list[str]) -> float:
        s = np.array([labels[i] == labels[j] for i, j in zip(*iu, strict=True)])
        return float(r[iu][s].mean() - r[iu][~s].mean())

    observed = board_gap(boards)
    perm = [board_gap(list(rng.permutation(boards))) for _ in range(PERM)]
    p_board = (1 + sum(v >= observed for v in perm)) / (1 + PERM)
    rho_d = spearman(list(km[iu]), list(r[iu]))
    mantel = []
    for _ in range(PERM):
        o = rng.permutation(n_h)
        mantel.append(spearman(list(km[np.ix_(o, o)][iu]), list(r[iu])))
    p_dist = (1 + sum(v <= rho_d for v in mantel)) / (1 + PERM)
    near = km[iu] < NEAR_KM
    tests = [
        {
            "test": "board: mean r same board minus different boards",
            "value": round(observed, 4),
            "p": round(p_board, 5),
            "pairs": int(same.sum()),
            "note": f"{PERM} label permutations",
        },
        {
            "test": "distance: Spearman r against km",
            "value": round(rho_d, 4),
            "p": round(p_dist, 5),
            "pairs": len(iu[0]),
            "note": f"Mantel, {PERM} permutations",
        },
        {
            "test": f"pairs under {NEAR_KM:.0f} km: mean r, same board",
            "value": round(float(r[iu][near & same].mean()), 4),
            "p": "",
            "pairs": int((near & same).sum()),
            "note": "descriptive",
        },
        {
            "test": f"pairs under {NEAR_KM:.0f} km: mean r, different boards",
            "value": round(float(r[iu][near & ~same].mean()), 4),
            "p": "",
            "pairs": int((near & ~same).sum()),
            "note": "descriptive",
        },
        {
            "test": "links (q < 0.05, r > 0)",
            "value": sum(x["link"] for x in pair_rows),
            "p": "",
            "pairs": len(pair_rows),
            "note": "Benjamini-Hochberg over all pairs",
        },
        {
            "test": "median lag-1 autocorrelation of local changes",
            "value": round(float(np.median(rho)), 3),
            "p": "",
            "pairs": "",
            "note": "",
        },
    ]
    return pair_rows, tests, r


def communities(pair_rows: list[dict], n_h: int, boards: list[str]) -> tuple[list[int], dict]:
    """Louvain communities of the linked departments, over many seeds.

    Args:
        pair_rows: The pair rows (with link and r).
        n_h: Number of departments.
        boards: Health board of each department.

    Returns:
        The modal partition (a community number per department; departments without links are
        each their own) and its summary (frequency, modularity, agreement with boards).
    """
    import networkx as nx

    g = nx.Graph()
    g.add_nodes_from(range(n_h))
    g.add_weighted_edges_from((x["a"], x["b"], x["r"]) for x in pair_rows if x["link"])
    seen = Counter()
    for seed in range(SEEDS):
        parts = nx.community.louvain_communities(g, weight="weight", seed=seed)
        seen[frozenset(frozenset(c) for c in parts)] += 1
    best, count = seen.most_common(1)[0]
    ordered = sorted(best, key=lambda c: (-len(c), min(c)))
    label = [0] * n_h
    for k, c in enumerate(ordered, start=1):
        for h in c:
            label[h] = k
    return label, {
        "partitions_seen": len(seen),
        "modal_frequency": count / SEEDS,
        "modularity": round(nx.community.modularity(g, ordered, weight="weight"), 4),
        "communities": sum(len(c) > 1 for c in ordered),
        "ari_with_boards": round(ari(label, boards), 4),
    }


def run(out: Path) -> dict:
    """Run every part of the analysis and write the tables.

    Args:
        out: Output folder.

    Returns:
        Everything the figures need.
    """
    con = duckdb.connect()
    months, hospitals, att, w4 = load(con)
    xy = positions(hospitals)
    boards = [h["board"] for h in hospitals]
    pct = 100 * w4 / att
    logit = np.log((w4 + 0.5) / (att - w4 + 0.5))
    mean_att = att.mean(axis=1)
    rng = np.random.default_rng(RNG_SEED)
    month_arr = np.array(months)
    share_rows, summary, pairs_out, tests_out, comm_out, robust = [], [], [], [], [], []
    result = {"hospitals": hospitals, "xy": xy, "boards": boards, "periods": {}}
    for period, (a, b) in PERIODS.items():
        cols = (month_arr >= a) & (month_arr <= b)
        y = pct[:, cols]
        level = y - y.mean(axis=1, keepdims=True)
        change = np.diff(y, axis=1)
        res = {}
        chance = chance_share(att[:, cols], w4[:, cols])
        res["chance"] = chance
        for scale, x in (("levels", level), ("changes", change)):
            s = shares(x, boards)
            res[scale] = s
            for h, row in enumerate(s):
                share_rows.append(
                    {
                        "period": period,
                        "scale": scale,
                        "hospital": hospitals[h]["name"],
                        "national": round(row[0], 4),
                        "board": "" if np.isnan(row[1]) else round(row[1], 4),
                        "own": round(row[2], 4),
                        "chance": round(float(chance[h]), 4) if scale == "changes" else "",
                    }
                )
            med = medians(s)
            row = {
                "period": period,
                "scale": scale,
                "months": int(cols.sum()),
                "departments": len(s),
                "with_board_partners": int((~np.isnan(s[:, 1])).sum()),
                "national": round(med[0], 3),
                "board": round(med[1], 3),
                "own": round(med[2], 3),
                "national_weighted": round(float(np.average(s[:, 0], weights=mean_att)), 3),
            }
            if scale == "changes":
                row["chance"] = round(float(np.median(chance)), 3)
                row["own_beyond_chance"] = round(float(np.median(s[:, 2] - chance)), 3)
                big = mean_att >= LARGE
                row["large_departments"] = int(big.sum())
                row["national_large"] = round(float(np.median(s[big, 0])), 3)
                row["own_beyond_chance_large"] = round(float(np.median((s[:, 2] - chance)[big])), 3)
            if scale == "changes":
                boot = []
                for _ in range(BOOT):
                    idx = block_indices(x.shape[1], rng)
                    boot.append(medians(shares(x[:, idx], boards)))
                lo, hi = np.percentile(np.array(boot), [2.5, 97.5], axis=0)
                for k, name in enumerate(("national", "board", "own")):
                    row[f"{name}_lo"], row[f"{name}_hi"] = round(lo[k], 3), round(hi[k], 3)
            summary.append(row)
        for variant, x, how in (
            ("median national", change, "median"),
            ("attendance-weighted national", change, "weighted"),
            ("logit scale", np.diff(logit[:, cols], axis=1), "mean"),
        ):
            med = medians(shares(x, boards, how, mean_att))
            robust.append(
                {
                    "period": period,
                    "scale": "changes",
                    "variant": variant,
                    "national": round(med[0], 3),
                    "board": round(med[1], 3),
                    "own": round(med[2], 3),
                }
            )
        pr, tests, r = local_network(change, boards, xy, rng)
        label, csum = communities(pr, len(hospitals), boards)
        for x in pr:
            pairs_out.append(
                {
                    "period": period,
                    "a": hospitals[x["a"]]["name"],
                    "b": hospitals[x["b"]]["name"],
                    **{k: v for k, v in x.items() if k not in ("a", "b")},
                }
            )
        tests_out += [{"period": period, **t} for t in tests]
        kids = [i for i, h in enumerate(hospitals) if "Children" in h["name"]]
        g = group_test(r, kids, rng)
        tests_out.append(
            {
                "period": period,
                "test": "children's departments: mean r among them "
                "(exploratory, seen after the first run)",
                "value": round(g["within"], 4),
                "p": round(g["p"], 5),
                "pairs": len(kids) * (len(kids) - 1) // 2,
                "note": f"mean r over all other pairs {g['others']:.4f}; random sets of "
                f"{len(kids)}, {PERM} draws",
            }
        )
        ks = shares(change, ["children" if i in kids else str(i) for i in range(len(hospitals))])
        for i in kids:
            tests_out.append(
                {
                    "period": period,
                    "test": f"{hospitals[i]['name']}: extra share "
                    "explained by the other children's departments",
                    "value": round(float(ks[i, 1]), 4),
                    "p": "",
                    "pairs": "",
                    "note": f"national share {ks[i, 0]:.4f}",
                }
            )
        tests_out.append(
            {
                "period": period,
                "test": "Louvain communities (modal partition)",
                "value": csum["communities"],
                "p": "",
                "pairs": "",
                "note": "; ".join(f"{k} {v}" for k, v in csum.items()),
            }
        )
        comm_out += [
            {"period": period, "hospital": h["name"], "board": h["board"], "community": label[i]}
            for i, h in enumerate(hospitals)
        ]
        res.update(pairs=pr, r=r, label=label, communities=csum)
        result["periods"][period] = res
    out.mkdir(parents=True, exist_ok=True)
    in_2025 = (month_arr >= 202501) & (month_arr <= 202512)
    assert in_2025.sum() == 12
    hosp_rows = [
        {
            "hospital": h["name"],
            "board": h["board"],
            "postcode": h["postcode"],
            "easting": int(xy[i, 0]),
            "northing": int(xy[i, 1]),
            "attendances_per_month": round(float(mean_att[i])),
            "within_4h_2025": round(float(w4[i, in_2025].sum() / att[i, in_2025].sum()), 4),
        }
        for i, h in enumerate(hospitals)
    ]
    for name, rows in (
        ("hospitals", hosp_rows),
        ("shares", share_rows),
        ("summary", summary),
        ("pairs", pairs_out),
        ("tests", tests_out),
        ("communities", comm_out),
        ("robustness", robust),
        ("seasons", seasons(months, hospitals, pct)),
    ):
        write(out / f"{name}.csv", rows)
    result.update(months=months, pct=pct, hosp_rows=hosp_rows, summary=summary)
    return result


def seasons(months: list[int], hospitals: list[dict], pct: np.ndarray) -> list[dict]:
    """The share seen within 4 hours by calendar month, children's against other departments.

    Each department's series is taken as the difference from its own mean over the whole window;
    for each calendar month, the mean over that month's years and then over the departments.

    Args:
        months: The months (YYYYMM).
        hospitals: The departments.
        pct: Share within 4 hours (%), hospitals x months.

    Returns:
        One row per calendar month: the mean difference (percentage points) for each group.
    """
    level = pct - pct.mean(axis=1, keepdims=True)
    cal = np.array(months) % 100
    kids = np.array(["Children" in h["name"] for h in hospitals])
    return [
        {
            "month": m,
            "children": round(float(level[kids][:, cal == m].mean(axis=1).mean()), 3),
            "adults": round(float(level[~kids][:, cal == m].mean(axis=1).mean()), 3),
            "children_departments": int(kids.sum()),
            "other_departments": int((~kids).sum()),
        }
        for m in range(1, 13)
    ]


# --------------------------------------------------------------------------------- figures

NATIONAL, BOARD, OWN = "#2a78d6", "#eb6834", "#1baf7a"  # style.CATEGORICAL[0:3]
CHANCE = "#cfcdc7"
SHORT = {  # names on the figures
    "Royal Aberdeen Children's Hospital": "Aberdeen children's",
    "Royal Hospital for Children": "Glasgow children's",
    "Royal Hospital for Children and Young People": "Edinburgh children's",
    "Royal Infirmary of Edinburgh at Little France": "Royal Infirmary of Edinburgh",
    "Queen Elizabeth University Hospital": "Queen Elizabeth University",
    "Dumfries & Galloway Royal Infirmary": "Dumfries & Galloway Royal",
}


def read(path: Path) -> list[dict]:
    """Read a CSV written by this module.

    Args:
        path: The file.

    Returns:
        The rows, as dictionaries of strings.
    """
    with path.open(encoding="utf-8") as f:
        return list(csv.DictReader(f))


def short(name: str) -> str:
    """A department's name as the figures show it.

    Args:
        name: The full name.

    Returns:
        The short name.
    """
    return SHORT.get(name, name.replace(" Hospital", "").replace("University Hospital ", ""))


def chart_shares(out: Path) -> None:
    """Figure 1: how much of each department's waiting is national, board or its own.

    Args:
        out: The results folder (reads summary.csv, shares.csv, hospitals.csv).
    """
    import matplotlib.pyplot as plt

    from . import style

    style.use()
    summary = {(r["period"], r["scale"]): r for r in read(out / "summary.csv")}
    rows = [r for r in read(out / "shares.csv") if r["period"] == "all" and r["scale"] == "changes"]
    fig, (a, b) = plt.subplots(
        2,
        1,
        figsize=(style.DOUBLE, 190 * style.MM),
        gridspec_kw={"height_ratios": [4.6, 29], "hspace": 0.3},
    )

    def stack(ax, y, parts, height=0.68):
        left = 0.0
        for value, colour in parts:
            ax.barh(
                y,
                value * 100,
                left=left,
                height=height,
                color=colour,
                edgecolor="white",
                linewidth=0.5,
            )
            if value >= 0.06:
                ax.text(
                    left + value * 50,
                    y,
                    f"{value * 100:.0f}%",
                    ha="center",
                    va="center",
                    fontsize=6.5,
                    color="white" if colour != CHANCE else style.INK_2,
                )
            left += value * 100

    # a: medians over the departments
    cases = [
        ("all", "levels", "Level, with trend and winters, 2011-2026"),
        ("all", "changes", "Month-to-month change, 2011-2026"),
        ("before", "changes", "Month-to-month change, before March 2020"),
        ("since", "changes", "Month-to-month change, from March 2020"),
    ]
    for y, (period, scale, _) in enumerate(cases):
        s = {
            k: float(v)
            for k, v in summary[(period, scale)].items()
            if v and k in ("national", "board", "own", "chance", "own_beyond_chance")
        }
        if scale == "levels":
            parts = [(s["national"], NATIONAL), (s["board"], BOARD), (s["own"], OWN)]
        else:
            parts = [
                (s["national"], NATIONAL),
                (s["board"], BOARD),
                (s["own"] - s["chance"], OWN),
                (s["chance"], CHANCE),
            ]
        stack(a, y, parts)
    a.set_yticks(range(len(cases)), [c[2] for c in cases])
    a.set_xlim(0, 100)
    a.set_xticks([])
    a.spines["bottom"].set_visible(False)
    style.panel(a, "a")
    handles = [plt.Rectangle((0, 0), 1, 1, color=c) for c in (NATIONAL, BOARD, OWN, CHANCE)]
    a.legend(
        handles,
        [
            "Shared with Scotland",
            "Shared with its health board",
            "Its own",
            "Its own: chance (small numbers)",
        ],
        ncol=4,
        loc="upper left",
        bbox_to_anchor=(0, 0.0),
        handlelength=1,
        fontsize=7,
    )
    a.set_ylim(len(cases) - 0.5, -0.5)

    # b: each department, month-to-month changes over the whole window, grouped by board
    hosp = read(out / "hospitals.csv")  # in board order
    names = [h["hospital"] for h in hosp]
    order = sorted(rows, key=lambda r: names.index(r["hospital"]))
    boards = {h["hospital"]: h["board"] for h in hosp}
    ticks = []
    for y, r in enumerate(order):
        nat, own, ch = float(r["national"]), float(r["own"]), float(r["chance"])
        brd = float(r["board"]) if r["board"] else 0.0
        stack(
            b, y, [(nat, NATIONAL), (brd, BOARD), (max(own - ch, 0), OWN), (min(ch, own), CHANCE)]
        )
        ticks.append(short(r["hospital"]) + ("" if r["board"] else "  (only one in board)"))
    b.set_yticks(range(len(order)), ticks, fontsize=6.5)
    for y in range(1, len(order)):
        if boards[order[y]["hospital"]] != boards[order[y - 1]["hospital"]]:
            b.axhline(y - 0.5, color=style.GRID, linewidth=0.6)
    for y, r in enumerate(order):
        if y == 0 or boards[r["hospital"]] != boards[order[y - 1]["hospital"]]:
            b.text(101, y, boards[r["hospital"]], fontsize=6, color=style.INK_3, va="center")
    b.set_ylim(len(order) - 0.5, -0.5)
    b.set_xlim(0, 100)
    b.set_xlabel("Share of the variation in month-to-month change, July 2011 to June 2026 (%)")
    b.set_title(
        "Each department: month-to-month change", fontsize=8, fontweight="normal", color=style.INK_2
    )
    style.panel(b, "b")
    # title and subtitle offset in points: panel a is too short for style.titles' fractions
    a.annotate(
        "When waits in A&E change, how much is shared with Scotland?",
        (0, 1),
        xycoords="axes fraction",
        xytext=(0, 30),
        textcoords="offset points",
        fontsize=9,
        fontweight="bold",
        color=style.INK,
    )
    a.annotate(
        "Share of attendances seen within 4 hours, monthly: the part of each emergency "
        "department's variation explained by all the other departments, then by the\n"
        "others in its health board, and the rest, its own. (a) The median over 29 "
        "departments; (b) each department.",
        (0, 1),
        xycoords="axes fraction",
        xytext=(0, 6),
        textcoords="offset points",
        fontsize=6.5,
        color=style.INK_2,
    )
    style.source(
        fig,
        style.SOURCE_PHS + " (A&E activity, Type 1 sites). Shares are R squared "
        "from leave-one-out means; chance is the binomial variance of a monthly "
        "percentage. Analysis: results/2026-11-28-ae-pressure.",
    )
    style.save(fig, out / "shares")


def chart_network(out: Path) -> None:
    """Figure 2: which departments move together once Scotland's shared movement is removed.

    Args:
        out: The results folder (reads hospitals.csv, pairs.csv, communities.csv, seasons.csv).
    """
    import matplotlib.pyplot as plt

    from . import style

    style.use()
    hosp = read(out / "hospitals.csv")
    names = [h["hospital"] for h in hosp]
    xy = np.array([[float(h["easting"]), float(h["northing"])] for h in hosp]) / 1000
    for i in range(len(xy)):  # departments on one site, drawn side by side
        for j in range(i):
            if np.linalg.norm(xy[i] - xy[j]) < 3:
                xy[i, 0] += 9
    size = np.array([float(h["attendances_per_month"]) for h in hosp])
    links = [r for r in read(out / "pairs.csv") if r["period"] == "all" and r["link"] == "True"]
    comm = {
        r["hospital"]: int(r["community"])
        for r in read(out / "communities.csv")
        if r["period"] == "all"
    }
    groups = Counter(comm.values())
    colour = {}
    palette = iter([style.CATEGORICAL[4], style.CATEGORICAL[1]])
    for k, n in sorted(groups.items()):
        if n > 1:
            colour[k] = next(palette)
    frame = (170, 420, 590, 830)  # km: every linked department; the others are named below
    inside = [frame[0] <= x <= frame[1] and frame[2] <= y <= frame[3] for x, y in xy]
    fig = plt.figure(figsize=(style.DOUBLE, 120 * style.MM))
    a = fig.add_axes((0.0, 0.0, 0.5, 0.9))
    b = fig.add_axes((0.62, 0.22, 0.34, 0.6))
    zones = json.loads(ZONES.read_text(encoding="utf-8"))["features"]
    pts = np.array([f["geometry"]["coordinates"] for f in zones if f["geometry"]]) / 1000
    a.scatter(pts[:, 0], pts[:, 1], s=0.5, color="#d6d4cd", linewidths=0, rasterized=True)
    for r in links:
        i, j = names.index(r["a"]), names.index(r["b"])
        a.plot(
            *zip(xy[i], xy[j], strict=True),
            color=style.INK_2,
            alpha=0.75,
            linewidth=0.6 + 6 * (float(r["r"]) - 0.25),
            solid_capstyle="round",
            zorder=2,
        )
    cols = [colour.get(comm[n], "#9b9a95") for n in names]
    a.scatter(
        xy[:, 0], xy[:, 1], s=size / 60, color=cols, edgecolor="white", linewidth=0.7, zorder=3
    )
    a.set_aspect("equal")
    a.set_xlim(frame[0], frame[1])
    a.set_ylim(frame[2], frame[3])
    a.axis("off")
    spots = {  # label offsets (points) and alignment, placed by hand to clear the links
        "Royal Aberdeen Children's Hospital": ((7, 0), "left"),
        "Ninewells Hospital": ((7, 2), "left"),
        "Perth Royal Infirmary": ((-7, 3), "right"),
        "Royal Hospital for Children": ((-6, -11), "right"),
        "Royal Hospital for Children and Young People": ((6, -11), "left"),
        "University Hospital Crosshouse": ((-7, 0), "right"),
        "University Hospital Ayr": ((7, 0), "left"),
    }
    linked = {r["a"] for r in links} | {r["b"] for r in links}
    assert linked <= set(spots), linked - set(spots)
    for n in linked:
        (dx, dy), ha = spots[n]
        a.annotate(
            short(n),
            xy[names.index(n)],
            xytext=(dx, dy),
            textcoords="offset points",
            fontsize=6.5,
            ha=ha,
            va="center",
            color=style.INK,
        )
    a.text(0.0, 1.0, "a", transform=a.transAxes, fontsize=9, fontweight="bold", va="bottom")
    a.text(
        0.05,
        1.0,
        "Departments that move together once Scotland's shared\nmovement is removed",
        transform=a.transAxes,
        fontsize=8,
        fontweight="bold",
        va="bottom",
        color=style.INK,
    )
    legend_names = []
    for k in colour:
        members = [n for n in names if comm[n] == k]
        legend_names.append(
            "Children's departments and Tayside"
            if any("Children" in n for n in members)
            else " and ".join(sorted({hosp[names.index(n)]["board"] for n in members}))
        )
    handles = [
        plt.Line2D([], [], marker="o", linestyle="", color=c, markersize=5)
        for c in [*colour.values(), "#9b9a95"]
    ]
    a.legend(
        handles,
        [*legend_names, "No partner"],
        loc="upper left",
        bbox_to_anchor=(0.0, 0.97),
        fontsize=6.5,
        handletextpad=0.2,
    )
    outside = [short(n) for n, ok in zip(names, inside, strict=True) if not ok]
    a.text(
        0.0,
        0.80,
        "Line: a significant correlation of what is\nleft (false discovery rate "
        "5%), thicker\nwhen stronger. Dot: size by attendances.",
        transform=a.transAxes,
        fontsize=6,
        color=style.INK_3,
        va="top",
    )

    s = read(out / "seasons.csv")
    months = [int(r["month"]) for r in s]
    order = [*range(7, 13), *range(1, 7)]  # July to June: winter in the middle
    x = range(12)
    for key, colour_, text in (
        ("children", style.CATEGORICAL[4], "Children's departments (3)"),
        ("adults", style.INK_2, "Other departments (26)"),
    ):
        v = [float(s[months.index(m)][key]) for m in order]
        b.plot(x, v, color=colour_, marker="o", markersize=3)
        b.annotate(
            text,
            (11, v[-1]),
            xytext=(4, 0),
            textcoords="offset points",
            fontsize=6.5,
            va="center",
            color=colour_,
        )
    b.axhline(0, color=style.INK_3, linewidth=0.6)
    b.set_xticks(x, ["J", "A", "S", "O", "N", "D", "J", "F", "M", "A", "M", "J"])
    b.set_ylabel("Seen within 4 hours, against\nthe department's average (points)")
    b.set_title("Children's departments have their winter earlier", fontsize=8)
    style.panel(b, "b")
    b.set_xlabel("Calendar month, July to June (mean of 2011-2026)")
    style.source(
        fig,
        style.SOURCE_PHS + " (A&E activity, Type 1 sites, July 2011 to June 2026). "
        "Positions: hospital postcode's data zone (SIMD 2020v2 look-up); departments "
        "on one site drawn side by side. Outside the map, none with a partner: "
        + ", ".join(outside)
        + ". The children's pattern was found after the "
        "first run: exploratory. Analysis: results/2026-11-28-ae-pressure.",
    )
    style.save(fig, out / "network")


def write(path: Path, rows: list[dict]) -> None:
    """Write rows as CSV with a header from the union of their keys, in first-seen order.

    Args:
        path: The file.
        rows: The rows.
    """
    keys = list(dict.fromkeys(k for r in rows for k in r))
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=keys, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def main() -> None:
    """Run the analysis into the given folder (default results/2026-11-28-ae-pressure)."""
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    out = Path(args[0] if args else "results/2026-11-28-ae-pressure")
    if "--figures-only" not in sys.argv:
        run(out)
    chart_shares(out)
    chart_network(out)
    print("written to", out)


if __name__ == "__main__":
    main()
