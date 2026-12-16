// 가계지출조사(CE) 지출을 실질로 — 품목마다 짝이 되는 소비자물가지수(CPI-U, 미국 도시 평균, 연평균)로 나눈다
//
// 실질 값 = 명목 값 × (기준연도 지수 ÷ 그 해 지수). 기준연도는 가장 최근 해(값의 단위: 그 해 가격 달러) —
// 그래서 최근 해의 금액은 명목과 같고, 앞선 해의 금액이 그 사이 물가 상승만큼 커진다.
// BLS 는 CE 의 실질 값을 내지 않는다 — 여기 짝은 이 분석에서 정한 것이다(사용자 지시 2026-12-11: 2021년 이후 실질 기준 분석).
//   · 총지출 · 소득 · CPI 에 짝이 없는 항목(현금 기부, 보험·연금 등)은 전 품목 지수(SA0)
//   · 상위 항목(내식 · 외식 등)은 그 항목의 지수로 직접 나눈다 — 세부 품목의 실질 값을 더한 것과 조금 다르다
import { FOOD_CATS, AWAY_CATS, BEAUTY_CATS } from "./us-ce-cats.mjs";

const ALL_ITEMS = "SA0";

/** 큰 항목 코드 → CPI 품목코드 */
export const CE_CPI = {
  TOTALE: "SA0", FOODTO: "SAF1", FOODHO: "SAF11", FOODAW: "SEFV", ALCBEV: "SAF116", ALCHOM: "SEFW", ALCAWA: "SEFX",
  HOUSIN: "SAH", SHELTE: "SAH1", UTILS: "SAH2", HHOPER: "SA0", HKPGSU: "SEHN", HHFURN: "SAH31", APPARE: "SAA",
  TRANS: "SAT", VEHPUR: "SETA", GASFUE: "SETB", GASOIL: "SETB", VEHOTH: "SAS4", PUBTRA: "SETG",
  HEALTH: "SAM", ENTRTA: "SAR", PERSCA: "SAG1", PERSPR: "SEGB", PERSSE: "SEGC", READIN: "SERG", EDUCAT: "SAE1", TOBACC: "SEGA",
  MISC: "SA0", CASHCO: "SA0", INSPEN: "SA0",
};

/** 분석용 묶음(us-ce-cats.mjs 의 키) → CPI 품목코드 */
export const CAT_CPI = {
  cereal: "SEFA", bread: "SEFB01", cookie: "SEFB03", cake: "SEFB04", procmeat: ["SEFD01", "SEFD02", "SEFE"], procfish: "SEFG02",
  cheese: "SEFJ02", icecream: "SEFJ03", otherdairy: "SEFJ04", procfv: "SEFM", frozen: "SEFT02", soup: "SEFT01", snack: "SEFT03", sauce: "SEFT04",
  prepared: "SEFT06", baby: "SEFT05", sweets: "SEFR", oils: "SEFS", soda: "SEFN01", coffee: "SEFP", juice: "SEFN03",
  meat: "SAF1121", fish: "SEFG01", egg: "SEFH", milk: "SEFJ01", fruit: "SEFK", veg: "SEFL",
  fast: "SEFV02", full: "SEFV01", trip: "SEFV", cafeteria: "SEFV", school: "SEFV", vending: "SEFV04", cater: "SEFV05", pay: "SEFV",
  cosmetics: "SEGB02", hair: "SEGB01", oral: "SEGB01", deo: "SEGB01", device: "SEGB01", wig: "SEGB01", service: "SEGC01",
};

const INCOME_STATS = /^Income (before|after) taxes$/;

/**
 * pumd(us-ce-pumd.py 의 집계)를 실질로 바꾼 사본을 만든다.
 * cpi(품목코드, 해) → 연평균 지수. 돌려주는 것: { pumd: 실질 사본, nominalOf: 실질 값 묶음 → 명목 값 묶음, rows: 쓴 물가지수 목록 }
 */
export function deflatePumd(pumd, cpi) {
  const years = pumd.years;
  const base = years.at(-1);
  const missing = new Set();
  const ratioOne = (item, y) => {
    const a = cpi(item, base), b = cpi(item, y);
    if (!(a > 0 && b > 0)) {
      missing.add(item);
      return cpi(ALL_ITEMS, base) / cpi(ALL_ITEMS, y);
    }
    return a / b;
  };
  /** 지수 여럿이면 배율의 단순 평균 */
  const ratio = (items, y) => {
    const list = [].concat(items);
    return list.reduce((s, item) => s + ratioOne(item, y), 0) / list.length;
  };
  // 코드 → 물가지수: 묶음에 든 세부 코드 먼저, 큰 항목이 덮어쓴다
  const itemOf = new Map();
  const cats = [...FOOD_CATS, ...AWAY_CATS, ...BEAUTY_CATS];
  for (const c of cats) for (const code of c.at(-1)) itemOf.set(code, CAT_CPI[c[0]] ?? ALL_ITEMS);
  for (const [code, item] of Object.entries(CE_CPI)) itemOf.set(code, item);

  const nominalOf = new WeakMap();
  const annual = {};
  for (const [key, byYear] of Object.entries(pumd.annual)) {
    const out = {};
    for (const [y, values] of Object.entries(byYear)) {
      if (!years.includes(Number(y))) continue;
      const cache = new Map();
      const r = (items) => cache.get(items) ?? cache.set(items, ratio(items, Number(y))).get(items);
      out[y] = Object.fromEntries(Object.entries(values).map(([code, value]) => [code, typeof value === "number" ? value * r(itemOf.get(code) ?? ALL_ITEMS) : value]));
    }
    annual[key] = out;
    nominalOf.set(out, byYear);
  }
  const cu = {};
  for (const [key, byYear] of Object.entries(pumd.cu)) {
    const out = {};
    for (const [y, stats] of Object.entries(byYear)) {
      const k = years.includes(Number(y)) ? ratio(ALL_ITEMS, Number(y)) : 1;
      out[y] = Object.fromEntries(Object.entries(stats).map(([name, value]) => [name, INCOME_STATS.test(name) && typeof value === "number" ? value * k : value]));
    }
    cu[key] = out;
  }
  if (missing.size) console.error(`⚠ 실질화: 지수가 없어 전 품목 지수로 대신한 CPI 품목 ${[...missing].join(", ")}`);

  /** 쓴 물가지수 목록 — [구분, 항목 키 또는 코드, CPI 품목코드들, 해마다 지수(기준연도 = 100)] */
  const index = (items, y) => 100 / ratio(items, y);
  const rows = [
    ...Object.entries(CE_CPI).filter(([code]) => !["GASOIL", "HOUSIN", "TRANS"].includes(code)).map(([code, item]) => ({ kind: "항목", key: code, items: [].concat(item) })),
    ...FOOD_CATS.map((c) => ({ kind: "내식", key: c[0], label: c[1], items: [].concat(CAT_CPI[c[0]]) })),
    ...AWAY_CATS.map((c) => ({ kind: "외식", key: c[0], label: c[1], items: [].concat(CAT_CPI[c[0]]) })),
    ...BEAUTY_CATS.map((c) => ({ kind: "뷰티", key: c[0], label: c[1], items: [].concat(CAT_CPI[c[0]]) })),
  ].map((r) => ({ ...r, index: years.map((y) => index(r.items, y)) }));
  return { pumd: { ...pumd, annual, cu }, nominalOf, rows, base };
}
