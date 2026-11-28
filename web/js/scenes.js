// Turn story.json into the chart options and the tables behind each chart (no DOM).

import { COLOURS } from "./charts.js";
import { escapeXml as esc, formatNum, pct } from "./format.js";

const QUINTILE_NAMES = ["1 most deprived", "2", "3", "4", "5 least deprived"];

/** Colour for a council by the share of its people in the most deprived fifth. */
export function shareColour(share) {
  const bins = [0.4, 0.3, 0.2, 0.1]; // 40%+ darkest
  const i = bins.findIndex((b) => share >= b);
  return COLOURS.quintile[i === -1 ? 4 : i];
}

export const SHARE_LEGEND = [
  ["40% or more", COLOURS.quintile[0]],
  ["30-40%", COLOURS.quintile[1]],
  ["20-30%", COLOURS.quintile[2]],
  ["10-20%", COLOURS.quintile[3]],
  ["under 10%", COLOURS.quintile[4]],
];

export function aeChart(story, palette = COLOURS.quintile) {
  const { years, quintiles } = story.ae;
  return {
    years,
    series: quintiles.map((q, i) => ({
      label: QUINTILE_NAMES[i],
      values: q.rate,
      colour: palette[i],
    })),
    yLabel: "A&E attendances per 1,000 people",
    label: "A&E attendances per 1,000 people by deprivation quintile, standardised for age and sex",
  };
}

export function ageChart(story, dataset = "deaths", colours = COLOURS) {
  const a = story.injury_ages;
  const d = a[dataset];
  return {
    bands: a.bands,
    groups: [
      { key: "falls", label: "Falls", values: d.falls, colour: colours.falls },
      { key: "poisoning", label: "Poisoning", values: d.poisoning, colour: colours.poisoning },
    ],
    yLabel: dataset === "deaths" ? "Deaths a year" : "Admissions a year",
    xLabel: "Age (years)",
    label: `Unintentional injury ${dataset} a year by age, falls and poisoning, ${d.period}`,
  };
}

export function councilChart(story) {
  const c = story.councils;
  const rows = [...c.councils]
    .sort((a, b) => b.rate - a.rate)
    .map((r) => ({
      label: r.council,
      value: r.rate,
      lower: r.lower,
      upper: r.upper,
      colour: shareColour(r.share_q1),
      tip:
        `${r.council}: ${formatNum(r.rate, 1)} per 100,000 a year ` +
        `(95% interval ${formatNum(r.lower, 1)} to ${formatNum(r.upper, 1)}); ` +
        `${pct(r.share_q1, 0)} of people in the most deprived fifth`,
    }));
  return {
    rows,
    reference: { value: c.scotland, label: `Scotland ${formatNum(c.scotland, 1)}` },
    xLabel: "Poisoning deaths per 100,000 people a year (age-sex standardised)",
    label: `Poisoning death rates by council area, ${c.period}`,
  };
}

export function medicineChart(story) {
  return {
    rows: story.medicines.chapters.map((c) => ({ label: c.chapter, a: c.q1, b: c.q5 })),
    aLabel: "Most deprived fifth",
    bLabel: "Least deprived fifth",
    aColour: COLOURS.quintile[0],
    bColour: COLOURS.quintile[4],
    xLabel: "Share of items dispensed",
    label: "Share of items by medicine group, most and least deprived fifth of areas",
  };
}

/** Emergency departments: the share seen within 4 hours, against the 95% standard. */
export function waitsChart(story, colours = { line: COLOURS.quintile[2], target: COLOURS.ink3 }) {
  const w = story.access.waits;
  return {
    years: w.years,
    series: [
      { label: "Seen within 4 hours", values: w.within_4h.map((v) => 100 * v), colour: colours.line },
      { label: "95% standard", values: w.years.map(() => 100 * w.target), colour: colours.target, marks: false },
    ],
    yLabel: "Share of attendances (%)",
    fmt: (v) => `${formatNum(v, 1)}%`,
    yMin: 50, // the axis starts at 50%: every year is above 60%
    label: "Share of emergency department attendances seen within 4 hours, Scotland, by year",
  };
}

/** Emergency departments: the share waiting more than 8 and more than 12 hours. */
export function longWaitsChart(story, colours = { over8: COLOURS.quintile[3], over12: COLOURS.quintile[0] }) {
  const w = story.access.waits;
  return {
    years: w.years,
    series: [
      { label: "Over 8 hours", values: w.over_8h.map((v) => 100 * v), colour: colours.over8 },
      { label: "Over 12 hours", values: w.over_12h.map((v) => 100 * v), colour: colours.over12 },
    ],
    yLabel: "Share of attendances (%)",
    fmt: (v) => `${formatNum(v, 1)}%`,
    label: "Share of emergency department attendances waiting more than 8 and more than 12 hours, Scotland, by year",
  };
}

/** GPs per 10,000 registered patients by the deprivation fifth of the practice's area. */
export function gpChart(story, colours = { head: COLOURS.quintile[3], wte: COLOURS.quintile[0] }) {
  const q = story.access.gp.quintiles;
  return {
    bands: ["Most deprived", "2", "3", "4", "Least deprived"],
    groups: [
      { key: "head", label: "GPs", values: q.map((r) => r.headcount_per_10000), colour: colours.head },
      { key: "wte", label: "Full-time equivalent", values: q.map((r) => r.wte_per_10000), colour: colours.wte },
    ],
    yLabel: "Per 10,000 patients",
    xLabel: "Deprivation fifth of the practice's area",
    fmt: (v) => formatNum(v, 1),
    unit: " per 10,000 patients",
    label: `GPs and their full-time equivalent per 10,000 registered patients, by deprivation fifth of the practice's area, ${story.access.gp.date}`,
  };
}

/**
 * "What if?": GP time per patient in the most deprived fifth if its GPs averaged `mean` of a
 * full-time post (1 = 8 sessions a week), with the number of GPs held. Arithmetic, not a forecast.
 */
export function gpWhatIf(story, mean) {
  const q = story.access.gp.quintiles;
  const [q1, q5] = [q[0], q[q.length - 1]];
  const wte = mean * q1.gp_headcount;
  const extra = wte - q1.gp_wte;
  const target = q5.gp_wte / q5.patients; // full-time GPs per patient in the least deprived fifth
  return {
    mean,
    recorded: q1.gp_wte / q1.gp_headcount,
    q5Mean: q5.gp_wte / q5.gp_headcount,
    equalMean: (target * q1.patients) / q1.gp_headcount, // the mean that matches the least deprived
    wtePer10000: (1e4 * wte) / q1.patients,
    q5Per10000: 1e4 * target,
    patientsPerWte: q1.patients / wte,
    extraWte: extra,
    extraSessions: 8 * extra,
    gap: 1 - wte / (target * q1.patients),
  };
}

/**
 * The drums: for the most and least deprived fifths, GP time per 10,000 patients if every GP worked
 * full-time (the drum) and with GPs averaging `means.q1` and `means.q5` of a full-time post (the
 * water). The number of GPs is held. Arithmetic, not a forecast.
 */
export function gpDrums(story, means) {
  const q = story.access.gp.quintiles;
  const recorded = (r) => r.gp_wte / r.gp_headcount;
  const fifth = (r, mean) => {
    const wte = mean * r.gp_headcount;
    return {
      mean,
      recorded: recorded(r),
      capacity: (1e4 * r.gp_headcount) / r.patients, // every GP full-time
      level: (1e4 * wte) / r.patients,
      full: mean,
      patientsPerWte: r.patients / wte,
      extraWte: wte - r.gp_wte,
      extraSessions: 8 * (wte - r.gp_wte),
    };
  };
  const [q1, q5] = [fifth(q[0], means.q1), fifth(q[q.length - 1], means.q5)];
  return { q1, q5, gap: 1 - q1.level / q5.level };
}

/** The drums as a chart. */
export function gpDrumChart(story, means, colours = { q1: COLOURS.quintile[0], q5: COLOURS.quintile[3] }) {
  const d = gpDrums(story, means);
  const f1 = (v) => formatNum(Math.round(v * 100) / 100, 1); // as the saved tables round (6.35 -> 6.4)
  const tip = (name, x) =>
    `${name}: ${f1(x.level)} full-time GPs per 10,000 patients, ${Math.round(100 * x.full)}% of the ` +
    `${f1(x.capacity)} if every GP worked full-time; one full-time GP per ${formatNum(x.patientsPerWte)} patients`;
  return {
    drums: [
      { name: "Most deprived fifth", capacity: d.q1.capacity, level: d.q1.level, colour: colours.q1, tip: tip("Most deprived fifth", d.q1) },
      { name: "Least deprived fifth", capacity: d.q5.capacity, level: d.q5.level, colour: colours.q5, tip: tip("Least deprived fifth", d.q5) },
    ],
    max: 9,
    fmt: f1,
    label: "GP time per 10,000 patients in the most and least deprived fifths: the drum if every GP worked full-time, the water as set",
  };
}

/** The "what if?" chart: full-time GPs per 10,000 patients by fifth, the most deprived as set. */
export function gpWhatIfChart(story, mean, colours = { set: COLOURS.quintile[0], rest: COLOURS.quintile[3] }) {
  const q = story.access.gp.quintiles;
  const w = gpWhatIf(story, mean);
  const [q1, q5] = [q[0], q[q.length - 1]];
  // two places, before and after: the least deprived fifth does not change, so it is the yardstick
  return {
    bands: ["Most deprived fifth", "Least deprived fifth"],
    groups: [
      { key: "now", label: "As now", values: [q1.wte_per_10000, q5.wte_per_10000], colour: colours.rest },
      { key: "set", label: "With the sessions set", values: [w.wtePer10000, q5.wte_per_10000], colour: colours.set },
    ],
    yLabel: "Full-time GPs per 10,000 patients",
    xLabel: "Area of the practice",
    fmt: (v) => formatNum(Math.round(v * 100) / 100, 1),
    unit: " per 10,000 patients",
    labels: true,
    yMax: 8, // fixed, so the bar moves against a still scale (the slider's top gives 6.96)
    label: "Full-time GPs per 10,000 patients in the most and least deprived fifths, as now and with the most deprived fifth's GP sessions as set",
  };
}

const PRESSURE_ROWS = {
  levels: "Level, 2011-2026",
  changes: "Month to month, 2011-2026",
  before: "Month to month, to Feb 2020",
  since: "Month to month, from Mar 2020",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A&E pressure: of each emergency department's ups and downs in the share seen within 4 hours, the
 * median part shared with Scotland, with its health board, its own, and (month to month) chance.
 * The medians of the parts need not add to 100%; the bars show them as they are.
 */
export function pressureChart(story, colours) {
  const p = story.pressure;
  return {
    rows: p.rows.map((r) => ({
      label: PRESSURE_ROWS[r.key],
      parts: [
        { key: "national", value: r.national },
        { key: "board", value: r.board },
        { key: "own", value: r.chance === null ? r.own : r.own - r.chance },
        { key: "chance", value: r.chance ?? 0 },
      ],
    })),
    legend: [
      { key: "national", label: "Shared with Scotland", colour: colours.national, ink: colours.nationalInk },
      { key: "board", label: "Shared with its health board", colour: colours.board, ink: colours.boardInk },
      { key: "own", label: "Its own", colour: colours.own, ink: colours.ownInk },
      { key: "chance", label: "Chance (small numbers)", colour: colours.chance, ink: colours.chanceInk },
    ],
    label:
      `Share of each emergency department's variation in waits shared with Scotland, with its health ` +
      `board, or its own: medians over ${p.departments} departments, ${p.period}`,
  };
}

/** The children's winter: share seen within 4 hours against each department's average, by month. */
export function seasonsChart(story, colours) {
  const s = story.pressure.seasons;
  // ticks and tooltips: the unit (points) is in the axis title, so the ticks stay short
  const signed = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${formatNum(Math.abs(v), 1)}`;
  return {
    years: s.months.map((m) => MONTHS[m - 1]),
    series: [
      { label: `Children's (${s.children_departments})`, values: s.children, colour: colours.children },
      { label: `Others (${s.other_departments})`, values: s.others, colour: colours.others },
      { label: "Own average", values: s.months.map(() => 0), colour: colours.zero, marks: false },
    ],
    yLabel: "Seen within 4 hours, against average (points)",
    fmt: signed,
    yMin: -3, // every month lies between -3 and +3 points: the axis covers all of them
    yMax: 3,
    ticks: 6, // one tick per point
    label:
      "Share of attendances seen within 4 hours by calendar month, July to June, against each " +
      "department's own average: children's emergency departments and the others, 2011-2026",
  };
}

/** An HTML table: head is a list of column names, rows a list of lists of cell text. */
export function table(head, rows) {
  const th = head.map((h) => `<th scope="col">${esc(h)}</th>`).join("");
  const body = rows
    .map((r) => `<tr>${r.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join("")}</tr>`)
    .join("");
  return `<table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`;
}

export function tables(story) {
  const ae = story.ae;
  const a = story.injury_ages;
  return {
    ae: table(
      ["Year", ...QUINTILE_NAMES],
      ae.years.map((y, i) => [y, ...ae.quintiles.map((q) => formatNum(q.rate[i]))]),
    ),
    ages: table(
      ["Age", "Falls deaths", "Poisoning deaths", "Falls admissions", "Poisoning admissions"],
      a.bands.map((b, i) => [
        b,
        formatNum(a.deaths.falls[i]),
        formatNum(a.deaths.poisoning[i]),
        formatNum(a.admissions.falls[i]),
        formatNum(a.admissions.poisoning[i]),
      ]),
    ),
    councils: table(
      ["Council", "Rate per 100,000", "95% interval", "In most deprived fifth"],
      [...story.councils.councils]
        .sort((x, y) => y.rate - x.rate)
        .map((c) => [
          c.council,
          formatNum(c.rate, 1),
          `${formatNum(c.lower, 1)} to ${formatNum(c.upper, 1)}`,
          pct(c.share_q1, 0),
        ]),
    ),
    medicines: table(
      ["Medicine group", "Most deprived fifth", "Least deprived fifth"],
      story.medicines.chapters.map((c) => [c.chapter, pct(c.q1), pct(c.q5)]),
    ),
    waits: table(
      ["Year", "Attendances", "Seen within 4 hours", "Over 8 hours", "Over 12 hours"],
      story.access.waits.years.map((y, i) => [
        y,
        formatNum(story.access.waits.attendances[i]),
        pct(story.access.waits.within_4h[i]),
        pct(story.access.waits.over_8h[i]),
        pct(story.access.waits.over_12h[i]),
      ]),
    ),
    gp: table(
      ["Practice area", "Registered patients", "GPs per 10,000", "Full-time equivalent per 10,000",
        "Patients per GP", "Patients per full-time GP"],
      story.access.gp.quintiles.map((r) => [
        QUINTILE_NAMES[r.quintile - 1],
        formatNum(r.patients),
        formatNum(r.headcount_per_10000, 1),
        formatNum(r.wte_per_10000, 1),
        formatNum(r.patients / r.gp_headcount),
        formatNum(r.patients / r.gp_wte),
      ]),
    ),
    pressure: table(
      ["Emergency departments' waits", "Shared with Scotland", "With its health board", "Its own",
        "of which chance"],
      story.pressure.rows.map((r) => [
        PRESSURE_ROWS[r.key],
        pct(r.national, 0),
        pct(r.board, 0),
        pct(r.own, 0),
        r.chance === null ? "-" : pct(r.chance, 0),
      ]),
    ),
    seasons: table(
      ["Month", "Children's departments", "Other departments"],
      story.pressure.seasons.months.map((m, i) => [
        MONTHS[m - 1],
        formatNum(story.pressure.seasons.children[i], 1),
        formatNum(story.pressure.seasons.others[i], 1),
      ]),
    ),
  };
}

/** "Is it closing?": the A&E ratio as recorded, and if the extra unknowns came from the most deprived. */
export function ratioChart(story, colours = { recorded: COLOURS.quintile[2], alternative: COLOURS.falls }) {
  const r = story.ae.ratio;
  return {
    years: r.map((x) => x.year),
    series: [
      { label: "As recorded", values: r.map((x) => x.published), colour: colours.recorded },
      { label: "Upper estimate", values: r.map((x) => x.excess_to_q1), colour: colours.alternative },
    ],
    yLabel: "Ratio, most to least deprived fifth",
    fmt: (v) => formatNum(v, 1),
    yMin: 1, // 1.0 = no gap: both fifths go equally often
    label: "Ratio of A&E attendance rates, most to least deprived fifth, as recorded and if the growth in unknown deprivation came from the most deprived",
  };
}
