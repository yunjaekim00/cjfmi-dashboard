#!/usr/bin/env node
// 한국 소비 2026년 분석의 원자료 수집 — 국가데이터처 KOSIS · 한국은행 ECOS · FRED(유가). kr_consumption/data2026/*.json 에 쓴다.
//   node scripts/kr-2026-fetch.mjs            전부
//   node scripts/kr-2026-fetch.mjs retail cpi  고른 것만
// 인증키는 .env.local(KOSIS_API_KEY · ECOS_API_KEY). 받은 표는 가공하지 않고 { rows: [...] } 로 둔다(분석은 scripts/lib/kr-2026-data.mjs).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ecos, kosis } from "./lib/kr-api.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "kr_consumption", "data2026");
mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2);
const Y0 = 2021, Y1 = 2026;
const M = { start: `${Y0}01`, end: `${Y1}12` };
const Q = { start: `${Y0}Q1`, end: `${Y1}Q4` };
const failed = [];

const slimK = (rows) => rows.map((r) => ({ c1: r.C1, n1: r.C1_NM, c2: r.C2, n2: r.C2_NM, c3: r.C3, n3: r.C3_NM, itm: r.ITM_ID, itmNm: r.ITM_NM, unit: r.UNIT_NM, t: r.PRD_DE, v: Number(r.DT) })).filter((r) => Number.isFinite(r.v));
const slimE = (rows) => rows.map((r) => ({ c1: r.ITEM_CODE1, n1: r.ITEM_NAME1, c2: r.ITEM_CODE2, n2: r.ITEM_NAME2, c3: r.ITEM_CODE3, n3: r.ITEM_NAME3, unit: r.UNIT_NAME, t: r.TIME, v: Number(r.DATA_VALUE) })).filter((r) => Number.isFinite(r.v));
/** KOSIS 는 한 번에 4만 셀 — 해를 나눠 받는다 */
async function kosisYears(q, step = 2) {
  const rows = [];
  for (let y = Y0; y <= Y1; y += step) {
    const end = Math.min(y + step - 1, Y1);
    const part = q.prdSe === "Q" ? { start: `${y}01`, end: `${end}04` } : { start: `${y}01`, end: `${end}12` };
    try {
      rows.push(...(await kosis({ ...q, ...part })));
    } catch (error) {
      if (!/데이터가 존재하지/.test(error.message)) throw error;
    }
  }
  return rows;
}

const JOBS = {
  // 소매판매액지수 — 재별 · 상품군별 (경상 T1 · 불변 T2)
  retail: async () => ({ source: "국가데이터처 서비스업동향조사 · KOSIS DT_1K41012 소매판매액지수(재별 및 상품군별, 2020=100)", rows: slimK(await kosisYears({ tblId: "DT_1K41012", itmId: ["T1", "T2"], objs: [["ALL"]] })) }),
  // 소매업태별 판매액지수
  channel: async () => ({ source: "국가데이터처 서비스업동향조사 · KOSIS DT_1K41013 소매업태별 판매액지수(2020=100)", rows: slimK(await kosisYears({ tblId: "DT_1K41013", itmId: ["T1", "T2"], objs: [["ALL"]] })) }),
  // 서비스업생산지수 — 소비 관련 업종
  service: async () => ({
    source: "국가데이터처 서비스업동향조사 · KOSIS DT_1KC2020 서비스업생산지수(2020=100)",
    rows: slimK(await kosisYears({ tblId: "DT_1KC2020", itmId: ["T1", "T2"], objs: [["T", "G", "G47", "H", "H49", "H511", "I", "I55", "I56", "I561", "I562", "J", "J59", "J61", "K", "L", "N752", "P", "P855", "Q", "Q86", "R", "R90", "R911", "R912", "S", "S96", "S961"]] })),
  }),
  // 온라인쇼핑 상품군별 거래액(계 · 모바일)
  online: async () => ({ source: "국가데이터처 온라인쇼핑동향조사 · KOSIS DT_1KE10071 판매매체별/상품군별 거래액(백만원)", rows: slimK(await kosisYears({ tblId: "DT_1KE10071", itmId: "ALL", objs: [["ALL"], ["00", "10"]] })) }),
  // 소비자물가지수 — 지출목적별(품목 포함)
  cpi: async () => ({ source: "국가데이터처 소비자물가조사 · KOSIS DT_1M25001 지출목적별 소비자물가지수(품목 포함, 2025=100, 전국)", rows: slimK(await kosisYears({ tblId: "DT_1M25001", itmId: "ALL", objs: [["T10"], ["ALL"]] }, 1)) }),
  // 소비자물가지수 — 품목성질별(농축수산물 · 가공식품 · 외식 등)
  cpiKind: async () => ({ source: "국가데이터처 소비자물가조사 · KOSIS DT_1M25002 품목성질별 소비자물가지수(2025=100, 전국)", rows: slimK(await kosisYears({ tblId: "DT_1M25002", itmId: "ALL", objs: [["T10"], ["ALL"]] }, 1)) }),
  // 취업자 — 연령별
  jobs: async () => ({ source: "국가데이터처 경제활동인구조사 · KOSIS DT_1DA7024S 성/연령별 취업자(천 명)", rows: slimK(await kosisYears({ tblId: "DT_1DA7024S", itmId: "ALL", objs: [["0"], ["00", "75", "30", "40", "50", "60", "91", "92"]] })) }),
  // 국민계정 — 지출(실질 · 명목, 원계열 · 계절조정)
  gdp: async () => {
    const out = {};
    for (const [key, stat] of [["realNsa", "200Y110"], ["realSa", "200Y108"], ["nomNsa", "200Y109"]]) out[key] = slimE(await ecos({ stat, cycle: "Q", ...Q }));
    return { source: "한국은행 국민계정 · ECOS 200Y110(원계열 실질) · 200Y108(계절조정 실질) · 200Y109(원계열 명목) 국내총생산에 대한 지출(십억원)", ...out };
  },
  // 가계 최종소비지출 — 목적별 · 형태별 (원계열 명목 · 실질)
  hhcons: async () => {
    const out = {};
    for (const [key, stat] of [["purposeNom", "200Y142"], ["purposeReal", "200Y143"], ["typeNom", "200Y146"], ["typeReal", "200Y147"]]) out[key] = slimE(await ecos({ stat, cycle: "Q", ...Q }));
    return { source: "한국은행 국민계정 · ECOS 200Y142/143(목적별 명목/실질) · 200Y146/147(형태별 명목/실질) 가계 최종소비지출(원계열, 십억원)", ...out };
  },
  // 소비자동향조사 — 전체 + 연령 · 소득 · 직업 · 주거별
  csi: async () => {
    const rows = [];
    for (const code of ["FME", "FMAA", "FMAB", "FMBA", "FMBB", "FMCA", "FMCB", "FMCCA", "FMCCB", "FMCCC", "FMCCD", "FMCCG", "FMDB", "FMFA", "FMFB", "FMFC", "FMBG"]) rows.push(...slimE(await ecos({ stat: "511Y002", cycle: "M", ...M, items: [code] })));
    return { source: "한국은행 소비자동향조사 · ECOS 511Y002(전국, 월)", rows };
  },
  // 금리 · 가계신용 · 주택가격 · 주가 · 환율 · 국제수지 · 물가
  finance: async () => {
    const out = {};
    const get = async (key, q) => {
      try {
        out[key] = slimE(await ecos(q));
      } catch (error) {
        failed.push(`finance.${key}: ${error.message}`);
      }
    };
    await get("baseRate", { stat: "722Y001", cycle: "M", ...M, items: ["0101000"] });
    await get("loanRate", { stat: "121Y006", cycle: "M", ...M });
    await get("hhCredit", { stat: "151Y001", cycle: "Q", ...Q });
    await get("housePrice", { stat: "901Y062", cycle: "M", ...M });
    await get("kospi", { stat: "901Y014", cycle: "M", ...M });
    await get("fx", { stat: "731Y006", cycle: "M", ...M });
    // 국제수지는 항목이 많아 여행 · 서비스만 골라 받는다
    out.bop = [];
    for (const code of ["200000", "2C0000", "2C1000", "2C2000"]) {
      try {
        out.bop.push(...slimE(await ecos({ stat: "301Y013", cycle: "M", ...M, items: [code] })));
      } catch (error) {
        failed.push(`finance.bop.${code}: ${error.message}`);
      }
    }
    await get("cpi", { stat: "901Y009", cycle: "M", ...M, items: ["0"] });
    await get("cpiSpecial", { stat: "901Y010", cycle: "M", ...M });
    await get("wageIndex", { stat: "901Y102", cycle: "Q", ...Q });
    return { source: "한국은행 ECOS — 722Y001 기준금리 · 121Y006 예금은행 대출금리(신규) · 151Y001 가계신용 · 901Y062 주택매매가격지수(KB) · 901Y014 주가 · 731Y006 환율 · 301Y013 국제수지 · 901Y009/010 소비자물가 · 901Y102 시간당 명목임금지수", ...out };
  },
  // 유가(두바이 · 브렌트, 월평균) — FRED
  oil: async () => {
    const out = {};
    for (const id of ["POILDUBUSDM", "DCOILBRENTEU"]) {
      const text = await (await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${Y0}-01-01`, { signal: AbortSignal.timeout(40_000) })).text();
      out[id] = text.trim().split("\n").slice(1).map((l) => l.split(",")).filter((p) => p[1] && p[1] !== ".").map(([t, v]) => ({ t, v: Number(v) }));
    }
    return { source: "FRED — POILDUBUSDM(두바이유, 월) · DCOILBRENTEU(브렌트유, 일)", ...out };
  },
};

for (const [name, job] of Object.entries(JOBS)) {
  if (only.length && !only.includes(name)) continue;
  try {
    const data = await job();
    const count = Object.values(data).filter(Array.isArray).reduce((s, a) => s + a.length, 0);
    writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify({ fetchedAt: new Date().toISOString(), ...data }));
    console.error(`${name.padEnd(10)} ${String(count).padStart(7)} 행`);
  } catch (error) {
    failed.push(`${name}: ${error.message}`);
    console.error(`${name.padEnd(10)} 실패 — ${error.message}`);
  }
}
if (failed.length) console.error(`⚠ 못 받은 것 ${failed.length}건 :\n  ${failed.join("\n  ")}`);
console.error(`→ ${OUT}`);
