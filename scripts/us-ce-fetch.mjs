// 美 가계지출조사(BLS Consumer Expenditure Surveys) 가구 특성별 표 → us_consumption/ce_raw.json
//
//   node scripts/us-ce-fetch.mjs            (2017년부터)
//
// 만든 json 은 scripts/us-pce.mjs 가 읽어 엑셀(us_consumption/US_consumption_raw.xlsx)의 "CE_…" 시트로 넣는다.
//
// 출처: 세인트루이스 연준 FRED 의 "Consumer Expenditure Surveys" 발표 묶음(release 479) — BLS 가 발표한 가구 특성별 표를 그대로 옮겨 실은 것.
//   표 구조(특성 → 집단 → 항목 나무): https://fred.stlouisfed.org/release/tables?rid=479
//   값: https://fred.stlouisfed.org/graph/fredgraph.csv?id=<계열코드,…>   (키 없음)
// BLS 에서 바로 받지 않는 이유 (2026-12-10 확인): bls.gov · download.bls.gov 는 자동 수집을 막는다(403 "bot activity … is prohibited").
// BLS 공식 API(api.bls.gov)는 되지만 등록 없이는 하루 25회 × 25계열이라 1만 6천여 계열을 받을 수 없다. 계열코드는 BLS 와 같다(CXU + 항목 + 집단 + M).

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "us_consumption", "ce_raw.json");
const SITE = "https://fred.stlouisfed.org";
const FROM_YEAR = 2017;
const PAUSE_MS = 350;
const BATCH = 40;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const unescapeHtml = (s) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ");
const clean = (s) => unescapeHtml(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

async function get(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (res.ok) return await res.text();
      if (i >= tries) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      if (i >= tries) throw new Error(`${url}: ${err.message}`);
    }
    await sleep(3000 * i);
  }
}

/** 하위 묶음 링크 — "fred-release-element" 칸의 [이름, eid] */
function childLinks(page) {
  const out = [];
  for (const m of page.matchAll(/<td class="fred-release-element">\s*<a href="\/release\/tables\?rid=479&(?:amp;)?eid=(\d+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    out.push({ eid: m[1], name: clean(m[2]) });
  }
  return out;
}

/** 항목 나무 — 줄마다 { id, parent, sid, name } */
function treeRows(page, rootEid) {
  const rows = [];
  for (const m of page.matchAll(/<tr data-tt-id="(\d+)"(?: data-tt-parent-id="(\d+)")?[^>]*>([\s\S]*?)<\/tr>/g)) {
    const [, id, parent, body] = m;
    const sid = body.match(/class="release-element-checkbox"[^>]*value="([A-Z0-9]+)"/)?.[1] ?? body.match(/\/series\/([A-Z0-9]+)"/)?.[1] ?? null;
    const name = clean(body.match(/<span id="[^"]*" class="fred-rls-elm-nm">([\s\S]*?)<\/span>/)?.[1] ?? "");
    if (!name) continue;
    rows.push({ id, parent: parent ?? rootEid, sid, name });
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const r of rows) {
    let depth = 0;
    for (let p = byId.get(r.parent); p && depth < 12; p = byId.get(p.parent)) depth++;
    r.depth = depth;
  }
  return rows.map(({ sid, name, depth }) => ({ sid, name, depth }));
}

const page = (eid) => get(`${SITE}/release/tables?rid=479&eid=${eid}`);

/** 집단 하나: 구분(지출 · 가구 특성 · 소득 · 자산)마다 항목 나무 */
async function readGroup(eid) {
  const sections = [];
  for (const section of childLinks(await page(eid))) {
    await sleep(PAUSE_MS);
    sections.push({ name: section.name, rows: treeRows(await page(section.eid), section.eid) });
  }
  return sections;
}

const home = await get(`${SITE}/release/tables?rid=479`);
const homeLinks = [...home.matchAll(/href="\/release\/tables\?rid=479&(?:amp;)?eid=(\d+)"[^>]*>\s*([^<]+)/g)].map((m) => ({ eid: m[1], name: clean(m[2]) }));
const allUnits = homeLinks.find((l) => /All Consumer Units/i.test(l.name));
const byCharacteristic = homeLinks.find((l) => /Different Characteristics/i.test(l.name));
if (!allUnits || !byCharacteristic) throw new Error("FRED 발표 표의 첫 화면 구조가 바뀌었다");

const characteristics = [];
console.error("전체 가구 …");
characteristics.push({ name: "All Consumer Units", groups: [{ name: "All Consumer Units", sections: await readGroup(allUnits.eid) }] });

for (const ch of childLinks(await page(byCharacteristic.eid))) {
  const groups = [];
  for (const g of childLinks(await page(ch.eid))) {
    await sleep(PAUSE_MS);
    groups.push({ name: g.name, sections: await readGroup(g.eid) });
  }
  const count = groups.reduce((n, g) => n + g.sections.reduce((k, s) => k + s.rows.length, 0), 0);
  console.error(`${ch.name}: 집단 ${groups.length}개, 줄 ${count}`);
  characteristics.push({ name: ch.name, groups });
}

// ── 값 ──
const sids = [...new Set(characteristics.flatMap((c) => c.groups.flatMap((g) => g.sections.flatMap((s) => s.rows.map((r) => r.sid).filter(Boolean)))))];
console.error(`계열 ${sids.length}개 값 받는 중 …`);
const values = {};
const missing = [];

async function fetchBatch(ids) {
  let text;
  try {
    text = await get(`${SITE}/graph/fredgraph.csv?id=${ids.join(",")}&cosd=${FROM_YEAR}-01-01`, 2);
  } catch {
    text = "";
  }
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0]?.split(",") ?? [];
  // 묶음에 없는 계열이 하나라도 있으면 FRED 는 표를 주지 않는다 — 반으로 나눠 다시 받는다
  if (header.length !== ids.length + 1 || !/date/i.test(header[0])) {
    if (ids.length === 1) return void missing.push(ids[0]);
    const half = Math.ceil(ids.length / 2);
    await fetchBatch(ids.slice(0, half));
    await fetchBatch(ids.slice(half));
    return;
  }
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    const year = cells[0].slice(0, 4);
    header.slice(1).forEach((sid, i) => {
      const raw = cells[i + 1];
      if (raw === undefined || raw === "" || raw === ".") return;
      const num = Number(raw);
      if (Number.isFinite(num)) (values[sid] ??= {})[year] = num;
    });
  }
}

for (let i = 0; i < sids.length; i += BATCH) {
  await fetchBatch(sids.slice(i, i + BATCH));
  await sleep(PAUSE_MS);
  if ((i / BATCH) % 50 === 0) console.error(`  ${Math.min(i + BATCH, sids.length)} / ${sids.length}`);
}

mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(
  OUT,
  JSON.stringify({ source: `${SITE}/release/tables?rid=479`, fetchedAt: new Date().toISOString(), fromYear: FROM_YEAR, characteristics, values, missing }),
);
const years = [...new Set(Object.values(values).flatMap((v) => Object.keys(v)))].sort();
console.error(`값 있는 계열 ${Object.keys(values).length} · 못 받은 계열 ${missing.length} · 기간 ${years[0]} ~ ${years.at(-1)}`);
console.error(`→ ${OUT}`);
