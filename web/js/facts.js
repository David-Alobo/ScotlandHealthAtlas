// The facts quoted in the story text, derived from story.json (no DOM), so every number in the
// prose comes from the data file and is tested.

import { formatInt, formatLarge, formatNum, pct } from "./format.js";

const sum = (xs) => xs.reduce((a, b) => a + b, 0);

/** Share of `values` falling in the bands whose labels are in `wanted`. */
export function shareOf(bands, values, wanted) {
  const total = sum(values);
  return total ? sum(values.filter((_, i) => wanted.includes(bands[i]))) / total : 0;
}

/** Days in a period label: a calendar year ("2024"), a financial year ("2024/25"), else 365. */
export function daysIn(period) {
  const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const cal = /^(\d{4})$/.exec(period);
  if (cal) return leap(Number(cal[1])) ? 366 : 365;
  const fin = /^(\d{4})\/\d{2}$/.exec(period); // April to March: 29 February falls in year + 1
  if (fin) return leap(Number(fin[1]) + 1) ? 366 : 365;
  return 365;
}

/** A yearly count as an average a day. */
export function perDay(item) {
  return item.value / daysIn(item.period);
}

/**
 * A yearly count as a readable average: a day if at least one a day, else a week, else a year.
 * Returns { value, unit } with value rounded to a whole number.
 */
export function readableRate(item) {
  const day = perDay(item);
  if (day >= 1) return { value: Math.round(day), unit: "a day" };
  if (day * 7 >= 1) return { value: Math.round(day * 7), unit: "a week" };
  return { value: Math.round(item.value), unit: "a year" };
}

/** Councils clearly above and below Scotland (poisoning deaths), and their deprivation. */
export function aboveBelow(councils) {
  const group = (vs) => councils.filter((c) => c.vs === vs);
  const mean = (xs) => xs.reduce((a, c) => a + c.share_q1, 0) / Math.max(xs.length, 1);
  const above = group("above");
  const below = group("below");
  return {
    aboveCount: String(above.length),
    belowCount: String(below.length),
    aboveQ1: pct(mean(above), 0),
    belowQ1: pct(mean(below), 0),
  };
}

/** The first, peak and last years of poisoning deaths, and falls deaths first and last. */
export function trendFacts(t) {
  const last = t.years.length - 1;
  const peak = t.poisoning.deaths.indexOf(Math.max(...t.poisoning.deaths));
  return {
    trendFirst: String(t.years[0]),
    trendLast: String(t.years[last]),
    poisonFirst: formatInt(t.poisoning.deaths[0]),
    poisonPeak: formatInt(t.poisoning.deaths[peak]),
    poisonPeakYear: String(t.years[peak]),
    poisonLast: formatInt(t.poisoning.deaths[last]),
    fallsFirst: formatInt(t.falls.deaths[0]),
    fallsLast: formatInt(t.falls.deaths[last]),
  };
}

/** Waiting in emergency departments, and GPs per patient by deprivation of the practice's area. */
export function accessFacts(access) {
  const w = access.waits;
  const last = w.years.length - 1;
  const y2019 = w.years.indexOf(2019);
  const q = access.gp.quintiles;
  const [q1, q5] = [q[0], q[q.length - 1]];
  return {
    waitsFirstYear: String(w.years[0]),
    waitsLastYear: String(w.years[last]),
    waitsFirst: pct(w.within_4h[0]),
    waits2019: pct(w.within_4h[y2019]),
    waitsLast: pct(w.within_4h[last]),
    waitsTarget: pct(w.target, 0),
    over12First: pct(w.over_12h[0], 2),
    over12Last: pct(w.over_12h[last]),
    over12LastVisits: formatInt(Math.round((w.over_12h[last] * w.attendances[last]) / 1000) * 1000),
    over8Last: pct(w.over_8h[last]),
    gpDate: access.gp.date,
    gpQ1Head: formatNum(q1.headcount_per_10000, 1),
    gpQ5Head: formatNum(q5.headcount_per_10000, 1),
    gpQ1Wte: formatNum(q1.wte_per_10000, 1),
    gpQ5Wte: formatNum(q5.wte_per_10000, 1),
    gpWteGap: pct(1 - q1.wte_per_10000 / q5.wte_per_10000, 0),
    // the same as patients per GP, and per full-time GP
    gpQ1PerGp: formatInt(q1.patients / q1.gp_headcount),
    gpQ5PerGp: formatInt(q5.patients / q5.gp_headcount),
    gpQ1PerWte: formatInt(q1.patients / q1.gp_wte),
    gpQ5PerWte: formatInt(q5.patients / q5.gp_wte),
  };
}

/** A&E pressure: national, board or each department's own; and the children's departments. */
export function pressureFacts(p) {
  const row = (key) => p.rows.find((r) => r.key === key);
  const [levels, changes] = [row("levels"), row("changes")];
  const r2 = (v) => (v < 0 ? "−" : "") + formatNum(Math.abs(v), 2);
  return {
    pressureDepartments: String(p.departments),
    pressurePeriod: p.period,
    pressureLevelNational: pct(levels.national, 0),
    pressureNational: pct(changes.national, 0),
    pressureNationalLow: pct(p.national_interval[0], 0),
    pressureNationalHigh: pct(p.national_interval[1], 0),
    pressureBoard: pct(changes.board, 0),
    pressureOwn: pct(p.own_beyond_chance, 0),
    pressureChance: pct(changes.chance, 0),
    pressureNearSame: r2(p.near_same_board_r),
    pressureNearOther: r2(p.near_other_board_r),
    pressureLinks: String(p.links),
    pressurePairs: formatInt(p.pairs),
    childrenR: formatNum(p.children.r, 2),
    childrenKmMin: formatInt(p.children.km_min),
    childrenKmMax: formatInt(p.children.km_max),
    childrenExtraMin: pct(p.children.extra_min, 0),
    childrenExtraMax: pct(p.children.extra_max, 0),
  };
}

/** Every fact the text needs, as display strings keyed by name. */
export function facts(story) {
  const { hero, ae, injury_ages: ages, councils, medicines } = story;
  const last = ae.years.length - 1;
  const q1 = ae.quintiles[0].rate;
  const q5 = ae.quintiles[4].rate;
  const ratios = ae.years.map((_, i) => q1[i] / q5[i]);
  const latestSens = ae.ratio[ae.ratio.length - 1];

  const d = ages.deaths;
  const sorted = [...councils.councils].sort((a, b) => a.rate - b.rate);
  const cns = medicines.chapters.find((c) => c.chapter === "Central nervous system");

  return {
    heroAe: formatLarge(hero.ae_attendances.value),
    heroAePeriod: hero.ae_attendances.period,
    heroAdmissions: formatInt(hero.injury_admissions.value),
    heroAdmissionsPeriod: hero.injury_admissions.period,
    heroDeaths: formatInt(hero.injury_deaths.value),
    heroDeathsPeriod: hero.injury_deaths.period,
    heroItems: formatLarge(hero.prescription_items.value),
    heroItemsPeriod: hero.prescription_items.period,
    dayAe: formatInt(perDay(hero.ae_attendances)),
    dayAdmissions: formatInt(perDay(hero.injury_admissions)),
    dayDeaths: formatInt(perDay(hero.injury_deaths)),
    dayItems: formatInt(perDay(hero.prescription_items)),
    dayHeading: "Every day in Scotland",
    dayAeLabel: "visits to A&E",
    dayAdmissionsLabel: "emergency admissions after an accident",
    dayDeathsLabel: "deaths from an accident",
    dayItemsLabel: "prescription items dispensed",

    aeLatestYear: String(ae.years[last]),
    aeFirstYear: String(ae.years[0]),
    aeQ1Latest: formatNum(q1[last]),
    aeQ5Latest: formatNum(q5[last]),
    aeRatioMin: formatNum(Math.min(...ratios), 1),
    aeRatioMax: formatNum(Math.max(...ratios), 1),
    aeRatioExcess: formatNum(latestSens.excess_to_q1, 2),
    aeRatioPublished: formatNum(latestSens.published, 2),
    aeRatioLatest: formatNum(latestSens.published, 1),
    aeRatioFloor: formatNum(latestSens.all_to_q5, 1),

    deathsPeriod: d.period,
    deathsUnit: "a year",
    inArea: "", // " in <council>" while an area is pinned (filter.js areaFacts)
    fallsDeaths: formatInt(d.falls_total),
    poisoningDeaths: formatInt(d.poisoning_total),
    falls75Share: pct(shareOf(ages.bands, d.falls, ["75+"]), 0),
    poisoning2564Share: pct(shareOf(ages.bands, d.poisoning, ["25-44", "45-64"]), 0),
    fallsWomenShare: pct(1 - d.falls_male_share, 0),
    poisoningMenShare: pct(d.poisoning_male_share, 0),

    councilPeriod: councils.period,
    councilLowName: sorted[0].council,
    councilLowRate: formatNum(sorted[0].rate, 1),
    councilHighName: sorted[sorted.length - 1].council,
    councilHighRate: formatNum(sorted[sorted.length - 1].rate, 1),
    scotlandPoisoning: formatNum(councils.scotland, 1),
    rhoPoisoning: formatNum(councils.rho_poisoning_deaths, 2),
    rhoFalls: formatNum(councils.rho_falls_admissions, 2),

    // councils clearly above / below Scotland's poisoning death rate (interval excludes it)
    ...aboveBelow(councils.councils),
    // the death trend, for all of Scotland
    ...trendFacts(story.death_trend),
    zonesTotal: formatInt(story.deprived_zones.total),
    zonesQ1: formatInt(story.deprived_zones.total_q1),
    glasgowQ1: formatInt(story.deprived_zones.by_council["Glasgow City"].q1),
    glasgowShareOfQ1: pct(
      story.deprived_zones.by_council["Glasgow City"].q1 / story.deprived_zones.total_q1,
      0,
    ),
    glasgowQ1Pct: pct(
      story.deprived_zones.by_council["Glasgow City"].q1 /
        story.deprived_zones.by_council["Glasgow City"].zones,
      0,
    ),

    // waiting in A&E and GPs per patient
    ...accessFacts(story.access),
    ...pressureFacts(story.pressure),
    cnsQ1: cns ? pct(cns.q1) : "",
    cnsQ5: cns ? pct(cns.q5) : "",
    medicinesPeriod: medicines.period,
  };
}
