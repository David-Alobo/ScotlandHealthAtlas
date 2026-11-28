# A&E pressure: national, board or local? (28 November 2026)

Made with `uv run python -m atlas.ae_pressure results/2026-11-28-ae-pressure` (code:
`src/atlas/ae_pressure.py`, tests: `tests/test_ae_pressure.py`; about 3 minutes). Figures only:
add `--figures-only`. Random draws use the fixed seed 20261128.

**Question.** When one emergency department is under pressure, are the others, and its neighbours,
under pressure at the same time? If departments' waits rise and fall together across Scotland, the
causes act nationally (and moving patients between hospitals moves the queue); if with their health
board, at board level; if on their own, locally.

**Data.** Share of attendances seen within 4 hours ("All" category), monthly, at the 29 emergency
departments (Type 1) with every month from July 2011 to June 2026 (180 months), from the
competition's A&E activity file. Departments that opened or closed in that time are left out
(Queen Margaret, Stirling, Stobhill, New Victoria, West Glasgow, the Balfour). Queen Elizabeth
University Hospital's May 2015 is in two rows (added together); its months before May 2015 are the
Southern General's. Positions: the hospital postcode's data zone (SIMD 2020v2 look-up) and a point
inside it (British National Grid).

## Files

| File | What |
|---|---|
| `hospitals.csv` | The 29 departments: board, postcode, position, mean attendances a month, share within 4 hours in 2025 |
| `shares.csv` | Per period, scale (levels or month-to-month changes) and department: national, board and own shares of variance; chance share (changes) |
| `summary.csv` | Medians over departments, with 95% block-bootstrap intervals for changes; attendance-weighted national share; chance; own beyond chance; the same for the 22 departments with 2,000+ attendances a month |
| `robustness.csv` | Median shares (changes) with the national signal as the median of the others, as their attendance-weighted mean, and on the logit scale |
| `pairs.csv` | Every pair of departments per period: same board, distance, correlation of local changes, effective n, p, q, link |
| `tests.csv` | Board and distance permutation tests, near pairs, number of links, lag-1 autocorrelation, children's departments (exploratory), Louvain communities |
| `communities.csv` | Modal Louvain community of each department per period |
| `seasons.csv` | Share within 4 hours by calendar month against each department's own mean: children's departments and the others |
| `shares.pdf/.svg/.png` | Figure 1: national, board and own shares (a: medians; b: each department) |
| `network.pdf/.svg/.png` | Figure 2: (a) map of departments linked once the national part is removed; (b) calendar-month profile |

## Method

1. **National, board or own.** For each department, R squared of its series on the mean of all
   other departments (national), the extra R squared from the mean of the other departments in its
   board after removing the national part from that mean (board), and the rest (own). Leave-one-out
   means, so a department never explains itself. Five departments are the only one in their board
   (board share not defined). Done on levels (department mean removed: trend and season included)
   and on month-to-month changes (trend removed). Intervals for the medians on changes: circular
   moving-block bootstrap of months, blocks of 12, 1,000 resamples. Levels are described without
   intervals because their trends are not stationary.
2. **Chance.** A monthly percentage from n attendances varies by p(1 - p)/n from chance alone;
   a change adds two months' worth. The chance share is that expected variance over the observed
   variance of the changes. Patients are not independent, so this is a floor for noise.
3. **Local network.** Each department's changes after regressing out the leave-one-out national
   mean; correlations between all 406 pairs; significance by Fisher z with Bartlett's effective
   sample size from each series' lag-1 autocorrelation, then Benjamini-Hochberg at 5%. Permutation
   tests (10,000): board labels shuffled (is the local r higher within boards?) and positions
   shuffled (Mantel: does local r fall with distance?). Louvain communities on the significant
   positive links, weighted by r, over 200 seeds.

## Results

**Levels: mostly national.** Over 2011-2026 a median 91% of a department's variation in level is
shared with the rest of Scotland (board 1%, own 8%): the long fall in the share seen within 4
hours, and the winters, are national. Before March 2020 the split was more even (national 45%,
board 7%, own 43%); from March 2020 national is 86%.

**Month-to-month changes: mostly each department's own.**

| Period | National | Board | Own | of which chance | Own beyond chance |
|---|---|---|---|---|---|
| 2011-2026 | 18.7% [10.5, 25.8] | 2.1% [1.1, 4.4] | 73.5% [66.5, 86.3] | 6.5% | 66.7% |
| Before March 2020 | 16.4% [7.4, 29.5] | 2.7% [1.5, 5.3] | 80.1% [63.0, 87.8] | 7.6% | 66.9% |
| From March 2020 | 15.7% [10.3, 30.9] | 2.3% [1.1, 5.2] | 76.5% [62.9, 85.4] | 8.7% | 62.7% |

Medians over departments (board and own over the 24 with a board partner); 95% block-bootstrap
intervals. The medians of the parts need not add to 100%. In the 22 departments with 2,000 or more
attendances a month the national share is 23.8% and own beyond chance 68.1% (2011-2026). The
national share was 14-25% in every robustness variant. Large city departments share most with
Scotland (Royal Alexandra 45%, St John's 41%, Hairmyres 37%, Monklands 36%); small rural ones
least, and a large part of their variation is chance (Galloway Community 50%, Western Isles 41%).

**Boards matter a little; distance does not.** Once the national part is removed, pairs in the same
board are more correlated than pairs in different boards (mean r higher by 0.086; permutation
p = 0.0011; 28 same-board pairs), but correlation does not fall with distance (Spearman -0.02,
Mantel p = 0.29). Among the 65 pairs less than 50 km apart, same-board pairs average r = 0.067
(19 pairs) and pairs in different boards r = -0.035 (46 pairs): neighbours across a board boundary,
such as Glasgow and Lanarkshire, do not move together. Only 9 of the 406 pairs are significantly
linked (q < 0.05) over 2011-2026, 2 before March 2020 and 4 from March 2020.

**Children's departments share their own movement (exploratory).** The links found are
Ayr-Crosshouse, Ninewells-Perth and seven among the three children's departments (Glasgow,
Edinburgh, Aberdeen) and the two Tayside departments, 76-198 km apart and in four boards. This pattern was seen after
the first run, so the test that follows is exploratory: the mean local r among the three children's
departments is 0.44 against -0.03 for all other pairs (random sets of three: p = 0.0003; before
March 2020 0.16, p = 0.017; from March 2020 0.48, p = 0.0008). The other children's departments
explain a further 17-32% of each one's month-to-month changes beyond the national part. Their
seasons differ (`seasons.csv`): children's departments are worst in November and December (-1.9
and -2.3 points against their own mean) and recover in January (+0.4); the others are worst from
December to February (-2.0, -2.1, -1.2). Louvain finds two communities (children's departments
with Ninewells and Perth; Ayr with Crosshouse) in every one of 200 seeds; their agreement with the
boards is low (adjusted Rand index 0.07).

## Cautions

- Monthly data: shared bad weeks or nights inside a month are not seen, and diversion decisions are
  made by the hour.
- Shares are associations, not causes. "National" is what departments have in common in a month;
  a national cause that reaches departments at different times counts partly as "own".
- The national mean is unweighted, so the eight departments of Glasgow and Lanarkshire carry weight
  in it; the weighted and median variants give similar shares.
- Ninewells and Perth joining the children's group is not explained here. An earlier childhood
  winter (for example respiratory viruses in young children) fits the calendar profile but is a
  reading, not a finding: the file has no ages or diagnoses by department.
- Queen Elizabeth University Hospital's 2015 move counts as a local shock in its series.
