// Tests against the real data file, so the text and charts are checked with the numbers shipped.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dotInterval, dumbbell, groupedBars, lineChart } from "../js/charts.js";
import { daysIn, facts, perDay, shareOf } from "../js/facts.js";
import {
  aeChart,
  ageChart,
  councilChart,
  medicineChart,
  shareColour,
  tables,
} from "../js/scenes.js";
import { COLOURS } from "../js/charts.js";

const story = JSON.parse(readFileSync(new URL("../data/story.json", import.meta.url), "utf8"));

describe("facts", () => {
  const f = facts(story);

  it("fills every fact the page asks for", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const asked = [...html.matchAll(/data-fact="([^"]+)"/g)].map((m) => m[1]);
    expect(asked.length).toBeGreaterThan(20);
    for (const name of asked) {
      expect(f[name], name).toBeDefined();
      if (name !== "inArea") expect(f[name], name).toBeTruthy(); // inArea is empty for Scotland
    }
  });

  it("quotes the A&E gap from the data", () => {
    const { quintiles, years } = story.ae;
    const last = years.length - 1;
    expect(f.aeQ1Latest).toBe(Math.round(quintiles[0].rate[last]).toLocaleString("en-GB"));
    expect(Number(f.aeRatioMin)).toBeGreaterThan(1.5);
  });

  it("quotes injury death totals from unrounded values", () => {
    const d = story.injury_ages.deaths;
    expect(f.fallsDeaths).toBe(d.falls_total.toLocaleString("en-GB"));
    const bandSum = d.falls.reduce((a, b) => a + b, 0);
    expect(Math.abs(bandSum - d.falls_total)).toBeLessThanOrEqual(d.falls.length / 2);
  });

  it("counts days in calendar and financial years", () => {
    expect(daysIn("2024")).toBe(366);
    expect(daysIn("2025")).toBe(365);
    expect(daysIn("2023/24")).toBe(366); // includes 29 February 2024
    expect(daysIn("2024/25")).toBe(365);
    expect(daysIn("June 2025 to May 2026")).toBe(365);
    expect(perDay({ value: 732, period: "2024" })).toBe(2);
  });

  it("computes shares by age band", () => {
    expect(shareOf(["a", "b", "c"], [1, 1, 2], ["c"])).toBe(0.5);
    expect(shareOf(["a"], [0], ["a"])).toBe(0);
  });

  it("names the council extremes", () => {
    const rates = story.councils.councils.map((c) => c.rate);
    expect(Number(f.councilHighRate)).toBeCloseTo(Math.max(...rates), 1);
    expect(Number(f.councilLowRate)).toBeCloseTo(Math.min(...rates), 1);
  });
});

describe("charts", () => {
  const count = (svg, re) => (svg.match(re) || []).length;

  it("draws one point per quintile and year, each with a tooltip", () => {
    const svg = lineChart(aeChart(story));
    expect(count(svg, /<circle /g)).toBe(5 * story.ae.years.length);
    expect(count(svg, /data-tip=/g)).toBe(5 * story.ae.years.length);
    expect(svg).toContain("1 most deprived");
    expect(svg).not.toContain("NaN");
  });

  it("draws two bars per age band", () => {
    const svg = groupedBars(ageChart(story));
    expect(count(svg, /class="bar /g)).toBe(2 * story.injury_ages.bands.length);
    expect(svg).not.toContain("NaN");
  });

  it("draws every council, highest first, escaping names", () => {
    const opts = councilChart(story);
    expect(opts.rows).toHaveLength(32);
    expect(opts.rows[0].value).toBeGreaterThanOrEqual(opts.rows[31].value);
    const svg = dotInterval(opts);
    expect(count(svg, /<circle /g)).toBe(32);
    expect(svg).not.toContain("NaN");
  });

  it("draws two dots per medicine group", () => {
    const svg = dumbbell(medicineChart(story));
    expect(count(svg, /data-tip=/g)).toBe(2 * story.medicines.chapters.length);
  });
});

describe("scenes", () => {
  it("bins council deprivation shares into the ramp", () => {
    expect(shareColour(0.45)).toBe(COLOURS.quintile[0]);
    expect(shareColour(0.35)).toBe(COLOURS.quintile[1]);
    expect(shareColour(0.1)).toBe(COLOURS.quintile[3]);
    expect(shareColour(0)).toBe(COLOURS.quintile[4]);
  });

  it("builds a table for every chart", () => {
    const t = tables(story);
    for (const key of ["ae", "ages", "councils", "medicines"]) expect(t[key]).toContain("<table>");
    expect((t.councils.match(/<tr>/g) || []).length).toBe(33);
  });
});

describe("annotations", () => {
  it("draws a labelled bracket when a note is given", () => {
    const opts = aeChart(story);
    const last = story.ae.years.length - 1;
    const svg = lineChart({
      ...opts,
      note: { at: last, from: opts.series[0].values[last], to: opts.series[4].values[last], text: "twice" },
    });
    expect(svg).toContain('class="annotation"');
    expect(svg).toContain(">twice<");
  });
});

describe("chart sizes", () => {
  it("fills a requested height", () => {
    const svg = dumbbell({ ...medicineChart(story), height: 600, values: true });
    expect(svg).toContain('viewBox="0 0 640 600"');
    expect(svg).toContain('class="value-label"');
    expect(lineChart({ ...aeChart(story), height: 560 })).toContain('viewBox="0 0 640 560"');
  });
});

describe("ratio chart", () => {
  it("starts its value axis at 1.0 (no gap)", async () => {
    const { ratioChart } = await import("../js/scenes.js");
    const svg = lineChart(ratioChart(story));
    expect(svg).toContain(">1.0<");
    expect(svg).not.toContain(">0.5<");
    expect(svg).not.toContain("NaN");
  });
});

describe("headline facts", async () => {
  const { aboveBelow, trendFacts } = await import("../js/facts.js");
  const { equalCountBreaks, binColour } = await import("../js/stage.js");

  it("count councils clearly above and below Scotland, with their deprivation", () => {
    const f = aboveBelow(story.councils.councils);
    expect(f.aboveCount).toBe("8");
    expect(f.belowCount).toBe("14");
    expect(Number.parseInt(f.aboveQ1)).toBeGreaterThan(Number.parseInt(f.belowQ1));
  });

  it("describe the rise and fall of poisoning deaths", () => {
    const f = trendFacts(story.death_trend);
    expect(f.poisonFirst).toBe("663");
    expect(f.poisonPeak).toBe("1,373");
    expect(f.poisonPeakYear).toBe("2020");
    expect(f.fallsLast).toBe("1,290");
  });

  it("split the councils into bands of about equal size", () => {
    const rates = story.councils.councils.map((c) => c.rate);
    const breaks = equalCountBreaks(rates, 5);
    expect(breaks).toHaveLength(4);
    const colours = ["a", "b", "c", "d", "e"];
    const counts = {};
    for (const r of rates) counts[binColour(r, breaks, colours)] = (counts[binColour(r, breaks, colours)] ?? 0) + 1;
    for (const c of colours) expect(counts[c]).toBeGreaterThanOrEqual(5);
  });
});

describe("access to care", async () => {
  const { accessFacts } = await import("../js/facts.js");
  const { gpChart, longWaitsChart, waitsChart } = await import("../js/scenes.js");
  const a = story.access;

  it("quotes the emergency department waits from the data", () => {
    const f = accessFacts(a);
    expect(f.waitsFirstYear).toBe("2008");
    expect(f.waitsFirst).toBe("97.6%");
    expect(f.waitsLast).toBe("65.0%");
    expect(f.waitsTarget).toBe("95%");
    // "already falling before the pandemic": 2019 below 2008 and above the latest year
    const i = a.waits.years.indexOf(2019);
    expect(a.waits.within_4h[i]).toBeLessThan(a.waits.within_4h[0]);
    expect(a.waits.within_4h[i]).toBeGreaterThan(a.waits.within_4h.at(-1));
    // "the longest waits grew fastest": 12-hour waits grew by a larger factor than 8-hour waits
    const growth = (xs) => xs.at(-1) / xs[0];
    expect(growth(a.waits.over_12h)).toBeGreaterThan(growth(a.waits.over_8h));
  });

  it("describes GPs per patient as the data has them", () => {
    const f = accessFacts(a);
    const [q1, q5] = [a.gp.quintiles[0], a.gp.quintiles[4]];
    // "about as many GPs per patient": headcounts within 5% of each other
    expect(Math.abs(q1.headcount_per_10000 / q5.headcount_per_10000 - 1)).toBeLessThan(0.05);
    // "fewer sessions": less full-time equivalent per patient in the most deprived fifth
    expect(q1.wte_per_10000).toBeLessThan(q5.wte_per_10000);
    expect(f.gpWteGap).toBe("13%");
    // the ratios, as saved in results/2026-11-15-access/gp_ratios.csv
    expect([f.gpQ1PerGp, f.gpQ5PerGp, f.gpQ1PerWte, f.gpQ5PerWte]).toEqual(["1,293", "1,264", "1,810", "1,575"]);
    // the denominators reproduce NES's own board rates
    expect(a.gp.board_check_max_difference).toBeLessThan(0.3);
  });

  it("draws the new charts", () => {
    expect(lineChart(waitsChart(story))).toContain("95% standard");
    expect(lineChart(longWaitsChart(story))).toContain("Over 12 hours");
    const gp = groupedBars(gpChart(story));
    expect(gp).toContain("per 10,000 patients");
    expect(gp).not.toContain("a year");
  });
});

it("works out the GP hours scenarios as saved", async () => {
  // results/2026-11-15-access/gp_scenarios.csv
  const { gpWhatIf } = await import("../js/scenes.js");
  const base = gpWhatIf(story, 0);
  const now = gpWhatIf(story, base.recorded);
  expect(now.extraWte).toBeCloseTo(0, 9);
  expect(Math.round(now.patientsPerWte)).toBe(1810);
  const q5 = gpWhatIf(story, base.q5Mean);
  expect(q5.extraWte).toBeCloseTo(101.7, 1);
  expect(Math.round(q5.extraSessions)).toBe(814);
  expect(q5.wtePer10000).toBeCloseTo(6.21, 2);
  expect(q5.gap).toBeCloseTo(0.0226, 4);
  const equal = gpWhatIf(story, base.equalMean);
  expect(equal.extraWte).toBeCloseTo(123.1, 1);
  expect(Math.round(equal.extraSessions)).toBe(985);
  expect(equal.gap).toBeCloseTo(0, 9);
  expect(Math.round(equal.patientsPerWte)).toBe(1575);
  // the drums: both fifths move; the drum is every GP full-time (= GPs per 10,000)
  const { gpDrums, gpDrumChart } = await import("../js/scenes.js");
  const { drumChart } = await import("../js/charts.js");
  const q = story.access.gp.quintiles;
  const allFull = gpDrums(story, { q1: 1, q5: 1 });
  expect(allFull.q1.capacity).toBeCloseTo(q[0].headcount_per_10000, 2);
  expect(allFull.q5.capacity).toBeCloseTo(q[4].headcount_per_10000, 2);
  expect(allFull.q1.level).toBeCloseTo(allFull.q1.capacity, 9);
  const asNow = gpDrums(story, { q1: allFull.q1.recorded, q5: allFull.q5.recorded });
  expect(asNow.q1.level).toBeCloseTo(q[0].wte_per_10000, 2);
  expect(asNow.q5.level).toBeCloseTo(q[4].wte_per_10000, 2);
  expect(asNow.gap).toBeCloseTo(1 - 5.524121 / 6.349449, 4);
  expect(Math.round(100 * asNow.q1.full)).toBe(71);
  expect(Math.round(100 * asNow.q5.full)).toBe(80);
  // the least deprived fifth moves too
  expect(gpDrums(story, { q1: allFull.q1.recorded, q5: 0.6 }).q5.level).toBeLessThan(asNow.q5.level);
  const svg = drumChart(gpDrumChart(story, { q1: allFull.q1.recorded, q5: allFull.q5.recorded }));
  expect(svg).toContain("5.5 of 7.7");
  expect(svg).toContain("6.4 of 7.9");
  expect(svg).toContain("71% full");
});

it("draws the 95% standard as a line with no points to hover", async () => {
  const { waitsChart } = await import("../js/scenes.js");
  const svg = lineChart(waitsChart(story));
  expect(svg).not.toContain("95% standard, 20");
  expect(svg).toContain("Seen within 4 hours, 2008");
});

describe("A&E pressure: shared or local", async () => {
  const { pressureFacts } = await import("../js/facts.js");
  const { pressureChart, seasonsChart } = await import("../js/scenes.js");
  const { stackedBars } = await import("../js/charts.js");
  const p = story.pressure;
  const f = pressureFacts(p);
  const colours = { national: "#22d3ee", board: "#6a4fd0", own: "#b9a3fc", chance: "#3a3f52" };

  it("quotes the shares as saved in results/2026-11-28-ae-pressure/summary.csv", () => {
    expect([f.pressureLevelNational, f.pressureNational, f.pressureBoard, f.pressureOwn]).toEqual(["91%", "19%", "2%", "67%"]);
    expect([f.pressureNationalLow, f.pressureNationalHigh]).toEqual(["11%", "26%"]);
    expect(f.pressureDepartments).toBe("29");
  });

  it("says what the text says: levels mostly national, changes mostly own", () => {
    const [levels, changes] = p.rows;
    expect(levels.national).toBeGreaterThan(0.85);
    expect(changes.own - changes.chance).toBeGreaterThan(2 * changes.national);
    // neighbours across a board boundary do not move together; within a board, a little
    expect(p.near_other_board_r).toBeLessThan(0);
    expect(p.near_same_board_r).toBeGreaterThan(p.near_other_board_r);
  });

  it("describes the children's winter as the data has it", () => {
    const s = p.seasons;
    const worst = (xs, n) => [...xs.keys()].sort((a, b) => xs[a] - xs[b]).slice(0, n).map((i) => s.months[i]);
    expect(worst(s.children, 2).sort((a, b) => a - b)).toEqual([11, 12]); // November and December
    expect(s.children[s.months.indexOf(1)]).toBeGreaterThan(0); // recovering in January
    expect(worst(s.others, 3).sort((a, b) => a - b)).toEqual([1, 2, 12]); // December to February
    expect([f.childrenKmMin, f.childrenKmMax, f.childrenR, f.pressureLinks, f.pressurePairs])
      .toEqual(["76", "198", "0.44", "9", "406"]);
  });

  it("draws both charts with every part labelled", () => {
    const bars = stackedBars(pressureChart(story, colours));
    for (const t of ["Shared with Scotland", "Its own", "91%", "Month to month, 2011-2026"]) expect(bars).toContain(t);
    const line = lineChart(seasonsChart(story, { children: "#22d3ee", others: "#b9a3fc", zero: "#3a3f52" }));
    expect(line).toContain("Children&#39;s (3)"); // escaped in the markup
    expect(line).toContain("Nov");
    expect(tables(story).pressure).toContain("Shared with Scotland");
  });
});
