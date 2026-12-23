// "한미소비_초안.docx" 1쪽([소비 환경])을 고쳐 새 워드 파일로 쓴다 — 초안은 건드리지 않는다.
//   node scripts/krus-draft-p1.mjs [--out 경로] [--text] [--bea-cache 폴더(받아 둔 BEA 파일 — 없으면 매번 내려받는다)]
//   고친 글자는 노란 형광, 그래프 4개(주가 · 대출금리 · 물가와 실질소득 · 韓 연령별 취업자)는 표의 빈 칸에 넣는다.
//   수치는 저장소에 받아 둔 자료(시세 이력 · ECOS · KOSIS · BEA · FRED)에서 계산하고, 외부 인용치는 아래 CITED 에 출처와 함께 적는다.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { chartXml, chartWorkbook } from "./lib/docx-chart.mjs";
import { loadMonitor, prevQ, qRange } from "./lib/kr-monitor-data.mjs";
import { loadUsMonitor } from "./lib/us-monitor-data.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argOf = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const SRC = path.join(ROOT, "documents", "한미소비_초안.docx");
const OUT = argOf("--out") ?? path.join(ROOT, "documents", "한미소비_수정본_20261223.docx");
const FONT = "CJ ONLYONE 300";
const BLUE = "0000FF", DARK = "404040", GRAY = "A6A6A6", SKY = "8FAADC";
const must = (cond, what) => { if (!cond) throw new Error("본문 전제가 자료와 다르다: " + what); };
const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : NaN);
const pc = (v) => (Math.abs(v) < 0.05 ? "0.0%" : v > 0 ? `+${v.toFixed(1)}%` : `△${Math.abs(v).toFixed(1)}%`);
const json = (...p) => JSON.parse(readFileSync(path.join(ROOT, ...p), "utf8"));

// ───────────────────────── 1. 수치 ─────────────────────────
const F = {};
// (1) 주가 — 시세 이력(일별)
const hist = json("data", "market-history.json"); const S = hist.series ?? hist;
const pts = (k) => { const a = S[k].points ?? S[k].data ?? S[k]; return a.map((p) => (Array.isArray(p) ? p : [p.date ?? p.d, p.value ?? p.v])).filter((p) => p[0] >= "2026-01-01"); };
const kospi = pts("kospi"), sp = pts("sp500");
const peak = (a) => a.reduce((m, p) => (p[1] > m[1] ? p : m));
F.kospiPeak = peak(kospi); F.kospiUp = F.kospiPeak[1] / kospi[0][1]; F.kospiDown = (kospi.at(-1)[1] / F.kospiPeak[1] - 1) * 100; F.kospiYtd = (kospi.at(-1)[1] / kospi[0][1] - 1) * 100;
F.spPeak = peak(sp); F.spYtd = (sp.at(-1)[1] / sp[0][1] - 1) * 100; F.spPeakUp = (F.spPeak[1] / sp[0][1] - 1) * 100;
must(F.kospiPeak[0].startsWith("2026-06") && F.kospiUp > 2.05 && F.kospiUp < 2.15 && Math.round(F.kospiDown) === -43, "KOSPI 6월 고점 2.1배 · 고점比 △43%");
// 주별(그 주의 마지막 거래일)로 줄여 '26년 첫 거래일=100
const weekly = (a) => { const m = new Map(); for (const [d, v] of a) { const t = new Date(d + "T00:00:00Z"); const wk = Math.floor((t.getTime() / 864e5 + 3) / 7); m.set(wk, [d, v]); } return [...m.values()]; };
const wk = weekly(kospi), spMap = new Map(sp);
const spAt = (d) => { let v = NaN; for (const [dd, vv] of sp) { if (dd <= d) v = vv; else break; } return v; };

// (2) 금리 — ECOS 기준금리 · 주담대, FRED 모기지 · 연체
const fin = json("kr_consumption", "data2026", "finance.json");
const base = new Map(fin.baseRate.map((r) => [r.t, r.v]));
F.base0 = base.get("202512"); F.base1 = base.get("202611");
F.hikes = [...base].filter(([t, v]) => t >= "202601" && v > base.get(String(+t - 1).replace(/00$/, (x) => x))).length;
{ let n = 0, prev = base.get("202512"); for (let m = 1; m <= 11; m++) { const v = base.get(`2026${String(m).padStart(2, "0")}`); if (v > prev) n++; prev = v; } F.hikes = n; }
must(F.base0 === 2.5 && F.base1 === 3.25 && F.hikes === 3, "韓 기준금리 2.50 → 3.25%, 3회 인상");
const mort = new Map(json("kr_consumption", "monitor2026", "mortgageRate.json").map((r) => [r.t, r.v]));
F.mort0 = mort.get("202510"); F.mort1 = mort.get("202610");
const M = loadMonitor(ROOT); const A = "전체", Q = M.LAST;
must(Q === "2026Q3", "韓 가계동향 최근 분기 2026Q3");
F.interest = M.gN(A, "이자비용", Q); F.surplus = M.gN(A, "흑자액", Q);
F.krIncR = M.gR(A, "소득", Q); F.krConR = M.gR(A, "소비", Q); F.krCpi = M.gQ(M.kr.cpiKind("00"), Q);
const U = await loadUsMonitor(ROOT, { beaCache: argOf("--bea-cache") });
must(U.LAST === "2026Q3", "美 최근 분기 2026Q3");
const fredObs = (id) => U.fred.get(id).obs;
F.usMort = fredObs("MORTGAGE30US")["2026-12"]; F.usMort0 = fredObs("MORTGAGE30US")["2025-12"];
F.usPrice = U.gv("DPCERG", Q); F.usPrice0 = U.gv("DPCERG", prevQ(Q, 4)); F.usDpiR = U.gv("A067RX", Q); F.usPceR = U.gv("DPCERX", Q);
F.usSave = U.qv("A072RC", Q); F.usSave0 = U.qv("A072RC", prevQ(Q, 4));
// (3) 美 순자산 분포(연준 DFA, FRED) — 최근 1년 증가분 가운데 상위 10% 몫
{ const ids = { b50: "WFRBLB50107", m40: "WFRBLN40080", n9: "WFRBLN09053", t1: "WFRBLT01026" }; const now = "2026-07", ago = "2025-07";
  const d = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, fredObs(id)[now] - fredObs(id)[ago]]));
  F.topShareOfGain = 100 * (d.n9 + d.t1) / (d.b50 + d.m40 + d.n9 + d.t1);
  must(Number.isFinite(F.topShareOfGain) && F.topShareOfGain > 75 && F.topShareOfGain < 85, "美 순자산 증가분의 약 80%가 상위 10%"); }
// (4) 유가 · 휘발유
const wti = pts("wti"); F.wti0 = wti[0][1]; F.wtiPeak = peak(wti)[1]; F.wti1 = wti.at(-1)[1];
// (5) 韓 연령별 취업자 증감(1~11월 평균, 전년 동월비, 만명)
const jobs = json("kr_consumption", "data2026", "jobs.json").rows; const jv = (c, t) => jobs.find((r) => r.c2 === c && r.t === t)?.v;
const jobAvg = (c) => { let s = 0; for (let m = 1; m <= 11; m++) { const t = `2026${String(m).padStart(2, "0")}`; s += jv(c, t) - jv(c, String(+t - 100)); } return s / 11 / 10; };
const AGES = [["75", "15~29세"], ["30", "30대"], ["40", "40대"], ["50", "50대"], ["60", "60세 이상"]];
F.jobYouth = jobAvg("75"); F.jobOld = jobAvg("60");
must(F.jobYouth < -15 && F.jobOld > 15, "청년 취업자 감소 · 60세 이상 증가");

// (6) 계층별 소비 — 韓 가계동향 마이크로데이터(소득 5분위, 명목 소비지출), 美 뉴욕 연준(실질 소매지출, 최근 3개월)
const QUINT = ["분위1", "분위2", "분위3", "분위4", "분위5"]; F.krQ = QUINT.map((g) => M.gN(g, "소비", Q));
must(F.krQ[4] > 5 && F.krQ[4] > Math.max(...F.krQ.slice(0, 4)) + 3 && F.krQ[2] < 2 && F.krQ[3] < 0, "韓 5분위가 소비 주도 · 3·4분위 부진");
const EM = U.ehi.months.filter((m) => m.startsWith("2026")).slice(-3).map((m) => Number(m.slice(5)));
const INC = ["Low Income", "Middle Income", "High Income"]; F.usTier = INC.map((g) => U.ehi.avg("Retail Spending (real)", g, 2026, EM));
must(F.usTier[0] < F.usTier[2] && F.usTier[2] < 0, "美 저소득층 실질 소매지출 감소폭이 더 큼");
{ const C = "가계지출_소비지출금액", sh = (g, q) => M.share(g, q); F.old0 = sh("60대 이상", "2022Q3"); F.old1 = sh("60대 이상", Q); must(F.old1 > F.old0 + 3, "60대 이상 가구 비중 확대"); }

// (7) 실질소득 분해 · 연령별 소비 · 외국인 지출
F.krIncN = M.gN(A, "소득", Q); F.krTransfer = M.gN(A, "이전소득", Q); F.krNonCons = M.gN(A, "비소비지출", Q);
F.krIntHigh = M.gN("소득 900만원~", "이자비용", Q);
F.usDpiN = U.gv("A067RC", Q);
must(Math.abs(F.usDpiN - F.usPrice - F.usDpiR) < 0.2, "美 명목 가처분소득 − 물가 ≒ 실질");
F.oldCon = M.gN("60대 이상", "소비", Q); F.oldFashion = M.gN("60대 이상", "패션", Q); F.youngCon = M.gN("30대 이하", "소비", Q);
must(F.oldCon < 0.5 && F.oldFashion < -8 && F.youngCon > 4, "60대 이상 소비 정체 · 패션 급감");
const rec = M.kr.fin.bop.get("2C1000"); const krRec = (q) => M.qSum(rec, q); const usFor = (q) => U.level("DEXFRC", q);
F.krRecG = 100 * (krRec(Q) / krRec(prevQ(Q, 4)) - 1); F.usForG = U.gN("DEXFRC", Q);
{ let n = 0, q = Q; while (U.gN("DEXFRC", q) < 0) { n++; q = prevQ(q, 1); } F.usForStreak = n; }
must(F.krRecG > 15 && F.usForG < 0 && F.usForStreak >= 5, "방한외국인 여행수입 급증 · 美 외국인 지출 5분기 이상 감소");

// (8) 내구재 판매(소매판매액 불변지수) · 소득과 지출의 증가액 · 가구 구성 효과 · 美 저축률과 내구재
{ const ser = (c) => new Map(M.kr.retailRows.filter((r) => r.c1 === c && r.itm === "T2").map((r) => [r.t, r.v]));
  F.durQ1 = M.gQ(ser("G1"), "2026Q1"); F.durQ3 = M.gQ(ser("G1"), Q); F.carQ3 = M.gQ(ser("G11"), Q); F.nonDurQ3 = M.gQ(ser("G3"), Q);
  must(F.durQ1 > 5 && F.durQ3 < -6 && F.carQ3 < -10 && F.nonDurQ3 > 2, "韓 내구재 판매 1Q 증가 → 3Q 감소, 비내구재는 증가"); }
{ const d = (item, g = A) => (M.nom(g, item, Q) - M.nom(g, item, prevQ(Q))) / 1e4;
  F.dInc = d("소득"); F.dNonCons = d("비소비지출"); F.dInt = d("이자비용"); F.intShare = 100 * F.dInt / F.dInc;
  must(F.dInc > 3 && F.dInc < 5 && F.dNonCons > 11 && F.intShare > 35 && F.intShare < 45, "소득 증가액보다 비소비지출 증가액이 큼 · 이자 증가분이 소득 증가분의 약 40%"); }
{ const AG = ["30대 이하", "4050대", "60대 이상"], c = AG.map((a) => M.nom(a, "소비", Q));
  const avg = (q) => { const w = AG.map((a) => M.share(a, q)); return w.reduce((t, x, i) => t + x * c[i], 0) / w.reduce((a, b) => a + b, 0); };
  F.mixEffect = 100 * (avg(Q) / avg("2022Q3") - 1); F.oldVsMid = 100 * c[2] / c[1];
  must(F.mixEffect < -2 && F.mixEffect > -3 && Math.round(F.oldVsMid) === 58, "가구주 연령 구성 변화의 평균 소비 효과 △2%대 · 60대 이상 소비는 4050대의 58%"); }
F.usDurR = U.gR("DDURRC", Q);
must(F.usDurR > 3 && F.usSave < F.usSave0 - 1 && F.usPceR > F.usDpiR + 1, "美 실질 내구재 소비 증가 · 저축률 하락 · 실질소비 > 실질소득");

// 외부 인용(직접 계산하지 않은 값) — 출처와 확인 방법. "언론 경유" = 기관 원문이 아니라 보도 본문에서 확인
const CITED = {
  bokGdp: "민간소비(실질, 전기比) 1Q +0.6% → 2Q +0.4% → 3Q △0.2%('22.1Q 이후 최저), 3Q 승용차·가전 등 재화 감소 — 한국은행 3분기 국민소득(잠정, 12/9), 언론 경유(뉴시스)",
  luxury: "백화점 3사 명품 매출 증가율 2Q 약 +40% → 10월 +10~15% — 뉴스토마토(11/4), 백화점 발표 인용",
  ccsi: "11월 소비자심리지수 103.1(4월 99.2 이후 최저) — 한국은행(11/24), 언론 경유",
  z1: "3Q 가계 순자산 △1.3조달러(196.3조달러), 보유 주식 △1.0조달러 — 연준 Z.1(12/10)",
  cb: "12월 소비자신뢰 92.2(전월 102.4, △10.2p) : 주가 하락·금리 상승 등 언급 — 컨퍼런스보드(12/22)",
  mortgageFlow: "주담대 90일 이상 연체 전이율(연율) '25.3Q 1.28% → '26.3Q 1.60% — 뉴욕 연준(11/10)",
  beige: "높은 연료비·금리로 자동차 판매 둔화 — 11월 베이지북(11/25)",
  single: "1인 가구 36.6%(2025.11.1 기준), 月 소비지출 175만7천원(전체 가구의 59.8%) — 국가데이터처(12/15), 언론 경유(아이뉴스24)",
  usPop: "'25.7~'26.6월 순국제이동 △28,344명(전년 +130만명), 인구 증가율 0.15%(전년 0.52%) — 센서스국 Vintage 2026(12/17)",
  brookings: "이민 감소에 따른 '26년 소비 축소 120~210억달러 — Brookings(12/1)",
};

// ───────────────────────── 2. 본문 ─────────────────────────
// 조각: "글" = 초안 그대로, {h:"글"} = 고친 글(노란 형광), {s:"글"} = 작은 글씨(괄호 보충, 고친 글)
const h = (t) => ({ h: t }), s = (t) => ({ s: t });
const n0 = (v) => Math.round(Math.abs(v));
const TEXT = {
  head: [h("물가·이자 부담에 구매력 감소, 韓 내구재 위축·美 저축 축소")],
  cap: [h("물가·이자 부담이 소득 증가를 웃돌아 실질 구매력 감소, 韓은 주가 반락 後 고가품·내구재 소비 위축, 美는 저축을 줄여 소비 유지")],
  capBullets: [
    [h("(실질소득) "), h(`韓은 3Q 月소득이 +${F.dInc.toFixed(1)}만원`), s(`(${pc(F.krIncN)})`), h(`인데 이자 등 비소비지출은 +${F.dNonCons.toFixed(1)}만원으로 흑자액 ${pc(F.surplus)}·실질소득 ${pc(F.krIncR)}, 美는 3Q 가처분소득 ${pc(F.usDpiN)}가 물가 반영 時 ${pc(F.usDpiR)}`)],
    [h("(주가 반락) "), h(`韓은 KOSPI 2.1배 상승기`), s("(~6/22일)"), h(`에 늘던 내구재 판매가 1Q ${pc(F.durQ1)} → 3Q ${pc(F.durQ3)}`), s(`(승용차 ${pc(F.carQ3)})`), h(", 백화점 명품도 2Q +40% → 10월 +10%대, 美는 순자산 감소"), s("(3Q △1.3조달러)"), h(`에도 3Q 내구재 소비 ${pc(F.usDurR)}`)],
    [h("(금리 상승) "), h(`韓은 3Q 이자비용 ${pc(F.interest)}로 소득 증가분의 ${Math.round(F.intShare)}%를 이자가 차지, 美는 저축률을 ${F.usSave0.toFixed(1)}%`), s("('25.3Q)"), h(` → ${F.usSave.toFixed(1)}%`), s("('26.3Q)"), h("로 낮췄고 주담대 연체 전이도 1.3 → 1.6%"), s("(3Q)")],
  ],
  who: [h("韓은 가구 고령화로 내국인 소비 기반이 축소되어 방한외국인 수요가 이를 보완, 美는 이민·방문객 감소로 소비 인구 정체")],
  whoBullets: [
    [h("(韓) "), h(`60대 이상 가구 비중 ${Math.round(F.old0)}%`), s("('22.3Q)"), h(` → ${Math.round(F.old1)}%`), s("('26.3Q)"), h(`, 이들의 소비는 4050대의 ${Math.round(F.oldVsMid)}%로 구성 변화만으로 가구당 소비 ${pc(F.mixEffect)}, 반면 여행수입은 3Q ${pc(F.krRecG)}`)],
    [h("(美) "), h("순이민 △2.8만명"), s("('25.7~'26.6월, 전년 +130만명)"), h("으로 '26년 소비 120~210억달러 축소"), s("(Brookings)"), h(`, 외국인의 美 국내 지출도 ${F.usForStreak}분기 연속 감소`), s(`(3Q ${pc(F.usForG)})`)],
  ],
  titles: ["AI發 주가 급등 後 韓은 급반락", "가계 대출금리, 韓美 모두 상승", "물가 재상승에 실질소득 둔화", "외국인 소비, 韓은 급증·美는 감소"],
  source: "자료 : 한국은행, 국가데이터처(가계동향조사 비농림어가, 소매판매액지수 불변), 美 경제분석국(BEA), 연준, Freddie Mac, S&P",
};

// ───────────────────────── 3. 그래프 ─────────────────────────
const QS = qRange("2024Q4", Q); const ql = (q) => (q.endsWith("Q1") || q === QS[0] ? `'${q.slice(2, 4)}.${q.slice(5)}Q` : `${q.slice(5)}Q`);
const MS = []; for (let y = 2025; y <= 2026; y++) for (let m = 1; m <= 12; m++) MS.push(`${y}${String(m).padStart(2, "0")}`);
const PLOT = { x: 0.09, y: 0.22, w: 0.8, h: 0.58 }, LEG = { x: 0.4, y: 0.01, w: 0.59, h: 0.15 };
const CHARTS = [
  { title: "", unit: `('26년 초=100, ~12/22일)`, cats: wk.map(([d]) => `${+d.slice(5, 7)}월`), skip: Math.ceil(wk.length / 6), legend: "t", plot: PLOT, legendBox: LEG,
    series: [
      { name: "KOSPI", values: wk.map(([, v]) => r1((v / kospi[0][1]) * 100)), color: BLUE, kind: "line", marker: false, labels: "last", fmt: "0" },
      { name: "S&P500", values: wk.map(([d]) => r1((spAt(d) / sp[0][1]) * 100)), color: DARK, kind: "line", marker: false, labels: "last", fmt: "0", labelPos: "b" },
    ], min: 80, max: 220, major: 40, axisFmt: "0" },
  { title: "", unit: "(%, 신규취급)", cats: MS.map((t) => (t.endsWith("01") ? `'${t.slice(2, 4)}.1` : `${+t.slice(4)}`)), skip: 3, legend: "t", plot: PLOT, legendBox: { x: 0.3, y: 0.01, w: 0.69, h: 0.15 },
    series: [
      { name: "韓 주택담보대출", values: MS.map((t) => mort.get(t) ?? NaN), color: BLUE, kind: "line", marker: false, labels: "last", fmt: "0.00" },
      { name: "美 30년 모기지", values: MS.map((t) => fredObs("MORTGAGE30US")[`${t.slice(0, 4)}-${t.slice(4)}`] ?? NaN), color: DARK, kind: "line", marker: false, labels: "last", fmt: "0.00" },
    ], min: 3, max: 8, major: 1, axisFmt: "0" },
  { title: "", unit: "(%, YoY)", cats: QS.map(ql), legend: "t", gap: 60,
    series: [
      { name: "韓 실질소득", values: QS.map((q) => r1(M.gR(A, "소득", q))), color: SKY, kind: "col" },
      { name: "美 실질소득", values: QS.map((q) => r1(U.gv("A067RX", q))), color: GRAY, kind: "col" },
      { name: "韓 물가", values: QS.map((q) => r1(M.gQ(M.kr.cpiKind("00"), q))), color: BLUE, kind: "line", marker: false, labels: "last", labelPos: "r" },
      { name: "美 물가", values: QS.map((q) => r1(U.gv("DPCERG", q))), color: DARK, kind: "line", marker: false, labels: "last", labelPos: "t" },
    ], min: -3, max: 5, major: 2, axisFmt: `0;"△"0`, legendSize: 650, catSize: 800, skip: 1, plot: { x: 0.09, y: 0.27, w: 0.8, h: 0.53 }, legendBox: { x: 0.165, y: 0.0, w: 0.835, h: 0.14 } },
  { title: "", unit: "('23.3Q=100)", cats: qRange("2023Q3", Q).map((q) => (q.endsWith("Q1") || q === "2023Q3" ? `'${q.slice(2, 4)}.${q.slice(5)}Q` : `${q.slice(5)}Q`)), legend: "t", skip: 2, plot: PLOT, legendBox: { x: 0.3, y: 0.01, w: 0.69, h: 0.15 },
    series: [
      { name: "韓 여행수입", values: qRange("2023Q3", Q).map((q) => r1((krRec(q) / krRec("2023Q3")) * 100)), color: BLUE, kind: "line", marker: false, labels: "last", fmt: "0" },
      { name: "美 외국인 국내지출", values: qRange("2023Q3", Q).map((q) => r1((usFor(q) / usFor("2023Q3")) * 100)), color: DARK, kind: "line", marker: false, labels: "last", fmt: "0" },
    ], min: 80, max: 200, major: 40, axisFmt: "0" },
];

if (process.argv.includes("--text")) {
  const flat = (segs) => segs.map((x) => (typeof x === "string" ? x : x.h ?? x.s)).join("");
  console.log("[소비 환경] " + flat(TEXT.head)); console.log("- (소비 여력) " + flat(TEXT.cap)); TEXT.capBullets.forEach((b) => console.log("  · " + flat(b)));
  console.log("- (소비주체 변화) " + flat(TEXT.who)); TEXT.whoBullets.forEach((b) => console.log("  · " + flat(b)));
  CHARTS.forEach((c, i) => console.log(`그림${i + 1} ${TEXT.titles[i]} ${c.unit} | ` + c.series.map((x) => `${x.name}: ${x.values.filter(Number.isFinite).slice(-6).join(", ")}`).join(" / ")));
  console.log(JSON.stringify(Object.fromEntries(Object.entries(F).map(([k, v]) => [k, typeof v === "number" ? Math.round(v * 100) / 100 : v]))));
  console.log(CITED);
  process.exit(0);
}

// ───────────────────────── 4. 워드 ─────────────────────────
const zip = unzipSync(readFileSync(SRC));
let doc = strFromU8(zip["word/document.xml"]);
const bodyStart = doc.indexOf("<w:body>") + 8, sectAt = doc.lastIndexOf("<w:sectPr");
const body = doc.slice(bodyStart, sectAt);
const els = []; { const tok = /<(\/?)w:(p|tbl)([ >\/])/g; let m, depth = 0, start = 0, last = 0;
  while ((m = tok.exec(body))) { if (m[3] === "/") continue; if (!m[1]) { if (depth === 0) start = m.index; depth++; } else { depth--; if (depth === 0) { const end = body.indexOf(">", m.index) + 1; els.push(body.slice(start, end)); last = end; } } }
  must(body.slice(last).trim() === "", "본문 끝에 남는 글자 없음"); }
const textOf = (x) => [...x.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((a) => a[1]).join("");
must(els.length === 15 && textOf(els[5]).startsWith("[소비 환경]") && textOf(els[6]).startsWith("(소비 여력)") && textOf(els[9]).startsWith("(소비주체 변화)") && els[13].startsWith("<w:tbl>"), "초안의 문단 순서");

const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const HL = `<w:highlight w:val="yellow"/>`;
const withHl = (rPr) => (rPr.includes("<w:highlight") ? rPr : rPr.replace(/(<w:szCs [^>]*\/>)/, `$1${HL}`));
const withSz = (rPr, half) => rPr.replace(/<w:sz w:val="\d+"\/>/, `<w:sz w:val="${half}"/>`).replace(/<w:szCs w:val="\d+"\/>/, `<w:szCs w:val="${half}"/>`);
const run = (rPr, t) => `<w:r>${rPr}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
const runsOf = (p) => [...p.matchAll(/<w:r[ >](?:(?!<\/w:r>)[\s\S])*?<\/w:r>/g)].map((m) => m[0]);
const rPrOf = (r) => (r.match(/<w:rPr>[\s\S]*?<\/w:rPr>/) ?? [""])[0];
/** 문단의 머리(여는 태그 + pPr)는 두고 run 만 새로 쓴다. keep = 앞에서부터 그대로 둘 run 수(머리말 "(소비 여력) " 등), body = 본문 run 의 글자 모양 */
function rewrite(p, keep, segs, { small = 22, bodyRun = keep } = {}) {
  const head = p.slice(0, p.indexOf("</w:pPr>") + 8), runs = runsOf(p);
  const bodyRPr = rPrOf(runs[bodyRun]);
  const out = segs.map((x) => (typeof x === "string" ? run(bodyRPr, x) : x.h !== undefined ? run(withHl(bodyRPr), x.h) : run(withHl(withSz(bodyRPr.replace(/<w:b\/>|<w:bCs\/>/g, ""), small)), x.s)));
  return head + runs.slice(0, keep).join("") + out.join("") + "</w:p>";
}
els[5] = rewrite(els[5], 1, TEXT.head);
els[6] = rewrite(els[6], 1, TEXT.cap);
els[7] = rewrite(els[7], 0, TEXT.capBullets[0]);
const bulletLike = els[8];
els[8] = rewrite(bulletLike, 0, TEXT.capBullets[1]);
const third = rewrite(bulletLike, 0, TEXT.capBullets[2]);
els[9] = rewrite(els[9], 1, TEXT.who);
els[10] = rewrite(els[10], 0, TEXT.whoBullets[0]);
els[11] = rewrite(els[12], 0, TEXT.whoBullets[1]);
els[12] = "";
els.splice(9, 0, third); // (물가) 줄을 (금리) 뒤에

// 표: 머리칸 글자 → 그래프 제목, 빈 칸 → 그래프
const CX = 3110000, CY = Number(argOf("--chart-emu") ?? 1050000), ROW = Number(argOf("--row") ?? 1700);
let tbl = els[14]; let ti = 0, ci = 0;
tbl = tbl.replace(/<w:t>그림<\/w:t>/g, () => `<w:t xml:space="preserve">${esc(TEXT.titles[ti++])}</w:t>`);
must(ti === 4, "표 머리칸 4개");
tbl = tbl.replace(/<w:trHeight w:val="2271"\/>/g, `<w:trHeight w:val="${ROW}"/>`);
const drawing = (n) => `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${CX}" cy="${CY}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${900 + n}" name="차트 ${n}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rIdChart${n}"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
tbl = tbl.replace(/<w:p [^>]*><w:pPr><w:wordWrap\/><w:spacing w:line="280" w:lineRule="exact"\/><w:ind [^>]*\/><w:jc w:val="center"\/><w:rPr>[\s\S]*?<\/w:rPr><\/w:pPr><\/w:p>/g, () => `<w:p><w:pPr><w:wordWrap/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>${drawing(++ci)}</w:p>`);
must(ci === 4, "표의 빈 칸 4개");
els[14] = tbl;
// 표 아래 빈 문단 → 자료 줄
{ const srcRow = `<w:tr><w:trPr><w:trHeight w:val="240"/></w:trPr><w:tc><w:tcPr><w:tcW w:w="10238" w:type="dxa"/><w:gridSpan w:val="2"/><w:tcBorders><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders><w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:wordWrap/><w:spacing w:before="0" w:after="0" w:line="220" w:lineRule="exact"/><w:jc w:val="left"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${FONT}" w:eastAsia="${FONT}" w:hAnsi="${FONT}"/><w:sz w:val="16"/><w:szCs w:val="16"/>${HL}</w:rPr><w:t xml:space="preserve">${esc(TEXT.source)}</w:t></w:r></w:p></w:tc></w:tr>`;
  els[14] = els[14].replace("</w:tbl>", srcRow + "</w:tbl>"); }
els[15] = `<w:p><w:pPr><w:wordWrap/><w:spacing w:before="0" w:after="0" w:line="120" w:lineRule="exact"/></w:pPr></w:p>`;
doc = doc.slice(0, bodyStart) + els.join("") + doc.slice(sectAt);
must(doc.includes("xmlns:wp="), "문서에 wp 이름공간");
zip["word/document.xml"] = strToU8(doc);

// 그래프 부품
let rels = strFromU8(zip["word/_rels/document.xml.rels"]), types = strFromU8(zip["[Content_Types].xml"]);
CHARTS.forEach((spec, i) => { const n = i + 1;
  zip[`word/charts/chart${n}.xml`] = strToU8(chartXml(spec).replaceAll("CJ ONLYONE NEW 본문 Regular", FONT));
  zip[`word/charts/_rels/chart${n}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/package" Target="../embeddings/chart${n}.xlsx"/></Relationships>`);
  zip[`word/embeddings/chart${n}.xlsx`] = chartWorkbook(spec);
  rels = rels.replace("</Relationships>", `<Relationship Id="rIdChart${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="charts/chart${n}.xml"/></Relationships>`);
  types = types.replace("</Types>", `<Override PartName="/word/charts/chart${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>`);
});
if (!/Extension="xlsx"/.test(types)) types = types.replace("</Types>", `<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/></Types>`);
zip["word/_rels/document.xml.rels"] = strToU8(rels); zip["[Content_Types].xml"] = strToU8(types);
const ordered = Object.fromEntries([["[Content_Types].xml", zip["[Content_Types].xml"]], ...Object.entries(zip).filter(([k]) => k !== "[Content_Types].xml")]);
writeFileSync(OUT, zipSync(ordered));
console.log("→ " + OUT);
