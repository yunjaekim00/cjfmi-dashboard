// '26.3Q 소비동향 정기 모니터링 — 그래프·본문에 쓰는 수치 계산
//   가계동향조사 마이크로데이터(비농림어가 1인 이상) 집계 + 통계청·한국은행 공식 통계
//   실질 = 명목 × (통계청 공표 항목별 실질/명목 비율). 증감율은 모두 전년 동기 대비(%).
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { loadKr, growth } from "./kr-2026-data.mjs";

const P = "가계지출_소비지출_";
// 항목 = [마이크로데이터 열, 통계청 가계수지 항목 코드(실질 환산용)] 의 묶음
export const ITEMS = {
  소득: [["소득", "A"]],
  소비: [["가계지출_소비지출금액", "F"]],
  여행: [[P + "교통운송_기타운송이용금액", "O8"], [P + "오락문화_단체여행경비", "R9"], [P + "음식숙박_숙박비", "T5"]],
  "가정/가사": [[P + "가정용품가사서비스이용금액", "M"]],
  "패션/뷰티": [[P + "의류신발구입비", "K"], [P + "기타상품서비스_시계장신구구입비", "V3"], [P + "기타상품서비스_이미용서비스이용금액", "V0"], [P + "기타상품서비스_이미용기기구입비", "V1"], [P + "기타상품서비스_위생이미용용품구입비", "V2"]],
  외식: [[P + "음식숙박_식대", "T1"]],
  음식료품: [[P + "식료품비주류음료구입비", "H"]],
  주거비: [[P + "주거수도광열비", "L"]],
  "여가/문화": [[P + "오락문화비", "Q"]],
  내식: [[P + "식료품비주류음료구입비", "H"], [P + "식료품비주류음료_건강보조식품구입비", "IA", -1]],
  패션: [[P + "의류신발구입비", "K"], [P + "기타상품서비스_시계장신구구입비", "V3"]],
  뷰티: [[P + "기타상품서비스_이미용서비스이용금액", "V0"], [P + "기타상품서비스_이미용기기구입비", "V1"], [P + "기타상품서비스_위생이미용용품구입비", "V2"]],
  화장품: [[P + "기타상품서비스_위생이미용용품구입비", "V2"]],
  이미용서비스: [[P + "기타상품서비스_이미용서비스이용금액", "V0"]],
  문화예술: [[P + "오락문화_문화서비스이용금액", "R4"]],
  "운동/오락": [[P + "오락문화_운동오락서비스이용금액", "R3"]],
  단체여행: [[P + "오락문화_단체여행경비", "R9"]],
  숙박: [[P + "음식숙박_숙박비", "T5"]],
  수산해조류: [[P + "식료품비주류음료_신선수산동물구입비", "H6"], [P + "식료품비주류음료_염건수산동물구입비", "H7"], [P + "식료품비주류음료_기타수산동물가공구입비", "H8"], [P + "식료품비주류음료_해조가공품구입비", "I4"]],
  간편식: [[P + "식료품비주류음료_기타식품구입비", "I7"]],
  곡물류: [[P + "식료품비주류음료_곡물구입비", "H1"], [P + "식료품비주류음료_곡물가공품구입비", "H2"]],
  과일채소류: [[P + "식료품비주류음료_과일가공품구입비", "I2"], [P + "식료품비주류음료_채소가공품구입비", "I3"]],
  유지조미류: [[P + "식료품비주류음료_유지류구입비", "I1"], [P + "식료품비주류음료_조미식품구입비", "I6"]],
  육류: [[P + "식료품비주류음료_육류구입비", "H4"]],
  이자비용: [["가계지출_비소비지출_이자비용", "W6"]],
  흑자액: [["흑자액(처분가능소득−소비지출)", "Y2"]],
  근로소득: [["소득_경상소득_근로소득", "B4"]],
  사업소득: [["소득_경상소득_사업소득", "B5"]],
  이전소득: [["소득_경상소득_이전소득", "B7"]],
  비소비지출: [["가계지출_비소비지출금액", "W"]],
};

export const prevQ = (q, back = 4) => { let y = +q.slice(0, 4), n = +q.slice(5); for (let i = 0; i < back; i++) { n--; if (n === 0) { n = 4; y--; } } return `${y}Q${n}`; };
export const qRange = (from, to) => { const out = []; let q = to; while (q >= from) { out.unshift(q); q = prevQ(q, 1); } return out; };
export const qLabel = (q, full = false) => (full || q.endsWith("Q1") ? `'${q.slice(2, 4)}.${q.slice(5)}Q` : `${q.slice(5)}Q`);
const qMonths = (q) => { const y = q.slice(0, 4), n = +q.slice(5); return [1, 2, 3].map((k) => `${y}${String((n - 1) * 3 + k).padStart(2, "0")}`); };
const kq = (q) => `${q.slice(0, 4)}0${q.slice(5)}`; // KOSIS 분기 표기

export function loadMonitor(root) {
  const dir = path.join(root, "kr_consumption", "monitor2026");
  const read = (n) => JSON.parse(readFileSync(path.join(dir, n + ".json"), "utf8"));
  const micro = read("micro");
  const colAt = new Map(micro.cols.map((c, i) => [c, i]));
  const kr = loadKr(path.join(root, "kr_consumption", "data2026"));
  const idx = (rows) => { const m = new Map(); for (const r of rows) m.set(`${r.c1}|${r.t}`, r.v); return m; };
  const hhReal = idx(read("hhReal")), hhNom = idx(read("hhNom"));
  const quarters = Object.keys(micro.groups["전체"]).sort();
  const LAST = quarters.at(-1);

  const col = (g, q, name) => { const i = colAt.get(name); if (i === undefined) throw new Error("열 없음: " + name); return micro.groups[g]?.[q]?.mean[i] ?? NaN; };
  /** 명목(원, 가구당 월평균) */
  const nom = (g, item, q) => ITEMS[item].reduce((s, [c, , sign = 1]) => s + sign * col(g, q, c), 0);
  /** 실질 — 항목별로 통계청 공표 실질/명목 비율을 곱한다 */
  const real = (g, item, q) => ITEMS[item].reduce((s, [c, code, sign = 1]) => {
    const r = hhReal.get(`${code}|${kq(q)}`), n = hhNom.get(`${code}|${kq(q)}`);
    if (!Number.isFinite(r) || !Number.isFinite(n) || n === 0) throw new Error(`실질 환산 비율 없음: ${code} ${q}`);
    return s + sign * col(g, q, c) * (r / n);
  }, 0);
  const yoy = (fn) => (g, item, q) => growth(fn(g, item, prevQ(q)), fn(g, item, q));
  const gN = yoy(nom), gR = yoy(real);
  /** 항목 a 에서 b 를 뺀 것의 증감율 */
  const gDiff = (fn, g, a, b, q) => growth(fn(g, a, prevQ(q)) - fn(g, b, prevQ(q)), fn(g, a, q) - fn(g, b, q));
  const n = (g, q) => micro.groups[g]?.[q]?.n, share = (g, q) => 100 * micro.groups[g][q].w / micro.groups["전체"][q].w;

  // 월 계열 → 분기 평균/합
  const qAvg = (s, q) => { const v = qMonths(q).map((m) => s?.get(m)); return v.every(Number.isFinite) ? v.reduce((a, b) => a + b, 0) / 3 : NaN; };
  const qSum = (s, q) => { const v = qMonths(q).map((m) => s?.get(m)); return v.every(Number.isFinite) ? v.reduce((a, b) => a + b, 0) : NaN; };
  const gQ = (s, q, f = qAvg) => growth(f(s, prevQ(q)), f(s, q));

  // 업태별 상품군 판매액지수(경상)
  const cg = new Map(); for (const r of read("channelGoods")) { const k = `${r.c1}|${r.i}`; if (!cg.has(k)) cg.set(k, new Map()); cg.get(k).set(r.t, r.v); }
  const channelGoods = (code, kind = "T1") => cg.get(`${code}|${kind}`);
  const series = (rows) => new Map(rows.map((r) => [r.t, r.v]));
  const lead = series(read("lead")), mortgage = series(read("mortgage")), mortgageRate = series(read("mortgageRate"));
  const extra = existsSync(path.join(dir, "external.json")) ? read("external") : {};

  return { micro, kr, quarters, LAST, nom, real, gN, gR, gDiff, n, share, col, qAvg, qSum, gQ, channelGoods, lead, mortgage, mortgageRate, hhReal, hhNom, kq, extra };
}
