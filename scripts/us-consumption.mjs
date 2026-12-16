// 美 소비 raw data → us_consumption/US_consumption_raw.xlsx
//   개인소비지출(PCE, BEA) 시트 + 가계지출조사(CE, BLS) 시트 — CE 는 scripts/us-ce-fetch.mjs 가 받아 둔 us_consumption/ce_raw.json 을 읽어 넣는다.
//
//   node scripts/us-consumption.mjs            (2017년부터)
//   node scripts/us-consumption.mjs --from 2010   (PCE 만 — CE 는 us-ce-fetch.mjs 의 FROM_YEAR)
//
// 출처: 美 경제분석국(BEA) 국민소득생산계정(NIPA)의 공개 일괄 파일 — 키가 필요 없다.
//   https://apps.bea.gov/national/Release/TXT/{SeriesRegister,NipaDataA,NipaDataQ,NipaDataM}.txt
// BEA API(apps.bea.gov/api/data, .env.local 의 BEA_API_KEY)와 같은 자료다. 표 하나가 400줄이라 API 로는 표·주기마다 따로 불러야 하고
// 일괄 파일은 세 번이면 끝나서 이쪽을 쓴다 (2026-12-10 — 그날은 키가 아직 활성화 전이라 API 는 "UserId is not active" 였다).
//
// 계절조정에 관해 (2026-12-10 표 목록으로 확인):
//   - 연간 값은 원래 계절조정이 없다.
//   - 월간 PCE 는 BEA 가 계절조정 연율(SAAR)로만 낸다 — 계절조정 안 한 월간 PCE 는 발표되지 않는다.
//   - 계절조정 안 한 값은 분기로만 있다(표 8.1.5 · 8.1.6) — 전체 · 재화(내구재 · 비내구재) · 서비스 다섯 줄뿐이다.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { buildAnalysis } from "./lib/us-analysis.mjs";
import { deflatePumd } from "./lib/us-ce-real.mjs";
import { buildAnalysisRecent } from "./lib/us-analysis-recent.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argOf = (flag) => (process.argv.indexOf(flag) > 0 ? process.argv[process.argv.indexOf(flag) + 1] : undefined);
const OUT = argOf("--out") ?? path.join(ROOT, "us_consumption", "US_consumption_raw.xlsx");
/** --analysis-only: 분석 시트만 담은 파일(모양 확인용) · --bea-cache 폴더: 받아 둔 BEA 파일이 있으면 그것을 읽는다 */
const ANALYSIS_ONLY = process.argv.includes("--analysis-only");
const BEA_CACHE = argOf("--bea-cache");
const BASE = "https://apps.bea.gov/national/Release/TXT";

const fromArg = process.argv.indexOf("--from");
const FROM_YEAR = fromArg > 0 ? Number(process.argv[fromArg + 1]) : 2017;
/** --real: 분석 시트를 실질 기준으로 (--from 과 함께 — CE 는 품목별 CPI 로 나누고 PCE 는 실질 표를 쓴다. raw 시트는 그대로) */
const REAL_MODE = process.argv.includes("--real");

/** 시트 정의 — table: BEA 표 번호, freq: A 연간 · Q 분기 · M 월간, depthFrom: 들여쓰기 단계를 빌려 올 명목 표(실질·지수 표에는 상하 관계가 없다) */
const NOMINAL = { kind: "명목(경상가격)", base: "해당 없음(명목)" };
const REAL = { kind: "실질(연쇄가격)", base: "2017년 (연쇄 2017년 달러)" };
const PRICE = { kind: "물가지수", base: "2017년 = 100" };
const SHEETS = [
  { name: "PCE_연간_명목", table: "U20405", freq: "A", ...NOMINAL, unitOnly: "백만 달러", sa: "해당 없음(연간)", note: "표 2.4.5U 품목별 개인소비지출 · 경상가격" },
  { name: "PCE_연간_실질", table: "U20406", freq: "A", depthFrom: "U20405", ...REAL, unitOnly: "백만 달러", sa: "해당 없음(연간)", note: "표 2.4.6U 품목별 실질 개인소비지출 · 연쇄가격" },
  { name: "PCE_월간_명목", table: "U20405", freq: "M", ...NOMINAL, unitOnly: "백만 달러 (연율)", sa: "계절조정 연율(SAAR)", note: "표 2.4.5U 품목별 개인소비지출 · 경상가격 (월간은 계절조정 연율만 발표)" },
  { name: "PCE_월간_실질", table: "U20406", freq: "M", depthFrom: "U20405", ...REAL, unitOnly: "백만 달러 (연율)", sa: "계절조정 연율(SAAR)", note: "표 2.4.6U 품목별 실질 개인소비지출 · 연쇄가격 (월간은 계절조정 연율만 발표)" },
  { name: "PCE_분기_비계절조정_명목", table: "T80105", freq: "Q", only: /^NA0003(49|47|46|48|50)$/, ...NOMINAL, unitOnly: "백만 달러 (분기 실액 — 연율 아님)", sa: "계절조정 안 함", note: "표 8.1.5 국내총생산(계절조정 안 함) 가운데 개인소비지출 다섯 줄" },
  { name: "PCE_분기_비계절조정_실질", table: "T80106", freq: "Q", only: /^ND0003(49|47|46|48|50)$/, depthFrom: "T80105", ...REAL, unitOnly: "백만 달러 (분기 실액 — 연율 아님)", sa: "계절조정 안 함", note: "표 8.1.6 실질 국내총생산(계절조정 안 함) 가운데 개인소비지출 다섯 줄" },
  { name: "PCE_연간_기능별_명목", table: "T20505", freq: "A", ...NOMINAL, unitOnly: "백만 달러", sa: "해당 없음(연간)", note: "표 2.5.5 기능별(주거 · 의료 · 교통 등) 개인소비지출 · 경상가격 (연간만 발표)" },
  { name: "PCE_연간_기능별_실질", table: "T20506", freq: "A", depthFrom: "T20505", ...REAL, unitOnly: "백만 달러", sa: "해당 없음(연간)", note: "표 2.5.6 기능별 실질 개인소비지출 · 연쇄가격 (연간만 발표)" },
  { name: "PCE_연간_물가지수", table: "U20404", freq: "A", depthFrom: "U20405", ...PRICE, unitOnly: "지수", sa: "해당 없음(연간)", index: true, note: "표 2.4.4U 품목별 PCE 물가지수" },
  { name: "PCE_월간_물가지수", table: "U20404", freq: "M", depthFrom: "U20405", ...PRICE, unitOnly: "지수", sa: "계절조정", index: true, note: "표 2.4.4U 품목별 PCE 물가지수" },
];
for (const spec of SHEETS) spec.unit = `${spec.unitOnly}${spec.kind.startsWith("실질") ? " · 연쇄 2017년 가격" : spec.index ? " · 2017=100" : ""}${spec.freq === "A" ? "" : ` · ${spec.sa}`}`;

/** 따옴표 안의 쉼표를 지키는 CSV 한 줄 나누기 */
function splitCsv(line) {
  const cells = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") cells.push(cell), (cell = "");
    else cell += ch;
  }
  cells.push(cell);
  return cells;
}

async function download(name) {
  if (BEA_CACHE && existsSync(path.join(BEA_CACHE, name))) return readFileSync(path.join(BEA_CACHE, name), "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
  const res = await fetch(`${BASE}/${name}`, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const text = await res.text();
  if (text.trimStart().startsWith("<")) throw new Error(`${name}: 자료가 아니라 웹 문서가 왔다 — 주소가 바뀐 듯하다`);
  return text.replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
}

console.error("BEA 공개 파일 받는 중 …");
const [registerLines, dataA, dataQ, dataM] = await Promise.all(
  ["SeriesRegister.txt", "NipaDataA.txt", "NipaDataQ.txt", "NipaDataM.txt"].map(download),
);

// ── 표마다 줄 목록: { line, code, label, parents } ──
const tables = new Map();
for (const raw of registerLines.slice(1)) {
  const [code, label, , , , where, parents] = splitCsv(raw);
  for (const spot of (where ?? "").split("|")) {
    const [table, line] = spot.split(":");
    if (!table || !line) continue;
    if (!tables.has(table)) tables.set(table, []);
    tables.get(table).push({ line: Number(line), code, label, parents: parents && parents !== "NONE" ? parents.split("|") : [] });
  }
}
for (const rows of tables.values()) rows.sort((a, b) => a.line - b.line);

/** 줄번호 → 들여쓰기 단계. 상위 계열이 같은 표 안에 있으면 그 아래 단계다 */
function depthsOf(table) {
  const rows = tables.get(table) ?? [];
  // 같은 계열이 덧붙임 줄에 한 번 더 나온다(예: 2.4.5U 의 113줄과 382줄) — 본표의 줄(먼저 나온 것)을 상위로 삼는다
  const byCode = new Map();
  for (const r of rows) if (!byCode.has(r.code)) byCode.set(r.code, r);
  const out = new Map();
  let addenda = false;
  for (const row of rows) {
    // 상위 후보가 여럿이면 가장 가까운 윗줄이 이 표에서의 상위다 (예: 비영리단체 줄은 전체가 아니라 서비스 아래)
    const parent = row.parents
      .map((p) => byCode.get(p))
      .filter((p) => p && p.line < row.line)
      .sort((a, b) => b.line - a.line)[0];
    // 맨 윗줄 다음에 상위 없는 줄이 나오면 거기부터는 표 끝의 덧붙임(식품 · 에너지 제외 등)이다 — 모두 0 단계
    if (!parent && row.line > rows[0].line) addenda = true;
    out.set(row.line, addenda || !parent ? 0 : (out.get(parent.line) ?? 0) + 1);
  }
  return out;
}

// ── 값: 주기 → 계열코드 → 기간 → 수 ──
const wanted = new Set(SHEETS.flatMap((s) => (tables.get(s.table) ?? []).map((r) => r.code)));
function readValues(lines) {
  const out = new Map();
  for (const raw of lines.slice(1)) {
    const comma = raw.indexOf(",");
    const code = raw.slice(0, comma);
    if (!wanted.has(code)) continue;
    const [, period, value] = splitCsv(raw);
    if (Number(period.slice(0, 4)) < FROM_YEAR) continue;
    const num = Number(value.replace(/,/g, ""));
    if (value === "" || !Number.isFinite(num)) continue;
    if (!out.has(code)) out.set(code, new Map());
    out.get(code).set(period, num);
  }
  return out;
}
const values = { A: readValues(dataA), Q: readValues(dataQ), M: readValues(dataM) };

// ── 시트 내용 만들기 ──
const built = SHEETS.map((spec) => {
  const rows = (tables.get(spec.table) ?? []).filter((r) => !spec.only || spec.only.test(r.code));
  if (!rows.length) throw new Error(`${spec.table}: 표를 찾지 못했다`);
  const depths = depthsOf(spec.depthFrom ?? spec.table);
  const store = values[spec.freq];
  const periods = [...new Set(rows.flatMap((r) => [...(store.get(r.code)?.keys() ?? [])]))].sort();
  if (!periods.length) throw new Error(`${spec.name}: 값이 없다`);
  const base = spec.only ? Math.min(...rows.map((r) => depths.get(r.line) ?? 0)) : 0;
  return {
    spec,
    periods,
    rows: rows.map((r) => ({ ...r, depth: Math.max(0, (depths.get(r.line) ?? 0) - base), series: store.get(r.code) })),
  };
});

// ── 국문 이름 사전 (영문 이름 → 국문) ──
const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);
const PCE_KO = readJson(path.join(ROOT, "scripts", "lib", "us-pce-ko.json")) ?? {};
const CE_KO = readJson(path.join(ROOT, "scripts", "lib", "us-ce-ko.json")) ?? {};
const untranslated = new Set();
// 같은 항목이 자료마다 대소문자만 다르게 적힌다(발표 표 "Food at Home" · 분류표 "Food at home") — 소문자로도 찾는다
const lowerOf = new Map();
const lower = (dict) => lowerOf.get(dict) ?? lowerOf.set(dict, Object.fromEntries(Object.entries(dict).map(([k, v]) => [k.toLowerCase(), v]))).get(dict);
const ko = (dict, name) => dict[name] ?? lower(dict)[name.toLowerCase()] ?? (untranslated.add(name), "");

// ── 가계지출조사(CE) — scripts/us-ce-fetch.mjs 가 받아 둔 us_consumption/ce_raw.json ──
const ce = readJson(path.join(ROOT, "us_consumption", "ce_raw.json"));
/** 특성 → 시트 이름 */
const CE_SHEETS = {
  "All Consumer Units": "발표표_전체가구",
  "Age of Reference Person": "발표표_가구주연령",
  "Quintiles of Income Before Taxes": "발표표_소득5분위",
  "Deciles of Income Before Taxes": "발표표_소득10분위",
  "Income Before Taxes": "발표표_소득구간",
  "Size of Consumer Unit": "발표표_가구원수",
  "Composition of Consumer Unit": "발표표_가구구성",
  "Number of Earners in Consumer Unit": "발표표_취업자수",
  "Education Level of Reference Person": "발표표_가구주학력",
  "Highest Education Level of Any Member": "발표표_가구원최고학력",
  "Occupation of Reference Person": "발표표_가구주직업",
  "Generation of Reference Person": "발표표_가구주세대",
  "Housing Tenure": "발표표_주거점유형태",
  "Region of Residence": "발표표_거주지역",
  "Type of Area": "발표표_도시농촌",
  "Race of Reference Person": "발표표_가구주인종",
  "Hispanic or Latino Origin of Reference Person": "발표표_히스패닉여부",
};
const ceBuilt = [];
if (ce) {
  const order = Object.keys(CE_SHEETS);
  const sorted = [...ce.characteristics].sort((a, b) => (order.indexOf(a.name) + 99) % 99 - (order.indexOf(b.name) + 99) % 99);
  for (const ch of sorted) {
    const rows = [];
    for (const group of ch.groups)
      for (const section of group.sections)
        for (const row of section.rows) rows.push({ group: group.name, section: section.name, ...row, series: row.sid ? ce.values[row.sid] : undefined });
    // FRED 가 시작일 지정을 무시하고 1984년부터 주는 묶음이 있다 — 여기서 기간을 맞춘다
    const years = [...new Set(rows.flatMap((r) => Object.keys(r.series ?? {})))].filter((y) => Number(y) >= Math.max(ce.fromYear ?? 0, FROM_YEAR)).sort();
    if (!years.length) continue; // 그 기간에 발표가 없는 표(가구주 학력 표는 2012년까지 — 그 뒤는 "가구원 최고 학력" 표)
    ceBuilt.push({ name: CE_SHEETS[ch.name] ?? `발표표_${ch.name}`.slice(0, 31), title: ch.name, groups: ch.groups.length, rows, years });
  }
}

// ── 가계지출조사 마이크로데이터(PUMD) 집계 — scripts/us-ce-pumd.py 가 만든 us_consumption/ce_pumd_tables.json ──
const pumd = readJson(path.join(ROOT, "us_consumption", "ce_pumd_tables.json"));
// --from 으로 시작 연도를 늦추면 가계지출조사도 그 해부터만 싣는다 (최근 5년판: --from 2021)
if (pumd && FROM_YEAR > pumd.years[0]) pumd.years = pumd.years.filter((y) => y >= FROM_YEAR);
const PUMD_CHARS = {
  all: "전체",
  age: "가구주연령",
  income5: "소득5분위",
  size: "가구원수",
  education: "가구주학력",
  occupation: "가구주직업",
  earners: "취업자수",
  tenure: "주거점유형태",
  region: "거주지역",
  generation: "가구주세대",
  race: "인종히스패닉",
  // 인구 · 가구 구조 분석용 묶음 (분석_CE_인구구조 시트의 바탕)
  lifestage: "가구유형",
  retire: "가구주은퇴",
  family2544: "결혼출산_25_44세",
  adultchild: "성인자녀동거",
  cross: "연령x가구원x점유",
};
const pumdBuilt = [];
if (pumd) {
  const years = pumd.years.map(String);
  const months = years.flatMap((y) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}`));
  const cuLabels = ["Consumer units (thousands)", "Sample: interviews (CU-quarters)", "Sample: diaries (CU-weeks)", ...pumd.cuStats];
  for (const [char, label] of Object.entries(PUMD_CHARS)) {
    const groups = (pumd.chars[char] ?? []).filter((g) => pumd.annual[`${char}|${g}`]);
    if (!groups.length) continue;
    // 연간
    const rows = [];
    for (const group of groups) {
      const cu = pumd.cu[`${char}|${group}`] ?? {};
      for (const name of cuLabels) {
        const series = Object.fromEntries(years.filter((y) => cu[y]?.[name] !== undefined).map((y) => [y, cu[y][name]]));
        rows.push({ group, section: "가구 특성", depth: 0, name, code: "", source: name.startsWith("Sample: diaries") ? "D" : "I", series, plain: true });
      }
      const byYear = pumd.annual[`${char}|${group}`];
      for (const item of pumd.items) {
        const series = Object.fromEntries(years.filter((y) => typeof byYear[y]?.[item.code] === "number").map((y) => [y, byYear[y][item.code]]));
        rows.push({ group, section: "지출", depth: item.level - 1, name: item.title, code: item.code, source: item.source, series });
      }
    }
    pumdBuilt.push({ name: `CE_연간_${label}`, char, freq: "연간", periods: years, groups: groups.length, rows });
    // 월간 — 집계 스크립트가 만든 특성만
    const monthlyRows = [];
    for (const group of groups) {
      const present = months.filter((m) => pumd.monthly[`${char}|${group}|${m}`]);
      if (!present.length) continue;
      for (const item of pumd.items) {
        const series = {};
        for (const m of present) {
          const v = pumd.monthly[`${char}|${group}|${m}`][item.code];
          if (typeof v === "number") series[m] = v;
        }
        monthlyRows.push({ group, section: "지출", depth: item.level - 1, name: item.title, code: item.code, source: item.source, series });
      }
    }
    if (monthlyRows.length) pumdBuilt.push({ name: `CE_월간_${label}`, char, freq: "월간", periods: months.filter((m) => monthlyRows.some((r) => r.series[m] !== undefined)), groups: groups.length, rows: monthlyRows });
  }
}

// ── 소비자물가지수(CPI-U) — 사용자가 https://download.bls.gov/pub/time.series/cu/ 에서 직접 받아 us_consumption/cpi/ 에 둔 파일 ──
//   cu.item(품목 코드 · 이름 · 단계) · cu.series(계열 목록) · cu.data.0.Current(현재 발표 중인 전 계열 값). 브라우저가 .txt 를 붙여도 읽는다.
const CPI_DIR = path.join(ROOT, "us_consumption", "cpi");
const CPI_KO = readJson(path.join(ROOT, "scripts", "lib", "us-cpi-ko.json")) ?? {};
const cpiFile = (name) => [name, `${name}.txt`].map((n) => path.join(CPI_DIR, n)).find((f) => existsSync(f));
const cpiBuilt = [];
let cpiAnnual = null; // (품목코드, 해) → 미국 도시 평균 · 비계절조정 연평균 지수
let cpiNameOf = (item) => item;
if (cpiFile("cu.item") && cpiFile("cu.series") && cpiFile("cu.data.0.Current")) {
  const table = (name) =>
    readFileSync(cpiFile(name), "utf8")
      .split(/\r?\n/)
      .slice(1)
      .filter(Boolean)
      .map((line) => line.split("\t").map((c) => c.trim()));
  const items = new Map(table("cu.item").map(([code, name, level, , sort]) => [code, { code, name, level: Number(level), sort: Number(sort) }]));
  const data = new Map(); // 계열 → 기간("2017M01" · "2017M13" · "2017S03") → 값
  for (const [id, year, period, value] of table("cu.data.0.Current")) {
    if (Number(year) < FROM_YEAR || value === "" || value === "-") continue;
    if (!data.has(id)) data.set(id, new Map());
    data.get(id).set(`${year}${period}`, Number(value));
  }
  const series = table("cu.series")
    .map(([id, area, item, seasonal, periodicity, , base, title]) => ({
      id, area, item: items.get(item), seasonal, periodicity, base,
      areaName: title.match(/ in (.+?), all urban consumers/)?.[1] ?? area,
      values: data.get(id),
    }))
    .filter((r) => r.item && r.values?.size);
  const bySort = (a, b) => a.area.localeCompare(b.area) || a.item.sort - b.item.sort;
  const monthsOf = (rows) => [...new Set(rows.flatMap((r) => [...r.values.keys()]))].filter((p) => /M(0\d|1[0-2])$/.test(p)).sort();
  const yearsOf = (rows, mark) => [...new Set(rows.flatMap((r) => [...r.values.keys()]))].filter((p) => p.endsWith(mark)).map((p) => p.slice(0, 4)).sort();

  const us = series.filter((r) => r.area === "0000" && r.periodicity === "R").sort(bySort);
  const usNsa = us.filter((r) => r.seasonal === "U");
  const usSa = us.filter((r) => r.seasonal === "S");
  const usByItem = new Map(usNsa.map((r) => [r.item.code, r]));
  cpiAnnual = (item, y) => usByItem.get(item)?.values.get(`${y}M13`);
  cpiNameOf = (item) => CPI_KO[usByItem.get(item)?.item.name] || usByItem.get(item)?.item.name || item;
  const regional = series.filter((r) => r.area !== "0000" && r.seasonal === "U").sort(bySort);
  const regionalMonthly = regional.filter((r) => r.periodicity === "R");
  const month = (r, p) => r.values.get(p);
  const usHead = ["순서", "단계", "항목(영문)", "항목(국문)", "품목코드", "계열코드", "기준시점"];
  const usCells = (r) => [r.item.sort, r.item.level, r.item.name, ko(CPI_KO, r.item.name), r.item.code, r.id, r.base];
  const areaHead = ["지역코드", "지역(영문)", "지역(국문)", "단계", "항목(영문)", "항목(국문)", "품목코드", "계열코드", "기준시점"];
  const areaCells = (r) => [r.area, r.areaName, ko(CPI_KO, r.areaName), r.item.level, r.item.name, ko(CPI_KO, r.item.name), r.item.code, r.id, r.base];

  const usMonths = monthsOf(usNsa);
  cpiBuilt.push({ name: "CPI_월간_비계절조정", note: "소비자물가지수(CPI-U) · 미국 도시 평균 · 비계절조정 · 월간", freq: "월간", sa: "계절조정 안 함", area: "미국 도시 평균", head: usHead, indent: [2, 3], periods: usMonths, rows: usNsa.map((r) => ({ cells: usCells(r), depth: r.item.level, get: (p) => month(r, p) })) });
  cpiBuilt.push({ name: "CPI_월간_계절조정", note: "소비자물가지수(CPI-U) · 미국 도시 평균 · 계절조정 · 월간", freq: "월간", sa: "계절조정", area: "미국 도시 평균", head: usHead, indent: [2, 3], periods: monthsOf(usSa), rows: usSa.map((r) => ({ cells: usCells(r), depth: r.item.level, get: (p) => month(r, p) })) });
  const usYears = yearsOf(usNsa, "M13");
  cpiBuilt.push({ name: "CPI_연평균", note: "소비자물가지수(CPI-U) · 미국 도시 평균 · 연평균(BLS 발표 연평균)", freq: "연간", sa: "해당 없음(연평균)", area: "미국 도시 평균", head: usHead, indent: [2, 3], periods: usYears, rows: usNsa.filter((r) => usYears.some((y) => r.values.has(`${y}M13`))).map((r) => ({ cells: usCells(r), depth: r.item.level, get: (y) => r.values.get(`${y}M13`) })) });
  cpiBuilt.push({ name: "CPI_지역_월간", note: "소비자물가지수(CPI-U) · 지역 · 대도시권 · 비계절조정 · 월간(격월 발표 지역은 한 달 걸러 빈칸)", freq: "월간(지역에 따라 격월)", sa: "계절조정 안 함", area: "권역 · 인구 규모 · 대도시권", head: areaHead, indent: [4, 5], filter: true, periods: monthsOf(regionalMonthly), rows: regionalMonthly.map((r) => ({ cells: areaCells(r), depth: r.item.level, get: (p) => month(r, p) })) });
  // ── 품목별 가중치(Relative importance, 12월 기준) — BLS 가중치 표 1(미국 도시 평균). 사용자가 받아 둔 두 가지 꼴을 읽는다:
  //   ri-archive-….zip 안의 "YYYY.txt"(2019년까지 — 글자 표)  /  브라우저로 저장한 웹 문서 *.html(2020년부터 — <table>)
  //   "old weights" 표(같은 12월을 앞 해 가중치로 계산한 것)는 쓰지 않는다
  const weightTables = new Map(); // 연도 → [{ label, level, value }]
  const unescapeHtml = (t) => t.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&rsquo;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  for (const file of readdirSync(CPI_DIR).sort()) {
    if (/^ri-archive.*\.zip$/i.test(file)) {
      const entries = unzipSync(readFileSync(path.join(CPI_DIR, file)), { filter: (f) => /(^|\/)\d{4}\.txt$/.test(f.name) });
      for (const [name, bytes] of Object.entries(entries)) {
        const year = name.match(/(\d{4})\.txt$/)[1];
        const lines = strFromU8(bytes, true).split(/\r?\n/);
        const rows = [];
        let pending = null; // 이름이 길어 두 줄로 나뉜 항목의 앞줄
        for (const line of lines.slice(lines.findIndex((l) => /Expenditure category/.test(l)) + 1)) {
          if (!line.trim() || /Special aggregate indexes/.test(line)) continue;
          const m = line.match(/^(\s*)(\S.*?)\.*\s{2,}(\d*\.\d+)\s+(\d*\.\d+)\s*$/);
          if (!m) {
            const text = line.trim();
            pending = pending ? { ...pending, text: `${pending.text} ${text}` } : { indent: line.match(/^\s*/)[0].length, text };
            continue;
          }
          rows.push({ label: (pending ? `${pending.text} ${m[2]}` : m[2]).replace(/\.+$/, "").trim(), level: (pending ? pending.indent : m[1].length) - 1, value: Number(m[3]) });
          pending = null;
        }
        weightTables.set(year, rows);
      }
    } else if (/\.html?$/i.test(file) && !/old.weights/i.test(file)) {
      const page = readFileSync(path.join(CPI_DIR, file), "utf8");
      const caption = unescapeHtml(page.match(/<caption[\s\S]*?<\/caption>/)?.[0] ?? "");
      const year = caption.match(/U\.S\. city average, December (\d{4})/)?.[1];
      if (!year || !/Relative importance/i.test(caption)) continue;
      const rows = [];
      // 줄 하나씩 — 머리글 줄(칸이 th 뿐)이 다음 줄의 값과 이어 붙지 않게 <tr 로 먼저 나눈다
      for (const chunk of page.split(/<tr(?=[\s>])/).slice(1)) {
        const m = chunk.match(/^[^>]*>\s*<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/);
        if (!m) continue;
        const value = Number(unescapeHtml(m[2]));
        const label = unescapeHtml(m[1]);
        if (label && Number.isFinite(value) && unescapeHtml(m[2]) !== "") rows.push({ label, level: Number(m[1].match(/class="sub(\d+)"/)?.[1] ?? 0), value });
      }
      if (rows.length) weightTables.set(year, rows);
    }
  }
  const weights = new Map(); // 이름(소문자) → { name, level, order, values: { 연도: CPI-U 비중 } }
  const weightYears = [...weightTables.keys()].filter((y) => Number(y) >= FROM_YEAR).sort();
  for (const year of weightYears) {
    const seenInTable = new Set(); // 표 끝의 특수 분류에 "All items" 가 한 번 더 나온다 — 먼저 나온 줄의 자리 · 단계를 지킨다
    weightTables.get(year).forEach(({ label, level, value }, order) => {
      const key = label.toLowerCase();
      if (seenInTable.has(key)) return;
      seenInTable.add(key);
      const row = weights.get(key) ?? { values: {} };
      Object.assign(row, { name: label, level, order }); // 순서 · 단계는 가장 늦은 해의 표를 따른다
      row.values[year] = value;
      weights.set(key, row);
    });
  }
  if (weights.size) {
    const codeOf = new Map([...items.values()].map((i) => [i.name.toLowerCase(), i.code]));
    const latest = weightYears.sort().at(-1);
    const rows = [...weights.values()].sort((a, b) => (a.values[latest] === undefined) - (b.values[latest] === undefined) || a.order - b.order);
    cpiBuilt.push({
      name: "CPI_가중치", note: "소비자물가지수(CPI-U) 품목별 가중치(Relative importance) · 미국 도시 평균 · 각 해 12월 기준 · 전 품목 = 100", freq: "연간(12월)", sa: "해당 없음", area: "미국 도시 평균", unit: "% (전 품목 = 100)", base: "해당 없음(비중)",
      head: ["순서", "단계", "항목(영문)", "항목(국문)", "품목코드"], indent: [2, 3], periods: weightYears.map((y) => `${y}-12`),
      rows: rows.map((r, i) => ({ cells: [i + 1, r.level, r.name, ko(CPI_KO, r.name), codeOf.get(r.name.toLowerCase()) ?? ""], depth: Math.max(0, r.level), get: (p) => r.values[p.slice(0, 4)] })),
    });
  }
  // 지역 연평균 — 월간(격월) 계열의 연평균(M13), 반기 계열만 있는 품목은 그 계열의 연평균(S03)
  const seen = new Set();
  const annualRows = [];
  for (const r of [...regionalMonthly, ...regional.filter((x) => x.periodicity === "S")]) {
    const key = `${r.area}|${r.item.code}`;
    const mark = r.periodicity === "R" ? "M13" : "S03";
    if (seen.has(key) || ![...r.values.keys()].some((p) => p.endsWith(mark))) continue;
    seen.add(key);
    annualRows.push({ r, mark });
  }
  annualRows.sort((a, b) => bySort(a.r, b.r));
  const areaYears = [...new Set(annualRows.flatMap(({ r, mark }) => [...r.values.keys()].filter((p) => p.endsWith(mark)).map((p) => p.slice(0, 4))))].sort();
  cpiBuilt.push({ name: "CPI_지역_연평균", note: "소비자물가지수(CPI-U) · 지역 · 대도시권 · 연평균 — 원계열 칸: 월간(격월) 계열의 연평균 / 반기 계열의 연평균", freq: "연간", sa: "해당 없음(연평균)", area: "권역 · 인구 규모 · 대도시권", head: [...areaHead, "원계열"], indent: [4, 5], filter: true, periods: areaYears, rows: annualRows.map(({ r, mark }) => ({ cells: [...areaCells(r), mark === "M13" ? "월간(격월)" : "반기"], depth: r.item.level, get: (y) => r.values.get(`${y}${mark}`) })) });
}

// ── xlsx 쓰기 (fflate 로 직접 — lib/xlsx-market.ts 와 같은 방식) ──
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function colName(n) {
  let s = "";
  for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}
const textCell = (ref, text, style = 0) => `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
const numCell = (ref, num, style) => `<c r="${ref}" s="${style}"><v>${num}</v></c>`;
const HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`;
/** 탭 색 — 자료마다 다르게 (사용자 지시, 2026-12-10): PCE 파랑 · 가계지출조사(마이크로데이터 집계) 초록 · 가계지출조사 발표 표(확인용) 주황 · CPI 보라 · 안내 회색 */
const TAB = { guide: "FF808080", pce: "FF0000FF", ce: "FF00A651", pub: "FFFF8C00", cpi: "FF7030A0", analysis: "FFE60012" };
const tab = (rgb) => `<sheetPr><tabColor rgb="${rgb}"/></sheetPr>`;
const cols = (widths) => `<cols>${widths.map(([min, max, w]) => `<col min="${min}" max="${max}" width="${w}" customWidth="1"/>`).join("")}</cols>`;
const frozen = (x, y) => `<sheetViews><sheetView workbookViewId="0"><pane xSplit="${x}" ySplit="${y}" topLeftCell="${colName(x)}${y + 1}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>`;
const headerRow = (r, labels) => `<row r="${r}">${labels.map((h, i) => textCell(`${colName(i)}${r}`, h, 1)).join("")}</row>`;

function pceSheetXml({ spec, periods, rows }) {
  const fixed = ["줄", "단계", "항목(영문)", "항목(국문)", "계열코드"];
  const out = [`<row r="1">${textCell("A1", `${spec.note} — 단위: ${spec.unit}`, 1)}</row>`, headerRow(2, [...fixed, ...periods])];
  rows.forEach((row, at) => {
    const r = at + 3;
    const bold = row.depth === 0 ? 1 : 0;
    const pad = "  ".repeat(row.depth);
    const korean = ko(PCE_KO, row.label);
    const cells = [
      numCell(`A${r}`, row.line, 0),
      numCell(`B${r}`, row.depth, 0),
      textCell(`C${r}`, pad + row.label, bold),
      textCell(`D${r}`, korean ? pad + korean : "", bold),
      textCell(`E${r}`, row.code),
    ];
    periods.forEach((p, i) => {
      const v = row.series?.get(p);
      if (v !== undefined) cells.push(numCell(`${colName(i + fixed.length)}${r}`, v, spec.index ? 3 : 2));
    });
    out.push(`<row r="${r}">${cells.join("")}</row>`);
  });
  return `${HEAD}${tab(TAB.pce)}${frozen(fixed.length, 2)}${cols([[1, 2, 6], [3, 3, 58], [4, 4, 44], [5, 5, 12], [6, periods.length + 5, 13]])}<sheetData>${out.join("")}</sheetData></worksheet>`;
}

function ceSheetXml({ title, rows, years }) {
  const fixed = ["집단(영문)", "집단(국문)", "구분", "단계", "항목(영문)", "항목(국문)", "계열코드"];
  const out = [
    `<row r="1">${textCell("A1", `가계지출조사 발표 표(확인용) — ${title} / ${ko(CE_KO, title)} — 소비단위(가구)당 연평균, 경상 달러(가구 특성 줄은 명 · 세 · % 등)`, 1)}</row>`,
    headerRow(2, [...fixed, ...years]),
  ];
  rows.forEach((row, at) => {
    const r = at + 3;
    const bold = row.depth === 0 ? 1 : 0;
    const pad = "  ".repeat(row.depth);
    const korean = ko(CE_KO, row.name);
    const money = !/Characteristics/i.test(row.section);
    const cells = [
      textCell(`A${r}`, row.group),
      textCell(`B${r}`, ko(CE_KO, row.group)),
      textCell(`C${r}`, ko(CE_KO, row.section) || row.section),
      numCell(`D${r}`, row.depth, 0),
      textCell(`E${r}`, pad + row.name, bold),
      textCell(`F${r}`, korean ? pad + korean : "", bold),
      textCell(`G${r}`, row.sid ?? ""),
    ];
    years.forEach((y, i) => {
      const v = row.series?.[y];
      if (v !== undefined) cells.push(numCell(`${colName(i + fixed.length)}${r}`, v, money ? 2 : 0));
    });
    out.push(`<row r="${r}">${cells.join("")}</row>`);
  });
  const last = `${colName(fixed.length + years.length - 1)}${rows.length + 2}`;
  return `${HEAD}${tab(TAB.pub)}${frozen(fixed.length, 2)}${cols([[1, 1, 30], [2, 2, 24], [3, 3, 12], [4, 4, 6], [5, 5, 52], [6, 6, 40], [7, 7, 22], [8, years.length + 7, 11]])}<sheetData>${out.join("")}</sheetData><autoFilter ref="A2:${last}"/></worksheet>`;
}

function pumdSheetXml({ name, freq, periods, rows }) {
  const fixed = ["집단(영문)", "집단(국문)", "구분", "단계", "항목(영문)", "항목(국문)", "코드", "조사"];
  const out = [
    `<row r="1">${textCell("A1", `가계지출조사 마이크로데이터 집계 — ${name} — 소비단위(가구)당 ${freq === "월간" ? "월평균(그 달 지출)" : "연평균"}, 경상 달러 · 조사: I 면접 / D 일기`, 1)}</row>`,
    headerRow(2, [...fixed, ...periods]),
  ];
  rows.forEach((row, at) => {
    const r = at + 3;
    const bold = row.depth === 0 ? 1 : 0;
    const pad = "  ".repeat(row.depth);
    const korean = ko(CE_KO, row.name);
    const cells = [
      textCell(`A${r}`, row.group),
      textCell(`B${r}`, ko(CE_KO, row.group)),
      textCell(`C${r}`, row.section),
      numCell(`D${r}`, row.depth, 0),
      textCell(`E${r}`, pad + row.name, bold),
      textCell(`F${r}`, korean ? pad + korean : "", bold),
      textCell(`G${r}`, row.code),
      textCell(`H${r}`, row.source ?? ""),
    ];
    periods.forEach((p, i) => {
      const v = row.series[p];
      if (v !== undefined) cells.push(numCell(`${colName(i + fixed.length)}${r}`, v, row.plain ? 0 : 2));
    });
    out.push(`<row r="${r}">${cells.join("")}</row>`);
  });
  const last = `${colName(fixed.length + periods.length - 1)}${rows.length + 2}`;
  return `${HEAD}${tab(TAB.ce)}${frozen(fixed.length, 2)}${cols([[1, 1, 30], [2, 2, 26], [3, 3, 10], [4, 4, 6], [5, 5, 52], [6, 6, 40], [7, 7, 10], [8, 8, 6], [9, periods.length + 8, 11]])}<sheetData>${out.join("")}</sheetData><autoFilter ref="A2:${last}"/></worksheet>`;
}

function cpiSheetXml({ note, head, indent, periods, rows, filter }) {
  const out = [`<row r="1">${textCell("A1", head.includes("기준시점") ? `${note} — 지수(기준시점은 계열마다 다르다 — "기준시점" 칸)` : note, 1)}</row>`, headerRow(2, [...head, ...periods])];
  rows.forEach((row, at) => {
    const r = at + 3;
    const cells = row.cells.map((value, i) => {
      const ref = `${colName(i)}${r}`;
      if (typeof value === "number") return numCell(ref, value, 0);
      const padded = indent.includes(i) && value ? "  ".repeat(row.depth) + value : value;
      return textCell(ref, padded, indent.includes(i) && row.depth === 0 ? 1 : 0);
    });
    periods.forEach((p, i) => {
      const v = row.get(p);
      if (v !== undefined) cells.push(numCell(`${colName(i + head.length)}${r}`, v, 3));
    });
    out.push(`<row r="${r}">${cells.join("")}</row>`);
  });
  const widths = head.map((h, i) => [i + 1, i + 1, h.startsWith("항목(영문)") ? 52 : h.startsWith("항목(국문)") ? 40 : h.startsWith("지역(영문)") ? 34 : h.startsWith("지역(국문)") ? 20 : h === "계열코드" || h === "기준시점" ? 19 : 9]);
  const last = `${colName(head.length + periods.length - 1)}${rows.length + 2}`;
  return `${HEAD}${tab(TAB.cpi)}${frozen(head.length, 2)}${cols([...widths, [head.length + 1, head.length + periods.length, 11]])}<sheetData>${out.join("")}</sheetData>${filter ? `<autoFilter ref="A2:${last}"/>` : ""}</worksheet>`;
}

const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const guide = [
  ["美 소비 raw data — 개인소비지출(PCE) · 가계지출조사(CE)", true],
  [`기간: ${FROM_YEAR}년 ~ 가장 최근 발표분 · 만든 날 ${today}`],
  ...(REAL_MODE ? [["이 파일의 분석 시트(빨간 탭)는 실질 기준이다 — 가계지출조사는 품목별 CPI 로 나눈 값, PCE 는 BEA 실질(연쇄가격). 짝지은 지수는 \"분석_실질화_기준\" 시트. raw 시트의 가계지출조사 값은 명목 그대로다."]] : []),
  ["맨 앞의 빨간 탭(분석_…)은 이 자료로 정리한 분석이다 — 명목 기준, A4 세로 인쇄용. 그래프가 가리키는 값은 \"분석_그래프자료\" 시트에 있다."],
  ["탭 색: 빨강 = 분석 · 파랑 = PCE(BEA) · 초록 = 가계지출조사 마이크로데이터 집계(BLS) · 주황 = 가계지출조사 발표 표(확인용) · 보라 = 소비자물가지수(CPI) · 회색 = 안내. 단위와 실질 기준연도는 \"단위_기준연도\" 시트."],
  [""],
  ["1. 개인소비지출(PCE) — 파란 탭", true],
  [`출처: 美 경제분석국(BEA) 국민소득생산계정(NIPA) 공개 일괄 파일 (${BASE}/)`],
  ...built.map(({ spec, periods, rows }) => [`· ${spec.name} — ${spec.note} | ${periods[0]} ~ ${periods.at(-1)} | ${rows.length}줄`]),
  ["· 줄 = BEA 표의 줄번호, 단계 = 들여쓰기 깊이(숫자가 클수록 세부 항목), 계열코드 = BEA 계열 이름."],
  ["· 표 끝의 단계 0 줄들(Control group, PCE excluding food and energy, Market-based PCE …)은 본표 합계에 들어가지 않는 덧붙임 줄이다."],
  ["· 연간 값은 계절조정이 없다. 월간 PCE 는 BEA 가 계절조정 연율(SAAR — 그 달 수준이 1년 이어질 때의 금액)로만 발표한다 — 계절조정 안 한 월간 PCE 는 없다."],
  ["· 계절조정 안 한 값은 분기로만, 전체 · 재화 · 내구재 · 비내구재 · 서비스 다섯 줄만 있다(표 8.1.5 · 8.1.6). 연율이 아니라 그 분기의 실제 금액이다."],
  ["· 실질(연쇄가격) 값은 세부 항목을 더해도 상위 항목과 맞지 않는다(더할 수 없는 값) — 비중은 명목으로 계산한다."],
  ["· 빈 칸은 BEA 가 그 기간 값을 내지 않은 것이다."],
  [""],
  ["2. 가계지출조사(Consumer Expenditure Surveys, CE) 마이크로데이터 집계 — 초록 탭", true],
  ...(pumd
    ? [
        ["출처: 美 노동통계국(BLS) 가계지출조사 공개 마이크로데이터(PUMD, https://www.bls.gov/cex/pumd_data.htm) — 면접조사(Interview) · 일기조사(Diary) 가구별 응답을 가중치(FINLWT21)로 직접 집계."],
        ...pumdBuilt.map((s) => [`· ${s.name} | 집단 ${s.groups}개 | ${s.periods[0]} ~ ${s.periods.at(-1)} | ${s.rows.length}줄`]),
        ["· 값은 그 집단에 속한 소비단위(가구) 한 곳의 평균 지출이다(경상 달러). 지출이 없는 가구도 평균에 들어간다."],
        ["· 계산은 BLS 가 발표 표를 만드는 방식(통합 추정)을 따랐다: 품목마다 분류표(Integrated hierarchical grouping)가 정한 조사 한쪽 값만 쓴다 — \"조사\" 칸의 I = 면접, D = 일기(식품 세부 · 개인 위생용품 등)."],
        ["· 식품 · 주류 · 개인 위생·미용 · 오락 · 독서는 가장 세부 품목까지, 나머지 분야는 분류표 5단계까지 실었다."],
        ["· 품목 코드(UCC)가 해마다 합쳐지거나 나뉜다 — 없어진 품목은 그 뒤 해가 비고, 새 품목은 그 앞 해가 빈다. 상위 묶음 줄은 이어진다."],
        ["· 연령 · 가구원 수 · 학력 · 취업자 수 · 점유 형태 · 지역 구분은 발표 표와 같다. 소득 5분위는 가구 파일의 보정 소득 순위(INC_RNKM)로, 직업은 가구주의 직종 · 고용 형태 · 미취업 사유로 나눴다(발표 표와 조금 다를 수 있다)."],
        ["· 2019년 일기조사 파일(diary19.zip)이 없으면 2019년의 일기조사 품목과 그것이 든 상위 묶음(총지출 포함)은 비어 있다."],
        ["· 월간은 BLS 가 발표하지 않는 값이라 직접 만든 추정이다. 면접: 그 달 지출 합 ÷ 그 달을 조사 대상으로 삼은 가구. 일기: 그 달에 시작한 일기의 주간 지출 × (그 달 날수 ÷ 7)."],
        ["· 월간은 표본이 얇다(한 달 한 집단에 수백 가구) — 세부 품목 · 작은 집단일수록 들쭉날쭉하다. 여러 달을 묶어 보거나 연간과 함께 본다. 면접조사는 최근 석 달을 떠올려 답하므로 달 사이 배분이 고르지 않을 수 있다."],
        ["· 가구 특성 줄: 소비단위 수(천) · 표본 수 · 평균 소득 · 연령 · 가구원 수 등(면접조사 가구 파일 기준)."],
        ["· 2025년 소비단위 수는 실제보다 작게 나온다(전체 114,940천 — BLS 발표 137,994천). 공개 파일에 2025년 10 · 11월 면접분이 없어서다(2026-12-10 파일로 확인). 평균 지출은 같은 가구로 나눈 값이라 발표값과 맞는다(81,704 대 81,905). 2017~2024년 소비단위 수는 발표값과 같다."],
        ["· 같은 이유로 2025년 7~10월의 월간 값은 표본이 더 얇다."],
      ]
    : [["(us_consumption/ce_pumd_tables.json 이 없어 넣지 못했다 — python scripts/us-ce-pumd.py 를 먼저 실행)"]]),
  [""],
  ["3. 가계지출조사 발표 표(확인용) — 주황 탭", true],
  ...(ce
    ? [
        [`출처: BLS 가 발표한 가구 특성별 표 — 세인트루이스 연준 FRED 가 옮겨 실은 것(${ce.source}), 받은 날 ${ce.fetchedAt.slice(0, 10)}. 계열코드는 BLS 와 같다. bls.gov 가 자동 수집을 막아 FRED 를 거쳤다.`],
        ...ceBuilt.map((s) => [`· ${s.name} — ${s.title} | 집단 ${s.groups}개 | ${s.years[0]} ~ ${s.years.at(-1)} | ${s.rows.length}줄`]),
        ["· 마이크로데이터 집계가 제대로 됐는지 견주어 보는 용도다. 연간만 있다."],
      ]
    : [["(아직 넣지 않았다 — node scripts/us-ce-fetch.mjs 가 us_consumption/ce_raw.json 을 만들면 들어간다)"]]),
  [""],
  ["4. 소비자물가지수(CPI-U, 전체 도시 소비자) — 보라 탭", true],
  ...(cpiBuilt.length
    ? [
        ["출처: 美 노동통계국(BLS) CPI 원자료 파일(https://download.bls.gov/pub/time.series/cu/ 의 cu.item · cu.series · cu.data.0.Current)."],
        ...cpiBuilt.map((s) => [`· ${s.name} — ${s.note} | ${s.periods[0]} ~ ${s.periods.at(-1)} | ${s.rows.length}줄`]),
        ["· 단계 = BLS 품목 분류의 들여쓰기 깊이. 뒤쪽의 \"… 제외 전 품목\" · 상품 · 서비스 · 에너지 등은 특수 분류(묶음) 지수다."],
        ["· 지수의 기준시점은 계열마다 다르다(대부분 1982-84=100, 새 품목은 1997년 12월=100 등) — 각 줄의 \"기준시점\" 칸. 수준끼리 비교하지 말고 변화율로 본다."],
        ["· 계절조정 계열은 BLS 가 계절조정해 발표하는 품목만 있다(비계절조정보다 적다). 지역 지수는 계절조정이 없다."],
        ["· 지역: 4개 권역과 그 아래 9개 구역, 인구 규모별, 23개 대도시권. 대도시권은 격월 또는 월간 발표이고 세부 품목은 반기 · 연평균만 있는 것이 많다."],
        ["· 빈 칸은 그 기간에 BLS 가 값을 내지 않은 것이다(격월 지역, 표본 부족, 자료 수집 중단 등)."],
        ["· CPI_가중치: BLS 가 해마다 내는 품목별 가중치 표(Relative importance, 표 1 미국 도시 평균)의 CPI-U 값 — 그 해 12월 기준, 전 품목 = 100. 2019년까지는 ri-archive-….zip 의 글자 표, 2020년부터는 브라우저로 저장한 웹 문서에서 읽었다. 2023년 표부터 BLS 가 가중치를 해마다 바꾼다(그 전에는 2년마다)."],
        ["· 가중치 표의 \"Unsampled …\" 줄은 표본으로 가격을 조사하지 않는 품목의 몫이다. 품목코드가 빈 줄은 CPI 지수 파일에 같은 이름의 계열이 없는 것(이름이 바뀌었거나 지수를 내지 않는 품목)."],
      ]
    : [["(us_consumption/cpi/ 에 cu.item · cu.series · cu.data.0.Current 가 없어 넣지 못했다)"]]),
];
const guideXml = `${HEAD}${tab(TAB.guide)}${cols([[1, 1, 170]])}<sheetData>${guide
  .map(([text, bold], i) => `<row r="${i + 1}">${text ? textCell(`A${i + 1}`, text, bold ? 1 : 0) : ""}</row>`)
  .join("")}</sheetData></worksheet>`;

// ── 단위 · 실질 기준연도 시트 (사용자 지시, 2026-12-10) ──
const unitHeader = ["시트", "자료", "주기", "기간", "값의 종류", "단위", "실질 기준연도", "계절조정"];
const unitRows = [
  ...built.map(({ spec, periods }) => [
    spec.name,
    "PCE (BEA)",
    { A: "연간", Q: "분기", M: "월간" }[spec.freq],
    `${periods[0]} ~ ${periods.at(-1)}`,
    spec.kind,
    spec.unitOnly,
    spec.base,
    spec.sa,
  ]),
  ...pumdBuilt.map((s) => [
    s.name,
    "가계지출조사 마이크로데이터 집계 (BLS)",
    s.freq,
    `${s.periods[0]} ~ ${s.periods.at(-1)}`,
    "명목(경상가격)",
    s.freq === "월간" ? "달러 — 소비단위(가구)당 그 달 평균 지출 (연율 아님)" : "달러 — 소비단위(가구)당 연평균. 가구 특성 줄은 천 가구 · 건 · 달러 · 세 · 명 · 대",
    "해당 없음(실질 값 없음)",
    s.freq === "월간" ? "계절조정 안 함" : "해당 없음(연간)",
  ]),
  ...cpiBuilt.map((s) => [s.name, `CPI-U (BLS) · ${s.area}`, s.freq, `${s.periods[0]} ~ ${s.periods.at(-1)}`, s.unit ? "가중치(비중)" : "물가지수", s.unit ?? "지수", s.base ?? "계열마다 다름 — 시트의 \"기준시점\" 칸(대부분 1982-84=100)", s.sa]),
  ...ceBuilt.map((s) => [
    s.name,
    "가계지출조사 발표 표 (BLS, FRED 경유)",
    "연간",
    `${s.years[0]} ~ ${s.years.at(-1)}`,
    "명목(경상가격)",
    "달러 — 소비단위(가구)당 연평균. 가구 특성 줄은 명 · 세 · % · 대",
    "해당 없음(실질 값 없음)",
    "해당 없음(연간)",
  ]),
];
const unitXml = `${HEAD}${tab(TAB.guide)}${frozen(1, 1)}${cols([[1, 1, 24], [2, 2, 20], [3, 3, 8], [4, 4, 20], [5, 5, 22], [6, 6, 58], [7, 7, 30], [8, 8, 40]])}<sheetData>${headerRow(1, unitHeader)}${unitRows
  .map((cells, i) => `<row r="${i + 2}">${cells.map((c, k) => textCell(`${colName(k)}${i + 2}`, c)).join("")}</row>`)
  .join("")}</sheetData></worksheet>`;

cpiBuilt.sort((a, b) => (a.name === "CPI_가중치") - (b.name === "CPI_가중치"));

// ── 분석 시트 (빨간 탭, 맨 앞) — scripts/lib/us-analysis.mjs ──
const pceOf = (name) => built.find((b) => b.spec.name === name)?.rows;
let analysisArgs = { pumd, pceAnnual: pceOf("PCE_연간_명목"), pceMonthly: pceOf("PCE_월간_명목"), tabColor: TAB.analysis };
if (REAL_MODE) {
  if (!(pumd && cpiAnnual && pceOf("PCE_연간_실질") && FROM_YEAR > 2017)) throw new Error("--real 은 --from(2018 이후)과 함께, CPI 파일(us_consumption/cpi/)과 가계지출조사 집계가 있어야 한다");
  const deflated = deflatePumd(pumd, cpiAnnual);
  analysisArgs = {
    pumd: deflated.pumd, pceAnnual: pceOf("PCE_연간_실질"), pceMonthly: pceOf("PCE_월간_실질"), tabColor: TAB.analysis,
    real: { nominalOf: deflated.nominalOf, pceNominalMonthly: pceOf("PCE_월간_명목"), years: pumd.years, rows: deflated.rows.map((r) => ({ ...r, cpi: r.items.map((item) => `${cpiNameOf(item)} ${item}`).join(" + ") })) },
  };
}
// 2017년부터의 판은 us-analysis.mjs, 시작 연도를 늦춘 판(최근 5년)은 식품 · 뷰티를 자세히 본 us-analysis-recent.mjs
const analysis = pumd && pceOf("PCE_연간_명목") && FROM_YEAR > 2017 ? buildAnalysisRecent(analysisArgs) : pumd && pceOf("PCE_연간_명목") && FROM_YEAR <= pumd.years[0] ? buildAnalysis({ pumd, pceAnnual: pceOf("PCE_연간_명목"), pceMonthly: pceOf("PCE_월간_명목"), tabColor: TAB.analysis }) : null;
if (!analysis) console.error("⚠ 분석 시트를 만들지 못했다 — 가계지출조사 집계(ce_pumd_tables.json)와 2017년부터의 PCE 가 있어야 한다");

const rawSheets = [
  ["안내", guideXml], ["단위_기준연도", unitXml],
  ...built.map((b) => [b.spec.name, pceSheetXml(b)]), ...pumdBuilt.map((s) => [s.name, pumdSheetXml(s)]), ...ceBuilt.map((s) => [s.name, ceSheetXml(s)]), ...cpiBuilt.map((s) => [s.name, cpiSheetXml(s)]),
].map(([name, xml]) => ({ name, xml, charts: [] }));
const sheets = [...(analysis?.sheets ?? []), ...(ANALYSIS_ONLY ? [] : rawSheets)];
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const relsXml = (list) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join("")}</Relationships>`;
const overrides = [];
const files = {};
let chartCount = 0;
sheets.forEach((sheet, i) => {
  files[`xl/worksheets/sheet${i + 1}.xml`] = sheet.xml;
  overrides.push(`<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
  if (!sheet.drawing) return;
  // 그래프가 있는 시트: 시트 → 그림(drawing) → 그래프(chart) 로 이어진다
  files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = relsXml([["rId1", "drawing", `../drawings/drawing${i + 1}.xml`]]);
  files[`xl/drawings/drawing${i + 1}.xml`] = sheet.drawing;
  overrides.push(`<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
  files[`xl/drawings/_rels/drawing${i + 1}.xml.rels`] = relsXml(sheet.charts.map((_, k) => [`rId${k + 1}`, "chart", `../charts/chart${chartCount + k + 1}.xml`]));
  for (const xml of sheet.charts) {
    chartCount += 1;
    files[`xl/charts/chart${chartCount}.xml`] = xml;
    overrides.push(`<Override PartName="/xl/charts/chart${chartCount}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
  }
});
const printAreas = sheets.map((sheet, i) => (sheet.printArea ? `<definedName name="_xlnm.Print_Area" localSheetId="${i}">${esc(sheet.printArea)}</definedName>` : "")).join("");
// 서식 0 기본 · 1 굵게 · 2 천 단위 쉼표 · 3 소수 셋째 자리(지수) — 그 뒤 번호는 분석 시트가 쓴다(us-analysis.mjs 의 Styles)
const BASE_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.000"/></numFmts><fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`;
Object.assign(files, {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${overrides.join("")}</Types>`,
  "_rels/.rels": relsXml([["rId1", "officeDocument", "xl/workbook.xml"]]),
  "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${sheets.map((sheet, i) => `<sheet name="${esc(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${printAreas ? `<definedNames>${printAreas}</definedNames>` : ""}</workbook>`,
  "xl/_rels/workbook.xml.rels": relsXml([...sheets.map((_, i) => [`rId${i + 1}`, "worksheet", `worksheets/sheet${i + 1}.xml`]), [`rId${sheets.length + 1}`, "styles", "styles.xml"]]),
  "xl/styles.xml": analysis ? analysis.styles.xml() : BASE_STYLES,
});

mkdirSync(path.dirname(OUT), { recursive: true });
const bytes = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
let written = OUT;
try {
  writeFileSync(OUT, bytes);
} catch (error) {
  // 엑셀에서 열어 둔 파일에는 쓸 수 없다 — 옆에 새 이름으로 쓰고 알린다(열린 파일은 건드리지 않는다)
  if (error.code !== "EBUSY" && error.code !== "EPERM") throw error;
  written = OUT.replace(/\.xlsx$/, "_새로만든것.xlsx");
  writeFileSync(written, bytes);
  console.error(`⚠ ${path.basename(OUT)} 이 열려 있어 덮어쓰지 못했다 — ${path.basename(written)} 로 저장했다. 엑셀에서 닫은 뒤 다시 실행하거나 이름을 바꾼다.`);
}

for (const { spec, periods, rows } of built) {
  const filled = rows.filter((r) => r.series?.size).length;
  console.error(`${spec.name.padEnd(18)} ${spec.table}  ${periods[0]} ~ ${periods.at(-1)}  ${rows.length}줄(값 있는 줄 ${filled})`);
}
for (const s of pumdBuilt) console.error(`${s.name.padEnd(18)} 집단 ${s.groups}  ${s.periods[0]} ~ ${s.periods.at(-1)}  ${s.rows.length}줄`);
for (const s of ceBuilt) {
  const filled = s.rows.filter((r) => r.series && Object.keys(r.series).length).length;
  console.error(`${s.name.padEnd(18)} 집단 ${s.groups}  ${s.years[0]} ~ ${s.years.at(-1)}  ${s.rows.length}줄(값 있는 줄 ${filled})`);
}
for (const s of cpiBuilt) console.error(`${s.name.padEnd(18)} ${s.periods[0]} ~ ${s.periods.at(-1)}  ${s.rows.length}줄`);
const total = (sheet, period) => built.find((b) => b.spec.name === sheet)?.rows[0].series?.get(period);
console.error(`확인: 2017년 PCE 명목 ${total("PCE_연간_명목", "2017")} · 실질 ${total("PCE_연간_실질", "2017")} (기준연도면 같아야 한다)`);
if (untranslated.size) console.error(`⚠ 국문 이름이 없는 항목 ${untranslated.size}개: ${[...untranslated].slice(0, 40).join(" | ")}`);
console.error(`→ ${written}`);
