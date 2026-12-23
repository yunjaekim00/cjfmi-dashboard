// '26.3Q 소비동향 정기 모니터링(워드) — 2023년 3분기 보고서를 틀로 삼아 본문과 그래프 23개를 2026년 3분기 기준으로 다시 만든다.
//   틀: documents/[미경연] '23.3Q 소비동향 정기 모니터링_20231218_F.docx (고치지 않는다)
//   자료: kr_consumption/monitor2026/*.json (kr-monitor-micro.py · kr-monitor-fetch.mjs) + kr_consumption/data2026/*.json
//   실행: node scripts/kr-monitor-2026.mjs [--text] [--out 파일]
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { growth } from "./lib/kr-2026-data.mjs";
import { loadMonitor, qRange, prevQ } from "./lib/kr-monitor-data.mjs";
import { buildMonitorDocx } from "./lib/monitor-docx.mjs";
import { spreadLabels as spread } from "./lib/docx-chart.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const TEMPLATE = path.join(ROOT, "documents", "[미경연] '23.3Q 소비동향 정기 모니터링_20231218_F.docx");
const OUT = args.includes("--out") ? path.resolve(args[args.indexOf("--out") + 1]) : path.join(ROOT, "documents", "[미경연] '26.3Q 소비동향 정기 모니터링_20261223.docx");
const DATE_TEXT = "2026. 12. 23. (수)";

// ───────────────────────── 1. 수치 ─────────────────────────
const M = loadMonitor(ROOT);
const { kr, LAST, nom, real, gN, gR, gDiff, qAvg, qSum, gQ } = M;
const Q = LAST, Q1 = prevQ(Q, 1), Q2 = prevQ(Q, 2), QY = prevQ(Q, 4);
if (Q !== "2026Q3") throw new Error("이 글은 2026년 3분기 기준으로 썼다 — 분기가 바뀌면 본문을 다시 써야 한다: " + Q);
const pc = (v) => (!Number.isFinite(v) ? "n/a" : Math.abs(v) < 0.05 ? "0.0%" : v > 0 ? `+${v.toFixed(1)}%` : `△${Math.abs(v).toFixed(1)}%`);
const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : NaN);
const man = (v) => (v / 1e4).toFixed(1);
const ql = (q) => `'${q.slice(2, 4)}.${q.slice(5)}Q`;
const ml = (m) => `'${m.slice(2, 4)}.${Number(m.slice(4))}`;
const must = (cond, what) => { if (!cond) throw new Error("본문 전제가 자료와 다르다: " + what); };
/** 최근 분기부터 거슬러 조건이 이어진 분기 수 */
const streak = (fn, pred) => { let n = 0, q = Q; while (M.quarters.includes(prevQ(q)) && pred(fn(q), q)) { n++; q = prevQ(q, 1); } return n; };
const A = "전체";
const ext = M.extra;
const sumM = (obj, months) => months.reduce((s, m) => s + (obj[m] ?? NaN), 0);
const qm = (q) => { const y = q.slice(0, 4), n = +q.slice(5); return [1, 2, 3].map((k) => `${y}${String((n - 1) * 3 + k).padStart(2, "0")}`); };
const h2 = (y) => [7, 8, 9, 10, 11].map((m) => `${y}${String(m).padStart(2, "0")}`);

const F = {};
// 소득 · 소비
F.incN = gN(A, "소득", Q); F.incN1 = gN(A, "소득", Q1); F.incR = gR(A, "소득", Q);
F.wage = gN(A, "근로소득", Q); F.biz = gN(A, "사업소득", Q); F.transfer = gN(A, "이전소득", Q); F.transferPrev = gN(A, "이전소득", QY);
F.conN = gN(A, "소비", Q); F.conR = gR(A, "소비", Q); F.conR1 = gR(A, "소비", Q1); F.conR2 = gR(A, "소비", Q2); F.conX = gDiff(real, A, "소비", "여행", Q);
F.cpi = gQ(kr.cpiKind("00"), Q);
{ // 실질소득이 이번보다 더 줄었던 가장 가까운 분기
  let q = Q1; while (M.quarters.includes(prevQ(q)) && !(gR(A, "소득", q) <= F.incR)) q = prevQ(q, 1);
  F.incRWorstSince = q; must(gR(A, "소득", q) <= F.incR, "실질소득 최대 감소 시점");
}
const BASKET = ["가정/가사", "패션/뷰티", "외식", "음식료품", "주거비", "여가/문화"].map((it) => ({ it, r: gR(A, it, Q), n: gN(A, it, Q) })).sort((a, b) => a.r - b.r);
const basket = Object.fromEntries(BASKET.map((x) => [x.it, x]));
must(basket["주거비"].r > 0 && basket["음식료품"].r > 0 && basket["패션/뷰티"].r < 0 && basket["여가/문화"].r < 0 && basket["외식"].r < 0, "필수 증가·선택 감소");
F.nonCons = gN(A, "비소비지출", Q); F.interest = gN(A, "이자비용", Q); F.interestStreak = streak((q) => gN(A, "이자비용", q), (v) => v > 0);
F.surplus = gN(A, "흑자액", Q);
const ytd = (g, y) => [1, 2, 3].reduce((s, k) => s + nom(g, "흑자액", `${y}Q${k}`), 0) / 3 / 1e4;
F.bal = Object.fromEntries(["전체", "적자 가구", "흑자 가구"].map((g) => [g, { now: ytd(g, 2026), prev: ytd(g, 2025) }]));
F.deficitShare = [1, 2, 3].reduce((s, k) => s + M.share("적자 가구", `2026Q${k}`), 0) / 3;
must(F.bal["적자 가구"].now < F.bal["적자 가구"].prev, "적자가구 적자폭 확대");
const mRate = M.mortgageRate, mLast = [...mRate.keys()].sort().at(-1), mPrev = `${Number(mLast.slice(0, 4)) - 1}${mLast.slice(4)}`;
F.mRateNow = mRate.get(mLast); F.mRatePrev = mRate.get(mPrev);

// 식생활
F.eatN = gN(A, "외식", Q); F.eatN1 = gN(A, "외식", Q1); F.eatN2 = gN(A, "외식", Q2); F.eatR = gR(A, "외식", Q);
F.homeN = gN(A, "내식", Q); F.homeN1 = gN(A, "내식", Q1); F.homeR = gR(A, "내식", Q);
must(F.homeN > F.eatN && !(F.homeN1 > F.eatN1), "내식이 외식을 이번 분기에 추월");
{ let q = Q1, k = 1; while (M.quarters.includes(prevQ(q)) && !(gN(A, "내식", q) > gN(A, "외식", q))) { q = prevQ(q, 1); k++; } must(gN(A, "내식", q) > gN(A, "외식", q), "직전 추월 분기"); F.homeOverK = k; F.homeOverQ = q; }
const eatCpi = kr.cpiKind("2231");
F.eatCpi = gQ(eatCpi, Q); F.farmCpi = gQ(kr.cpiKind("211"), Q);
const BANDS = ["소득 ~200만원", "소득 ~900만원", "소득 900만원~"];
F.band = Object.fromEntries(BANDS.map((g) => [g, { home: gN(g, "내식", Q), eat: gN(g, "외식", Q), homeAmt: nom(g, "내식", Q), eatAmt: nom(g, "외식", Q), share: M.share(g, Q) }]));
must(F.band["소득 900만원~"].eat > 0 && F.band["소득 ~900만원"].eat < 0 && F.band["소득 ~200만원"].eat < 0, "외식 축소는 900만원 미만");
const FOODS = ["육류", "수산해조류", "유지조미류", "곡물류", "과일채소류", "간편식"];
F.food = Object.fromEntries(FOODS.map((it) => [it, { all: gN(A, it, Q), q5: gN("분위5", it, Q), q1: gN("분위1", it, Q), real: gR(A, it, Q) }]));
F.hmrStreak = streak((q) => gN(A, "간편식", q), (v) => v < 0);
must(F.hmrStreak >= 2 && F.food["육류"].all > 5 && F.food["수산해조류"].all > 0 && F.food["유지조미류"].all > 0, "원물 증가·간편식 감소");
const ON = { food: kr.online("012"), farm: kr.online("013"), meal: kr.online("021") };
F.onFood = gQ(ON.food, Q, qSum); F.onFarm = gQ(ON.farm, Q, qSum); F.onMeal = gQ(ON.meal, Q, qSum); F.onMeal24 = gQ(ON.meal, "2024Q3", qSum);

// 여가/문화
F.trvN = gN(A, "여행", Q); F.trvR = gR(A, "여행", Q); F.trvR1 = gR(A, "여행", Q1);
must(F.trvR < -10 && F.trvR1 < -10, "여행 실질 2분기 연속 두 자릿수 감소");
F.tourN = gN(A, "단체여행", Q); F.tourR = gR(A, "단체여행", Q); F.stayN = gN(A, "숙박", Q); F.stayR = gR(A, "숙박", Q);
const cpiByName = (name) => { const code = kr.cpiCode(name); if (!code) throw new Error("물가 품목 없음: " + name); return kr.cpi(code); };
F.airCpi = gQ(cpiByName("국제항공료"), Q); F.tourCpi = gQ(cpiByName("해외단체여행비"), Q);
const pay = kr.fin.bop.get("2C2000"), rec = kr.fin.bop.get("2C1000");
F.payAmt = qSum(pay, Q) / 100; F.recAmt = qSum(rec, Q) / 100; F.payG = gQ(pay, Q, qSum); F.recG = gQ(rec, Q, qSum);
F.trvBalNow = F.recAmt - F.payAmt; F.trvBalPrev = (qSum(rec, QY) - qSum(pay, QY)) / 100;
F.inQ = sumM(ext.inbound, qm(Q)); F.inG = growth(sumM(ext.inbound, qm(QY)), F.inQ);
F.outQ = sumM(ext.outbound, qm(Q)); F.outG = growth(sumM(ext.outbound, qm(QY)), F.outQ); F.outG1 = growth(sumM(ext.outbound, qm(prevQ(Q1))), sumM(ext.outbound, qm(Q1)));
F.artN = gN(A, "문화예술", Q); F.artQ1 = gN("분위1", "문화예술", Q); F.artQ25 = gN("분위2~5", "문화예술", Q);
F.artQ1Streak = streak((q) => gN("분위1", "문화예술", q), (v) => v < 0); F.artDown = streak((q) => gN(A, "문화예술", q), (v) => v < 0);
must(F.artN > 0 && gN(A, "문화예술", Q1) < 0 && gN(A, "문화예술", Q2) < 0, "문화예술 2분기 감소 뒤 증가");
F.sport = gN(A, "운동/오락", Q);
F.cine = sumM(ext.cinema, h2(2026)); F.cineG = growth(sumM(ext.cinema, h2(2025)), F.cine);
F.cineAug = growth(ext.cinema["202508"], ext.cinema["202608"]); F.cineNov = growth(ext.cinema["202511"], ext.cinema["202611"]);
F.cineLate = growth(ext.cinema["202510"] + ext.cinema["202511"], ext.cinema["202610"] + ext.cinema["202611"]);
F.perf = sumM(ext.perf, h2(2026)); F.perfG = growth(sumM(ext.perf, h2(2025)), F.perf);
const idx19 = (obj, y) => (100 * sumM(obj, h2(y))) / sumM(obj, h2(2019));

// 뷰티 · 패션
F.cosN = gN(A, "화장품", Q); F.cosR = gR(A, "화장품", Q); F.cosAmt = nom(A, "화장품", Q);
F.cosSlow = streak((q) => gN(A, "화장품", q), (v, q) => v < gN(A, "화장품", prevQ(q, 1)));
const CG = { dept: "A1G33", duty: "A3G33", spec: "A7G33", online: "A8G33" };
F.cg = Object.fromEntries(Object.entries(CG).map(([k, c]) => [k, { now: gQ(M.channelGoods(c), Q), prev: gQ(M.channelGoods(c), Q1) }]));
must(F.cg.duty.now > 0 && F.cg.duty.prev > 0 && gQ(M.channelGoods(CG.duty), Q2) < 0, "면세점 화장품 2분기 연속 증가");
{ let q = Q2, k = 0; while (gQ(M.channelGoods(CG.duty), q) < 0) { k++; q = prevQ(q, 1); } F.dutyDownFrom = prevQ(q, -0) === q ? q : q; F.dutyDownStart = (() => { let s = Q2; while (gQ(M.channelGoods(CG.duty), prevQ(s, 1)) < 0) s = prevQ(s, 1); return s; })(); F.dutyDownN = k; }
F.salonR = gR(A, "이미용서비스", Q); F.salonStreak = streak((q) => gR(A, "이미용서비스", q), (v) => v < 0);
const AGES = ["30대 이하", "4050대", "60대 이상"];
F.beauty = Object.fromEntries(AGES.map((g) => [g, { n: gN(g, "뷰티", Q), r: gR(g, "뷰티", Q), n1: gN(g, "뷰티", Q1) }]));
must(F.beauty["30대 이하"].n > 0 && F.beauty["4050대"].n < 0 && F.beauty["60대 이상"].n < 0 && F.beauty["4050대"].n1 > 0 && F.beauty["60대 이상"].n1 > 0, "뷰티 : 30대 이하만 증가, 중장년 감소 전환");
const YB = ["30대 이하·~400만원", "30대 이하·400~600만원", "30대 이하·600만원~"];
F.yb = Object.fromEntries(YB.map((g) => [g, gN(g, "뷰티", Q)]));
F.fashN = gN(A, "패션", Q); F.fashN1 = gN(A, "패션", Q1); F.fashN2 = gN(A, "패션", Q2); F.fashR = gR(A, "패션", Q);
F.fashAge = Object.fromEntries(AGES.map((g) => [g, gN(g, "패션", Q)])); F.fashQ5 = gN("분위5", "패션", Q);
must(Object.values(F.fashAge).every((v) => v < 0), "패션 전 연령 감소");
const CL = { dept: "A1G21", spec: "A7G21", online: "A8G21" };
F.cl = Object.fromEntries(Object.entries(CL).map(([k, c]) => [k, { now: gQ(M.channelGoods(c), Q), prev: gQ(M.channelGoods(c), Q1) }]));
F.clDeptStreak = (() => { let n = 0, q = Q; while (gQ(M.channelGoods(CL.dept), q) > 0) { n++; q = prevQ(q, 1); } return n; })();

// 별첨
const pcons = new Map(ext.privateConsNom.map((r) => [r.t, r.v]));
const consYoY = (q) => growth(pcons.get(prevQ(q)), pcons.get(q));
const leadYoY = (q) => gQ(M.lead, q);
{ const xs = [], ys = []; for (const q of qRange("2016Q3", Q)) { const a = consYoY(q), b = leadYoY(prevQ(q, 5)); if (Number.isFinite(a) && Number.isFinite(b)) { xs.push(a); ys.push(b); } }
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length, mx = mean(xs), my = mean(ys);
  F.leadCorr = xs.reduce((s, v, i) => s + (v - mx) * (ys[i] - my), 0) / Math.sqrt(xs.reduce((s, v) => s + (v - mx) ** 2, 0) * ys.reduce((s, v) => s + (v - my) ** 2, 0)); }
F.leadNow = leadYoY(Q); F.leadUp = streak(leadYoY, (v, q) => v > leadYoY(prevQ(q, 1)));
must(F.leadCorr > 0.5 && F.leadUp >= 3, "선행지수 상승세와 5분기 시차 상관");
const loanLast = [...M.mortgage.keys()].sort().at(-1);
F.loanNow = M.mortgage.get(loanLast) / 1000; F.loanPrev = M.mortgage.get(`${Number(loanLast.slice(0, 4)) - 1}${loanLast.slice(4)}`) / 1000;
const trvLast = Object.keys(ext.outbound).sort().at(-1), trv19 = `2019${trvLast.slice(4)}`;
F.outLast = ext.outbound[trvLast] / 1e6; F.inLast = ext.inbound[trvLast] / 1e6; F.out19 = (100 * ext.outbound[trvLast]) / ext.outbound[trv19]; F.in19 = (100 * ext.inbound[trvLast]) / ext.inbound[trv19];
const oldInc = new Map(JSON.parse(readFileSync(path.join(ROOT, "kr_consumption", "monitor2026", "realIncomeOld.json"), "utf8")).rows.map((r) => [r.t, r.v]));
const realIncYoY = (q) => (q <= "2019Q4" ? oldInc.get(q) : growth(M.hhReal.get(`A|${M.kq(prevQ(q))}`), M.hhReal.get(`A|${M.kq(q)}`)));

// ───────────────────────── 2. 본문 ─────────────────────────
// 표시: {{파란 꼬리표}} · ((작은 글씨)) · ^^위첨자^^ · [[fn]] 각주 1
const b = F.band, f = F.food;
const TEXT = {
  2: DATE_TEXT,
  5: `실질소득 감소·실질소비 정체 下, 이자부담 가중으로 소비여력 축소`,
  6: `{{(구매력 약화)}} 3Q 실질소득 ${ql(F.incRWorstSince)} 이후 최대폭 감소, 실질소비도 정체`,
  7: `3Q 명목소득은 근로소득((${pc(F.wage)})) 증가에도 이전소득((${pc(F.transfer)}, 전년 ${pc(F.transferPrev)}의 역기저)) 감소로 2Q ${pc(F.incN1)}[[fn]]에서 ${pc(F.incN)}로 둔화, 물가 반영한 실질소득은 ${pc(F.incR)}`,
  8: `가계 소비는 명목 ${pc(F.conN)} 늘었으나 물가((3Q ${pc(F.cpi)})) 감안한 실질소비는 1Q ${pc(F.conR2)}, 2Q ${pc(F.conR1)}에 이어 3Q ${pc(F.conR)}로 정체, 여행 제외 실질소비도 ${pc(F.conX)}`,
  9: `실질 기준 주거비((${pc(basket["주거비"].r)}))·음식료품((${pc(basket["음식료품"].r)}))은 증가, 패션/뷰티((${pc(basket["패션/뷰티"].r)})) 등은 감소`,
  10: `{{(소비여력 축소)}} 이자비용 증가로 가계 흑자액 감소, 적자가구 적자폭도 확대`,
  11: `3Q 이자비용((${pc(F.interest)}, ${F.interestStreak}분기 연속 증가)) 등 비소비지출 ${pc(F.nonCons)}로 흑자액 ${pc(F.surplus)}, 1~3Q 적자가구((전체의 ${F.deficitShare.toFixed(0)}%)) 月평균 적자액은 ${Math.round(-F.bal["적자 가구"].prev)}만원 → ${Math.round(-F.bal["적자 가구"].now)}만원`,
  12: `금리 상승((주담대 ${ml(mPrev)}월 ${F.mRatePrev.toFixed(2)}% → ${ml(mLast)}월 ${F.mRateNow.toFixed(2)}%))으로 소비여력 제약 지속^^[별첨1]^^`,
  15: `{{[식생활]}} 외식 증가세 급랭, 중·저소득층 중심으로 내식 전환`,
  16: `외식비 지출 3Q ${pc(F.eatN)}로 정체, ${F.homeOverK}분기 만에 내식 증가율이 외식 상회`,
  17: `올해 1Q ${pc(F.eatN2)}였던 외식비 증가율은 2Q ${pc(F.eatN1)}, 3Q ${pc(F.eatN)}로 빠르게 둔화, 외식물가((3Q ${pc(F.eatCpi)})) 반영한 실질 외식비는 ${pc(F.eatR)}로 감소 전환`,
  18: `반면 내식비는 농축수산물 가격 안정((3Q ${pc(F.farmCpi)}))으로 물가 부담이 낮아진 가운데 2Q ${pc(F.homeN1)}에서 3Q ${pc(F.homeN)}((실질 ${pc(F.homeR)}))로 증가폭 확대`,
  19: `외식 축소는 月소득 900만원 미만 가구((~200만원 ${pc(b["소득 ~200만원"].eat)}, 200~900만원 ${pc(b["소득 ~900만원"].eat)}))에 집중, 900만원 이상((상위 약 ${b["소득 900만원~"].share.toFixed(0)}%))은 외식 ${pc(b["소득 900만원~"].eat)}로 증가세 유지`,
  20: `집밥은 원물 위주 확대, 간편식은 ${F.hmrStreak}분기 연속 감소`,
  21: `3Q 직접조리용 원물((육류 ${pc(f["육류"].all)}, 수산해조류 ${pc(f["수산해조류"].all)}, 유지조미류 ${pc(f["유지조미류"].all)})) 위주로 지출 증가, 반면 간편식은 ${pc(f["간편식"].all)}로 ${F.hmrStreak}분기 연속 감소`,
  22: `간편식은 고소득층((5분위 ${pc(f["간편식"].q5)})) 중심 감소, 저소득층((1분위 ${pc(f["간편식"].q1)}))은 유지`,
  23: `온라인 음·식료품((${pc(F.onFood)}))·농축수산물((${pc(F.onFarm)})) 거래액은 증가세 지속, 음식서비스((배달, ${pc(F.onMeal)}))는 '24.3Q ${pc(F.onMeal24)}에서 둔화`,
  25: `{{[여가/문화]}} 여행은 가격 급등으로 실수요 감소, 문화예술은 소폭 반등`,
  26: `{{(여행)}} 3Q 여행비 지출 ${pc(F.trvN)}로 정체, 가격 상승분 제외한 실질 지출은 ${pc(F.trvR)}로 2분기 연속 두 자릿수 감소`,
  27: `국제항공료((${pc(F.airCpi)}))·해외단체여행비((${pc(F.tourCpi)})) 급등으로 단체·국외여행비는 명목 ${pc(F.tourN)}, 실질 ${pc(F.tourR)}, 출국자 수는 3Q ${pc(F.outG)}((${Math.round(F.outQ / 1e4)}만명))`,
  28: `방한외국인 3Q ${Math.round(F.inQ / 1e4)}만명((${pc(F.inG)}))으로 증가세 지속, 여행수지 적자 축소`,
  29: `3Q 외국인의 국내 여행비 ${Math.round(F.recAmt)}억달러((${pc(F.recG)})), 한국인의 해외여행비 ${Math.round(F.payAmt)}억달러((${pc(F.payG)}))로 여행수지 적자는 전년 동기 ${Math.round(-F.trvBalPrev)}억달러에서 ${Math.round(-F.trvBalNow)}억달러로 축소`,
  30: `{{(문화예술)}} 문화예술비 3Q ${pc(F.artN)}로 반등했으나 저소득층은 감소 지속, 하반기 극장은 月별 편차 확대되고 공연은 감소 전환`,
  31: `2~5분위 가구의 문화예술비 지출은 ${pc(F.artQ25)} 증가한 반면, 1분위 가구는 ${pc(F.artQ1)}로 ${F.artQ1Streak}분기 연속 감소((운동/오락 서비스 지출도 ${pc(F.sport)}))`,
  32: `7~11월 극장 매출은 8월 흥행((${pc(F.cineAug)}))에 힘입어 ${pc(F.cineG)} 늘었으나 10~11월은 ${pc(F.cineLate)}로 급감, 공연 티켓판매액은 ${pc(F.perfG)}로 감소`,
  33: `9월 이후 개봉작 중 300만 이상은 <${ext.films[0][0]}>((${Math.round(ext.films[0][2] / 1e4)}만명)) 등 2편^^(12/22일 기준)^^`,
  35: `{{[뷰티]}} 가계의 화장품 지출 증가세 둔화 속 면세점 판매는 증가 전환, 지출 증가는 30대 이하 젊은층에 국한`,
  36: `가계의 화장품 지출 증가율은 ${F.cosSlow}분기 연속 낮아져 3Q ${pc(F.cosN)}에 그친 가운데, 방한외국인 증가에 힘입어 면세점 화장품 판매는 2분기 연속 증가`,
  37: `3Q 화장품 판매는 백화점((${pc(F.cg.dept.now)}))·전문소매점((${pc(F.cg.spec.now)}))·무점포소매((${pc(F.cg.online.now)})) 모두 2Q 두 자릿수 증가((${pc(F.cg.dept.prev)}·${pc(F.cg.spec.prev)}·${pc(F.cg.online.prev)}))에서 둔화`,
  38: `면세점 화장품 판매는 ${ql(F.dutyDownStart)}부터 ${F.dutyDownN}분기 연속 감소했으나 올해 2Q ${pc(F.cg.duty.prev)}, 3Q ${pc(F.cg.duty.now)}로 증가 전환((3Q 방한외국인 ${pc(F.inG)}))`,
  39: `물가 영향 제외한 가계의 실질 화장품 지출은 ${pc(F.cosR)}로 감소 전환, 이미용서비스도 실질 ${pc(F.salonR)}로 ${F.salonStreak}분기 연속 감소`,
  40: `연령별로는 30대 이하 가구만 뷰티 지출이 증가((${pc(F.beauty["30대 이하"].n)})), 그간 성장세를 지탱해 온 40대 이상 중장년층은 감소 전환`,
  41: `30대 이하의 뷰티 지출은 月소득 600만원 이상 가구((${pc(F.yb[YB[2]])}))가 견인, 400~600만원((${pc(F.yb[YB[1]])}))·400만원 미만((${pc(F.yb[YB[0]])})) 가구는 소폭 증가에 그침`,
  42: `반면 4050대((${pc(F.beauty["4050대"].n)}, 실질 ${pc(F.beauty["4050대"].r)}))와 60대 이상((${pc(F.beauty["60대 이상"].n)}, 실질 ${pc(F.beauty["60대 이상"].r)}))은 3Q 들어 감소 전환`,
  45: `{{[패션]}} 연초 반등했던 패션비 지출은 3Q 감소 전환, 백화점 의복 판매는 증가세 이어지며 가계 지출과 괴리`,
  47: `1Q ${pc(F.fashN2)}까지 반등했던 패션비 지출은 2Q ${pc(F.fashN1)}에 이어 3Q ${pc(F.fashN)}로 감소 전환((실질 ${pc(F.fashR)})), 전 연령대에서 감소`,
  48: `60대 이상((${pc(F.fashAge["60대 이상"])}))의 감소폭이 가장 크고 30대 이하((${pc(F.fashAge["30대 이하"])}))·4050대((${pc(F.fashAge["4050대"])}))도 감소, 소득 5분위 가구도 ${pc(F.fashQ5)}`,
  49: `반면 업태별 의복 판매는 백화점((${pc(F.cl.dept.now)}))·전문소매점((${pc(F.cl.spec.now)}))이 증가세를 이어가고 무점포소매((${pc(F.cl.online.now)}))는 감소하며 채널간 차별화`,
  50: `백화점 의복 판매는 2Q ${pc(F.cl.dept.prev)}에서 둔화되었으나 ${F.clDeptStreak}분기 연속 증가, 가계 지출 감소와 대비되어 방한외국인 등 가계 外 수요가 기여한 것으로 추정`,
};
must(F.fashN < 0 && F.fashN1 > 0 && F.fashN2 > 5 && F.cl.dept.now > 0 && F.cl.spec.now > 0 && F.cl.online.now < 0 && F.cosR < 0 && gR(A, "화장품", Q1) > 0, "뷰티·패션 문장 전제");
must(F.cg.dept.prev >= 10 && F.cg.spec.prev >= 10 && F.cg.online.prev >= 10 && F.cg.dept.now < 10 && F.cg.spec.now < 10 && F.cg.online.now < 10, "화장품 3개 업태 두 자릿수 → 한 자릿수");
must(F.eatR < 0 && gR(A, "외식", Q1) > 0 && F.cineLate < 0 && F.cineG > 0 && F.perfG < 0 && F.trvBalNow < 0 && -F.trvBalNow < -F.trvBalPrev, "외식 실질·극장·공연·여행수지 문장 전제");
must(F.transfer < 0 && F.transferPrev > 10 && F.wage > 0 && F.incN < F.incN1 && F.surplus < 0 && F.mRateNow > F.mRatePrev, "소득 문장 전제");

const BOX = [
  `실질 구매력 약화로 선택 소비 전반이 위축되는 가운데, 집밥·젊은층·외국인 등 선별적 성장 수요에 대응 要`,
  `실질소득 감소와 이자부담으로 외식/패션/여가의 실수요는 줄고, 내식·주거 등 필수 지출((실질 +2~4%))과 외국인 관련 소비만 늘어나는 차별화 진행`,
  `{{(식생활)}} 내식 전환에 대응한 원물·신선·온라인 강화, 간편식 부진 원인 점검 필요`,
  `{{(극장)}} 月별 편차((8월 ${pc(F.cineAug)} vs. 11월 ${pc(F.cineNov)})) 확대, 비수기 콘텐츠 확보 필요`,
  `{{(뷰티/패션)}} 방한외국인((3Q ${pc(F.inG)})) 및 30대 이하 고소득층 중심의 선별 대응 필요`,
  // '27년 전망 : 한국은행 경제전망(2026.11.26)·KDI 경제전망(2026.11.18)의 민간소비(실질) 전망치
  `{{('27년 전망)}} 민간소비 '26년 +1.8% → '27년 +2.4%((한은·KDI))로 회복 전망 : 반도체 호황發 소득 개선·재정 확대, 증시 등 금융시장 변동성은 하방 리스크`,
];
const CAPTIONS = {
  13: { "0,0": `실질소득, ${ql(F.incRWorstSince)} 이후 가장 큰 폭 감소`, "0,1": `실질소비 2분기 연속 0%대 정체`, "2,0": `필수 지출은 실질 증가, 선택 지출은 감소`, "2,1": `적자가구의 적자액 확대되며 소비여력 하락`, "4,0": `자료 : 국가데이터처(舊 통계청), 가계동향조사(비농림어가 기준)` },
  24: { "0,0": `${F.homeOverK}분기 만에 내식 소비증가율이 외식을 추월`, "0,1": `고소득층만 외식 증가, 중·저소득층은 축소`, "2,0": `원물 위주 증가, 간편식은 고소득층 중심 감소`, "2,1": `온라인 식품 거래 증가세 지속, 배달은 둔화`, "4,0": `자료 : 국가데이터처, 가계동향조사(비농림어가 기준)·소비자물가조사·온라인쇼핑동향조사` },
  34: { "0,0": `여행비 지출 정체, 문화예술은 소폭 반등`, "0,1": `방한외국인 여행비 급증, 여행수지 적자 축소`, "2,0": `1분위, 문화예술 지출 ${F.artQ1Streak}분기 연속 감소`, "2,1": `하반기 극장은 8월 효과로 증가, 공연은 감소`, "4,0": `자료 : 국가데이터처, 가계동향조사(비농림어가 기준); 한국은행; 영화관입장권통합전산망; 공연예술통합전산망` },
  43: { "0,0": `가계의 화장품 지출 증가율 둔화, 업태별로는 면세점 증가 전환 및 他 업태 둔화`, "2,0": `30대 이하 고소득 젊은층이 뷰티 지출 증가 주도, 중장년층은 감소 전환`, "4,0": `자료 : 국가데이터처, 가계동향조사(비농림어가 기준); 서비스업동향조사` },
  51: { "0,0": `패션비 지출 3Q 감소 전환, 백화점·전문소매점 의복 판매는 증가세 유지`, "2,0": `자료 : 국가데이터처, 가계동향조사(비농림어가 기준); 서비스업동향조사` },
  57: { "0,0": `실질소득, ${ql(F.incRWorstSince)} 이후 가장 큰 폭 감소`, "0,1": `민간소비 선행지표 상 내년 증가세 지속 기대`, "2,0": `금리 재상승 및 대출 확대로 이자부담 가중`, "2,1": `출입국자 수 모두 팬데믹 이전 수준 상회`, "4,0": `자료 : 국가데이터처, 한국은행, 한국관광공사` },
};

// ───────────────────────── 3. 그래프 ─────────────────────────
const BLUE = "0000FF", ORANGE = "FF8A00", GREY = "7F7F7F", LIGHT = "BFBFBF", SKY = "00B0F0", RED = "C0504D", GREEN = "9BBB59", DGREEN = "4F6228", NAVY = "1F3864", TEAL = "31859C";
const QS = qRange("2023Q3", Q), QL = QS.map(ql);
const line = (name, fn, color, more = {}) => ({ name, values: (more.qs ?? QS).map((q) => r1(fn(q))), color, kind: "line", labels: "last", ...more });
const quarterly = (title, series, more = {}) => ({ title, unit: "(%, YoY)", cats: more.cats ?? QL, skip: 4, series: spread(series), ...more });
const months = (from, to) => { const out = []; let y = +from.slice(0, 4), m = +from.slice(4); while (`${y}${String(m).padStart(2, "0")}` <= to) { out.push(`${y}${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; y++; } } return out; };

const bandCat = (g, label) => `${label}\n(${man(b[g].homeAmt)}·${man(b[g].eatAmt)}만원)`;
const QS7 = qRange("2025Q1", Q);
const QL21 = qRange("2016Q3", prevQ(Q, -0)), QF21 = (() => { const out = [...QL21]; let q = Q; for (let i = 0; i < 5; i++) { const y = +q.slice(0, 4), n = +q.slice(5); q = n === 4 ? `${y + 1}Q1` : `${y}Q${n + 1}`; out.push(q); } return out; })();
const M22 = months(`${Number(loanLast.slice(0, 4)) - 2}${loanLast.slice(4)}`, loanLast);
const M23 = months(`${Number(trvLast.slice(0, 4)) - 4}${trvLast.slice(4)}`, trvLast);
const QS20 = qRange("2007Q3", Q);
const Y4 = [2023, 2024, 2025, 2026];

const CHARTS = {
  1: quarterly("소득증감율", [line("명목", (q) => gN(A, "소득", q), BLUE), line("실질", (q) => gR(A, "소득", q), GREY)]),
  2: quarterly("소비증감율", [line("명목", (q) => gN(A, "소비", q), ORANGE), line("실질", (q) => gR(A, "소비", q), GREY), line(`실질(여행 제외, ${pc(F.conX)})`, (q) => gDiff(real, A, "소비", "여행", q), BLUE, { dash: "sysDash", labels: "none" })]),
  3: { title: `${ql(Q)} 주요 품목별 소비증감율`, unit: "(%, YoY)", cats: BASKET.map((x) => x.it), kind: "col", labelSize: 800, series: [{ name: "실질", values: BASKET.map((x) => r1(x.r)), color: "8497B0", labels: "all" }, { name: "명목", values: BASKET.map((x) => r1(x.n)), color: "F79646", labels: "all" }] },
  4: { title: "가계 흑자/적자액", unit: "(만원, 1~3Q 月평균)", cats: ["전체 가구", "적자 가구", "흑자 가구"], kind: "col", fmt: `0;"△"0`, gap: 120, min: -400, max: 400, major: 200, series: [{ name: "'25년", values: Object.values(F.bal).map((x) => Math.round(x.prev)), color: LIGHT, labels: "all" }, { name: "'26년", values: Object.values(F.bal).map((x) => Math.round(x.now)), color: BLUE, labels: "all", labelBold: true }] },
  5: { title: `${ql(Q)} 소득대별 내/외식 소비증감율`, unit: "(%, YoY)", cats: [bandCat(BANDS[0], "~200만원"), bandCat(BANDS[1], "200~900만원"), bandCat(BANDS[2], "900만원~")], kind: "col", catSize: 800, gap: 110, min: -4, max: 8, major: 4, plot: { x: 0.07, y: 0.27, w: 0.9, h: 0.46 }, series: [{ name: "내식(괄호 앞 금액)", values: BANDS.map((g) => r1(b[g].home)), color: "F79646", labels: "all" }, { name: "외식(괄호 뒤 금액)", values: BANDS.map((g) => r1(b[g].eat)), color: "4472C4", labels: "all" }] },
  6: { ...quarterly("내/외식 소비증감율", [line("외식", (q) => gN(A, "외식", q), BLUE), line("내식", (q) => gN(A, "내식", q), ORANGE), { name: "외식물가(2025=100, 우)", values: QS.map((q) => r1(qAvg(eatCpi, q))), color: "D9D9D9", kind: "col", axis: 2, labels: [0, QS.length - 1], fmt: "0", labelPos: "inBase", labelSize: 800 }]), min2: 80, max2: 106, hideAxis2: true, axis2Back: true, gap: 40, plot: { x: 0.09, y: 0.27, w: 0.84, h: 0.56 } },
  7: { title: `${ql(Q)} 식품 상세 품목별 소비증감율`, unit: "(%, YoY)", cats: FOODS, kind: "col", gap: 60, overlap: 0, skip: 1, catSize: 750, series: [{ name: "고소득층(소득5분위)", values: FOODS.map((it) => r1(f[it].q5)), color: GREEN }, { name: "전체가구", values: FOODS.map((it) => r1(f[it].all)), color: LIGHT, labels: "all", labelSize: 750 }, { name: "저소득층(소득1분위)", values: FOODS.map((it) => r1(f[it].q1)), color: "D99694" }] },
  8: quarterly("온라인 식품 거래액 증감율", [line("음·식료품", (q) => gQ(ON.food, q, qSum), BLUE), line("농축수산물", (q) => gQ(ON.farm, q, qSum), GREEN), line("음식서비스(배달)", (q) => gQ(ON.meal, q, qSum), ORANGE)]),
  9: quarterly("여가문화비", [line("여행(해외 포함)", (q) => gN(A, "여행", q), BLUE), line("문화예술", (q) => gN(A, "문화예술", q), SKY), line("운동/오락", (q) => gN(A, "운동/오락", q), RED)]),
  10: { ...quarterly("여행수지", [line("한국인의 해외여행비", (q) => qSum(pay, q) / 100, DGREEN, { fmt: "0" }), line("방한외국인의 국내여행비", (q) => qSum(rec, q) / 100, GREEN, { fmt: "0" })]), unit: "(억달러)", min: 20, axisFmt: "0" },
  11: quarterly("소득 분위별 문화예술비", [line("2~5분위", (q) => gN("분위2~5", "문화예술", q), RED, { qs: QS7 }), line("1분위", (q) => gN("분위1", "문화예술", q), "4F81BD", { qs: QS7 })], { cats: QS7.map(ql), skip: 2 }),
  12: { title: "[극장]", cats: Y4.map((y) => `'${String(y).slice(2)}`), kind: "col", fmt: "0", legend: false, hideAxis: true, gap: 90, titleY: 0.14, unit: "('19년=100)", plot: { x: 0.06, y: 0.42, w: 0.88, h: 0.4 }, titleX: 0.2, series: [{ name: "극장 매출(19년 동기=100)", values: Y4.map((y) => Math.round(idx19(ext.cinema, y))), color: "4BACC6", labels: "all", labelBold: true }] },
  13: { title: "[공연]", unit: "('19년=100)", cats: Y4.map((y) => `'${String(y).slice(2)}`), kind: "col", fmt: "0", legend: false, hideAxis: true, gap: 90, titleY: 0.14, plot: { x: 0.06, y: 0.42, w: 0.88, h: 0.4 }, titleX: 0.2, series: [{ name: "공연 티켓판매액(19년 동기=100)", values: Y4.map((y) => Math.round(idx19(ext.perf, y))), color: NAVY, labels: "all", labelBold: true }] },
  14: quarterly("화장품(위생·이미용용품) 지출 증감율", [line(`화장품 지출 (${ql(Q)} 月${man(F.cosAmt)}만원)`, (q) => gN(A, "화장품", q), RED)], { legend: true }),
  15: quarterly("업태별 화장품 판매 증감율", [line("백화점", (q) => gQ(M.channelGoods(CG.dept), q), TEAL), line("전문소매점", (q) => gQ(M.channelGoods(CG.spec), q), "93CDDD"), line("면세점", (q) => gQ(M.channelGoods(CG.duty), q), BLUE)]),
  16: { title: "연령별 뷰티 지출 증감율", unit: "(%, YoY)", cats: AGES, kind: "col", gap: 70, labelSize: 800, series: [Q2, Q1, Q].map((q, i) => ({ name: ql(q), values: AGES.map((g) => r1(gN(g, "뷰티", q))), color: ["F79646", "4BACC6", BLUE][i], labels: "all", labelBold: i === 2 })) },
  17: quarterly("30대 이하, 소득별 뷰티 지출 증감율", [line("~400만원", (q) => gN(YB[0], "뷰티", q), "E6B9B8"), line("400~600만원", (q) => gN(YB[1], "뷰티", q), RED), line("600만원~", (q) => gN(YB[2], "뷰티", q), BLUE)]),
  18: quarterly("패션비 지출 증감율", [line("명목", (q) => gN(A, "패션", q), ORANGE), line("실질", (q) => gR(A, "패션", q), BLUE)]),
  19: { title: "업태별 의복 판매 증감율", unit: "(%, YoY)", cats: ["백화점", "전문소매점", "무점포소매"], kind: "col", gap: 70, labelSize: 800, min: -15, max: 15, major: 5, series: [prevQ(Q, 8), QY, Q].map((q, i) => ({ name: ql(q), values: Object.values(CL).map((c) => r1(gQ(M.channelGoods(c), q))), color: ["C3D69B", GREEN, DGREEN][i], labels: "all", labelBold: i === 2 })) },
  20: { title: "실질소득 증감율", unit: "(%, YoY)", cats: QS20.map(ql), skip: 16, legend: false, series: [{ name: "실질소득", values: QS20.map((q) => r1(realIncYoY(q))), color: BLUE, kind: "line", marker: false, width: 19050, labels: "last" }], plot: { x: 0.08, y: 0.14, w: 0.84, h: 0.72 } },
  21: { title: "민간소비 및 경기선행지수", unit: `(%, YoY · 상관계수 ${F.leadCorr.toFixed(2)})`, cats: QF21.map(ql), skip: 8, max2: 12, min2: 0, major2: 2, plot: { x: 0.08, y: 0.22, w: 0.82, h: 0.64 }, legendBox: { x: 0.06, y: 0.1, w: 0.9, h: 0.1 },
    series: [{ name: "민간소비(명목, 좌)", values: QF21.map((q) => r1(consYoY(q))), color: BLUE, kind: "line", marker: false, labels: "last", labelPos: "t" }, { name: "경기선행지수(5Q 선행, 우)", values: QF21.map((q) => r1(leadYoY(prevQ(q, 5)))), color: RED, kind: "line", marker: false, axis: 2, labels: "last", labelPos: "t" }] },
  22: { title: "가계의 주택관련대출 규모 및 금리", cats: M22.map(ml), skip: 6, axis2Back: true, axisFmt: "0.0", axis2Fmt: "#,##0", min: 3, max: 5.5, min2: Math.floor(Math.min(...M22.map((m) => M.mortgage.get(m))) / 1000 / 20) * 20, plot: { x: 0.08, y: 0.22, w: 0.82, h: 0.64 }, legendBox: { x: 0.12, y: 0.1, w: 0.8, h: 0.1 },
    series: [{ name: "주담대 금리(%, 좌)", values: M22.map((m) => mRate.get(m)), color: BLUE, kind: "line", marker: false, labels: "last", fmt: "0.00", labelPos: "t" }, { name: "주택관련대출(조원, 우)", values: M22.map((m) => r1(M.mortgage.get(m) / 1000)), color: "D9D9D9", kind: "area", axis: 2 }] },
  23: { title: "출입국자 수", unit: "(백만명)", cats: M23.map(ml), skip: 12, axisFmt: "0.0", fmt: "0.0", plot: { x: 0.08, y: 0.22, w: 0.8, h: 0.64 }, legendBox: { x: 0.12, y: 0.1, w: 0.8, h: 0.1 },
    series: [{ name: `출국자('19년 동월비 ${Math.round(F.out19)}%)`, values: M23.map((m) => Math.round(ext.outbound[m] / 1e4) / 100), color: BLUE, kind: "line", marker: false, labels: "last", fmt: "0.0" }, { name: `입국자('19년 동월비 ${Math.round(F.in19)}%)`, values: M23.map((m) => Math.round(ext.inbound[m] / 1e4) / 100), color: GREEN, kind: "line", marker: false, labels: "last", fmt: "0.0" }] },
};
for (const [n, c] of Object.entries(CHARTS)) for (const s of c.series) if (!s.values.some(Number.isFinite)) throw new Error(`그래프 ${n} "${s.name}" 에 값이 없다`);

if (args.includes("--text")) {
  const plain = (s) => s.replace(/\{\{|\}\}|\(\(|\)\)|\^\^|\[\[fn\]\]/g, (m) => (m === "((" ? "(" : m === "))" ? ")" : ""));
  for (const [k, v] of Object.entries(TEXT)) console.log(String(k).padStart(2), plain(v));
  console.log("-- 맺음 상자"); BOX.forEach((v) => console.log("  ", plain(v)));
  console.log("-- 그래프 제목 줄"); for (const [k, v] of Object.entries(CAPTIONS)) console.log(k, Object.values(v).join(" | "));
  console.log("-- 그래프"); for (const [n, c] of Object.entries(CHARTS)) console.log(String(n).padStart(2), c.title, c.unit ?? "", "|", c.series.map((s) => `${s.name}: ${s.values.length > 14 ? "… " + s.values.slice(-5).join(", ") : s.values.join(", ")}`).join(" / "));
  process.exit(0);
}

// ───────────────────────── 4. 워드 파일 ─────────────────────────
buildMonitorDocx({ template: TEMPLATE, out: OUT, title: `’${Q.slice(2, 4)}.${Q.slice(5)}Q 소비동향 정기 모니터링`, text: TEXT, captions: CAPTIONS, box: BOX, charts: CHARTS, font: "CJ ONLYONE 300", boxGrowPt: 46 });
console.log(`${path.relative(ROOT, OUT)} · 그래프 ${Object.keys(CHARTS).length}개 · 문단 ${Object.keys(TEXT).length}개`);
