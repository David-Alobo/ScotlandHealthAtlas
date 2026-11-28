// Screenshot one scene of the story, optionally hovering a chart point to show its tooltip.
// Usage: node tools/scene.mjs <url> <state> <out.png> [w h] [hover-selector]
// e.g. node tools/scene.mjs https://david-alobo.github.io/ScotlandHealthAtlas/ seasons s.png 1440 900
import puppeteer from "puppeteer-core";

const [url, state, out, w = "1440", h = "900", hover] = process.argv.slice(2);
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: Number(w), height: Number(h), deviceScaleFactor: Number(process.env.DSF ?? 2) });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(url, { waitUntil: "networkidle0" });
await page.waitForSelector("body.ready");
await page.$eval(`.step[data-state="${state}"]`, (s) => s.scrollIntoView({ block: "center" }));
await new Promise((r) => setTimeout(r, 2600)); // transitions run up to about 2 s
if (hover) {
  const el = await page.$(`.chart-layer.${state} ${hover}`);
  await el.hover();
  await new Promise((r) => setTimeout(r, 400));
}
await page.screenshot({ path: out });
await browser.close();
console.log(`${state}: errors ${errors.length ? errors.join(" | ") : "none"}`);
