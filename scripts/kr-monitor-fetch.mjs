// '26.3Q 소비동향 정기 모니터링(워드)용 공식 통계 수집 — KOSIS · ECOS. 결과: kr_consumption/monitor2026/*.json
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { kosis, ecos } from "./lib/kr-api.mjs";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "kr_consumption", "monitor2026");
const save = (name, data) => { writeFileSync(path.join(OUT, name + ".json"), JSON.stringify(data)); console.log(name, Array.isArray(data) ? data.length : Object.keys(data).length); };
const slim = (rows) => rows.map((r) => ({ t: r.PRD_DE, c1: r.C1, n1: r.C1_NM, c2: r.C2, n2: r.C2_NM, i: r.ITM_ID, v: Number(r.DT) }));
const chunks = async (fn, ranges) => { const all = []; for (const [s, e] of ranges) all.push(...(await fn(s, e))); return all; };

const jobs = {
  // 가계수지 실질(전국 1인이상) — 전체가구, 2019~
  hhReal: async () => slim(await chunks((s, e) => kosis({ tblId: "DT_1L9U118", itmId: "T110", objs: [["ALL"]], prdSe: "Q", start: s, end: e }), [["201901", "202104"], ["202201", "202404"], ["202501", "202604"]])),
  // 가계수지 명목(전국 1인이상)
  hhNom: async () => slim(await chunks((s, e) => kosis({ tblId: "DT_1L9U101", itmId: "T110", objs: [["ALL"]], prdSe: "Q", start: s, end: e }), [["201901", "202104"], ["202201", "202404"], ["202501", "202604"]])),
  // 업태별 상품군 판매액지수
  channelGoods: async () => slim(await chunks((s, e) => kosis({ tblId: "DT_1K41014", itmId: ["T1", "T2"], objs: [["ALL"]], prdSe: "M", start: s, end: e }), [["202001", "202212"], ["202301", "202612"]])),
  // 선행종합지수
  lead: async () => (await ecos({ stat: "901Y067", cycle: "M", start: "201001", end: "202612", items: ["I16A"] })).map((r) => ({ t: r.TIME, v: Number(r.DATA_VALUE) })),
  // 주택관련대출(예금취급기관) · 주담대 금리(신규취급액)
  mortgage: async () => (await ecos({ stat: "151Y005", cycle: "M", start: "202201", end: "202612", items: ["11100A0"] })).map((r) => ({ t: r.TIME, v: Number(r.DATA_VALUE), n: r.ITEM_NAME1, u: r.UNIT_NAME })),
  mortgageRate: async () => (await ecos({ stat: "121Y006", cycle: "M", start: "202201", end: "202612", items: ["BECBLA0302"] })).map((r) => ({ t: r.TIME, v: Number(r.DATA_VALUE), n: r.ITEM_NAME1 })),
};
const only = process.argv.slice(2);
for (const [name, fn] of Object.entries(jobs)) {
  if (only.length && !only.includes(name)) continue;
  try { save(name, await fn()); } catch (e) { console.log(name, "실패:", e.message); }
}
