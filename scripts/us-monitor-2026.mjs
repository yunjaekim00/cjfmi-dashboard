// '26.3Q 美 소비동향 정기 모니터링(워드) — 한국 소비동향 정기 모니터링과 같은 틀(2023년 3분기 보고서)에 미국 자료를 넣는다.
//   틀: documents/[미경연] '23.3Q 소비동향 정기 모니터링_20231218_F.docx (고치지 않는다)
//   자료: BEA 개인소득·소비지출(PCE) 월간 · BLS CPI(us_consumption/cpi) · FRED · 뉴욕 연준(계층별 소매지출, 가계부채) · BLS 가계지출조사(CE)
//         배경 설명에 쓴 외부 수치는 us_consumption/research_2026.json 에서 원문으로 확인해 둔 것이다.
//   실행: node scripts/us-monitor-2026.mjs [--bea-cache 폴더] [--text] [--out 파일]
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadUsMonitor, prevQ, qRange, growth } from "./lib/us-monitor-data.mjs";
import { loadCpi } from "./lib/us-2026-data.mjs";
import { BEAUTY_CATS, catValue } from "./lib/us-ce-cats.mjs";
import { buildMonitorDocx } from "./lib/monitor-docx.mjs";
import { spreadLabels } from "./lib/docx-chart.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const argOf = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const TEMPLATE = path.join(ROOT, "documents", "[미경연] '23.3Q 소비동향 정기 모니터링_20231218_F.docx");
const OUT = argOf("--out") ? path.resolve(argOf("--out")) : path.join(ROOT, "documents", "[미경연] '26.3Q 美 소비동향 정기 모니터링_20261223.docx");
const DATE_TEXT = "2026. 12. 23. (수)";

// ───────────────────────── 1. 수치 ─────────────────────────
const U = await loadUsMonitor(ROOT, { beaCache: argOf("--bea-cache") });
const { gN, gR, gP, gv, qv, level, fq, fg, fm, ehi, hhd, pumd, LAST: Q } = U;
if (Q !== "2026Q3") throw new Error("이 글은 2026년 3분기 기준으로 썼다 — 분기가 바뀌면 본문을 다시 써야 한다: " + Q);
const cpi = loadCpi(path.join(ROOT, "us_consumption", "cpi"), U.year);
if (!cpi) throw new Error("us_consumption/cpi 에 CPI 원자료가 없다");
const Q1 = prevQ(Q, 1), Q2 = prevQ(Q, 2), QY = prevQ(Q, 4);
const pc = (v) => (!Number.isFinite(v) ? "n/a" : Math.abs(v) < 0.05 ? "0.0%" : v > 0 ? `+${v.toFixed(1)}%` : `△${Math.abs(v).toFixed(1)}%`);
const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : NaN);
const ql = (q) => `'${q.slice(2, 4)}.${q.slice(5)}Q`;
const ml = (ym) => `'${ym.slice(2, 4)}.${Number(ym.slice(5))}`;
const must = (cond, what) => { if (!cond) throw new Error("본문 전제가 자료와 다르다: " + what); };
const bn = (codes, q) => level(codes, q) / 1000; // 십억 달러(연율)
const eok = (billions) => Math.round(billions * 10).toLocaleString("en-US"); // 십억 달러 → 억 달러
/** 최근 분기부터 거슬러 조건이 이어진 분기 수 */
const streak = (fn, pred) => { let n = 0, q = Q; while (q >= "2022Q2" && pred(fn(q), q)) { n++; q = prevQ(q, 1); } return n; };
const cq = (item, q = Q) => { const y = +q.slice(0, 4), n = +q.slice(5); return cpi.yoy(item, y, n * 3 - 2, n * 3); };

const C = { // PCE 계열
  pce: "DPCERC", gas: "DGOERC", home: "DFXARC", away: "DFSERC", fast: "DMLSRC", full: "DMOERC", housing: "DHUTRC", health: "DHLCRC", leisure: "DRCARC", apparel: "DCLORC",
  air: "DAITRC", hotel: "DHOTRC", abroad: "DFTRRC", foreign: "DEXFRC", adm: "DADMRC", movie: "DMOVRC", live: "DLIGRC", sport: "DSPERC", stream: "DVIDRC", cable: "DCTVRC", club: "DMDFRC",
  cos: "DCOSRC", bprod: "DOPCRC", bsvc: "DPCSRC", salon: "DBBBRC", othsvc: "DMPCRC", women: "DWGCRC", men: "DMBCRC", kids: "DCICRC", shoes: "DSHURC", jewel: "DJRYRC",
};
const BEAUTY = [C.bprod, C.bsvc], TRAVEL = [C.air, C.hotel, C.abroad];
const F = {};
// 소득 · 소비
F.dpiN = gv("A067RC", Q); F.dpiR = gv("A067RX", Q); F.dpiRPrev = gv("A067RX", QY);
F.wage = gv("A034RC", Q); F.wagePrev = gv("A034RC", QY); F.transfer = gv("A577RC", Q); F.transferPrev = gv("A577RC", QY);
F.pceN = gv("DPCERC", Q); F.pceR = gv("DPCERX", Q); F.pceP = gv("DPCERG", Q); F.pcePPrev = gv("DPCERG", QY);
F.gasN = gN(C.gas, Q); F.gasR = gR(C.gas, Q); F.gasNow = fq("GASREGW", Q); F.gasPrev = fq("GASREGW", QY);
F.save = qv("A072RC", Q); F.savePrev = qv("A072RC", QY);
F.cc = hhd.byLoan.value("CC", Q); F.ccPrev = hhd.byLoan.value("CC", QY);
must(F.dpiR < F.dpiRPrev && F.pceP > F.pcePPrev + 0.5 && F.wage < F.wagePrev && F.transfer < F.transferPrev - 2 && F.pceR > F.dpiR && F.save < F.savePrev - 0.5 && F.cc > F.ccPrev, "소득 둔화 · 저축률 하락 · 연체 상승");
must(F.gasN > 20 && F.gasR < 0 && F.gasNow > F.gasPrev + 0.5, "휘발유 : 가격 급등, 물량 감소");
const EM = ehi.months.filter((m) => m.startsWith(String(U.year))).slice(-3).map((m) => Number(m.slice(5)));
const EHI_LABEL = `${EM[0]}~${EM.at(-1)}월`;
const eh = (sheet, g) => ehi.avg(sheet, g, U.year, EM);
const INC = ["Low Income", "Middle Income", "High Income"], INC_KO = ["저소득층", "중소득층", "고소득층"];
F.retail = INC.map((g) => eh("Retail Spending (real)", g));
F.foodN = INC.map((g) => eh("FoodBev Spending (nominal)", g)); F.foodR = INC.map((g) => eh("FoodBev Spending (real)", g));
must(F.retail.every((v) => v < 0) && F.retail[0] < F.retail[2] - 1 && F.foodR.every((v) => v < 0), "계층별 실질 소매지출 : 전 계층 감소, 저소득층이 더 부진");
const BASKET = [["주거·공공요금", C.housing], ["보건의료", C.health], ["가정 내 식품", C.home], ["외식", C.away], ["여가 서비스", C.leisure], ["의류·신발", C.apparel]].map(([it, c]) => ({ it, r: gR(c, Q), n: gN(c, Q) })).sort((a, b) => a.r - b.r);
const basket = Object.fromEntries(BASKET.map((x) => [x.it, x]));
must(basket["가정 내 식품"].r < 1 && basket["여가 서비스"].r > 3 && basket["의류·신발"].r > 3, "품목별 실질 : 내식 정체, 여가·의류 증가");

// 식생활
F.homeN = gN(C.home, Q); F.homeR = gR(C.home, Q); F.awayN = gN(C.away, Q); F.awayN1 = gN(C.away, Q1); F.awayN2 = gN(C.away, Q2); F.awayR = gR(C.away, Q);
F.fast = gN(C.fast, Q); F.full = gN(C.full, Q);
must(F.awayN > F.awayN1 && F.awayN1 > F.awayN2 && F.full > F.fast && F.homeR < 1 && F.homeN < 3, "외식 반등 · 내식 정체");
const FOODCPI = [["쇠고기", "SEFC"], ["수산물", "SEFG"], ["커피", "SEFP01"], ["신선과일", "SEFK"], ["신선채소", "SEFL"], ["유제품", "SEFJ"], ["달걀", "SEFH"]].map(([ko, c]) => ({ ko, now: cq(c), prev: cq(c, QY) }));
const fc = Object.fromEntries(FOODCPI.map((x) => [x.ko, x.now]));
must(fc["쇠고기"] > 3 && fc["수산물"] > 3 && fc["커피"] > 3 && fc["신선과일"] > 3 && fc["달걀"] < -10 && fc["유제품"] < 0, "식품 물가 방향");
F.cpiHome = cq("SAF11"); F.cpiAway = cq("SEFV");
const RS = { grocery: "RSGCS", dining: "RSFSDP", online: "RSNSR", apparel: "RSCCAS" };
const late = (id) => growth(fm(id, `${U.year - 1}-10`) + fm(id, `${U.year - 1}-11`), fm(id, `${U.year}-10`) + fm(id, `${U.year}-11`));
F.rs = Object.fromEntries(Object.entries(RS).map(([k, id]) => [k, { now: fg(id, Q), late: late(id) }]));
must(F.rs.grocery.now < 2 && F.rs.dining.now > 4 && F.rs.online.now > 6 && Object.values(F.rs).every((x) => Number.isFinite(x.late)), "업태별 소매판매");

// 가공·냉동식품 — 소비자물가(BLS) 품목. 판매 수량·기업 실적은 research_2026_monitor.json 에서 확인한 값
F.cpiAwayPrev = cq("SEFV", QY);
const PROC = [["냉동 조리식품", "SEFT02"], ["냉동 베이커리", "SS0206B"], ["스낵", "SEFT03"], ["냉동 과채", "SEFM02"], ["수프", "SEFT01"], ["시리얼", "SEFA02"], ["통조림 과채", "SEFM01"], ["냉동 수산물", "SS07021"]].map(([ko, c]) => ({ ko, now: cq(c), prev: cq(c, QY) }));
const pr = Object.fromEntries(PROC.map((x) => [x.ko, x.now]));
must(PROC.every((x) => Number.isFinite(x.now) && Number.isFinite(x.prev)), "가공·냉동식품 물가 자료");
must(pr["냉동 조리식품"] < 0 && pr["냉동 베이커리"] < 0 && pr["냉동 수산물"] > 5 && pr["통조림 과채"] > 3 && pr["냉동 조리식품"] < F.cpiHome - 1.5 && F.cpiHome < F.cpiAway - 0.5 && F.cpiAway < F.cpiAwayPrev - 0.3, "냉동 조리식품 물가 하락 · 외식물가 둔화");
const cpiLong = loadCpi(path.join(ROOT, "us_consumption", "cpi"), U.year - 2); // 지수 수준(4년 전 1월부터)

// 여가/문화
F.airN = gN(C.air, Q); F.airR = gR(C.air, Q); F.airCpi = cq("SETG01"); F.hotelN = gN(C.hotel, Q); F.hotelR = gR(C.hotel, Q);
F.abroadN = gN(C.abroad, Q); F.abroadR = gR(C.abroad, Q); F.abroad24 = gN(C.abroad, "2024Q3");
F.forN = gN(C.foreign, Q); F.forR = gR(C.foreign, Q); F.forStreak = streak((q) => gN(C.foreign, q), (v) => v < 0);
F.abroadAmt = bn(C.abroad, Q); F.forAmt = bn(C.foreign, Q); F.gapNow = F.abroadAmt - F.forAmt; F.gapPrev = bn(C.abroad, QY) - bn(C.foreign, QY);
must(F.airN > 10 && F.airR < 0 && F.airCpi > 15 && F.forN < 0 && F.forStreak >= 2 && F.gapNow > F.gapPrev && F.abroadN < F.abroad24, "여행 : 항공료 급등, 외국인 지출 감소");
F.adm = gN(C.adm, Q); F.sport = gN(C.sport, Q); F.movie = gN(C.movie, Q); F.live = gN(C.live, Q); F.stream = gN(C.stream, Q); F.streamR = gR(C.stream, Q); F.cable = gN(C.cable, Q); F.club = gN(C.club, Q);
must(F.adm > 10 && F.sport > 10 && F.movie > 10 && F.live > 10 && F.stream > 15 && F.cable < -5, "관람 · 스트리밍 급증, 유료 방송 감소");
const Y4 = [U.year - 3, U.year - 2, U.year - 1, U.year], q3 = (y) => `${y}Q${Q.slice(5)}`;
must(Y4.every((y) => bn(C.movie, q3(y)) <= bn(C.movie, Q) && bn(C.live, q3(y)) <= bn(C.live, Q)), "영화관 · 공연 지출액이 4년 가운데 가장 크다");

// 뷰티 · 패션
F.cosN = gN(C.cos, Q); F.cosR = gR(C.cos, Q); F.cosUp = streak((q) => gN(C.cos, q), (v, q) => v > gN(C.cos, prevQ(q, 1)));
F.svc = gN(C.bsvc, Q); F.svcLow = Math.min(...qRange(prevQ(Q, 6), Q).map((q) => gN(C.bsvc, q))); F.svcLowQ = qRange(prevQ(Q, 6), Q).find((q) => gN(C.bsvc, q) === F.svcLow);
F.salon = gN(C.salon, Q); F.othsvc = gN(C.othsvc, Q);
must(F.cosUp >= 2 && F.svc > 8 && F.svcLow < 2 && F.svcLowQ < Q1, "화장품 증가폭 확대 · 미용 서비스 반등");
const CY = pumd.years.at(-1);
const beautyCE = (key, y) => BEAUTY_CATS.reduce((s, c) => s + catValue(pumd.annual[key]?.[y], c[2]), 0);
const ceG = (key, y = CY) => growth(beautyCE(key, y - 1), beautyCE(key, y));
const AGES = [["Under 25", "25세 미만"], ["25-34", "25~34세"], ["35-44", "35~44세"], ["45-54", "45~54세"], ["55-64", "55~64세"], ["65-74", "65~74세"], ["75 and older", "75세 이상"]];
const QUINT = [["Lowest 20 percent", "1분위"], ["Second 20 percent", "2분위"], ["Third 20 percent", "3분위"], ["Fourth 20 percent", "4분위"], ["Highest 20 percent", "5분위"]];
F.ceAge = Object.fromEntries(AGES.map(([k, ko]) => [ko, ceG(`age|${k}`)])); F.ceInc = QUINT.map(([k]) => ceG(`income5|${k}`));
F.ceTop = beautyCE("income5|Highest 20 percent", CY);
must(F.ceInc[4] > 5 && F.ceInc.slice(0, 3).every((v) => v < 0) && F.ceAge["45~54세"] > 3 && F.ceAge["25~34세"] > 0 && F.ceAge["35~44세"] < 0 && F.ceAge["25세 미만"] < 0, "가계지출조사 뷰티 : 고소득 · 45~54세 주도");
F.appN = gN(C.apparel, Q); F.appR = gR(C.apparel, Q); F.appP = gP(C.apparel, Q); F.appPPrev = gP(C.apparel, QY); F.appCpi = cq("SAA"); F.appCpiPrev = cq("SAA", QY);
const WEAR = [["여성 의류", C.women], ["남성 의류", C.men], ["아동 의류", C.kids], ["신발", C.shoes]];
F.wear = Object.fromEntries(WEAR.map(([ko, c]) => [ko, gN(c, Q)])); F.jewelN = gN(C.jewel, Q); F.jewelR = gR(C.jewel, Q);
must(F.appN > 6 && F.appCpi > F.appCpiPrev + 2 && F.wear["남성 의류"] > F.wear["여성 의류"] && F.wear["아동 의류"] > F.wear["신발"] && F.jewelR < -3 && F.jewelN > 0 && F.rs.apparel.now < F.appN && F.rs.apparel.late < F.rs.apparel.now, "의류 : 가격 상승, 남성 · 아동 > 여성 · 신발");

// 별첨
const mo = (from, to) => { const out = []; let y = +from.slice(0, 4), m = +from.slice(5); for (;;) { const k = `${y}-${String(m).padStart(2, "0")}`; if (k > to) break; out.push(k); m++; if (m > 12) { m = 1; y++; } } return out; };
const beaM = (code, ym) => U.bea.M.get(code)?.get(`${ym.slice(0, 4)}M${ym.slice(5)}`);
const BEA_LAST = `${U.bea.lastM.slice(0, 4)}-${U.bea.lastM.slice(5)}`;
F.sent = fq("UMCSENT", Q); F.sentPrev = fq("UMCSENT", QY);
const UN_LAST = U.fLast("UNRATE"); F.un = fm("UNRATE", UN_LAST);
const wageYoY = (ym) => growth(fm("CES0500000003", `${+ym.slice(0, 4) - 1}${ym.slice(4)}`), fm("CES0500000003", ym));
F.wageNow = wageYoY(UN_LAST); F.wagePrevY = wageYoY(`${+UN_LAST.slice(0, 4) - 1}${UN_LAST.slice(4)}`);
F.auto = hhd.byLoan.value("AUTO", Q); F.autoPrev = hhd.byLoan.value("AUTO", QY);
must(F.sent < 60 && F.sent < F.sentPrev && F.un >= 4 && F.un < 4.5 && F.wageNow < F.wagePrevY && F.auto > F.autoPrev && F.pceR >= 2 && F.pceR < 3 && F.save >= 3.5 && F.save < 4.5, "별첨 그래프 제목의 전제");

// ───────────────────────── 2. 본문 ─────────────────────────
// 표시: {{파란 꼬리표}} · ((작은 글씨)) · ^^위첨자^^ · [[fn]] 각주 1.  외부 자료 수치(괄호 안 출처)는 research_2026.json 에서 확인한 값.
const TEXT = {
  2: DATE_TEXT,
  4: `美 개인 소득 및 소비`,
  5: `에너지發 물가 재상승으로 실질소득 둔화, 저축 줄여 소비 유지`,
  6: `{{(구매력 약화)}} 3Q 실질 가처분소득 ${pc(F.dpiR)}로 둔화, 실질소비는 ${pc(F.pceR)} 유지`,
  7: `3Q 명목 가처분소득은 ${pc(F.dpiN)}[[fn]]이나 물가((PCE ${pc(F.pceP)}, 전년 ${pc(F.pcePPrev)})) 상승으로 실질은 ${pc(F.dpiR)}, 임금((${pc(F.wage)}))·이전소득((${pc(F.transfer)}, 전년 ${pc(F.transferPrev)})) 증가세 둔화`,
  8: `소비는 명목 ${pc(F.pceN)}, 실질 ${pc(F.pceR)}로 소득 증가율 상회, 휘발유·에너지 지출은 명목 ${pc(F.gasN)}((실질 ${pc(F.gasR)}))로 가격 급등분이 명목소비 확대`,
  9: `이란 충돌((2월 말)) 後 호르무즈 해협 봉쇄로 휘발유價((갤런당)) ${F.gasPrev.toFixed(1)} → ${F.gasNow.toFixed(1)}달러`,
  10: `{{(소비여력 축소)}} 저축률 ${F.save.toFixed(1)}%로 하락, 저소득층 소비 부진 심화`,
  11: `저축률은 ${ql(QY)} ${F.savePrev.toFixed(1)}% → ${ql(Q)} ${F.save.toFixed(1)}%, 세금 환급 확대((평균 +11.0%, IRS)) 효과는 일회성, 신용카드 90일 이상 연체 비중 ${F.cc.toFixed(1)}%((전년 ${F.ccPrev.toFixed(1)}%))`,
  12: `실질 소매지출((${EHI_LABEL}, 뉴욕 연준)) : 저소득층 ${pc(F.retail[0])} vs. 고소득층 ${pc(F.retail[2])}^^[별첨1]^^`,
  14: `주요 품목별 소비 변화`,
  15: `{{[식생활]}} 외식은 임금 증가·물가 둔화로 반등, 내식은 물량 감소`,
  16: `외식 ${pc(F.awayN)}로 반등 : 식료품에서 외식으로 지출 이동, 독립 식당이 주도`,
  17: `외식 지출은 1Q ${pc(F.awayN2)} → 2Q ${pc(F.awayN1)} → 3Q ${pc(F.awayN)}((실질 ${pc(F.awayR)})), 세후 임금 증가와 외식물가 둔화((${pc(F.cpiAwayPrev)} → ${pc(F.cpiAway)}))로 식료품 지출이 외식으로 이동(BofA)`,
  18: `독립·지역 식당((7월 카드 지출 약 +4%))이 성장 주도, 체인은 칠리스((동일점포 매출 +10.1%)) 등 가성비 캐주얼다이닝만 호조, 패스트푸드는 3Q 방문 △2.6%`,
  19: `월드컵((6/11~7/19))은 주점에만 호재((조별리그 기간 매출 +8%, Square)), 11월 실질 외식 매출 +3.8%(NRA)로 증가세 지속`,
  20: `내식 지출 ${pc(F.homeN)}((실질 ${pc(F.homeR)}))로 정체 : 판매 수량 감소를 가격이 메우는 구조`,
  21: `식료품 수량은 7월 △0.9%·8월 △2.1%·9월 △0.1%(Circana), SNAP 수급 약 200만 가구 감소·휘발유價 급등((9월 4.33달러))으로 저소득층 구매력 약화`,
  22: `실질 식음료 소매지출((${EHI_LABEL}, 뉴욕 연준)) : 저소득 ${pc(F.foodR[0])}, 중소득 ${pc(F.foodR[1])}, 고소득 ${pc(F.foodR[2])}`,
  23: `물가는 쇠고기((${pc(fc["쇠고기"])}, 생산 감소))·수산물((${pc(fc["수산물"])}))·커피((${pc(fc["커피"])})) 상승, 달걀((${pc(fc["달걀"])}, 조류인플루엔자 회복)) 하락, 판매는 식료품점 ${pc(F.rs.grocery.now)} vs. 무점포((온라인 등)) ${pc(F.rs.online.now)}`,
  25: `{{[여가/문화]}} 항공료 급등으로 여행 실수요 정체, 관람·스트리밍 급증`,
  26: `{{(여행)}} 항공 지출 ${pc(F.airN)}이나 실질 ${pc(F.airR)} : 항공유 급등·공급석 감소 영향`,
  27: `항공료((CPI ${pc(F.airCpi)}))는 항공유價((갤런당 약 2.3 → 최고 4.9달러)) 전가와 스피릿항공 운항 중단((5월))으로 급등, 해외여행 지출도 ${pc(F.abroadN)}로 둔화(('24.3Q ${pc(F.abroad24)}))`,
  28: `호텔 ${pc(F.hotelN)}((기업 단체·고소득층 수요)), 외국인의 美 국내 지출은 ${F.forStreak}분기 연속 감소`,
  29: `2Q 외국인 항공 입국 △6.1%((1,030만명, NTTO))로 방문객 감소, 美 거주자 해외여행 지출과의 격차는 전년 동기 ${eok(F.gapPrev)}억 → ${eok(F.gapNow)}억달러((연율))로 확대`,
  30: `{{(문화예술)}} 관람 입장료 ${pc(F.adm)} 급증 : 월드컵·대형 투어·박스오피스 회복`,
  31: `스포츠 관람((${pc(F.sport)}))은 월드컵((6/11~7/19)), 공연((${pc(F.live)}))은 스타디움 투어((라이브네이션 3Q 북미 관객 +13%)), 영화관((${pc(F.movie)}))은 흥행 회복((박스오피스 누계 +17.1%)) 영향`,
  32: `스트리밍((${pc(F.stream)}, 실질 ${pc(F.streamR)}))은 넷플릭스((3월))·피콕·애플TV((8월)) 등 연쇄 요금 인상((1년간 +11.8%)) 영향, 유료 방송((케이블·위성))은 ${pc(F.cable)}로 감소 지속`,
  33: `회원제 클럽·스포츠센터((${pc(F.club)}))는 단가 상승이 주도((라이프타임 회원당 매출 +12.0%))`,
  35: `{{[뷰티]}} 화장품 지출 증가폭 확대, 미용 서비스는 두 자릿수 반등`,
  36: `화장품·향수 지출은 ${pc(F.cosN)}((실질 ${pc(F.cosR)}))로 ${F.cosUp}분기 연속 증가폭 확대, 미용 서비스는 ${ql(F.svcLowQ)} ${pc(F.svcLow)}에서 ${pc(F.svc)}로 반등`,
  37: `미용 서비스((미용실 ${pc(F.salon)}, 네일·스파 등 ${pc(F.othsvc)}))는 방문 고객 감소에도 단가 인상((상반기 시술 단가 +3.04%))과 메디스파((매장 중위 매출 +19.2%))가 견인, 다만 BEA 잠정치로 추후 수정 가능`,
  38: `화장품은 스킨케어((프레스티지 +7%, 수량 두 자릿수 증가))·헤어((+7%))가 주도, 향수는 가격 인상((+5%)) 영향, 틱톡숍((건강·뷰티 판매 +84%)) 등 新채널 확산`,
  39: `뷰티 제품은 프레스티지((+5%))·매스((+7%)) 동반 성장(Circana 1~9월), 韓 화장품 對美 수출은 관세((15%))에도 상반기 +41.5%`,
  40: `인구특성별 자료((가계지출조사))는 '${String(CY).slice(2)}년이 최신 : 고소득·45~54세 가구가 뷰티 지출 주도`,
  41: `'${String(CY).slice(2)}년 소득 5분위 가구의 뷰티 지출은 ${pc(F.ceInc[4])}((年 ${Math.round(F.ceTop).toLocaleString("en-US")}달러)), 1~3분위는 ${pc(Math.max(...F.ceInc.slice(0, 3)))}~${pc(Math.min(...F.ceInc.slice(0, 3)))}로 감소`,
  42: `연령별로는 45~54세((${pc(F.ceAge["45~54세"])}))·25~34세((${pc(F.ceAge["25~34세"])})) 증가, 35~44세((${pc(F.ceAge["35~44세"])}))·25세 미만((${pc(F.ceAge["25세 미만"])})) 감소`,
  45: `{{[패션]}} 의류·신발 지출 7%대 증가, 관세 전가로 가격 상승폭 확대`,
  47: `3Q 의류·신발 지출은 ${pc(F.appN)}((실질 ${pc(F.appR)})), 의류 물가는 ${ql(QY)} ${pc(F.appCpiPrev)} → ${ql(Q)} ${pc(F.appCpi)}로 상승 전환`,
  48: `가격 상승은 관세 전가 영향((이론적 인상 효과 : 남성 의류 +6.1%, 신발 +5.9%, 여성 의류 +5.3%, 연준)), 세금 환급((평균 +11.0%))·임금 증가가 수요 지지(NRF)해 실질 지출도 ${pc(F.appR)} 증가`,
  49: `남성((${pc(F.wear["남성 의류"])}))·아동((${pc(F.wear["아동 의류"])})) 의류가 여성((${pc(F.wear["여성 의류"])}))·신발((${pc(F.wear["신발"])}))을 상회, 보석·시계는 금값 상승으로 실질 ${pc(F.jewelR)}`,
  50: `보석은 금값 상승으로 가볍고 낮은 캐럿 제품으로 이동((3Q 금 장신구 수요 물량 △18%, 금액 유지, WGC)), 의류·액세서리점 판매는 3Q ${pc(F.rs.apparel.now)} → 10~11월 ${pc(F.rs.apparel.late)}로 둔화`,
};
must(F.appN >= 7 && F.appN < 8 && F.pceN >= 6 && F.pceN < 7, "제목의 '7%대 · 6%대'");
const BOX = [
  `가격 급등 속 저축 축소로 버티는 소비, 고소득층·체험·뷰티 등 선별적 성장 영역에 주목 要`,
  `실질소득 둔화·저축률 하락·연체 증가로 소비여력은 약화, 저소득층일수록 실질 지출 감소폭 확대`,
  `{{(식생활)}} 외식은 독립 식당·가성비 캐주얼다이닝 중심 반등, 내식은 물량 감소 속 냉동식품·PB·온라인((${pc(F.rs.online.now)}))이 성장`,
  `{{(여가)}} 월드컵·공연 등 체험 소비 급증((관람 ${pc(F.adm)})), 항공료 부담으로 여행 실수요는 정체`,
  `{{(뷰티/패션)}} 화장품((${pc(F.cosN)}))·미용 서비스((${pc(F.svc)})) 확대 지속, K뷰티 對美 수출 호조`,
  // '27년 전망 : U.S. Bank(2026.12.1)·Deloitte(2026.12.18) 실질 소비 전망, 연준 점도표(2026.12.9, 중간값 4.6 → 목표 범위 상단 4.75)
  `{{('27년 전망)}} 실질 소비 '26년 +2.5% → '27년 +2.3%((U.S. Bank·Deloitte))로 둔화 전망 : 고금리((연준 '27년 말 4.75% 전망))·고물가 부담, 자산가격 변동이 리스크`,
];
const FROZEN = [
  { like: 15, pageBreak: true, text: `{{[식생활 : 가공·냉동식품]}} 포장식품 부진 속 냉동식품은 수량 증가` },
  { like: 16, text: `냉동식품 수량 7·8월 +0.2% → 9월 +1% : 전체 식음료((△0.1~△2.1%))와 대비` },
  { like: 17, text: `9월 매출 69억달러((+3%, Circana)), 과일((수량 +10.7%))·채소((+4.6%))·스낵이 주도, 최대 품목인 조리식품((meals))은 7월 △2.1%·10월 △2.5%로 감소` },
  { like: 17, text: `배경은 가계 부담에 따른 집밥 회귀와 조리 편의 : 수일에 한 번 이상 쓰는 소비자 35%(('19)) → 40%, 30%가 구매 확대 의향((AFFI, '25.10월))` },
  { like: 19, text: `외식 대체형 '레스토랑 메뉴' 냉동식품 年 143억달러, 고단백 제품이 냉동 매출의 약 14%, 다인분 제품은 1인분 비용 20~30% 절감((Conagra, '25년))` },
  { like: 16, text: `냉동 조리식품 물가 ${pc(pr["냉동 조리식품"])}((내식 ${pc(F.cpiHome)}, 외식 ${pc(F.cpiAway)})) : 가격 인상 제한` },
  { like: 17, text: `냉동 조리식품·베이커리((${pc(pr["냉동 베이커리"])})) 물가 하락, 냉동 수산물((${pc(pr["냉동 수산물"])}))은 상승` },
  { like: 17, text: `콘아그라 냉장·냉동 부문((6~8월)) 매출 △1.6%((가격/믹스 △1.5%, 물량 △0.1%)) : 냉동은 가격 탄력성이 커((2:1 수준)) 인상에 신중, 운송비 상승은 부담` },
  { like: 19, text: `네슬레 3Q 북미 유기적 성장 +2.6%((스토퍼스·디조르노 등 냉동 개선)), 타이슨 조리식품 7~9월 물량 +7.4%((53주 회계연도 영향 포함))` },
  { like: 16, text: `PB·K푸드 확대, 구매처는 전통 식료품점에서 대형마트·창고형으로 이동` },
  { like: 17, text: `1~10월 판매 수량은 제조사 브랜드 △0.9% vs. PB +0.1%((PB 수량 점유율 23.7%)), 냉동 PB 매출은 최근 52주 +3%(PLMA·Circana)` },
  { like: 17, text: `CJ 비비고 냉동김밥 美 매출 1~7월 +59%, 입점 매장 1,924 → 4,734곳((+145%)), CJ제일제당 3Q 미주 매출 +3%((만두·햇반 등 주력 제품 증가))` },
  { like: 19, text: `'19년 대비 냉동식품 매출 : 대형마트 +25% 이상, 창고형 약 +14%, 전통 식료품점 약 △40%((AFFI·FMI, '25.9월까지 52주))` },
  { table: 51, charts: [24, 25], captions: { "0,0": `냉동 조리식품 가격은 4년째 정체, 외식·내식과 격차 확대`, "2,0": `자료 : 노동통계국(BLS) 소비자물가(계절조정 前)` } },
].map((x) => ({ after: 24, ...x }));
const CAPTIONS = {
  13: { "0,0": `실질 가처분소득 증가세 둔화`, "0,1": `소비는 명목 6%대, 실질 2%대 증가`, "2,0": `여가·의류는 실질 증가, 내식은 정체`, "2,1": `전 계층 실질 소매지출 감소`, "4,0": `자료 : 美 경제분석국(BEA), 뉴욕 연준(계층별 소매지출 : 자동차·휘발유 제외)` },
  24: { "0,0": `외식 3Q 반등, 내식은 2%대 정체`, "0,1": `식음료 소매 실질 지출, 전 계층 감소`, "2,0": `쇠고기·수산물·커피 상승, 달걀 하락`, "2,1": `식료품점 부진, 온라인·외식 호조`, "4,0": `자료 : BEA, 뉴욕 연준, 노동통계국(BLS) 소비자물가, 센서스국 소매판매` },
  34: { "0,0": `여행 지출 증가는 가격 영향, 관람은 급증`, "0,1": `해외여행 지출과 외국인 지출의 격차 확대`, "2,0": `영화·스포츠·공연 모두 두 자릿수 증가`, "2,1": `3Q 공연·영화관 지출액 4년 내 최대`, "4,0": `자료 : BEA 개인소비지출(PCE, 계절조정 연율)` },
  43: { "0,0": `화장품 지출 증가폭 확대, 미용 서비스는 두 자릿수 증가로 반등`, "2,0": `'${String(CY).slice(2)}년 뷰티 지출은 고소득·45~54세 가구가 주도 ('${String(CY + 1).slice(2)}년 조사는 미발표)`, "4,0": `자료 : BEA; BLS 가계지출조사(CE, 가구당 연간 지출)` },
  51: { "0,0": `의류·신발 지출 7%대 증가, 남성·아동 의류가 주도`, "2,0": `자료 : BEA` },
  57: { "0,0": `저축률 4% 안팎으로 하락`, "0,1": `소비심리 저조, 실질소비는 2%대 유지`, "2,0": `신용카드·자동차 대출 연체 비중 상승`, "2,1": `실업률 4%대 초반, 임금 상승률 둔화`, "4,0": `자료 : BEA, 미시간대, 뉴욕 연준, BLS` },
};

// ───────────────────────── 3. 그래프 ─────────────────────────
const BLUE = "0000FF", ORANGE = "FF8A00", GREY = "7F7F7F", LIGHT = "BFBFBF", SKY = "00B0F0", RED = "C0504D", GREEN = "9BBB59", DGREEN = "4F6228", NAVY = "1F3864", TEAL = "31859C";
const QS = qRange(prevQ(Q, 12), Q), QL = QS.map(ql), QS7 = qRange(prevQ(Q, 6), Q);
const line = (name, fn, color, more = {}) => ({ name, values: (more.qs ?? QS).map((q) => r1(fn(q))), color, kind: "line", labels: "last", ...more });
const quarterly = (title, series, more = {}) => ({ title, unit: "(%, YoY)", cats: more.cats ?? QL, skip: 4, series: spreadLabels(series), ...more });
const EMO = mo(`${U.year - 2}-${String(EM.at(-1)).padStart(2, "0")}`, `${U.year}-${String(EM.at(-1)).padStart(2, "0")}`);
const M20 = mo(`${U.year - 4}-01`, BEA_LAST), M21 = mo(`${U.year - 4}-01`, BEA_LAST), M23 = mo(`${+UN_LAST.slice(0, 4) - 4}${UN_LAST.slice(4)}`, UN_LAST);
const HQ = qRange(prevQ(Q, 16), Q);
const wide = { plot: { x: 0.08, y: 0.22, w: 0.82, h: 0.64 }, legendBox: { x: 0.06, y: 0.1, w: 0.9, h: 0.1 } };

const CHARTS = {
  1: quarterly("가처분소득 증감율", [line("명목", (q) => gv("A067RC", q), BLUE), line("실질", (q) => gv("A067RX", q), GREY)]),
  2: quarterly("개인소비지출(PCE) 증감율", [line("명목", (q) => gv("DPCERC", q), ORANGE), line("실질", (q) => gv("DPCERX", q), GREY)]),
  3: { title: `${ql(Q)} 주요 품목별 소비증감율`, unit: "(%, YoY)", cats: BASKET.map((x) => ({ "가정 내 식품": "내식", "주거·공공요금": "주거·공공", "여가 서비스": "여가서비스" })[x.it] ?? x.it), kind: "col", labelSize: 800, skip: 1, series: [{ name: "실질", values: BASKET.map((x) => r1(x.r)), color: "8497B0", labels: "all" }, { name: "명목", values: BASKET.map((x) => r1(x.n)), color: "F79646", labels: "all" }] },
  4: { title: "소득계층별 실질 소매지출 증감율", unit: "(%, YoY)", cats: EMO.map(ml), skip: 6, series: spreadLabels(INC.map((g, i) => ({ name: INC_KO[i], values: EMO.map((m) => r1(ehi.yoy("Retail Spending (real)", g, m))), color: [RED, GREY, BLUE][i], kind: "line", labels: "last", marker: false }))) },
  5: { title: `소득계층별 식음료 소매지출 증감율`, unit: `(%, YoY, ${EHI_LABEL})`, cats: INC_KO, kind: "col", gap: 110, min: -5, max: 1, major: 1, series: [{ name: "명목", values: F.foodN.map(r1), color: "F79646", labels: "all" }, { name: "실질", values: F.foodR.map(r1), color: "4472C4", labels: "all" }] },
  6: { ...quarterly("내/외식 소비증감율", [line("외식", (q) => gN(C.away, q), BLUE), line("내식(가정 내 식품)", (q) => gN(C.home, q), ORANGE), { name: "외식물가(2017=100, 우)", values: QS.map((q) => r1(qv(U.bea.byCode.get(C.away).priceCode, q))), color: "D9D9D9", kind: "col", axis: 2, labels: [0, QS.length - 1], fmt: "0", labelPos: "inBase", labelSize: 800 }]), min2: 100, max2: 160, hideAxis2: true, axis2Back: true, gap: 40, plot: { x: 0.09, y: 0.27, w: 0.84, h: 0.56 } },
  7: { title: `${ql(Q)} 식품 품목별 물가 상승률`, unit: "(%, YoY)", cats: FOODCPI.map((x) => x.ko), kind: "col", gap: 60, skip: 1, catSize: 750, labelSize: 750, series: [{ name: ql(QY), values: FOODCPI.map((x) => r1(x.prev)), color: LIGHT }, { name: ql(Q), values: FOODCPI.map((x) => r1(x.now)), color: GREEN, labels: "all" }] },
  8: quarterly("업태별 소매판매 증감율", [line("식료품점", (q) => fg(RS.grocery, q), GREEN), line("음식점·주점", (q) => fg(RS.dining, q), ORANGE), line("무점포(온라인 등)", (q) => fg(RS.online, q), BLUE)]),
  9: quarterly("여가문화비", [line("여행(항공·호텔·해외)", (q) => gN(TRAVEL, q), BLUE), line("관람 입장료", (q) => gN(C.adm, q), SKY), line("스트리밍", (q) => gN(C.stream, q), RED)]),
  10: { ...quarterly("여행 지출", [line("美 거주자의 해외여행 지출", (q) => bn(C.abroad, q), DGREEN, { fmt: "0" }), line("외국인의 美 국내 지출", (q) => bn(C.foreign, q), GREEN, { fmt: "0" })]), unit: "(십억 달러, 연율)", min: 150, axisFmt: "0" },
  11: quarterly("관람 유형별 지출 증감율", [line("영화관", (q) => gN(C.movie, q), RED, { qs: QS7 }), line("스포츠 관람", (q) => gN(C.sport, q), "4F81BD", { qs: QS7 }), line("공연", (q) => gN(C.live, q), NAVY, { qs: QS7 })], { cats: QS7.map(ql), skip: 2 }),
  12: { title: "[극장]", cats: Y4.map((y) => `'${String(y).slice(2)}`), kind: "col", fmt: "0.0", legend: false, hideAxis: true, gap: 90, titleY: 0.14, min: 0, plot: { x: 0.06, y: 0.42, w: 0.88, h: 0.4 }, titleX: 0.36, series: [{ name: "영화관 지출액(십억 달러, 연율)", values: Y4.map((y) => r1(bn(C.movie, q3(y)))), color: "4BACC6", labels: "all", labelBold: true }] },
  13: { title: "[공연]", cats: Y4.map((y) => `'${String(y).slice(2)}`), kind: "col", fmt: "0.0", legend: false, hideAxis: true, gap: 90, titleY: 0.14, min: 0, plot: { x: 0.06, y: 0.42, w: 0.88, h: 0.4 }, titleX: 0.36, series: [{ name: "공연 지출액(십억 달러, 연율)", values: Y4.map((y) => r1(bn(C.live, q3(y)))), color: NAVY, labels: "all", labelBold: true }] },
  14: quarterly("화장품·향수 지출 증감율", [line("명목", (q) => gN(C.cos, q), RED), line("실질", (q) => gR(C.cos, q), GREY)]),
  15: quarterly("미용 제품·서비스 지출 증감율", [line("위생·미용 제품", (q) => gN(C.bprod, q), TEAL), line("미용실·이발소", (q) => gN(C.salon, q), "93CDDD"), line("기타 미용 서비스", (q) => gN(C.othsvc, q), BLUE)]),
  16: { title: "연령별 뷰티 지출 증감율", unit: "(%, YoY, 가계지출조사)", cats: AGES.map(([, ko]) => ko.replace("세", "")), kind: "col", gap: 70, labelSize: 750, catSize: 750, skip: 1, min: -15, max: 15, major: 5, series: [CY - 1, CY].map((y, i) => ({ name: `'${String(y).slice(2)}년`, values: AGES.map(([k]) => r1(ceG(`age|${k}`, y))), color: ["4BACC6", BLUE][i], labels: i ? "all" : "none", labelBold: true })) },
  17: { title: "소득 분위별 뷰티 지출 증감율", unit: "(%, YoY, 가계지출조사)", cats: QUINT.map(([, ko]) => ko), kind: "col", gap: 70, labelSize: 800, min: -15, max: 15, major: 5, series: [CY - 1, CY].map((y, i) => ({ name: `'${String(y).slice(2)}년`, values: QUINT.map(([k]) => r1(ceG(`income5|${k}`, y))), color: ["E6B9B8", RED][i], labels: i ? "all" : "none", labelBold: true })) },
  18: quarterly("의류·신발 지출 증감율", [line("명목", (q) => gN(C.apparel, q), ORANGE), line("실질", (q) => gR(C.apparel, q), BLUE)]),
  19: { title: "품목별 의류·신발 지출 증감율", unit: "(%, YoY)", cats: WEAR.map(([ko]) => ko), kind: "col", gap: 70, labelSize: 800, min: 0, series: [prevQ(Q, 8), QY, Q].map((q, i) => ({ name: ql(q), values: WEAR.map(([, c]) => r1(gN(c, q))), color: ["C3D69B", GREEN, DGREEN][i], labels: "all", labelBold: i === 2 })) },
  20: { title: "개인 저축률", unit: "(%, 가처분소득 대비)", cats: M20.map(ml), skip: 12, legend: false, axisFmt: "0", series: [{ name: "저축률", values: M20.map((m) => beaM("A072RC", m)), color: BLUE, kind: "line", marker: false, width: 19050, labels: "last", fmt: "0.0" }], plot: { x: 0.08, y: 0.14, w: 0.84, h: 0.72 } },
  21: { title: "실질소비 및 소비자심리지수", cats: M21.map(ml), skip: 12, min2: 40, max2: 100, major2: 10, axis2Fmt: "0", ...wide,
    series: [{ name: "실질 PCE(%, YoY, 좌)", values: M21.map((m) => r1(U.mYoY("DPCERX", `${m.slice(0, 4)}M${m.slice(5)}`))), color: BLUE, kind: "line", marker: false, labels: "last", labelPos: "t" }, { name: "미시간대 소비자심리지수(우)", values: M21.map((m) => fm("UMCSENT", m)), color: RED, kind: "line", marker: false, axis: 2, labels: "last", fmt: "0.0", labelPos: "t" }] },
  22: { title: "대출 유형별 90일 이상 연체 비중", unit: "(%, 잔액 기준)", cats: HQ.map(ql), skip: 4, axisFmt: "0", fmt: "0.0", ...wide,
    series: [["CC", "신용카드", BLUE], ["AUTO", "자동차 대출", ORANGE], ["ALL", "전체", GREY]].map(([k, name, color]) => ({ name, values: HQ.map((q) => r1(hhd.byLoan.value(k, q))), color, kind: "line", marker: false, labels: "last" })) },
  23: { title: "실업률 및 시간당 임금 상승률", cats: M23.map(ml), skip: 12, axisFmt: "0.0", axis2Fmt: "0.0", min: 3, max: 5, major: 0.5, min2: 2, max2: 6, major2: 1, ...wide,
    series: [{ name: "실업률(%, 좌)", values: M23.map((m) => fm("UNRATE", m)), color: BLUE, kind: "line", marker: false, labels: "last", fmt: "0.0", labelPos: "t" }, { name: "민간 시간당 임금(%, YoY, 우)", values: M23.map((m) => r1(wageYoY(m))), color: GREEN, kind: "line", marker: false, axis: 2, labels: "last", fmt: "0.0", labelPos: "b" }] },
};
const MIDX = mo(`${U.year - 4}-01`, `${U.year}-${String(cpi.lastMo).padStart(2, "0")}`);
const idx = (item) => { const base = cpiLong.monthly(item, U.year - 4, 1); return MIDX.map((m) => { const v = cpiLong.monthly(item, +m.slice(0, 4), +m.slice(5)); return Number.isFinite(v) ? r1((v / base) * 100) : NaN; }); };
must(Number.isFinite(cpiLong.monthly("SEFT02", U.year - 4, 1)) && idx("SEFT02").at(-1) < idx("SAF11").at(-1) - 3 && idx("SAF11").at(-1) < idx("SEFV").at(-1) - 3, "지수 : 냉동 조리식품 < 내식 < 외식");
CHARTS[24] = { title: "외식·내식·냉동 조리식품 물가지수", unit: `('${String(U.year - 4).slice(2)}.1=100)`, cats: MIDX.map(ml), skip: 12, axisFmt: "0", min: 95,
  series: spreadLabels([["외식", "SEFV", BLUE], ["내식", "SAF11", ORANGE], ["냉동 조리식품", "SEFT02", TEAL]].map(([name, item, color]) => ({ name, values: idx(item), color, kind: "line", marker: false, labels: "last", fmt: "0" }))) };
CHARTS[25] = { title: `${ql(Q)} 가공·냉동식품 물가 상승률`, unit: "(%, YoY)", cats: PROC.map((x) => x.ko), kind: "col", gap: 60, skip: 1, min: -4, max: 12, major: 4, catSize: 700, labelSize: 750, series: [{ name: ql(QY), values: PROC.map((x) => r1(x.prev)), color: LIGHT }, { name: ql(Q), values: PROC.map((x) => r1(x.now)), color: TEAL, labels: "all" }] };

if (args.includes("--text")) {
  const plain = (s) => s.replace(/\{\{|\}\}|\(\(|\)\)|\^\^|\[\[fn\]\]/g, (m) => (m === "((" ? "(" : m === "))" ? ")" : ""));
  for (const [k, v] of Object.entries(TEXT)) console.log(String(k).padStart(2), plain(v));
  console.log("-- 가공·냉동식품(끼워 넣는 쪽)"); FROZEN.forEach((v) => console.log("  ", v.text ? plain(v.text) : Object.values(v.captions).join(" | ")));
  console.log("-- 맺음 상자"); BOX.forEach((v) => console.log("  ", plain(v)));
  console.log("-- 그래프 제목 줄"); for (const [k, v] of Object.entries(CAPTIONS)) console.log(k, Object.values(v).join(" | "));
  console.log("-- 그래프"); for (const [n, c] of Object.entries(CHARTS)) console.log(String(n).padStart(2), c.title, c.unit ?? "", "|", c.series.map((s) => `${s.name}: ${s.values.length > 14 ? "… " + s.values.slice(-5).join(", ") : s.values.join(", ")}`).join(" / "));
  process.exit(0);
}

// ───────────────────────── 4. 워드 파일 ─────────────────────────
buildMonitorDocx({
  template: TEMPLATE, out: OUT, title: `’${Q.slice(2, 4)}.${Q.slice(5)}Q 美 소비동향 정기 모니터링`, text: { ...TEXT, 56: `[별첨 1] 美 경기 판단` }, keepColor: [4, 14, 56],
  captions: CAPTIONS, box: BOX, charts: CHARTS, insert: FROZEN, bodyPages: 6, font: "CJ ONLYONE 300", boxGrowPt: 46, ticketBox: `${Q.slice(5)}Q 지출액(십억 달러, 연율)`,
});
console.log(`${path.relative(ROOT, OUT)} · 그래프 ${Object.keys(CHARTS).length}개 · 문단 ${Object.keys(TEXT).length + 1}개`);
