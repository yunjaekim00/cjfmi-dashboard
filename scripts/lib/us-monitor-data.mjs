// 美 소비동향 정기 모니터링(워드) — 그래프·본문에 쓰는 수치 계산
//   BEA 개인소득·소비지출(PCE) 월간을 분기 평균으로 묶어 전년 동기 대비 증감율(%)을 낸다.
//   실질 = 명목 ÷ PCE 물가지수(품목별, 표 2.4.4U). 가처분소득·PCE 전체의 실질은 BEA 연쇄 달러 계열.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { growth, loadBea, loadEhi, loadFred, loadHhd } from "./us-2026-data.mjs";

export { growth };
export const prevQ = (q, n = 4) => { let y = +q.slice(0, 4), k = +q.slice(5) - n; while (k < 1) { k += 4; y--; } while (k > 4) { k -= 4; y++; } return `${y}Q${k}`; };
export const qRange = (from, to) => { const out = []; for (let q = from; q <= to; q = prevQ(q, -1)) out.push(q); return out; };
const monthsOfQ = (q) => { const y = q.slice(0, 4), n = +q.slice(5); return [1, 2, 3].map((k) => `${y}M${String((n - 1) * 3 + k).padStart(2, "0")}`); };

export async function loadUsMonitor(root, { beaCache, year = 2026 } = {}) {
  const env = path.join(root, "us_consumption", "env2026");
  const bea = await loadBea({ cacheDir: beaCache, year });
  const fred = loadFred(path.join(env, "fred.json"), year);
  const ehi = loadEhi(path.join(env, "ehi-national.xlsx"));
  const hhd = loadHhd(path.join(env, "hhd.xlsx"));
  const pumdFile = path.join(root, "us_consumption", "ce_pumd_tables.json");
  const pumd = existsSync(pumdFile) ? JSON.parse(readFileSync(pumdFile, "utf8")) : null;
  if (!fred || !ehi || !hhd || !pumd) throw new Error("자료가 모자란다 — us_consumption/env2026 · ce_pumd_tables.json 확인");

  // 가장 최근의 꽉 찬 분기
  const lastQn = Math.floor(bea.lastMo / 3);
  if (lastQn < 1) throw new Error("그 해의 분기가 아직 없다");
  const LAST = `${year}Q${lastQn}`;
  /** 여러 계열의 합(코드 또는 [코드…])의 분기 평균 — 백만 달러(연율) */
  const level = (codes, q) => [].concat(codes).reduce((s, c) => s + bea.mean(c, monthsOfQ(q)), 0);
  const gN = (codes, q) => growth(level(codes, prevQ(q)), level(codes, q));
  /** 물가지수(가중: 명목 금액) 상승률 */
  const price = (codes, q) => {
    const list = [].concat(codes);
    // 실질 합계 = Σ 명목/물가 → 묵시적 물가 상승률
    const realNow = list.reduce((s, c) => s + level(c, q) / bea.mean(bea.byCode.get(c).priceCode, monthsOfQ(q)), 0);
    const realPrev = list.reduce((s, c) => s + level(c, prevQ(q)) / bea.mean(bea.byCode.get(c).priceCode, monthsOfQ(prevQ(q))), 0);
    return { real: growth(realPrev, realNow) };
  };
  const gR = (codes, q) => price(codes, q).real;
  const gP = (codes, q) => 100 * ((1 + gN(codes, q) / 100) / (1 + gR(codes, q) / 100) - 1);
  /** 한 계열(소득 표 · 연쇄 달러 · 물가지수)의 분기 평균과 그 증감율 */
  const qv = (code, q) => bea.mean(code, monthsOfQ(q));
  const gv = (code, q) => growth(qv(code, prevQ(q)), qv(code, q));
  const mYoY = (code, p) => bea.yoy(code, [p]);

  // FRED 월간 → 분기
  const fq = (id, q, how = "mean") => { const s = fred.get(id)?.obs ?? {}; const v = monthsOfQ(q).map((p) => s[`${p.slice(0, 4)}-${p.slice(5)}`]).filter((x) => x !== undefined); return v.length === 3 || (how === "any" && v.length) ? v.reduce((a, b) => a + b, 0) / v.length : NaN; };
  const fg = (id, q) => growth(fq(id, prevQ(q)), fq(id, q));
  const fm = (id, ym) => fred.get(id)?.obs?.[ym];
  const fLast = (id) => Object.keys(fred.get(id)?.obs ?? {}).sort().at(-1);

  return { bea, fred, ehi, hhd, pumd, year, LAST, level, gN, gR, gP, qv, gv, mYoY, fq, fg, fm, fLast, monthsOfQ };
}
