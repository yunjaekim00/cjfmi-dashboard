// 美 소비 2026년 분석의 자료 층 — scripts/us-consumption-2026.mjs 가 쓴다
//   PCE(BEA 일괄 파일) · 개인소득(BEA 표 2.6) · CPI(us_consumption/cpi) · 가계지출조사 집계(ce_pumd_tables.json)
//   · FRED · 뉴욕 연준 설문(us_consumption/env2026 — scripts/us-2026-fetch.mjs 가 받아 둔 것)
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { readXlsx } from "./xlsx-read.mjs";

const BASE = "https://apps.bea.gov/national/Release/TXT";
export const growth = (a, b) => 100 * (b / a - 1);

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

async function download(name, cacheDir) {
  if (cacheDir && existsSync(path.join(cacheDir, name))) return readFileSync(path.join(cacheDir, name), "utf8").replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
  const res = await fetch(`${BASE}/${name}`, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(240_000) });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const text = await res.text();
  if (text.trimStart().startsWith("<")) throw new Error(`${name}: 자료가 아니라 웹 문서가 왔다`);
  return text.replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
}

const NOMINAL = "U20405"; // 표 2.4.5U 품목별 PCE · 경상가격
const PRICE = "U20404"; // 표 2.4.4U 품목별 PCE 물가지수
const INCOME = "T20600"; // 표 2.6 월간 개인소득과 그 처분

/** BEA — 품목별 PCE(명목 · 물가)와 개인소득. year: 분석 대상 해 */
export async function loadBea({ cacheDir, year }) {
  const [registerLines, dataA, dataM] = await Promise.all(["SeriesRegister.txt", "NipaDataA.txt", "NipaDataM.txt"].map((n) => download(n, cacheDir)));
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
  const nominal = tables.get(NOMINAL) ?? [];
  const priceRows = tables.get(PRICE) ?? [];
  if (!nominal.length || !priceRows.length) throw new Error("BEA 표 2.4.5U · 2.4.4U 를 찾지 못했다");

  // 들여쓰기 단계와 본표 끝(덧붙임 줄의 시작)
  const byCode = new Map();
  for (const r of nominal) if (!byCode.has(r.code)) byCode.set(r.code, r);
  let addenda = false;
  const depthAt = new Map();
  for (const row of nominal) {
    const parent = row.parents.map((p) => byCode.get(p)).filter((p) => p && p.line < row.line).sort((a, b) => b.line - a.line)[0];
    if (!parent && row.line > nominal[0].line) addenda = true;
    row.depth = addenda || !parent ? 0 : (depthAt.get(parent.line) ?? 0) + 1;
    row.addenda = addenda;
    row.parentLine = parent?.line;
    depthAt.set(row.line, row.depth);
  }
  const main = nominal.filter((r) => !r.addenda);
  main.forEach((r, i) => (r.leaf = !(main[i + 1] && main[i + 1].depth > r.depth)));
  // 물가지수는 같은 줄번호의 계열(이름이 같은지 확인)
  const priceAt = new Map(priceRows.map((r) => [r.line, r]));
  for (const r of main) {
    const p = priceAt.get(r.line);
    r.priceCode = p && p.label === r.label ? p.code : undefined;
  }

  const wanted = new Set([...main.map((r) => r.code), ...main.map((r) => r.priceCode).filter(Boolean), ...(tables.get(INCOME) ?? []).map((r) => r.code), "DPCERG", "DPCERX", "A067RX", "A229RX"]);
  const read = (lines, from) => {
    const out = new Map();
    for (const raw of lines.slice(1)) {
      const code = raw.slice(0, raw.indexOf(","));
      if (!wanted.has(code)) continue;
      const [, period, value] = splitCsv(raw);
      if (Number(period.slice(0, 4)) < from) continue;
      const num = Number(value.replace(/,/g, ""));
      if (value === "" || !Number.isFinite(num)) continue;
      if (!out.has(code)) out.set(code, new Map());
      out.get(code).set(period, num);
    }
    return out;
  };
  const M = read(dataM, year - 5);
  const A = read(dataA, year - 6);
  const months = [...M.get(main[0].code).keys()].sort();
  const lastM = months.at(-1);
  if (Number(lastM.slice(0, 4)) !== year) throw new Error(`PCE 월간이 ${lastM} 까지다 — ${year}년 자료가 없다`);
  const lastMo = Number(lastM.slice(5));
  const monthsOf = (y, a = 1, b = lastMo) => Array.from({ length: b - a + 1 }, (_, i) => `${y}M${String(a + i).padStart(2, "0")}`);
  const mean = (code, periods) => {
    const s = M.get(code);
    let sum = 0;
    for (const p of periods) {
      const v = s?.get(p);
      if (v === undefined) return NaN;
      sum += v;
    }
    return sum / periods.length;
  };
  /** 같은 달들끼리의 전년비(%) */
  const yoy = (code, periods) => growth(mean(code, periods.map((p) => `${Number(p.slice(0, 4)) - 1}${p.slice(4)}`)), mean(code, periods));
  const annual = (code, y) => A.get(code)?.get(String(y));
  const ytd = monthsOf(year);
  const prevYtd = monthsOf(year - 1);
  const h1 = monthsOf(year, 1, Math.min(6, lastMo));
  const last3 = monthsOf(year, lastMo - 2, lastMo);
  const total = main[0].code;
  const stat = (code) => {
    const row = byCode.get(code);
    const g26 = yoy(code, ytd);
    const g25 = yoy(code, prevYtd);
    const price = row?.priceCode ? yoy(row.priceCode, ytd) : NaN;
    const price25 = row?.priceCode ? yoy(row.priceCode, prevYtd) : NaN;
    return {
      code, label: row?.label, line: row?.line, depth: row?.depth, leaf: row?.leaf,
      level: mean(code, ytd) / 1000, // 십억 달러(연율)
      share: (100 * mean(code, ytd)) / mean(total, ytd),
      share25: (100 * mean(code, prevYtd)) / mean(total, prevYtd),
      trend: 100 * ((annual(code, year - 1) / annual(code, year - 5)) ** 0.25 - 1),
      a25: growth(annual(code, year - 2), annual(code, year - 1)),
      g25, g26, d: g26 - g25,
      price, price25,
      real: 100 * ((1 + g26 / 100) / (1 + price / 100) - 1),
      real25: 100 * ((1 + g25 / 100) / (1 + price25 / 100) - 1),
      h1: yoy(code, h1), m3: yoy(code, last3),
      contrib: (100 * (mean(code, ytd) - mean(code, prevYtd))) / mean(total, prevYtd),
      contrib25: (100 * (mean(code, prevYtd) - mean(code, monthsOf(year - 2)))) / mean(total, monthsOf(year - 2)),
    };
  };
  return { main, byCode, M, A, months, lastM, lastMo, monthsOf, mean, yoy, annual, stat, total, income: tables.get(INCOME) ?? [], source: BASE };
}

/** CPI-U 미국 도시 평균 · 비계절조정 — us_consumption/cpi 의 원자료 파일 */
export function loadCpi(dir, year) {
  const file = (name) => [name, `${name}.txt`].map((n) => path.join(dir, n)).find((f) => existsSync(f));
  if (!file("cu.item") || !file("cu.data.0.Current")) return null;
  const table = (name) => readFileSync(file(name), "utf8").split(/\r?\n/).slice(1).filter(Boolean).map((line) => line.split("\t").map((c) => c.trim()));
  const items = new Map(table("cu.item").map(([code, name, level, , sort]) => [code, { code, name, level: Number(level), sort: Number(sort) }]));
  const data = new Map(); // 품목코드 → "YYYYMmm" → 지수
  for (const [id, y, period, value] of table("cu.data.0.Current")) {
    if (!id.startsWith("CUUR0000") || Number(y) < year - 2 || value === "" || value === "-") continue;
    const item = id.slice(8);
    if (!data.has(item)) data.set(item, new Map());
    data.get(item).set(`${y}${period}`, Number(value));
  }
  const all = data.get("SA0");
  const lastMo = Math.max(...[...all.keys()].filter((p) => p.startsWith(String(year)) && /M(0\d|1[0-2])$/.test(p)).map((p) => Number(p.slice(5))));
  const key = (y, m) => `${y}M${String(m).padStart(2, "0")}`;
  /** y 년 a~b 월 평균의 전년비(%) — 두 해 모두 값이 있는 달만 쓴다(2025년 10월은 발표가 없다) */
  const yoy = (item, y = year, a = 1, b = lastMo) => {
    const s = data.get(item);
    if (!s) return NaN;
    let now = 0, before = 0, n = 0;
    for (let m = a; m <= b; m++) {
      const x = s.get(key(y, m)), z = s.get(key(y - 1, m));
      if (x === undefined || z === undefined) continue;
      now += x; before += z; n++;
    }
    return n >= Math.min(3, b - a + 1) ? growth(before, now) : NaN;
  };
  const missing = Array.from({ length: lastMo }, (_, i) => i + 1).filter((m) => all.get(key(year, m)) === undefined || all.get(key(year - 1, m)) === undefined);
  const monthly = (item, y, m) => data.get(item)?.get(key(y, m));
  return { items, data, lastMo, yoy, missing, monthly };
}

/** FRED 계열(us-2026-fetch.mjs) — 계열마다 그 해의 가장 최근 달까지 */
export function loadFred(file, year) {
  if (!existsSync(file)) return null;
  const raw = JSON.parse(readFileSync(file, "utf8"));
  const key = (y, m) => `${y}-${String(m).padStart(2, "0")}`;
  const get = (id) => raw.series[id];
  const stat = (id) => {
    const s = get(id);
    if (!s) return null;
    const months = Object.keys(s.obs).sort();
    const last = months.at(-1);
    const inYear = months.filter((p) => p.startsWith(String(year))).map((p) => Number(p.slice(5)));
    if (!inYear.length) return { ...s, id, last, lastValue: s.obs[last], stale: true };
    const avg = (y, list) => {
      const vals = list.map((m) => s.obs[key(y, m)]).filter((v) => v !== undefined);
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : NaN;
    };
    const both = inYear.filter((m) => s.obs[key(year - 1, m)] !== undefined);
    const full = (y) => avg(y, Array.from({ length: 12 }, (_, i) => i + 1));
    const now = avg(year, both), before = avg(year - 1, both), before2 = avg(year - 2, both);
    return {
      ...s, id, last, lastValue: s.obs[last], lastMo: Math.max(...inYear), months: both,
      now, before, before2, y24: full(year - 2), y25: full(year - 1),
      yoy: growth(before, now), yoyPrev: growth(before2, before), diff: now - before, diffPrev: before - before2,
    };
  };
  return { raw, get, stat, fetchedAt: raw.fetchedAt };
}

const DEMO_KO = {
  Overview: "전체", "<40": "40세 미만", "40-60": "40~60세", ">60": "60세 초과",
  "High school or less": "고졸 이하", "Some college": "대학 중퇴·전문대", "BA or higher": "대졸 이상",
  "<$50k": "5만 달러 미만", "$50k-$100k": "5만~10만 달러", ">$100k": "10만 달러 초과",
  Midwest: "중서부", Northeast: "북동부", South: "남부", West: "서부",
};
const DEMO_KIND = { "<40": "연령", "40-60": "연령", ">60": "연령", "High school or less": "학력", "Some college": "학력", "BA or higher": "학력", "<$50k": "가구소득", "$50k-$100k": "가구소득", ">$100k": "가구소득", Midwest: "지역", Northeast: "지역", South: "지역", West: "지역", Overview: "전체" };
const SCE_ITEM_KO = { Clothing: "의류", Education: "교육", Food: "식품", Housing: "주거", "Medical care": "의료", Recreation: "여가·오락", Transportation: "교통", Utilities: "공공요금", Electronics: "전자제품", Furniture: "가구", "Home appliances": "가전", "Home repairs": "주택 수리", "House or apartment": "주택", Vacations: "휴가 여행", Vehicles: "차량", Essential: "필수 지출", "Non-essential": "비필수 지출" };

/** 뉴욕 연준 SCE 가계지출 설문(4 · 8 · 12월) — 머리글 여섯 줄 아래 조사 회차마다 한 줄 */
export function loadSceSpending(file) {
  if (!existsSync(file)) return null;
  const book = readXlsx(file);
  const rows = book.rows(0);
  const H = rows.slice(0, 6);
  const waves = rows.slice(6).filter((r) => typeof r[0] === "number" && r[0] > 200000);
  const cols = [];
  for (let c = 1; c < H[0].length; c++) cols.push({ c, part: H[0][c], menu: H[1][c], sub: H[2][c] || "", group: H[4][c], item: H[5][c] || "" });
  /** 조건에 맞는 칸 하나의 회차별 값 */
  const series = (pred) => {
    const col = cols.find(pred);
    return col ? Object.fromEntries(waves.filter((r) => typeof r[col.c] === "number").map((r) => [String(r[0]), r[col.c]])) : null;
  };
  const groups = ["Overview", "<40", "40-60", ">60", "<$50k", "$50k-$100k", ">$100k", "High school or less", "Some college", "BA or higher"];
  const pastChange = Object.fromEntries(groups.map((g) => [g, series((x) => x.part === "EXPERIENCES" && x.menu === "Change in spending" && x.group === g)]));
  const expected = Object.fromEntries(groups.map((g) => [g, series((x) => x.part === "EXPECTATIONS" && x.sub === "Total spending" && x.group === g)]));
  const largeAny = Object.fromEntries(groups.map((g) => [g, series((x) => x.part === "EXPERIENCES" && x.sub === "Any large purchase" && x.group === g)]));
  const items = [...new Set(cols.filter((x) => x.part === "EXPERIENCES" && x.sub === "Specific items").map((x) => x.item))];
  const largeItem = Object.fromEntries(items.map((it) => [it, Object.fromEntries(groups.map((g) => [g, series((x) => x.part === "EXPERIENCES" && x.sub === "Specific items" && x.group === g && x.item === it)]))]));
  const cats = [...new Set(cols.filter((x) => x.sub === "By expense category").map((x) => x.item))];
  const expectedCat = Object.fromEntries(cats.map((it) => [it, Object.fromEntries(groups.map((g) => [g, series((x) => x.sub === "By expense category" && x.group === g && x.item === it)]))]));
  const needs = Object.fromEntries(["Essential", "Non-essential"].map((it) => [it, Object.fromEntries(groups.map((g) => [g, series((x) => x.sub === "Needs/wants" && x.group === g && x.item === it)]))]));
  return { waves: waves.map((r) => String(r[0])), groups, pastChange, expected, largeAny, largeItem, expectedCat, needs, ko: DEMO_KO, kind: DEMO_KIND, itemKo: SCE_ITEM_KO };
}

/** 뉴욕 연준 SCE 월간 — 집단별 시트(4번째 줄이 머리글) */
export function loadSceMonthly(file) {
  if (!existsSync(file)) return null;
  const book = readXlsx(file);
  const demo = (sheet) => {
    if (!book.sheets.some((s) => s.name === sheet)) return null;
    const rows = book.rows(sheet);
    const at = rows.findIndex((r) => r.some((v) => typeof v === "string" && /^Age Under 40/.test(v)));
    if (at < 0) return null;
    const head = rows[at];
    const out = {};
    for (let c = 1; c < head.length; c++) {
      if (!head[c]) continue;
      out[head[c]] = Object.fromEntries(rows.slice(at + 1).filter((r) => typeof r[0] === "number" && typeof r[c] === "number").map((r) => [String(r[0]), r[c]]));
    }
    return out;
  };
  return { spending: demo("HH Spending Change Demo"), income: demo("HH Income Change Demo"), delinquency: demo("Delinquency expectations Demo") };
}

/** 뉴욕 연준 가계부채 · 신용 보고서 — 분기 표("26:Q3" 꼴의 줄) */
export function loadHhd(file) {
  if (!existsSync(file)) return null;
  const book = readXlsx(file);
  const table = (sheet) => {
    if (!book.sheets.some((s) => s.name === sheet)) return null;
    const rows = book.rows(sheet);
    const first = rows.findIndex((r) => typeof r[0] === "string" && /^\d\d:Q\d$/.test(r[0]));
    if (first < 1) return null;
    const head = rows[first - 1].map((h) => (typeof h === "string" ? h.trim() : h));
    const quarters = rows.slice(first).filter((r) => typeof r[0] === "string" && /^\d\d:Q\d$/.test(r[0]));
    return { title: String(rows[0][0] ?? "").trim(), head, quarters: quarters.map((r) => `20${r[0].slice(0, 2)}Q${r[0].slice(4)}`), value: (name, q) => quarters.find((r) => `20${r[0].slice(0, 2)}Q${r[0].slice(4)}` === q)?.[head.indexOf(name)] };
  };
  return { byAge: table("Page 24 Data"), cardByAge: table("Page 27 Data"), autoByAge: table("Page 26 Data"), byLoan: table("Page 12 Data") };
}

/**
 * 연준 분배 금융계정(DFA) — dfa.zip 안의 dfa-<kind>-levels.csv (kind: income · networth · age · generation · education · race)
 * @returns {{ quarters: string[], groups(kind): string[], value(kind, group, quarter, column = "Net worth"): number, columns(kind): string[] }}
 */
export function loadDfa(file) {
  if (!existsSync(file)) return null;
  const zip = unzipSync(readFileSync(file));
  const tables = {};
  for (const [name, bytes] of Object.entries(zip)) {
    const m = name.match(/dfa-(\w+)-levels\.csv$/);
    if (!m) continue;
    const lines = strFromU8(bytes).trim().split(/\r?\n/).map((l) => l.split(","));
    const head = lines[0];
    const rows = new Map();
    for (const cells of lines.slice(1)) rows.set(`${cells[1]}|${cells[0].replace(":", "")}`, cells);
    tables[m[1]] = { head, rows, groups: [...new Set(lines.slice(1).map((c) => c[1]))], quarters: [...new Set(lines.slice(1).map((c) => c[0].replace(":", "")))] };
  }
  if (!tables.income) return null;
  return {
    quarters: tables.income.quarters,
    groups: (kind) => tables[kind]?.groups ?? [],
    columns: (kind) => tables[kind]?.head.slice(2) ?? [],
    value: (kind, group, quarter, column = "Net worth") => {
      const t = tables[kind];
      const i = t?.head.indexOf(column) ?? -1;
      const row = t?.rows.get(`${group}|${quarter}`);
      return row && i >= 0 ? Number(row[i]) : NaN;
    },
  };
}

/**
 * 뉴욕 연준 경제 이질성 지표(EHI) — 집단별 소매지출(Numerator 패널, 자동차 · 휘발유 제외 소매) 전년 동월비(%)
 * @returns {{ groups: string[], months: string[], yoy(sheet, group, "YYYY-MM"): number, avg(sheet, group, year, months[]): number, last: string }}
 *   sheet: "Retail Spending (nominal)" · "Retail Spending (real)" · "Gas Spending (nominal)" · "FoodBev Spending (nominal)" · "FoodBev Spending (real)"
 */
export function loadEhi(file) {
  if (!existsSync(file)) return null;
  const book = readXlsx(file);
  const cache = new Map();
  const table = (sheet) => {
    if (cache.has(sheet)) return cache.get(sheet);
    const rows = book.rows(sheet);
    const h = rows.findIndex((r) => r && r[0] === "Date");
    const cols = new Map();
    rows[h].forEach((c, i) => {
      const m = String(c ?? "").match(/^(.*), year-over-year$/);
      if (m) cols.set(m[1].replace(/\s*\(.*\)/, ""), i);
    });
    const data = new Map();
    for (const r of rows.slice(h + 1)) {
      if (!r || typeof r[0] !== "number" || r[1] === "" || r[1] === undefined) continue;
      const d = new Date(Date.UTC(1899, 11, 30) + r[0] * 86400000);
      data.set(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`, r);
    }
    const t = { cols, data };
    cache.set(sheet, t);
    return t;
  };
  const base = table("Retail Spending (nominal)");
  const months = [...base.data.keys()].sort();
  const yoy = (sheet, group, month) => {
    const t = table(sheet);
    const v = t.data.get(month)?.[t.cols.get(group)];
    return typeof v === "number" ? v : NaN;
  };
  return {
    groups: [...base.cols.keys()], months, last: months.at(-1), yoy,
    avg: (sheet, group, year, list) => {
      const vals = list.map((m) => yoy(sheet, group, `${year}-${String(m).padStart(2, "0")}`)).filter(Number.isFinite);
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : NaN;
    },
  };
}

/**
 * 센서스국 가계 동향 조사(HTOPS, 옛 Household Pulse) — 지난 두 달 통상 생활비를 치르기 어려웠다는 응답(집단별)
 * @returns {{ title: string, rows: { section: string, label: string, hard: number, very: number }[] }} hard = (다소 + 매우 어려움) ÷ 응답자(무응답 제외) %
 */
export function loadHtops(file) {
  if (!existsSync(file)) return null;
  const rows = readXlsx(file).rows(0);
  const out = [];
  let section = "";
  for (const r of rows) {
    if (!r || !r[0]) continue;
    const label = String(r[0]);
    if (typeof r[1] !== "number") {
      section = label.trim();
      continue;
    }
    const [total, , , some, very, none] = r.slice(1).map(Number);
    const answered = total - (none || 0);
    out.push({ section: label.trim() === "Total" ? "Total" : section, label: label.trim(), hard: (100 * (some + very)) / answered, very: (100 * very) / answered });
  }
  return { title: String(rows[0]?.[0] ?? ""), rows: out };
}
