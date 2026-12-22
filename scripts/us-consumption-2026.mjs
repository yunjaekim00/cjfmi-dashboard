// 美 소비 2026년 분석 → us_consumption/US_consumption_2026_분석.xlsx  (사용자 요청, 2026-12-22)
//   "26년에 소비환경 · 품목별 · 인구특성별로 특히 두드러진 명목 소비 변화, 특히 식생활 · 뷰티 · 여가"
//
//   node scripts/us-2026-fetch.mjs                      (바깥 자료를 us_consumption/env2026/ 에 받는다 — 먼저 한 번)
//   node scripts/us-consumption-2026.mjs [--bea-cache 폴더] [--out 파일] [--year 2026]
//
// 무엇으로 보는가
//   · 품목별 2026년 : BEA 개인소비지출(PCE) 월간(계절조정 연율, 명목) — 1월~가장 최근 달 평균의 전년 동기비. 전년 같은 기간의 증가율 · 2021~25년 추세와 견준다.
//   · 가격과 물량 : PCE 물가지수(표 2.4.4U)로 명목 증가율을 가격 · 실질로 나눠 본다(명목이 주, 가격은 왜 늘었는지 읽는 용도).
//   · 소비환경 : BEA 개인소득 · 저축률, FRED(고용 · 금리 · 신용 · 심리 · 자산 · 소매판매), CPI.
//   · 인구특성별 : 가계지출조사(CE)는 2025년까지만 나와 있어 2026년 값이 없다. 그래서
//       ① 뉴욕 연준 가계지출 설문(연령 · 소득 · 학력별 지난 12개월 지출 증가율, 2026년 4 · 8월)
//       ② CE 2025년 집단별 장바구니에 2026년 품목별 물가를 곱한 "장바구니 물가"(추정)
//       ③ 2026년에 크게 움직인 품목을 누가 많이 쓰는가(CE 2025년) ④ 집단별 고용 · 연체 · 순자산
//       ⑤ 뉴욕 연준 경제 이질성 지표(집단별 소매지출, Numerator 패널) ⑥ 집단별 주당 임금 · 연준 분배 금융계정 ⑦ 품목 구성으로 본 집단별 증가율 추정 ⑧ 센서스국 가계 조사(생활비 부담)
//     으로 본다.
//   · 변화 요인 : us_consumption/research_2026.json — 외부 리서치에서 원문으로 확인한 내용과 출처. 분석 시트의 "요인" 단락과 참고자료 시트가 된다.
// 문장 속 수치는 모두 자료에서 계산한다. 어느 항목을 문장에 올릴지는 순위로 정하거나 2026-12-22 자료를 보고 골랐다 — 자료가 바뀌면 다시 읽어 본다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import { Styles, Page, ChartData, FMT, money, one, pp, BLUE, BAND, ORANGE, SKY, GREEN, DATA_SHEET, GROUP_KO } from "./lib/us-analysis.mjs";
import { AWAY_CATS, BEAUTY_CATS, catValue } from "./lib/us-ce-cats.mjs";
import { growth, loadBea, loadCpi, loadDfa, loadEhi, loadFred, loadHhd, loadHtops, loadSceMonthly, loadSceSpending } from "./lib/us-2026-data.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argOf = (flag) => (process.argv.indexOf(flag) > 0 ? process.argv[process.argv.indexOf(flag) + 1] : undefined);
const YEAR = Number(argOf("--year") ?? 2026);
const OUT = argOf("--out") ?? path.join(ROOT, "us_consumption", `US_consumption_${YEAR}_분석.xlsx`);
const ENV = path.join(ROOT, "us_consumption", "env2026");
const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);

// ════════ 자료 ════════
console.error("BEA 공개 파일 받는 중 …");
const bea = await loadBea({ cacheDir: argOf("--bea-cache"), year: YEAR });
const cpi = loadCpi(path.join(ROOT, "us_consumption", "cpi"), YEAR);
const fred = loadFred(path.join(ENV, "fred.json"), YEAR);
const sce = loadSceSpending(path.join(ENV, "sce-spending.xlsx"));
const sceM = loadSceMonthly(path.join(ENV, "sce.xlsx"));
const hhd = loadHhd(path.join(ENV, "hhd.xlsx"));
const ehi = loadEhi(path.join(ENV, "ehi-national.xlsx"));
const dfa = loadDfa(path.join(ENV, "dfa.zip"));
const htops = loadHtops(path.join(ENV, "htops-spending1.xlsx"));
const htopsEarly = loadHtops(path.join(ENV, "htops-spending1-2603.xlsx"));
const research = readJson(path.join(ROOT, "us_consumption", "research_2026.json"));
const pumd = readJson(path.join(ROOT, "us_consumption", "ce_pumd_tables.json"));
const PCE_KO = readJson(path.join(ROOT, "scripts", "lib", "us-pce-ko.json")) ?? {};
const CPI_KO = readJson(path.join(ROOT, "scripts", "lib", "us-cpi-ko.json")) ?? {};
if (!cpi || !fred || !sce || !pumd) throw new Error("자료가 모자란다 — us_consumption/cpi · env2026(node scripts/us-2026-fetch.mjs) · ce_pumd_tables.json 을 확인");

const MO = bea.lastMo;
const yy = (y) => `'${String(y).slice(2)}`;
const NOW = `${yy(YEAR)}.1~${MO}월`;
const PREV = `${yy(YEAR - 1)}.1~${MO}월`;
const cache = new Map();
/** 품목 통계(us-2026-data.mjs 의 stat) */
const S = (code) => cache.get(code) ?? cache.set(code, bea.stat(code)).get(code);
const koOf = (label) => PCE_KO[label] ?? label;
const short = (label) => label.replace(/\(.*\)/, "").replace(/\s+/g, " ").trim();
// 표기 규칙 : 증감률(전년 동기 대비)은 부호를 붙이고(+5.4% · △1.0%), 비중 · 비율 · 수준은 부호 없이 쓴다.
const pct = (v) => (Number.isFinite(v) ? (v < 0 ? `△${Math.abs(v).toFixed(1)}%` : `+${v.toFixed(1)}%`) : "-");
/** 소수 둘째 자리 증감률 */
const g2 = (v) => (v < 0 ? `△${Math.abs(v).toFixed(2)}%` : `+${v.toFixed(2)}%`);
const LEGEND = "표기 : +/△ 붙은 %는 전년 동기 대비 증감률(YoY), 부호 없는 %는 비중·비율·수준";
const f2 = (v) => (v < 0 ? `△${Math.abs(v).toFixed(2)}` : v.toFixed(2));
const dirWord = (d, up = "확대", down = "둔화") => (d > 0.3 ? up : d < -0.3 ? down : "유지");
const sign = (v) => (v < 0 ? `△${Math.abs(v).toFixed(1)}` : `+${v.toFixed(1)}`);
const r1 = (v) => (Number.isFinite(v) ? Number(v.toFixed(1)) : NaN);
const r2 = (v) => (Number.isFinite(v) ? Number(v.toFixed(2)) : NaN);

// ── 품목 목록 : [계열코드, 이름, 굵게] ──
const TOP = [["DPCERC", "개인소비지출(PCE)", 1], ["DGDSRC", "재화", 1], ["DDURRC", "  내구재"], ["DNDGRC", "  비내구재"], ["DSERRC", "서비스", 1]];
const MAIN = [
  ["DMOTRC", "자동차·부품"], ["DFDHRC", "가구·가정용 내구재"], ["DREQRC", "여가용품·레저 차량"], ["DODGRC", "기타 내구재(보석·안경 등)"],
  ["DFXARC", "가정 내 식품·음료"], ["DCLORC", "의류·신발"], ["DGOERC", "휘발유·에너지"], ["DONGRC", "기타 비내구재(의약품·생활용품 등)"],
  ["DHUTRC", "주거·공공요금"], ["DHLCRC", "보건의료"], ["DTRSRC", "운송 서비스"], ["DRCARC", "여가 서비스"], ["DFSARC", "외식·숙박"], ["DIFSRC", "금융·보험"], ["DOTSRC", "기타 서비스(통신·교육·미용 등)"],
];
const FOOD = [
  ["DFXARC", "가정 내 식품·음료", 1], ["DCBPRC", "  곡물·베이커리"], ["DMAPRC", "  육류·가금류"], ["DFISRC", "  어류·해산물"], ["DMDERC", "  우유·유제품·달걀"], ["DFATRC", "  유지류"],
  ["DFAVRC", "  신선 과일·채소"], ["DPFVRC", "  가공 과일·채소"], ["DSWERC", "  설탕·과자류"], ["DOFDRC", "  기타 식품(조리·가공식품 등)"], ["DNBVRC", "  비알코올 음료"],
  ["DAOPRC", "  주류(가정 내)"], ["DLIQRC", "    증류주"], ["DWINRC", "    와인"], ["DMLTRC", "    맥주"],
  ["DFSERC", "외식(음식 서비스)", 1], ["DMLSRC", "  제한 서비스 식당(패스트푸드 등)"], ["DMOERC", "  그 밖의 식당(풀서비스 등)"], ["DMDPRC", "  주점"], ["DMSLRC", "  학교 급식"], ["DAPMRC", "  외식 중 주류"],
];
const FOOD_GEAR = [["DSEARC", "소형 주방·생활 가전"], ["DUTERC", "식기·조리도구"], ["DMHARC", "대형 가전"]];
const BEAUTY = [
  ["DOPCRC", "개인 위생·미용 제품", 1], ["DCOSRC", "  화장품·향수·목욕·네일 제품"], ["DOPHRC", "  헤어·구강·면도·기타 제품"], ["DEAPRC", "  전기 미용 기기"],
  ["DPCSRC", "개인 미용 서비스", 1], ["DBBBRC", "  미용실·이발소 등"], ["DMPCRC", "  기타 미용 서비스(네일·스파 등)"],
  ["DCLORC", "의류·신발", 1], ["DWGCRC", "  여성·여아 의류"], ["DMBCRC", "  남성·남아 의류"], ["DCICRC", "  유아·아동 의류"], ["DSHURC", "  신발"],
  ["DJRYRC", "보석·시계", 1], ["DJLYRC", "  보석"], ["DWTCRC", "  시계"], ["DLUGRC", "가방·개인 잡화", 1], ["DDRYRC", "세탁·드라이클리닝", 1],
];
const LEISURE_GOODS = [
  ["DREQRC", "여가용품·레저 차량(내구재)", 1], ["DVAARC", "  영상·음향 기기"], ["DTVSRC", "    TV"], ["DIPERC", "  정보처리 기기"], ["DCPPRC", "    PC·태블릿·주변기기"], ["DCPSRC", "    소프트웨어·액세서리"],
  ["DSPGRC", "  스포츠 장비·용품"], ["DWHLRC", "  스포츠·레저 차량"], ["DBOARC", "    레저용 보트"], ["DBCYRC", "    자전거"], ["DRBKRC", "  도서(여가용)"], ["DMSCRC", "  악기"],
  ["DREIRC", "여가용품(비내구재)", 1], ["DDOLRC", "  게임·완구·취미용품"], ["DPRPRC", "  반려동물·관련 용품"], ["DFLORC", "  꽃·씨앗·화분"], ["DNEWRC", "신문·잡지·문구", 1],
];
const LEISURE_SVC = [
  ["DRCARC", "여가 서비스", 1], ["DMDFRC", "  회원제 클럽·스포츠센터"], ["DORSRC", "  놀이공원·캠핑장 등"], ["DADMRC", "  관람 입장료"], ["DMOVRC", "    영화관"], ["DLIGRC", "    공연(스포츠 제외)"], ["DSPERC", "    스포츠 관람"],
  ["DMUSRC", "  박물관·도서관"], ["DCTVRC", "  케이블·위성 등 유료 방송"], ["DVIDRC", "  영상·음원 스트리밍·대여"], ["DGAMRC", "  도박"], ["DCASRC", "    카지노"], ["DLOTRC", "    복권"],
  ["DVETRC", "  반려동물 서비스(동물병원 등)"], ["DHOLRC", "  패키지 여행"],
  ["DHOTRC", "호텔·모텔", 1], ["DAITRC", "항공 운송", 1], ["DFTRRC", "해외여행(미국 거주자)", 1], ["DMVRRC", "렌터카", 1],
];
for (const [code] of [...TOP, ...MAIN, ...FOOD, ...FOOD_GEAR, ...BEAUTY, ...LEISURE_GOODS, ...LEISURE_SVC]) if (!bea.byCode.has(code)) throw new Error(`PCE 계열 ${code} 가 표에 없다`);

// ── 세부 품목 순위용 후보 : 본표의 맨 아래 줄(잎) 가운데 금액이 일정 규모 이상인 것 ──
//   식품 세부는 BEA 월간 추계에서 품목 간 증가율이 거의 같게 나오므로 묶음 줄로 대신한다. 비영리단체 · 순(net) 항목 · 차감 줄은 뺀다.
const FOOD_GROUPS = new Set(["DCBPRC", "DMAPRC", "DFISRC", "DMDERC", "DFATRC", "DFAVRC", "DPFVRC", "DSWERC", "DOFDRC", "DNBVRC"]);
const NPISH_LINE = bea.byCode.get("DNPIRC")?.line ?? Infinity;
const NONRES_LINE = bea.byCode.get("DEXFRC")?.line ?? Infinity; // 차감 항목(외국인의 美 국내 지출)과 그 아래 줄
/** 표 · 그래프에 넣기엔 긴 품목 이름 */
const SHORT_KO = { DCTVRC: "케이블·위성 등 유료 방송", DSPGRC: "스포츠 장비·용품", DUSTRC: "해외여행 현지 지출", DAFTRC: "해외여행 항공·여객 운임", DGASRC: "휘발유·자동차 연료", DCPSRC: "소프트웨어·액세서리", DBBBRC: "미용실·이발소", DDOLRC: "게임·완구·취미용품", DVIDRC: "영상 스트리밍·대여" };
const underFood = (row) => {
  for (let line = row.parentLine; line; line = bea.main.find((r) => r.line === line)?.parentLine) if (FOOD_GROUPS.has(bea.main.find((r) => r.line === line)?.code)) return true;
  return false;
};
const MIN_LEVEL = 30; // 십억 달러(연율)
const candidates = bea.main
  .filter((r) => r.line < NONRES_LINE && r.line < NPISH_LINE && !/^(Less|Net )/.test(r.label) && !/nonprofit/i.test(r.label) && !/reimbursement|abroad|nonresidents|foreigners|foreign students/i.test(r.label))
  .filter((r) => (FOOD_GROUPS.has(r.code) ? true : r.leaf && !underFood(r)))
  .map((r) => ({ ...S(r.code), ko: SHORT_KO[r.code] ?? short(koOf(r.label)) }))
  .filter((s) => s.level >= MIN_LEVEL && Number.isFinite(s.g25) && Number.isFinite(s.g26));
const byAccel = [...candidates].sort((a, b) => b.d - a.d);
const byGrowth = [...candidates].sort((a, b) => b.g26 - a.g26);
/** 기여도 변화(%p) — 금액이 큰 품목일수록 크게 잡힌다 */
const byContrib = [...candidates].sort((a, b) => b.contrib - b.contrib25 - (a.contrib - a.contrib25));

// ── 소비환경 계열 ──
const B = (code, periods = bea.monthsOf(YEAR)) => bea.yoy(code, periods);
const Bprev = (code, back = 1) => bea.yoy(code, bea.monthsOf(YEAR - back));
const B3 = (code) => bea.yoy(code, bea.monthsOf(YEAR, MO - 2, MO));
const lvl = (code, y = YEAR) => bea.mean(code, bea.monthsOf(y));
const F = (id) => fred.stat(id);
const monthName = (p) => `${p.slice(2, 4)}.${Number(p.slice(5))}`;
const lineMonths = bea.months.filter((p) => p >= `${YEAR - 2}M01`);
const yoyLine = (title, list, extra = {}) => ({
  kind: "line", title, cats: lineMonths.map(monthName), skip: 6, lastLabel: true, labels: false, fmt: "0.0",
  series: list.map(([code, name, color, pos]) => ({ name, color, pos, values: lineMonths.map((p) => r2(bea.yoy(code, [p]))) })),
  ...extra,
});
const pairBar = (title, list, extra = {}) => ({
  kind: "col", title, cats: list.map((x) => x[0]), fmt: "0.0", labelSize: 8, legend: true,
  series: [{ name: PREV, values: list.map((x) => r1(x[1])), color: SKY }, { name: NOW, values: list.map((x) => r1(x[2])), color: BLUE }],
  ...extra,
});

// ── CPI ──
const C = (item, y = YEAR) => cpi.yoy(item, y);
const cpiKo = (item) => CPI_KO[cpi.items.get(item)?.name] || cpi.items.get(item)?.name || item;
const CPI_NOTE = cpi.missing.length ? `CPI 는 1~${cpi.lastMo}월 가운데 두 해 모두 발표된 달의 평균(${cpi.missing.map((m) => `${m}월`).join("·")}은 ${YEAR - 1}년 발표가 없어 제외)` : `CPI 는 1~${cpi.lastMo}월 평균`;

// ── 가계지출조사(CE) 장바구니 ──
const CY = pumd.years.at(-1);
/** CE 항목 → 짝지은 CPI 품목(여럿이면 평균) — 소비지출이 아닌 현금 기부 · 보험 · 연금 납부는 뺀다 */
const BASKET = [
  ["FOODHO", "내식", ["SAF11"]], ["FOODAW", "외식", ["SEFV"]], ["ALCBEV", "주류", ["SAF116"]], ["SHELTE", "주거비", ["SAH1"]], ["UTILS", "공공요금·연료", ["SAH2"]],
  ["HHOPER", "가사 서비스", ["SA0"]], ["HKPGSU", "가사 소모품", ["SEHN"]], ["HHFURN", "가구·가전", ["SAH31"]], ["APPARE", "의류", ["SAA"]], ["VEHPUR", "차량 구입", ["SETA"]],
  ["GAS", "휘발유·연료", ["SETB"]], ["VEHOTH", "차량 보험·정비", ["SETD", "SETE"]], ["PUBTRA", "대중교통·항공", ["SETG"]], ["HEALTH", "의료", ["SAM"]], ["ENTRTA", "오락·여가", ["SAR"]],
  ["PERSCA", "개인 위생·미용", ["SAG1"]], ["READIN", "독서", ["SERG"]], ["EDUCAT", "교육", ["SAE1"]], ["TOBACC", "담배", ["SEGA"]], ["MISC", "기타", ["SA0"]],
];
const ceVal = (a, code) => (code === "GAS" ? (a[CY]?.GASFUE ?? a[CY]?.GASOIL) : a[CY]?.[code]) ?? 0;
const itemInfl = Object.fromEntries(BASKET.map(([code, , items]) => [code, items.reduce((s, it) => s + C(it), 0) / items.length]));
const basketOf = (char, group) => {
  const a = pumd.annual[`${char}|${group}`];
  if (!a?.[CY]) return null;
  const base = BASKET.reduce((s, [code]) => s + ceVal(a, code), 0);
  const w = Object.fromEntries(BASKET.map(([code]) => [code, ceVal(a, code) / base]));
  const infl = BASKET.reduce((s, [code]) => s + w[code] * itemInfl[code], 0);
  const cu = pumd.cu[`${char}|${group}`]?.[CY] ?? {};
  return {
    char, group, a: a[CY], base, w, infl, income: cu["Income before taxes"],
    gasPart: w.GAS * itemInfl.GAS, energyShare: 100 * (w.GAS + w.UTILS),
    fast: catValue(a[CY], AWAY_CATS.find((c) => c[0] === "fast")[2]), full: catValue(a[CY], AWAY_CATS.find((c) => c[0] === "full")[2]),
    cosmetics: catValue(a[CY], BEAUTY_CATS.find((c) => c[0] === "cosmetics")[2]),
  };
};
const INCOME_KO = { "Lowest 20 percent": "1분위(하위 20%)", "Second 20 percent": "2분위", "Third 20 percent": "3분위", "Fourth 20 percent": "4분위", "Highest 20 percent": "5분위(상위 20%)" };
const RACE_KO = { "White, not Hispanic": "백인(비히스패닉)", "Black, not Hispanic": "흑인", "Asian, not Hispanic": "아시아계", "Hispanic or Latino": "히스패닉" };
const TENURE_KO = { "Homeowner with mortgage": "자가(대출 있음)", "Homeowner without mortgage": "자가(대출 없음)", Renter: "임차" };
const REGION_KO = { Northeast: "북동부", Midwest: "중서부", South: "남부", West: "서부" };
const groupKo = (g) => INCOME_KO[g] ?? RACE_KO[g] ?? TENURE_KO[g] ?? REGION_KO[g] ?? GROUP_KO[g] ?? g;
const baskets = (char, groups = pumd.chars[char]) => groups.map((g) => basketOf(char, g)).filter(Boolean);
const allBasket = basketOf("all", "All consumer units");
const incomeB = baskets("income5");
const ageB = baskets("age");
const raceB = baskets("race", Object.keys(RACE_KO));
const tenureB = baskets("tenure", Object.keys(TENURE_KO));
const regionB = baskets("region");

// ── 뉴욕 연준 경제 이질성 지표(EHI) : 집단별 소매지출 ──
const EHI_KO = {
  "Low Income": ["소득", "저소득(4만 달러 미만)"], "Middle Income": ["소득", "중간소득(4만~12.5만 달러)"], "High Income": ["소득", "고소득(12.5만 달러 이상)"],
  "No college": ["학력", "대졸 미만"], College: ["학력", "대졸 이상"],
  "25-34": ["연령", "25~34세"], "35-44": ["연령", "35~44세"], "45-54": ["연령", "45~54세"], "55+": ["연령", "55세 이상"],
  White: ["인종", "백인"], Black: ["인종", "흑인"], Hispanic: ["인종", "히스패닉"], AAPI: ["인종", "아시아·태평양계"],
  Rural: ["거주지", "농촌"], Suburban: ["거주지", "교외"], Urban: ["거주지", "도시"],
};
const RETAIL_N = "Retail Spending (nominal)", RETAIL_R = "Retail Spending (real)", GAS_N = "Gas Spending (nominal)", FOOD_N = "FoodBev Spending (nominal)", FOOD_R = "FoodBev Spending (real)";
if (!ehi || !dfa) throw new Error("env2026 에 ehi-national.xlsx · dfa.zip 이 없다 — node scripts/us-2026-fetch.mjs");
const EHI_MO = Number(ehi.months.filter((m) => m.startsWith(String(YEAR))).at(-1)?.slice(5) ?? 0);
const EHI_MONTHS = Array.from({ length: EHI_MO }, (_, i) => i + 1);
const ehiAvg = (sheet, grp, y, list = EHI_MONTHS) => ehi.avg(sheet, grp, y, list);

// ── 품목 구성으로 본 집단별 명목 증가율(추정) : CE 항목 ↔ PCE 품목 ──
const COMPO = [
  ["FOODHO", "내식", [["DFXARC", 1], ["DAOPRC", -1]], "food"], ["FOODAW", "외식", [["DFSERC", 1]], "food"], ["ALCBEV", "주류", [["DAOPRC", 1]], "etc"],
  ["OWNDWE", "자가 주거", [["DOWNRC", 1]], "home"], ["RNTDWE", "임차 주거", [["DTENRC", 1]], "home"], ["OTHLOD", "숙박", [["DHOTRC", 1]], "leisure"], ["UTILS", "공공요금", [["DUTLRC", 1]], "home"],
  ["HHOPER", "가사 서비스", [["DHHMRC", 1]], "etc"], ["HKPGSU", "가사 소모품", [["DHOURC", 1]], "etc"], ["HHFURN", "가구·가전", [["DFDHRC", 1]], "etc"], ["APPARE", "의류", [["DCLORC", 1]], "beauty"],
  ["VEHPUR", "차량 구입", [["DMOTRC", 1]], "car"], ["GASFUE", "휘발유", [["DGOERC", 1]], "gas"], ["VEHOTH", "차량 유지", [["DMVSRC", 1]], "car"], ["PUBTRA", "항공·대중교통", [["DPUBRC", 1]], "leisure"],
  ["HEALTH", "의료", [["DHLCRC", 1]], "health"], ["FEESAD", "입장료·회비", [["DMDFRC", 1], ["DORSRC", 1], ["DADMRC", 1]], "leisure"], ["TVAUDI", "영상·음향", [["DVAARC", 1], ["DCTVRC", 1], ["DVIDRC", 1]], "leisure"],
  ["PETSPL", "반려·취미", [["DPRPRC", 1], ["DVETRC", 1]], "leisure"], ["ENTERO", "기타 오락용품", [["DREQRC", 1]], "leisure"], ["PERSPR", "미용 제품", [["DOPCRC", 1]], "beauty"], ["PERSSE", "미용 서비스", [["DPCSRC", 1]], "beauty"],
  ["READIN", "독서", [["DRBKRC", 1]], "etc"], ["EDUCAT", "교육", [["DTEDRC", 1]], "etc"], ["TOBACC", "담배", [["DTOBRC", 1]], "etc"], ["MISC", "기타", [["DPCERC", 1]], "etc"],
];
const COMPO_PARTS = [["gas", "휘발유"], ["food", "식생활"], ["leisure", "여가·여행"], ["beauty", "뷰티·의류"], ["home", "주거·공공요금"], ["health", "의료"], ["car", "차량"], ["etc", "기타"]];
const comboLevel = (list, y) => list.reduce((s, [code, w]) => s + w * bea.mean(code, bea.monthsOf(y)), 0);
const compoGrowth = Object.fromEntries(COMPO.map(([ce, , list]) => [ce, { now: growth(comboLevel(list, YEAR - 1), comboLevel(list, YEAR)), before: growth(comboLevel(list, YEAR - 2), comboLevel(list, YEAR - 1)) }]));
const compoOf = (char, group) => {
  const a = pumd.annual[`${char}|${group}`]?.[CY];
  if (!a) return null;
  const base = COMPO.reduce((s, [ce]) => s + (a[ce] ?? 0), 0);
  const out = { char, group, base, now: 0, before: 0, parts: Object.fromEntries(COMPO_PARTS.map(([k]) => [k, 0])) };
  for (const [ce, , , part] of COMPO) {
    const w = (a[ce] ?? 0) / base;
    out.now += w * compoGrowth[ce].now;
    out.before += w * compoGrowth[ce].before;
    out.parts[part] += w * compoGrowth[ce].now;
  }
  return out;
};

// ── 연준 분배 금융계정(DFA) · 주당 임금 ──
const DFA_KO = {
  income: ["소득", { pct99to100: "상위 1%", pct80to99: "상위 1~20%", pct60to80: "60~80%", pct40to60: "40~60%", pct20to40: "20~40%", pct00to20: "하위 20%" }],
  age: ["연령", { ageunder40: "40세 미만", age40to54: "40~54세", age55to69: "55~69세", age70plus: "70세 이상" }],
  generation: ["세대", { Millennial: "밀레니얼 이후(1981년~)", GenX: "X세대(1965~80년)", BabyBoom: "베이비붐(1946~64년)", Silent: "침묵 세대 이전" }],
  education: ["학력", { NoHS: "고졸 미만", HS: "고졸", SomeCollege: "대학 중퇴·전문대", College: "대졸 이상" }],
  race: ["인종", { White: "백인", Black: "흑인", Hispanic: "히스패닉", Other: "기타(아시아계 등)" }],
};
const DQ = dfa.quarters.at(-1);
const dq = (back) => `${Number(DQ.slice(0, 4)) - back}${DQ.slice(4)}`;
const dfaRows = Object.entries(DFA_KO).flatMap(([kind, [kindKo, names]]) =>
  Object.entries(names).map(([g, label]) => {
    const v = (q, col) => dfa.value(kind, g, q, col);
    return { kind, kindKo, g, label, level: v(DQ) / 1e6, now: growth(v(dq(1)), v(DQ)), before: growth(v(dq(2)), v(dq(1))), equity: (100 * v(DQ, "Corporate equities and mutual fund shares")) / v(DQ, "Assets") };
  }),
);
const dfaOf = (kind, g) => dfaRows.find((r) => r.kind === kind && r.g === g);
const EARN = [
  ["LEU0252881500Q", "전체", "전체(중위)"], ["LEU0252911200Q", "임금 분위", "하위 10%선"], ["LEU0252911300Q", "임금 분위", "하위 25%선"], ["LEU0252911400Q", "임금 분위", "상위 25%선"], ["LEU0252911500Q", "임금 분위", "상위 10%선"],
  ["LEU0252886300Q", "연령", "16~24세"], ["LEU0252888500Q", "연령", "25~34세"], ["LEU0252889100Q", "연령", "35~44세"], ["LEU0252889700Q", "연령", "45~54세"], ["LEU0252890900Q", "연령", "55~64세"], ["LEU0252891500Q", "연령", "65세 이상"],
  ["LEU0252883600Q", "인종", "백인"], ["LEU0252884500Q", "인종", "흑인"], ["LEU0254468400Q", "인종", "아시아계"], ["LEU0252885400Q", "인종", "히스패닉"],
  ["LEU0252916700Q", "학력", "고졸 미만"], ["LEU0252917300Q", "학력", "고졸"], ["LEU0254929400Q", "학력", "대학 중퇴·전문대"], ["LEU0252918500Q", "학력", "대졸 이상"],
].map(([id, kind, label]) => ({ ...F(id), kind, label })).filter((s) => s.id && Number.isFinite(s.yoy));
const earnOf = (label) => EARN.find((s) => s.label === label);

// ── 센서스국 가계 동향 조사 : 생활비 부담 ──
const HT_KO = [
  [/^18 - 34/, "연령", "18~34세"], [/^35 - 49/, "연령", "35~49세"], [/^50 - 64/, "연령", "50~64세"], [/^65 and above/, "연령", "65세 이상"],
  [/^Hispanic/, "인종", "히스패닉"], [/^White alone/, "인종", "백인"], [/^Black alone/, "인종", "흑인"], [/^Asian alone/, "인종", "아시아계"],
  [/^High school graduate/, "학력", "고졸 이하"], [/^Some college/, "학력", "대학 중퇴·전문대"], [/^Bachelor/, "학력", "대졸 이상"],
  [/^Children in household/, "자녀", "자녀 있음"], [/^No children/, "자녀", "자녀 없음"],
  [/^Less than \$35,000/, "가구소득", "3.5만 달러 미만"], [/^\$35,000 to/, "가구소득", "3.5만~7.5만 달러"], [/^\$75,000 to/, "가구소득", "7.5만~10만 달러"], [/^\$100,000 to/, "가구소득", "10만~15만 달러"], [/^\$150,000 and/, "가구소득", "15만 달러 이상"],
  [/^Northeast/, "지역", "북동부"], [/^Midwest/, "지역", "중서부"], [/^South/, "지역", "남부"], [/^West/, "지역", "서부"],
];
const htRows = htops ? HT_KO.map(([re, kind, label]) => ({ ...(htops.rows.find((r) => re.test(r.label)) ?? {}), kind, label })).filter((r) => Number.isFinite(r.hard)) : [];
const htTotal = htops?.rows.find((r) => r.section === "Total");
const htOf = (label) => htRows.find((r) => r.label === label);

// ── 뉴욕 연준 설문 : 그 해 4 · 8월 회차 평균 ──
const sceAvg = (series, y) => {
  const vals = Object.entries(series ?? {}).filter(([w]) => w.startsWith(String(y)) && !w.endsWith("12")).map(([, v]) => v);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : NaN;
};
const sceWaves = sce.waves.filter((w) => w.startsWith(String(YEAR)) && !w.endsWith("12")).map((w) => `${Number(w.slice(4))}월`).join("·");

// ════════ 시트 쓰기 도구 ════════
// us-analysis.mjs 의 Page 를 이 스크립트 안에서만 고쳐 쓴다 — 띠 제목이 쪽 끝에 홀로 남지 않게 다음 덩어리와 묶고, 결론 줄 · 주도 한 덩어리로 넘긴다
{
  const { block, band, point, note } = Page.prototype;
  Page.prototype.block = function (fn) {
    if (this.inBlock) return fn();
    this.inBlock = true;
    try {
      block.call(this, () => {
        if (this.pendingBand) {
          const title = this.pendingBand;
          this.pendingBand = null;
          band.call(this, title);
        }
        fn();
      });
    } finally {
      this.inBlock = false;
    }
  };
  Page.prototype.band = function (title) {
    this.pendingBand = title;
  };
  Page.prototype.point = function (head, details) {
    this.block(() => point.call(this, head, details));
  };
  Page.prototype.note = function (value) {
    this.block(() => note.call(this, value));
  };
}
const styles = new Styles();
const data = new ChartData();
const TAB = { analysis: "FFE60012", pce: "FF0000FF", ce: "FF00A651", env: "FFFF8C00", cpi: "FF7030A0", guide: "FF808080" };
const pages = [];
const page = (name) => (pages.push(new Page(name, styles, data)), pages.at(-1));
const SRC = `자료 : BEA 개인소비지출(PCE) 월간 ${YEAR}년 1~${MO}월(계절조정 연율·명목) · BLS 소비자물가지수(CPI-U) · FRED · 뉴욕 연준 · BLS 가계지출조사(CE) ${CY}년`;
const ITEM_HEAD = ["품목", `${NOW}\n(십억 달러)`, `${yy(YEAR - 5)}→${yy(YEAR - 1)}연평균\n증가율(%)`, `${PREV}\n증가율(%)`, `${NOW}\n증가율(%)`, "변화\n(%p)", `물가\n상승률(%)`, `최근 3개월\n증가율(%)`];
const ITEM_SPANS = [12, 4, 4, 4, 4, 4, 4, 4];
const ITEM_FMTS = [null, FMT.int, FMT.one, FMT.one, FMT.one, FMT.pp, FMT.one, FMT.one];
const itemRow = ([code, label]) => {
  const s = S(code);
  return [label, s.level, s.trend, s.g25, s.g26, s.d, s.price, s.m3];
};
const itemTable = (p, list, caption) =>
  p.block(() => p.table({ caption, spans: ITEM_SPANS, head: ITEM_HEAD, fmts: ITEM_FMTS, rows: list.map(itemRow), bold: list.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0), size: 9.5 }));
/** 이름 칸이 있는 표 둘을 좌우로 나란히 — 오른쪽 표는 같은 줄들의 오른쪽 칸에 직접 써 넣는다 */
function twoTables(p, caption, left, right, fmt = FMT.one) {
  p.block(() => {
    p.text(caption, { sz: 10, b: true }, { pad: 3 });
    const top = p.next;
    const spans = [12, 4, 3], starts = [0, 12, 16], C0 = 21;
    p.table({ spans, head: left.head, fmts: [null, fmt, fmt], rows: left.rows, size: 9.5 });
    right.head.forEach((h, i) => p.put(top, C0 + starts[i], spans[i], h, { sz: 9, b: true, fill: "DCEBFA", border: "all", h: "center", wrap: true }));
    right.rows.forEach((cells, k) => cells.forEach((v, i) => p.put(top + 1 + k, C0 + starts[i], spans[i], v, { sz: 9.5, border: "all", h: i ? "right" : "left", fmt: i ? fmt : undefined })));
  });
}
const ITEM_NOTE = `증가율은 1~${MO}월 평균의 전년 동기비(%, YoY, 명목). 변화 = ${NOW} 증가율 − ${PREV} 증가율. 물가 = PCE 물가지수 상승률(${NOW}), 금액은 계절조정 연율.`;
/** "A 5.0% → 7.2%" */
const move = (code, label) => `${label ?? ""}${label ? " " : ""}${pct(S(code).g25)} → ${pct(S(code).g26)}`;
const priceReal = (code) => `물가 ${pct(S(code).price)}·실질 ${pct(S(code).real)}`;

// ── 변화 요인(외부 자료) : research_2026.json 의 문장에 계산값과 출처 번호를 채워 넣는다 ──
const refOrder = [];
const refSheets = new Map();
let refSheet = "";
function fill(text) {
  return text
    .replace(/\{pce:(\w+)\}/g, (_, code) => `${pct(S(code).g25)} → ${pct(S(code).g26)}`)
    .replace(/\{g:(\w+)\}/g, (_, code) => pct(S(code).g26))
    .replace(/\{cpi:(\w+)\}/g, (_, item) => pct(C(item)))
    .replace(/\[([A-Za-z]\w*)\]/g, (all, key) => {
      if (!research?.sources[key]) throw new Error(`research_2026.json 에 출처 ${key} 가 없다`);
      if (!refOrder.includes(key)) refOrder.push(key);
      refSheets.set(key, new Set([...(refSheets.get(key) ?? []), refSheet]));
      return `[${refOrder.indexOf(key) + 1}]`;
    });
}
const DRIVER_TITLE = "변화 요인 : 외부 자료로 본 배경 ([번호]는 참고자료 시트)";
function drivers(p, key, title = DRIVER_TITLE) {
  const list = research?.sections[key];
  if (!list?.length) return;
  refSheet = p.name;
  p.band(title);
  for (const item of list) p.point(fill(item.head), item.details.map(fill));
}

{
  const title = Page.prototype.title;
  Page.prototype.title = function (main, sub) {
    return title.call(this, main, sub.includes("표기 :") ? sub : `${sub} · ${LEGEND}`);
  };
}
// ══════════════ 1. 요약 ══════════════
{
  const p = page("분석_요약");
  const t = S("DPCERC");
  p.title(`美 소비 ${YEAR}년(1~${MO}월) : 명목 소비에서 두드러진 변화`, `${SRC} · 명목(경상가격) 기준 · ${LEGEND}`);

  p.band(`1. 소비환경 : 유가 급등發 물가 상승이 명목 소비 확대, 소득은 지출을 밑돌아 저축률 하락`);
  p.point(`명목 PCE 증가율 ${pct(t.g25)} → ${pct(t.g26)} : 물가 상승률 ${pct(t.price25)} → ${pct(t.price)}, 실질 증가율 ${pct(t.real25)} → ${pct(t.real)}`, [
    `가처분소득 증가율 ${pct(B("A067RC"))}·임금 ${pct(B("A034RC"))}로 지출 증가율 하회 : 저축률(가처분소득 대비) ${one(lvl("A072RC", YEAR - 1))}% → ${one(lvl("A072RC"))}%(${MO}월 ${one(bea.M.get("A072RC").get(bea.lastM))}%)`,
    `휘발유 가격 상승률 ${pct(C("SETB01"))}(CPI), 항공료 ${pct(C("SETG01"))} : 근원 물가 상승률은 ${pct(C("SA0L1E", YEAR - 1))} → ${pct(C("SA0L1E"))}로 둔화`,
  ]);

  p.band(`2. 품목별 : 재화가 서비스보다 빠르게 확대, 에너지·여가용품·미용 서비스가 주도`);
  p.point(`명목 증가율 : 재화 ${move("DGDSRC")}, 서비스 ${move("DSERRC")} : 명목 PCE 증가율 확대 폭(${sign(t.d)}%p)은 휘발유·에너지 기여도 변화(${sign(S("DGOERC").contrib25)}%p → ${sign(S("DGOERC").contrib)}%p)와 같은 크기`, [
    `기여도 확대 품목 : ${byContrib.slice(0, 4).map((s) => `${s.ko} ${pct(s.g25)} → ${pct(s.g26)}`).join(", ")}`,
    `기여도 축소 품목 : ${[...byContrib].reverse().slice(0, 4).map((s) => `${s.ko} ${pct(s.g25)} → ${pct(s.g26)}`).join(", ")}`,
  ]);

  p.band(`3. 식생활·뷰티·여가 (명목 증가율, 전년 동기 대비)`);
  p.point(`식생활 : 내식 ${move("DFXARC")}(${priceReal("DFXARC")}), 외식 ${move("DFSERC")}(${priceReal("DFSERC")})`, [
    `가격 상승률은 쇠고기 ${pct(C("SEFC"))}·커피 ${pct(C("SEFP01"))} 상승, 달걀 ${pct(C("SEFH"))}·유제품 ${pct(C("SEFJ"))} 하락 : 육류 지출 증가율은 ${pct(S("DMAPRC").g26)}로 가격 상승분에 미달`,
  ]);
  p.point(`뷰티 : 미용 서비스 ${move("DPCSRC")}, 미용 제품 ${move("DOPCRC")}, 의류·신발 ${move("DCLORC")}`);
  p.point(`여가 : 여가용품·레저 차량 ${move("DREQRC")}, 여가 서비스 ${move("DRCARC")}`, [
    `관람 입장료 ${pct(S("DADMRC").g26)}, 스트리밍 ${pct(S("DVIDRC").g26)}, 게임·완구 ${pct(S("DDOLRC").g26)}, 스포츠 장비 ${pct(S("DSPGRC").g26)} 확대 : 유료 방송 ${pct(S("DCTVRC").g26)}, 회원제 클럽·스포츠센터 ${move("DMDFRC")}`,
  ]);

  p.band(`4. 인구특성별 (${YEAR}년 가계지출조사 미발표 : 가구 패널·설문·추정으로 파악)`);
  {
    const g = (key) => `${sce.ko[key]} ${pct(sceAvg(sce.pastChange[key], YEAR - 1))} → ${pct(sceAvg(sce.pastChange[key], YEAR))}`;
    const gap = (key) => sceAvg(sce.pastChange[key], YEAR) - sceAvg(sce.pastChange[key], YEAR - 1);
    const ranked = sce.groups.slice(1).sort((a, b) => gap(b) - gap(a));
    const hi = [...incomeB].sort((a, b) => b.infl - a.infl)[0];
    const lo = [...incomeB].sort((a, b) => a.infl - b.infl)[0];
    const e = (grp) => `${EHI_KO[grp][1].replace(/\(.*\)/, "")} ${pct(ehiAvg(RETAIL_N, grp, YEAR - 1))} → ${pct(ehiAvg(RETAIL_N, grp, YEAR))}`;
    p.point(`소매지출 증가율(뉴욕 연준 가구 패널, 명목, 1~${EHI_MO}월) ${e("Low Income")}, ${e("High Income")} : 고소득층·젊은 층이 주도`, [
      `${e("25-34")}, ${e("55+")}, ${e("Hispanic")} / 장바구니 물가 상승률(추정) ${groupKo(hi.group).replace(/\(.*\)/, "")} ${g2(hi.infl)} 대 ${groupKo(lo.group).replace(/\(.*\)/, "")} ${g2(lo.infl)}`,
    ]);
  }
  p.block(() =>
    p.chartRow(
      [
        pairBar(`식생활·뷰티·여가 명목 증가율 (%, YoY)`, [["내식", S("DFXARC").g25, S("DFXARC").g26], ["외식", S("DFSERC").g25, S("DFSERC").g26], ["미용\n제품", S("DOPCRC").g25, S("DOPCRC").g26], ["미용\n서비스", S("DPCSRC").g25, S("DPCSRC").g26], ["여가\n용품", S("DREQRC").g25, S("DREQRC").g26], ["여가\n서비스", S("DRCARC").g25, S("DRCARC").g26]]),
        yoyLine(`명목 PCE·가처분소득 (%, YoY)`, [["DPCERC", "명목 PCE", BLUE, "t"], ["A067RC", "가처분소득", ORANGE, "b"]]),
      ],
      9,
    ),
  );
}

// ══════════════ 1-2. 변화 요인 한눈에 ══════════════
if (research) {
  const p = page("분석_변화요인");
  p.title(`美 소비 ${YEAR}년 : 무엇이 왜 달라졌나`, `증가율은 BEA PCE 명목(${PREV} → ${NOW}, %, YoY) · 요인은 외부 기관·업계 자료에서 원문으로 확인한 것([번호]는 참고자료 시트)`);
  drivers(p, "overview", "주요 변화와 요인");
  p.note(`요인은 연준·EIA·USDA·IRS 등 기관 발표, 기업 실적 공시, 업계 조사에서 수치를 원문으로 확인한 것만 수록(수집일 ${research.about.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? ""}). 전문지·언론이 옮긴 수치는 참고자료 시트 비고에 2차 인용으로 표시. 품목별 수치와 외부 요인의 연결은 방향이 맞는 것을 짝지은 것으로, 기여 크기를 계량한 것은 아님.`);
}

// ══════════════ 2. 소비환경 ══════════════
{
  const p = page("분석_소비환경");
  p.title(`소비환경 (${YEAR}년 1~${MO}월)`, `자료 : BEA 개인소득·지출(표 2.6, 월간) · BLS CPI-U · FRED(BLS 고용, 연준, 미시간대, S&P) · 뉴욕 연준 가계부채·신용 보고서`);
  const t = S("DPCERC");
  p.band(`1. 소득·지출 : 지출 증가율이 소득 증가율을 상회, 저축률 하락`);
  p.point(`명목 PCE 증가율 ${pct(t.g26)} 대 가처분소득 증가율 ${pct(B("A067RC"))} : 저축률(가처분소득 대비) ${one(lvl("A072RC", YEAR - 2))}%(${yy(YEAR - 2)}) → ${one(lvl("A072RC", YEAR - 1))}%(${yy(YEAR - 1)}) → ${one(lvl("A072RC"))}%(${yy(YEAR)})`, [
    `증가율 : 임금·급여 ${pct(Bprev("A034RC"))} → ${pct(B("A034RC"))}, 이전소득 ${pct(Bprev("A577RC"))} → ${pct(B("A577RC"))}로 둔화 : 개인 세금 증가율 ${pct(Bprev("W055RC"))} → ${pct(B("W055RC"))} 축소가 가처분소득 지지`,
    `물가를 뺀 1인당 실질 가처분소득 증가율 ${pct(B("A229RX"))}, 실질 PCE ${pct(t.real)} : 이자 지급액 증가율 ${pct(B("B069RC"))}`,
  ]);
  const incomeRows = [
    ["A065RC", "개인소득"], ["A034RC", "  임금·급여"], ["A577RC", "  이전소득(사회보장 등)"], ["W055RC", "개인 세금"], ["A067RC", "가처분소득", 1],
    ["DPCERC", "개인소비지출(명목 PCE)", 1], ["DPCERG", "  PCE 물가지수"], ["DPCERX", "  실질 PCE"], ["A229RX", "1인당 실질 가처분소득"], ["B069RC", "개인 이자 지급"],
  ];
  p.block(() =>
    p.table({
      caption: `개인소득·지출 증가율 (%, YoY) — 오른쪽은 저축률 수준`,
      spans: [10, 4, 4, 4, 4, 4],
      head: ["항목", `${yy(YEAR - 2)}.1~${MO}월`, PREV, NOW, "변화\n(%p)", "최근\n3개월"],
      fmts: [null, FMT.one, FMT.one, FMT.one, FMT.pp, FMT.one],
      rows: incomeRows.map(([code, label]) => [label, Bprev(code, 2), Bprev(code), B(code), B(code) - Bprev(code), B3(code)]),
      bold: incomeRows.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0),
      size: 9.5,
      chart: { kind: "line", title: `개인 저축률 (%, 가처분소득 대비)`, cats: lineMonths.map(monthName), skip: 6, lastLabel: true, labels: false, fmt: "0.0", series: [{ name: "저축률", color: BLUE, values: lineMonths.map((m) => bea.M.get("A072RC").get(m)) }] },
    }),
  );

  p.band(`2. 고용·임금 : 실업률은 안정, 임금 상승률은 물가를 하회`);
  const un = F("UNRATE"), pay = F("PAYEMS"), ahe = F("CES0500000003");
  p.point(`실업률 ${one(un.before)}% → ${one(un.now)}%(${Number(un.last.slice(5))}월 ${one(un.lastValue)}%), 취업자 수 증가율 ${pct(pay.yoy)} : 시간당 임금 상승률 ${pct(ahe.yoyPrev)} → ${pct(ahe.yoy)}로 소비자물가 상승률(${pct(C("SA0"))})에 미달`);

  p.band(`3. 물가 : 에너지가 끌어올린 물가, 근원 물가는 둔화`);
  const cpiRows = [
    ["SA0", "전 품목", 1], ["SA0L1E", "  근원(식품·에너지 제외)"], ["SA0E", "  에너지"], ["SETB01", "    휘발유"], ["SAF11", "  식품(가정 내)"], ["SEFV", "  외식"],
    ["SAH1", "  주거비"], ["SAA", "  의류"], ["SAR", "  여가"], ["SAG1", "  개인 위생·미용"], ["SETA01", "  신차"], ["SETG01", "  항공료"], ["SETE", "  자동차보험"],
  ];
  p.point(`소비자물가 상승률 ${pct(C("SA0", YEAR - 1))} → ${pct(C("SA0"))} : 에너지 ${pct(C("SA0E", YEAR - 1))} → ${pct(C("SA0E"))}(휘발유 ${pct(C("SETB01"))}), 근원 ${pct(C("SA0L1E", YEAR - 1))} → ${pct(C("SA0L1E"))}`, [
    `품목별 상승률 : 주거비 ${pct(C("SAH1", YEAR - 1))} → ${pct(C("SAH1"))}·자동차보험 ${pct(C("SETE", YEAR - 1))} → ${pct(C("SETE"))}로 둔화, 의류 ${pct(C("SAA", YEAR - 1))} → ${pct(C("SAA"))}·항공료 ${pct(C("SETG01", YEAR - 1))} → ${pct(C("SETG01"))}로 상승`,
  ]);
  p.block(() =>
    p.table({
      caption: `소비자물가(CPI-U) 상승률 (%, YoY)`,
      spans: [10, 4, 4, 4],
      head: ["품목", `${yy(YEAR - 1)}.1~${cpi.lastMo}월`, `${yy(YEAR)}.1~${cpi.lastMo}월`, "변화\n(%p)"],
      fmts: [null, FMT.one, FMT.one, FMT.pp],
      rows: cpiRows.map(([item, label]) => [label, C(item, YEAR - 1), C(item), C(item) - C(item, YEAR - 1)]),
      bold: [0],
      size: 9.5,
      chart: {
        kind: "bar", title: `품목별 물가 상승률 (%, ${yy(YEAR)}.1~${cpi.lastMo}월)`, fmt: FMT.one, legend: false,
        ...(() => {
          const list = cpiRows.filter(([item]) => !["SA0E"].includes(item)).map(([item, label]) => [label.trim(), C(item)]).sort((a, b) => b[1] - a[1]);
          return { cats: list.map((x) => x[0]), series: [{ name: "상승률", values: list.map((x) => r1(x[1])), color: BLUE }] };
        })(),
      },
    }),
  );

  p.band(`4. 금융·자산·심리 : 주가 상승에도 심리는 저점, 카드 잔액 증가 전환`);
  const rev = F("REVOLSL"), sp = F("SP500"), um = F("UMCSENT"), hp = F("CSUSHPISA"), ff = F("FEDFUNDS"), mg = F("MORTGAGE30US");
  p.point(`소비자심리지수 ${one(um.before)} → ${one(um.now)}(${yy(YEAR - 2)}년 ${one(um.y24)}), S&P 500 상승률 ${pct(sp.yoy)}·주택가격 ${pct(hp.yoy)} : 자산가격과 심리의 괴리 확대`, [
    `순자산 증가율(1~3분기, 순자산 계층별) 상위 1% ${pct(F("WFRBLT01026").yoy)}, 90~99% ${pct(F("WFRBLN09053").yoy)}, 50~90% ${pct(F("WFRBLN40080").yoy)}, 하위 50% ${pct(F("WFRBLB50107").yoy)}`,
    `리볼빙(카드) 잔액 증가율 ${pct(rev.yoyPrev)} → ${pct(rev.yoy)}로 증가 전환, 소비자신용 잔액 ${pct(F("TOTALSL").yoy)}`,
    `금리 수준 : 연방기금금리 ${one(ff.before)}% → ${one(ff.now)}%(${Number(ff.last.slice(5))}월 ${r2(ff.lastValue)}%), 주택담보대출 금리 ${Number(mg.last.slice(5))}월 ${f2(mg.lastValue)}%`,
    hhd?.byLoan ? `90일 이상 연체 잔액 비중(${hhd.byLoan.quarters.at(-1).replace("Q", "년 ") + "분기"}) : 전체 ${f2(hhd.byLoan.value("ALL", hhd.byLoan.quarters.at(-1)))}%, 카드 ${f2(hhd.byLoan.value("CC", hhd.byLoan.quarters.at(-1)))}%, 자동차 ${f2(hhd.byLoan.value("AUTO", hhd.byLoan.quarters.at(-1)))}%, 학자금 ${f2(hhd.byLoan.value("STUDENT LOAN", hhd.byLoan.quarters.at(-1)))}%` : "",
  ].filter(Boolean));
  const finRows = [
    ["FEDFUNDS", "level"], ["MORTGAGE30US", "level"], ["TERMCBCCALLNS", "level"], ["REVOLSL", "yoy"], ["TOTALSL", "yoy"], ["DRCCLACBS", "level"],
    ["SP500", "yoy"], ["CSUSHPISA", "yoy"], ["UMCSENT", "level"], ["MICH", "level"], ["GASREGW", "level"],
  ].map(([id, kind]) => {
    const s = F(id);
    const span = `1~${s.lastMo}월`;
    return kind === "yoy" ? [`${s.name} (%, YoY)`, span, s.yoyPrev, s.yoy, s.yoy - s.yoyPrev, `${monthName(s.last.replace("-", "M"))}`] : [`${s.name} (${s.unit})`, span, s.before, s.now, s.diff, `${monthName(s.last.replace("-", "M"))} : ${f2(s.lastValue)}`];
  });
  p.block(() =>
    p.table({
      caption: `금융·자산·심리 지표 — 수준 지표는 기간 평균, (%, YoY) 지표는 기간 평균의 전년 동기비`,
      spans: [14, 5, 4, 4, 4, 9],
      head: ["지표", "기간", String(YEAR - 1), String(YEAR), "변화", "최근 값"],
      fmts: [null, null, '0.00;"△"0.00', '0.00;"△"0.00', '+0.00;"△"0.00;0.00', null],
      rows: finRows,
      size: 9.5,
    }),
  );
  p.block(() =>
    p.chartRow(
      [
        (() => {
          const months = Object.keys(um.obs).filter((m) => m >= `${YEAR - 3}-01`).sort();
          return { kind: "line", title: `미시간대 소비자심리지수`, cats: months.map((m) => monthName(m.replace("-", "M"))), skip: 6, lastLabel: true, labels: false, fmt: "0.0", series: [{ name: "소비자심리지수", color: BLUE, values: months.map((m) => um.obs[m]) }] };
        })(),
        (() => {
          const gas = F("GASREGW");
          const months = Object.keys(gas.obs).filter((m) => m >= `${YEAR - 3}-01`).sort();
          return { kind: "line", title: `휘발유 소매가격 (달러/갤런, 레귤러)`, cats: months.map((m) => monthName(m.replace("-", "M"))), skip: 6, lastLabel: true, labels: false, fmt: "0.00", series: [{ name: "휘발유", color: ORANGE, values: months.map((m) => r2(gas.obs[m])) }] };
        })(),
      ],
      10,
    ),
  );
  drivers(p, "env");
  p.note(`${CPI_NOTE}. FRED 계열은 ${YEAR}년에 발표된 달까지의 평균을 전년 같은 달과 비교(기간 칸). 순자산은 연준 분배 금융계정(DFA) 분기 자료.`);
}

// ══════════════ 3. 품목별 ══════════════
{
  const p = page("분석_품목별");
  p.title(`품목별 명목 소비 (${YEAR}년 1~${MO}월)`, `자료 : BEA 개인소비지출(PCE) 표 2.4.5U(명목)·2.4.4U(물가) 월간 · 센서스국 월간 소매판매(FRED)`);
  const t = S("DPCERC");
  p.band(`1. 총괄 : 명목 증가율 확대는 재화, 그 가운데 에너지 가격`);
  const mainStats = MAIN.map(([code, label]) => ({ ...S(code), label }));
  const upMain = [...mainStats].sort((a, b) => b.d - a.d);
  p.point(`명목 PCE 증가율 ${pct(t.g25)} → ${pct(t.g26)}(${sign(t.d)}%p) : 재화 ${move("DGDSRC")}, 서비스 ${move("DSERRC")}`, [
    `증가율 확대 : ${upMain.slice(0, 5).map((s) => `${short(s.label)} ${pct(s.g25)} → ${pct(s.g26)}`).join(", ")}`,
    `증가율 둔화 : ${upMain.slice(-5).reverse().map((s) => `${short(s.label)} ${pct(s.g25)} → ${pct(s.g26)}`).join(", ")}`,
    `물가 상승률 ${pct(t.price25)} → ${pct(t.price)}, 실질 증가율 ${pct(t.real25)} → ${pct(t.real)} : 휘발유·에너지를 빼면 명목 PCE 증가율 ${pct(growth(lvl("DPCERC", YEAR - 1) - lvl("DGOERC", YEAR - 1), lvl("DPCERC") - lvl("DGOERC")))}(전년 동기 ${pct(growth(lvl("DPCERC", YEAR - 2) - lvl("DGOERC", YEAR - 2), lvl("DPCERC", YEAR - 1) - lvl("DGOERC", YEAR - 1)))})`,
  ]);
  // 대분류는 재화 · 서비스 아래에 놓이도록 순서를 맞춘다
  const ordered = [TOP[0], TOP[1], TOP[2], ...MAIN.slice(0, 4).map(([c, l]) => [c, `    ${l}`]), TOP[3], ...MAIN.slice(4, 8).map(([c, l]) => [c, `    ${l}`]), TOP[4], ...MAIN.slice(8).map(([c, l]) => [c, `  ${l}`])];
  p.block(() =>
    p.table({
      caption: `대분류별 명목 소비 : 증가율은 전년 동기 대비(%, YoY), 비중은 ${NOW} 명목 PCE 대비`,
      spans: [12, 4, 3, 4, 4, 3, 3, 3, 4],
      head: ["품목", `${NOW}\n(십억 달러)`, "PCE 내\n비중(%)", `${PREV}\n증가율(%)`, `${NOW}\n증가율(%)`, "변화\n(%p)", "물가\n상승률(%)", "실질\n증가율(%)", "기여도\n(%p)"],
      fmts: [null, FMT.int, "0.0", FMT.one, FMT.one, FMT.pp, FMT.one, FMT.one, '0.00;"△"0.00'],
      rows: ordered.map(([code, label]) => {
        const s = S(code);
        return [label, s.level, s.share, s.g25, s.g26, s.d, s.price, s.real, s.contrib];
      }),
      bold: ordered.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0),
      size: 9,
    }),
  );
  p.block(() => p.chartRow([pairBar(`대분류별 명목 증가율 (%, YoY)`, mainStats.map((s, i) => [["자동차", "가구·가전", "여가용품", "기타내구", "내식", "의류", "에너지", "기타비내구", "주거", "의료", "운송", "여가", "외식숙박", "금융", "기타"][i], s.g25, s.g26]), { labelSize: 7.5 })], 10));

  p.band(`2. 세부 품목 : 증가율이 가장 크게 바뀐 품목`);
  const N = 14;
  const up = byAccel.slice(0, N), down = [...byAccel].reverse().slice(0, N);
  const priceLed = (list) => list.filter((s) => s.price > s.g26 * 0.6 && s.price > 4).map((s) => s.ko);
  p.point(`증가율 확대 상위 ${N}개 가운데 ${priceLed(up).length}개는 가격 주도(물가 상승률이 명목 증가율의 60% 이상) : ${priceLed(up).slice(0, 6).join(", ")}`, [
    `물량이 함께 늘어난 확대 품목 : ${up.filter((s) => !priceLed(up).includes(s.ko)).slice(0, 6).map((s) => `${s.ko}(실질 ${pct(s.real)})`).join(", ")}`,
    `기여도 변화가 큰 품목 : 확대 ${byContrib.slice(0, 4).map((s) => `${s.ko} +${f2(s.contrib - s.contrib25)}%p`).join(", ")} / 축소 ${[...byContrib].reverse().slice(0, 4).map((s) => `${s.ko} ${f2(s.contrib - s.contrib25)}%p`).join(", ")}`,
  ]);
  const rankTable = (caption, list, chartTitle) =>
    p.block(() =>
      p.table({
        caption,
        spans: [11, 3, 3, 3, 3],
        head: ["품목", `${yy(YEAR - 1)}\n증가율(%)`, `${yy(YEAR)}\n증가율(%)`, "변화\n(%p)", "물가\n상승률(%)"],
        fmts: [null, FMT.one, FMT.one, FMT.pp, FMT.one],
        rows: list.map((s) => [s.ko, s.g25, s.g26, s.d, s.price]),
        size: 9,
        chart: { kind: "bar", title: chartTitle, cats: list.map((s) => s.ko), series: [{ name: "변화(%p)", values: list.map((s) => r1(s.d)), color: BLUE }], fmt: FMT.pp, legend: false, labelSize: 8 },
      }),
    );
  rankTable(`증가율 확대 상위 ${N}개 (1~${MO}월, 연율 ${MIN_LEVEL}0억 달러 이상)`, up, `증가율 변화 (%p) : 확대 상위`);
  rankTable(`증가율 둔화 상위 ${N}개 (1~${MO}월)`, down, `증가율 변화 (%p) : 둔화 상위`);
  p.band(`3. 증가율 수준 : ${YEAR}년에 가장 많이 늘고 줄어든 품목`);
  p.point(`명목 증가율 상위 : ${byGrowth.slice(0, 5).map((s) => `${s.ko} ${pct(s.g26)}`).join(", ")} / 하위 : ${[...byGrowth].reverse().slice(0, 5).map((s) => `${s.ko} ${pct(s.g26)}`).join(", ")}`);
  {
    const a = byGrowth.slice(0, 12), b = [...byGrowth].reverse().slice(0, 12);
    twoTables(p, `명목 증가율 상위·하위 12개 (%, YoY, ${NOW})`, { head: ["상위 품목", "증가율\n(%)", "물가\n상승률(%)"], rows: a.map((s) => [s.ko, s.g26, s.price]) }, { head: ["하위 품목", "증가율\n(%)", "물가\n상승률(%)"], rows: b.map((s) => [s.ko, s.g26, s.price]) });
  }
  p.band(`4. 소매판매로 본 교차 확인 (센서스국, 명목)`);
  const RETAIL = ["RSAFS", "RSGASS", "RSSGHBMS", "RSNSR", "RSEAS", "RSCCAS", "RSFSDP", "RSBMGESD", "RSGMS", "RSMVPD", "RSGCS", "RSFHFS", "RSHPCS"].map(F).filter((s) => s && !s.stale);
  const rs = (id) => RETAIL.find((s) => s.id === id);
  p.block(() => {
  p.point(`소매·음식서비스 판매액 증가율 ${pct(rs("RSAFS").yoyPrev)} → ${pct(rs("RSAFS").yoy)} : 주유소 ${pct(rs("RSGASS").yoy)}, 스포츠·취미·서점 ${pct(rs("RSSGHBMS").yoy)}, 무점포 ${pct(rs("RSNSR").yoy)}, 전자·가전 ${pct(rs("RSEAS").yoy)}로 PCE 와 같은 방향`, [
    `판매액 증가율 : 식료품점 ${pct(rs("RSGCS").yoyPrev)} → ${pct(rs("RSGCS").yoy)}, 건강·퍼스널케어점 ${pct(rs("RSHPCS").yoyPrev)} → ${pct(rs("RSHPCS").yoy)}로 둔화 : 음식점·주점 ${pct(rs("RSFSDP").yoy)}`,
  ]);
  p.block(() =>
    p.table({
      spans: [14, 5, 5, 5, 5],
      head: ["업태", `${yy(YEAR)}년 월평균\n(십억 달러)`, `${yy(YEAR - 1)}.1~${rs("RSAFS").lastMo}월\n증가율(%)`, `${yy(YEAR)}.1~${rs("RSAFS").lastMo}월\n증가율(%)`, "변화\n(%p)"],
      fmts: [null, "0.0", FMT.one, FMT.one, FMT.pp],
      rows: RETAIL.map((s) => [s.name, s.now / 1000, s.yoyPrev, s.yoy, s.yoy - s.yoyPrev]),
      bold: [0],
      size: 9.5,
    }),
  );
  });
  drivers(p, "items");
  p.note(`${ITEM_NOTE} 세부 품목 순위는 PCE 본표의 가장 아래 단계 품목(식품은 묶음 단계) 가운데 금액 ${MIN_LEVEL}0억 달러(연율) 이상 ${candidates.length}개 대상, 비영리단체·순(net) 항목 제외. 건강·퍼스널케어점은 약국이 대부분.`);
}

// ══════════════ 4. 식생활 ══════════════
{
  const p = page("분석_식생활");
  p.title(`식생활 (${YEAR}년 1~${MO}월)`, `자료 : BEA PCE 월간(명목·물가) · BLS CPI-U 식품 세부 품목 · 센서스국 소매판매(FRED)`);
  const home = S("DFXARC"), away = S("DFSERC"), lim = S("DMLSRC"), full = S("DMOERC");
  const awayShare = (y) => (100 * lvl("DFSERC", y)) / (lvl("DFSERC", y) + lvl("DFXARC", y));
  p.band(`1. 내식과 외식 : 명목 증가율 모두 둔화, 물가를 빼면 내식은 정체`);
  p.point(`명목 증가율 : 가정 내 식품·음료 ${pct(home.g25)} → ${pct(home.g26)}(${priceReal("DFXARC")}), 외식 ${pct(away.g25)} → ${pct(away.g26)}(${priceReal("DFSERC")}) : 전체 PCE(${pct(S("DPCERC").g26)})를 모두 하회`, [
    `식비(내식+외식) 중 외식 비중 ${one(awayShare(YEAR - 2))}%(${yy(YEAR - 2)}) → ${one(awayShare(YEAR - 1))}%(${yy(YEAR - 1)}) → ${one(awayShare(YEAR))}%(${yy(YEAR)}) : 해마다 ${one(awayShare(YEAR) - awayShare(YEAR - 1))}%p 안팎 확대 지속`,
    `최근 3개월 증가율은 외식 ${pct(away.m3)}(그 밖의 식당 ${pct(full.m3)})로 반등, 내식 ${pct(home.m3)}`,
  ]);
  p.point(`외식 안에서는 풀서비스 > 패스트푸드 : 그 밖의 식당 증가율 ${pct(full.g26)}(실질 ${pct(full.real)}) 대 제한 서비스 식당 ${pct(lim.g26)}(실질 ${pct(lim.real)})`, [
    `주점 ${move("DMDPRC")}, 가정 내 주류 ${move("DAOPRC")}(맥주 ${pct(S("DMLTRC").g26)}, 증류주 ${pct(S("DLIQRC").g26)}, 와인 ${pct(S("DWINRC").g26)}) : 주류는 가격 정체(물가 ${pct(S("DAOPRC").price)}) 속 물량 증가`,
  ]);
  itemTable(p, FOOD, `식생활 품목별 명목 소비`);
  p.block(() =>
    p.chartRow(
      [
        yoyLine(`내식·외식 명목 증가율 (%, YoY)`, [["DFXARC", "가정 내 식품·음료", BLUE, "b"], ["DFSERC", "외식", ORANGE, "t"]]),
        yoyLine(`식당 유형별 명목 증가율 (%, YoY)`, [["DMLSRC", "제한 서비스(패스트푸드 등)", BLUE, "b"], ["DMOERC", "그 밖의 식당(풀서비스 등)", ORANGE, "t"]]),
      ],
      11,
    ),
  );
  p.band(`2. 내식 세부 : 품목 간 차이는 가격에서 발생`);
  const foodCpi = [...cpi.items.values()].filter((i) => /^SEF[A-T](\d\d)?$/.test(i.code)).map((i) => ({ code: i.code, ko: cpiKo(i.code), now: C(i.code), before: C(i.code, YEAR - 1) })).filter((i) => Number.isFinite(i.now) && Number.isFinite(i.before));
  const upF = [...foodCpi].sort((a, b) => b.now - a.now).slice(0, 12), downF = [...foodCpi].sort((a, b) => a.now - b.now).slice(0, 12);
  const groupStats = [...FOOD_GROUPS].map((code) => ({ ...S(code), ko: FOOD.find((f) => f[0] === code)[1].trim() }));
  const realUp = [...groupStats].sort((a, b) => b.real - a.real), realDown = [...groupStats].sort((a, b) => a.real - b.real);
  p.point(`가격 상승률(CPI) 상위 : ${upF.slice(0, 5).map((i) => `${i.ko} ${pct(i.now)}`).join(", ")} / 하락 : ${downF.slice(0, 4).map((i) => `${i.ko} ${pct(i.now)}`).join(", ")}`, [
    `가격이 오른 품목은 지출이 그만큼 늘지 않아 물량 감소 : ${realDown.slice(0, 3).map((s) => `${s.ko} 명목 ${pct(s.g26)}·물가 ${pct(s.price)}·실질 ${pct(s.real)}`).join(", ")}`,
    `가격이 내린 품목은 물량 증가 : ${realUp.slice(0, 2).map((s) => `${s.ko} 명목 ${pct(s.g26)}·물가 ${pct(s.price)}·실질 ${pct(s.real)}`).join(", ")}`,
  ]);
  twoTables(p, `식품 소비자물가 상승·하락 상위 12개 (%, YoY, 1~${cpi.lastMo}월)`, { head: ["상승 품목", yy(YEAR - 1), yy(YEAR)], rows: upF.map((i) => [i.ko, i.before, i.now]) }, { head: ["하락·안정 품목", yy(YEAR - 1), yy(YEAR)], rows: downF.map((i) => [i.ko, i.before, i.now]) });

  p.block(() =>
    p.table({
      caption: `내식 묶음별 명목 증가율의 가격·물량 분해 (%, YoY, ${NOW})`,
      spans: [10, 4, 3, 3, 3],
      head: ["묶음", `${NOW}\n(십억 달러)`, "명목\n증가율(%)", "물가\n상승률(%)", "실질\n증가율(%)"],
      fmts: [null, FMT.int, FMT.one, FMT.one, FMT.one],
      rows: [...groupStats].sort((a, b) => b.real - a.real).map((s) => [s.ko, s.level, s.g26, s.price, s.real]),
      size: 9.5,
      chart: { kind: "bar", title: `내식 묶음별 실질 증가율 (%, YoY, ${NOW})`, fmt: FMT.one, legend: false, cats: realUp.map((s) => s.ko.replace(/\(.*\)/, "")), series: [{ name: "실질", values: realUp.map((s) => r1(s.real)), color: BLUE }] },
    }),
  );
  p.band(`3. 식생활 관련 내구재·소매`);
  p.point(`주방 관련 내구재 증가율 : 소형 가전 ${move("DSEARC")}, 대형 가전 ${move("DMHARC")}, 식기·조리도구 ${move("DUTERC")}(물가 ${pct(S("DUTERC").price)} : 가격 상승분)`, [
    `소매판매액 증가율 : 식료품점 ${pct(F("RSGCS").yoyPrev)} → ${pct(F("RSGCS").yoy)}, 음식점·주점 ${pct(F("RSFSDP").yoyPrev)} → ${pct(F("RSFSDP").yoy)}(1~${F("RSGCS").lastMo}월)`,
  ]);
  drivers(p, "food");
  p.note(`${ITEM_NOTE} BEA 는 월간 식품 세부 품목을 소매판매 묶음으로 추계해 같은 묶음 안의 품목은 명목 증가율이 거의 같음(쇠고기·돼지고기·가금 등). 품목별 차이는 CPI 가격으로 파악. ${CPI_NOTE}. 실질 = 명목 증가율에서 물가 상승률을 나눈 값.`);
}

// ══════════════ 5. 뷰티 ══════════════
{
  const p = page("분석_뷰티");
  p.title(`뷰티·패션 (${YEAR}년 1~${MO}월)`, `자료 : BEA PCE 월간(명목·물가) · BLS CPI-U`);
  const prod = S("DOPCRC"), svc = S("DPCSRC"), cos = S("DCOSRC"), hair = S("DBBBRC"), misc = S("DMPCRC");
  p.band(`1. 미용 서비스가 반등, 제품은 완만한 확대`);
  p.point(`개인 미용 서비스 증가율 ${pct(svc.g25)} → ${pct(svc.g26)}(${sign(svc.d)}%p) : 미용실·이발소 ${pct(hair.g25)} → ${pct(hair.g26)}, 기타 미용 서비스(네일·스파 등) ${pct(misc.g25)} → ${pct(misc.g26)}`, [
    `물가 ${pct(svc.price)}·실질 ${pct(svc.real)} : 가격과 이용량이 함께 증가, 최근 3개월 증가율 ${pct(svc.m3)}로 확대 지속`,
    `${yy(YEAR - 5)}→${yy(YEAR - 1)}년 연평균 증가율 ${pct(svc.trend)}(팬데믹 회복기 포함)에서 ${YEAR - 1}년 ${pct(svc.g25)}로 꺾인 뒤 재확대`,
  ]);
  p.point(`개인 위생·미용 제품 증가율 ${pct(prod.g25)} → ${pct(prod.g26)} : 화장품·향수·목욕·네일 ${pct(cos.g25)} → ${pct(cos.g26)}(${priceReal("DCOSRC")}), 헤어·구강·면도 ${pct(S("DOPHRC").g25)} → ${pct(S("DOPHRC").g26)}`, [
    `화장품 가격 상승률 ${pct(C("SEGB02", YEAR - 1))} → ${pct(C("SEGB02"))}(CPI) : ${YEAR - 1}년 정체에서 상승 전환, 전기 미용 기기 지출 증가율 ${pct(S("DEAPRC").g26)}`,
    `제품 증가율은 ${yy(YEAR - 5)}→${yy(YEAR - 1)}년 연평균(${pct(prod.trend)})을 하회 : 서비스 쪽 회복이 더 뚜렷`,
  ]);
  itemTable(p, BEAUTY, `뷰티·패션 품목별 명목 소비`);
  p.block(() =>
    p.chartRow(
      [
        yoyLine(`미용 제품·서비스 명목 증가율 (%, YoY)`, [["DPCSRC", "개인 미용 서비스", BLUE, "t"], ["DOPCRC", "개인 위생·미용 제품", ORANGE, "b"]]),
        yoyLine(`화장품·의류·보석 명목 증가율 (%, YoY)`, [["DCOSRC", "화장품·향수·목욕·네일", BLUE, "b"], ["DCLORC", "의류·신발", ORANGE, "t"], ["DJRYRC", "보석·시계", GREEN, "t"]]),
      ],
      11,
    ),
  );
  p.band(`2. 패션 : 의류는 가격 반등과 함께 확대, 보석은 가격 상승분`);
  p.point(`의류·신발 증가율 ${move("DCLORC")}(${priceReal("DCLORC")}) : 남성·남아 ${pct(S("DMBCRC").g26)}, 여성·여아 ${pct(S("DWGCRC").g26)}, 신발 ${move("DSHURC")}`, [
    `의류 가격 상승률 ${pct(C("SAA", YEAR - 1))} → ${pct(C("SAA"))}, 신발 ${pct(C("SEAE", YEAR - 1))} → ${pct(C("SEAE"))}(CPI) : ${YEAR - 1}년 정체에서 상승 전환`,
    `보석·시계 증가율 ${move("DJRYRC")} : 물가 ${pct(S("DJRYRC").price)}로 실질 ${pct(S("DJRYRC").real)}, 세탁·드라이클리닝 ${pct(S("DDRYRC").g26)}로 감소`,
  ]);
  const beautyCpi = [["SAG1", "개인 위생·미용", 1], ["SEGB", "  미용 제품"], ["SEGB02", "    화장품·향수·목욕·네일"], ["SEGB01", "    헤어·구강·면도·기타"], ["SEGC01", "  이·미용 등 미용 서비스"], ["SAA", "의류", 1], ["SEAA", "  남성 의류"], ["SEAC", "  여성 의류"], ["SEAE", "  신발"], ["SEAG", "보석·시계", 1], ["SEAG02", "  보석"], ["SEAG01", "  시계"]];
  p.block(() =>
    p.table({
      caption: `뷰티·패션 소비자물가 상승률 (%, YoY)`,
      spans: [10, 4, 4, 4],
      head: ["품목", `${yy(YEAR - 1)}.1~${cpi.lastMo}월`, `${yy(YEAR)}.1~${cpi.lastMo}월`, "변화\n(%p)"],
      fmts: [null, FMT.one, FMT.one, FMT.pp],
      rows: beautyCpi.map(([item, label]) => [label, C(item, YEAR - 1), C(item), C(item) - C(item, YEAR - 1)]),
      bold: beautyCpi.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0),
      size: 9.5,
      chart: pairBar(`명목 증가율 (%, YoY)`, [["미용제품", prod.g25, prod.g26], ["화장품", cos.g25, cos.g26], ["미용서비스", svc.g25, svc.g26], ["의류·신발", S("DCLORC").g25, S("DCLORC").g26], ["보석·시계", S("DJRYRC").g25, S("DJRYRC").g26]]),
    }),
  );
  drivers(p, "beauty");
  p.note(`${ITEM_NOTE} 화장품은 PCE·CPI 모두 "화장품·향수·목욕·네일 제품" 한 묶음까지만 발표(스킨케어·색조 구분 없음). 기타 미용 서비스는 미용실·이발소를 뺀 개인 미용 서비스(BEA 분류). ${CPI_NOTE}.`);
}

// ══════════════ 6. 여가 ══════════════
{
  const p = page("분석_여가");
  p.title(`여가 (${YEAR}년 1~${MO}월)`, `자료 : BEA PCE 월간(명목·물가) · BLS CPI-U`);
  const g = S("DREQRC"), sv = S("DRCARC");
  p.band(`1. 여가용품 : 전 품목에 걸친 확대`);
  p.point(`여가용품·레저 차량 증가율 ${pct(g.g25)} → ${pct(g.g26)}(${priceReal("DREQRC")}) : ${yy(YEAR - 5)}→${yy(YEAR - 1)}년 연평균(${pct(g.trend)})의 ${one(g.g26 / g.trend)}배`, [
    `정보처리 기기 ${move("DIPERC")}(소프트웨어 ${pct(S("DCPSRC").g26)}·물가 ${pct(S("DCPSRC").price)} : 가격 상승분, PC·태블릿 ${pct(S("DCPPRC").g26)}·실질 ${pct(S("DCPPRC").real)})`,
    `스포츠 장비 ${move("DSPGRC")}, 게임·완구·취미용품 ${move("DDOLRC")}, TV ${move("DTVSRC")}(가격 ${pct(S("DTVSRC").price)} : 물량 증가)`,
    `${YEAR - 1}년 정체였던 스포츠·레저 차량 ${move("DWHLRC")} : 레저용 보트 ${pct(S("DBOARC").g26)}, 자전거 ${pct(S("DBCYRC").g26)}`,
  ]);
  itemTable(p, LEISURE_GOODS, `여가용품 품목별 명목 소비`);
  p.block(() =>
    p.chartRow(
      [
        yoyLine(`여가용품·여가 서비스 명목 증가율 (%, YoY)`, [["DREQRC", "여가용품·레저 차량", BLUE, "t"], ["DRCARC", "여가 서비스", ORANGE, "b"]]),
        pairBar(`여가용품 품목별 증가율 (%, YoY)`, [["영상·음향", S("DVAARC").g25, S("DVAARC").g26], ["정보기기", S("DIPERC").g25, S("DIPERC").g26], ["스포츠장비", S("DSPGRC").g25, S("DSPGRC").g26], ["레저차량", S("DWHLRC").g25, S("DWHLRC").g26], ["게임·완구", S("DDOLRC").g25, S("DDOLRC").g26], ["반려용품", S("DPRPRC").g25, S("DPRPRC").g26], ["도서", S("DRBKRC").g25, S("DRBKRC").g26]], { labelSize: 7.5 }),
      ],
      11,
    ),
  );
  p.band(`2. 여가 서비스 : 관람·스트리밍 확대, 유료 방송·회원제 시설 둔화`);
  const adm = S("DADMRC");
  p.point(`여가 서비스 증가율 ${pct(sv.g25)} → ${pct(sv.g26)} : 관람 입장료 ${pct(adm.g25)} → ${pct(adm.g26)}(물가 ${pct(adm.price)}, 실질 ${pct(adm.real)} : 가격보다 이용량 증가)`, [
    `스포츠 관람 ${move("DSPERC")}(상반기 ${pct(S("DSPERC").h1)} → 최근 3개월 ${pct(S("DSPERC").m3)}), 영화관 ${move("DMOVRC")}(최근 3개월 ${pct(S("DMOVRC").m3)}), 공연 ${move("DLIGRC")}`,
    `영상·음원 스트리밍 ${move("DVIDRC")}(물가 ${pct(S("DVIDRC").price)} : 요금 인상분이 큰 몫), 유료 방송 ${move("DCTVRC")}로 감소 폭 확대`,
    `회원제 클럽·스포츠센터 ${move("DMDFRC")}, 카지노 ${move("DCASRC")}로 둔화 : 복권 ${move("DLOTRC")}`,
  ]);
  p.point(`여행 지출 증가율 : 호텔·모텔 ${move("DHOTRC")}, 항공 운송 ${move("DAITRC")}(물가 ${pct(S("DAITRC").price)} : 운임 상승분, 실질 ${pct(S("DAITRC").real)}), 해외여행 ${move("DFTRRC")}로 둔화`);
  itemTable(p, LEISURE_SVC, `여가 서비스·여행 품목별 명목 소비`);
  p.block(() =>
    p.chartRow(
      [
        yoyLine(`관람·스트리밍·유료 방송 명목 증가율 (%, YoY)`, [["DADMRC", "관람 입장료", BLUE, "t"], ["DVIDRC", "스트리밍·대여", ORANGE, "t"], ["DCTVRC", "유료 방송", GREEN, "b"]]),
        yoyLine(`여행 관련 명목 증가율 (%, YoY)`, [["DHOTRC", "호텔·모텔", BLUE, "b"], ["DAITRC", "항공 운송", ORANGE, "t"], ["DFTRRC", "해외여행", GREEN, "b"]]),
      ],
      11,
    ),
  );
  const leisureCpi = [["SAR", "여가", 1], ["SERA01", "  TV"], ["SERA02", "  케이블·위성·실시간 스트리밍 TV"], ["SERA04", "  영상 구매·구독·대여"], ["SERA06", "  음원·음악 구독"], ["SERB01", "  반려동물·용품"], ["SERB02", "  반려동물 서비스"], ["SERC02", "  스포츠 장비"], ["SERE01", "  완구"], ["SERF01", "  회원제 클럽·스포츠 참가비"], ["SERF02", "  입장료"], ["SETG01", "항공료", 1], ["SEHB02", "호텔 등 숙박", 1]];
  p.block(() =>
    p.table({
      caption: `여가 소비자물가 상승률 (%, YoY)`,
      spans: [12, 4, 4, 4],
      head: ["품목", `${yy(YEAR - 1)}.1~${cpi.lastMo}월`, `${yy(YEAR)}.1~${cpi.lastMo}월`, "변화\n(%p)"],
      fmts: [null, FMT.one, FMT.one, FMT.pp],
      rows: leisureCpi.map(([item, label]) => [label, C(item, YEAR - 1), C(item), C(item) - C(item, YEAR - 1)]),
      bold: leisureCpi.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0),
      size: 9.5,
    }),
  );
  drivers(p, "leisure");
  p.note(`${ITEM_NOTE} 스트리밍 물가는 PCE 물가지수 기준(CPI 의 영상 구독·대여 지수와 범위가 다름). ${CPI_NOTE}.`);
}

// ══════════════ 7. 인구특성별 ══════════════
const WHO = [["GAS", "휘발유"], ["FOODHO", "내식"], ["fast", "패스트\n푸드"], ["full", "풀서비스\n식당"], ["FEESAD", "입장료·\n회비"], ["TVAUDI", "영상·\n음향"], ["PETSPL", "반려·\n취미"], ["PERSPR", "미용\n제품"], ["PERSSE", "미용\n서비스"], ["APPARE", "의류"], ["PUBTRA", "항공·\n대중교통"]];
const whoVal = (b, key) => (key === "GAS" ? ceVal({ [CY]: b.a }, "GAS") : key === "fast" ? b.fast : key === "full" ? b.full : b.a[key]);
{
  const p = page("분석_인구특성별");
  p.title(`인구특성별 (${YEAR}년)`, `자료 : 뉴욕 연준(SCE 가계지출 설문 · 경제 이질성 지표 · 가계부채 보고서) · BLS 가계지출조사(CE) ${CY}년 × CPI·PCE ${YEAR}년 · BLS 고용·주당 임금(FRED) · 연준 분배 금융계정 · 센서스국 가계 동향 조사`);
  p.text(`※ 가계지출조사(CE)는 ${CY}년까지만 발표되어 ${YEAR}년의 집단별 실제 지출은 아직 없음. 그래서 ${YEAR}년 자료가 있는 것으로 보강 : 1 설문(관측), 5 가구 패널 소매지출(관측), 4·6·8 고용·연체·임금·자산·생활비 부담(관측), 2·7 ${CY}년 지출 구성에 ${YEAR}년 물가·증가율을 적용한 추정, 3 ${CY}년 지출 구조.`, { sz: 10, b: true, color: BAND }, { pad: 5 });

  // 1. 설문
  const groups = sce.groups;
  const row = (g) => ({ g, ko: sce.ko[g], kind: sce.kind[g], y0: sceAvg(sce.pastChange[g], YEAR - 2), y1: sceAvg(sce.pastChange[g], YEAR - 1), y2: sceAvg(sce.pastChange[g], YEAR), big1: sceAvg(sce.largeAny[g], YEAR - 1), big2: sceAvg(sce.largeAny[g], YEAR), vac1: sceAvg(sce.largeItem.Vacations?.[g], YEAR - 1), vac2: sceAvg(sce.largeItem.Vacations?.[g], YEAR), ne1: sceAvg(sce.needs["Non-essential"]?.[g], YEAR - 1), ne2: sceAvg(sce.needs["Non-essential"]?.[g], YEAR) });
  const rows = groups.map(row);
  const all = rows[0];
  const rest = rows.slice(1);
  const most = [...rest].sort((a, b) => b.y2 - b.y1 - (a.y2 - a.y1));
  p.band(`1. 지난 12개월 가계지출 증가율 (뉴욕 연준 설문, ${YEAR}년 ${sceWaves})`);
  p.point(`가계지출 증가율(중앙값) ${pct(all.y1)} → ${pct(all.y2)} : 확대 폭은 ${most.slice(0, 3).map((r) => `${r.ko}(${pct(r.y1)} → ${pct(r.y2)})`).join(", ")} 순`, [
    `소득별 : ${["<$50k", "$50k-$100k", ">$100k"].map((g) => `${sce.ko[g]} ${pct(row(g).y1)} → ${pct(row(g).y2)}`).join(", ")} : 확대 폭 최소 ${sce.ko[["<$50k", "$50k-$100k", ">$100k"].sort((a, b) => row(a).y2 - row(a).y1 - (row(b).y2 - row(b).y1))[0]]}`,
    `연령별 : ${["<40", "40-60", ">60"].map((g) => `${sce.ko[g]} ${pct(row(g).y1)} → ${pct(row(g).y2)}`).join(", ")}`,
    `큰 지출(가전·차량·휴가 등)을 한 가구 비율 ${one(all.big1)}% → ${one(all.big2)}% : 휴가 여행을 간 가구 비율은 ${sce.ko["<40"]} ${one(row("<40").vac1)}% → ${one(row("<40").vac2)}%, ${sce.ko[">60"]} ${one(row(">60").vac1)}% → ${one(row(">60").vac2)}%, ${sce.ko[">$100k"]} ${one(row(">$100k").vac2)}% 대 ${sce.ko["<$50k"]} ${one(row("<$50k").vac2)}%`,
    `향후 1년 비필수 지출 예상 증가율 ${pct(all.ne1)} → ${pct(all.ne2)} : ${(() => { const r = [...rest].sort((a, b) => b.ne2 - b.ne1 - (a.ne2 - a.ne1))[0]; return `${r.ko} ${pct(r.ne1)} → ${pct(r.ne2)}로 상승 폭 최대`; })()}`,
  ]);
  p.block(() =>
    p.table({
      caption: `집단별 지난 12개월 가계지출 증가율(%)과 큰 지출을 한 가구 비율(%) (설문, 4·8월 회차 평균)`,
      spans: [4, 8, 4, 4, 4, 4, 4, 4, 4],
      head: ["구분", "집단", `${yy(YEAR - 2)} 지출\n증가율(%)`, `${yy(YEAR - 1)} 지출\n증가율(%)`, `${yy(YEAR)} 지출\n증가율(%)`, "변화\n(%p)", `큰 지출 ${yy(YEAR - 1)}\n가구 비율(%)`, `큰 지출 ${yy(YEAR)}\n가구 비율(%)`, `휴가 여행 ${yy(YEAR)}\n가구 비율(%)`],
      fmts: [null, null, "0.0", "0.0", "0.0", FMT.pp, "0.0", "0.0", "0.0"],
      rows: rows.map((r) => [r.kind, r.ko, r.y0, r.y1, r.y2, r.y2 - r.y1, r.big1, r.big2, r.vac2]),
      bold: [0],
      size: 9.5,
    }),
  );
  p.block(() => p.chartRow([pairBar(`지난 12개월 가계지출 증가율 (%, 설문 중앙값)`, rows.map((r) => [r.ko.replace(" 달러", "").replace("대학 중퇴·전문대", "전문대"), r.y1, r.y2]), { labelSize: 7.5, series: [{ name: String(YEAR - 1), values: rows.map((r) => r1(r.y1)), color: SKY }, { name: String(YEAR), values: rows.map((r) => r1(r.y2)), color: BLUE }] })], 11));

  // 2. 장바구니 물가
  const byInfl = [...incomeB].sort((a, b) => b.infl - a.infl);
  const allGroups = [...incomeB, ...ageB, ...tenureB, ...raceB, ...regionB];
  const top = [...allGroups].sort((a, b) => b.infl - a.infl), bottom = [...allGroups].sort((a, b) => a.infl - b.infl);
  p.band(`2. 장바구니 물가 (추정) : ${CY}년 지출 구성에 ${YEAR}년 품목별 물가 적용`);
  const byGas = [...allGroups].sort((a, b) => b.gasPart - a.gasPart);
  p.point(`장바구니 물가 상승률 : 전체 가구 ${g2(allBasket.infl)} : 소득 ${byInfl.map((b) => `${groupKo(b.group).replace(/\(.*\)/, "")} ${g2(b.infl)}`).join(", ")} : 분위 간 차이는 최대 ${g2(byInfl[0].infl - byInfl.at(-1).infl)}p`, [
    `차이의 대부분은 에너지 : 휘발유(가격 ${pct(itemInfl.GAS)})·공공요금(${pct(itemInfl.UTILS)})이 지출에서 차지하는 비중 ${incomeB.map((b) => `${groupKo(b.group).replace(/\(.*\)/, "")} ${one(b.energyShare)}%`).join(", ")}`,
    `상승률 높은 집단 : ${top.slice(0, 4).map((b) => `${groupKo(b.group)} ${g2(b.infl)}`).join(", ")} / 낮은 집단 : ${bottom.slice(0, 4).map((b) => `${groupKo(b.group)} ${g2(b.infl)}`).join(", ")}`,
    `휘발유 한 품목의 물가 기여도 : 전체 ${f2(allBasket.gasPart)}%p, 최대 ${groupKo(byGas[0].group)} ${f2(byGas[0].gasPart)}%p, 최소 ${groupKo(byGas.at(-1).group)} ${f2(byGas.at(-1).gasPart)}%p`,
  ]);
  const basketTable = (caption, list, kind) =>
    p.block(() =>
      p.table({
        caption,
        spans: [9, 4, 4, 4, 4, 3, 3, 3, 3, 3],
        head: [kind, `소비지출\n${yy(CY)}(달러)`, "물가\n상승률(%)", "휘발유\n기여(%p)", "에너지\n비중(%)", "내식\n비중(%)", "외식\n비중(%)", "주거비\n비중(%)", "오락\n비중(%)", "미용\n비중(%)"],
        fmts: [null, FMT.int, "0.00", "0.00", "0.0", "0.0", "0.0", "0.0", "0.0", "0.0"],
        rows: [allBasket, ...list].map((b) => [b === allBasket ? "전체 가구" : groupKo(b.group), b.base, b.infl, b.gasPart, b.energyShare, 100 * b.w.FOODHO, 100 * b.w.FOODAW, 100 * b.w.SHELTE, 100 * b.w.ENTRTA, 100 * b.w.PERSCA]),
        bold: [0],
        size: 9.5,
      }),
    );
  basketTable(`소득 5분위별 장바구니 물가와 지출 비중 (${CY}년 구성 기준)`, incomeB, "소득 5분위");
  basketTable(`가구주 연령별`, ageB, "가구주 연령");
  basketTable(`주거 점유·인종·지역별`, [...tenureB, ...raceB, ...regionB], "집단");
  p.block(() =>
    p.chartRow(
      [
        { kind: "col", title: `소득 5분위별 장바구니 물가 상승률 (%, YoY, 추정)`, fmt: "0.00", legend: false, min: 3, cats: incomeB.map((b) => groupKo(b.group).replace(/\(.*\)/, "")), series: [{ name: "장바구니 물가", values: incomeB.map((b) => r2(b.infl)), color: BLUE }] },
        { kind: "col", title: `가구주 연령별 장바구니 물가 상승률 (%, YoY, 추정)`, fmt: "0.00", legend: false, min: 3, labelSize: 8, cats: ageB.map((b) => groupKo(b.group).replace("세 미만", "세↓").replace("세 이상", "세↑")), series: [{ name: "장바구니 물가", values: ageB.map((b) => r2(b.infl)), color: BLUE }] },
      ],
      10,
    ),
  );

  // 3. 누가 쓰는가
  p.band(`3. ${YEAR}년에 크게 움직인 품목을 누가 쓰는가 (CE ${CY}년 가구당 지출)`);
  const q1 = incomeB[0], q5 = incomeB.at(-1);
  const topShare = (key) => (100 * whoVal(q5, key)) / incomeB.reduce((s, b) => s + whoVal(b, key), 0);
  const ratio = (key) => whoVal(q5, key) / whoVal(q1, key);
  const youngOld = (key) => `${groupKo(ageB[1].group)} ${money(whoVal(ageB[1], key))}달러 대 ${groupKo(ageB.at(-2).group)} ${money(whoVal(ageB.at(-2), key))}달러`;
  p.point(`늘어난 여가·뷰티·풀서비스 외식은 고소득층 지출 : 전체 지출 중 5분위 점유율 입장료·회비 ${one(topShare("FEESAD"))}%, 풀서비스 식당 ${one(topShare("full"))}%, 미용 서비스 ${one(topShare("PERSSE"))}%, 항공·대중교통 ${one(topShare("PUBTRA"))}%`, [
    `가격이 급등한 휘발유는 5분위 점유율 ${one(topShare("GAS"))}%로 상대적으로 고른 분포 : 5분위/1분위 배율 휘발유 ${one(ratio("GAS"))}배·내식 ${one(ratio("FOODHO"))}배 대 입장료·회비 ${one(ratio("FEESAD"))}배`,
    `연령 : 패스트푸드 ${youngOld("fast")}, 영상·음향 ${youngOld("TVAUDI")}, 입장료·회비는 ${groupKo([...ageB].sort((a, b) => b.a.FEESAD - a.a.FEESAD)[0].group)}가 ${money(Math.max(...ageB.map((b) => b.a.FEESAD)))}달러로 최대`,
    `인종 : 미용 서비스 흑인 ${money(raceB[1].a.PERSSE)}달러(백인 ${money(raceB[0].a.PERSSE)}달러), 항공·대중교통 아시아계 ${money(raceB[2].a.PUBTRA)}달러(백인 ${money(raceB[0].a.PUBTRA)}달러), 휘발유 히스패닉 ${money(ceVal({ [CY]: raceB[3].a }, "GAS"))}달러`,
  ]);
  const whoTable = (caption, list, kind, extra) =>
    p.block(() =>
      p.table({
        caption,
        spans: [7, ...WHO.map(() => 3)],
        head: [kind, ...WHO.map((w) => w[1])],
        fmts: [null, ...WHO.map(() => FMT.int)],
        rows: [...list.map((b) => [b === allBasket ? "전체 가구" : groupKo(b.group).replace(/\(.*\)/, ""), ...WHO.map(([key]) => whoVal(b, key))]), ...(extra ?? [])],
        bold: [0],
        size: 9,
      }),
    );
  whoTable(`소득 5분위별 가구당 연간 지출 (달러, ${CY}년)`, [allBasket, ...incomeB], "소득 5분위", [["5분위/1분위(배)", ...WHO.map(([key]) => r1(ratio(key)))], ["5분위 점유율(%)", ...WHO.map(([key]) => Math.round(topShare(key)))]]);
  whoTable(`가구주 연령별 가구당 연간 지출 (달러, ${CY}년)`, [allBasket, ...ageB], "가구주 연령");
  whoTable(`인종·히스패닉별 가구당 연간 지출 (달러, ${CY}년)`, [allBasket, ...raceB], "인종");
  p.block(() =>
    p.chartRow(
      [{ kind: "col", title: `품목별 전체 지출 중 소득 5분위 점유율 (%, 가구 수 비중은 20%)`, fmt: "0", legend: false, labelSize: 8.5, cats: WHO.map((w) => w[1].replace(/\n/g, "")), series: [{ name: "5분위 몫", values: WHO.map(([key]) => Math.round(topShare(key))), color: BLUE }] }],
      10,
    ),
  );

  // 4. 여건
  p.band(`4. 집단별 여건 : 고용·연체·자산`);
  const UN = [["LNS14000036", "20~24세", "연령"], ["LNS14000089", "25~34세", "연령"], ["LNS14000091", "35~44세", "연령"], ["LNS14000093", "45~54세", "연령"], ["LNS14024230", "55세 이상", "연령"], ["LNS14000003", "백인", "인종"], ["LNS14000006", "흑인", "인종"], ["LNS14032183", "아시아계", "인종"], ["LNS14000009", "히스패닉", "인종"], ["LNS14027659", "고졸 미만", "학력"], ["LNS14027660", "고졸", "학력"], ["LNS14027689", "전문대 등", "학력"], ["LNS14027662", "대졸 이상", "학력"]].map(([id, label, kind]) => ({ ...F(id), label, kind }));
  const unAll = F("UNRATE");
  const worse = [...UN].sort((a, b) => b.diff - a.diff), better = [...UN].sort((a, b) => a.diff - b.diff);
  const W = { b50: F("WFRBLB50107"), mid: F("WFRBLN40080"), up: F("WFRBLN09053"), top: F("WFRBLT01026") };
  const q = hhd?.byAge?.quarters.at(-1);
  const qPrev = q ? `${Number(q.slice(0, 4)) - 1}${q.slice(4)}` : null;
  p.point(`실업률(수준) ${one(unAll.before)}% → ${one(unAll.now)}% : 개선 ${better.slice(0, 3).map((s) => `${s.label} ${one(s.before)}% → ${one(s.now)}%`).join(", ")} / 악화 ${worse.slice(0, 3).map((s) => `${s.label} ${one(s.before)}% → ${one(s.now)}%`).join(", ")}`, [
    `순자산 증가율(1~3분기 평균, 순자산 계층별) : 상위 1% ${pct(W.top.yoy)}, 90~99% ${pct(W.up.yoy)}, 50~90% ${pct(W.mid.yoy)}, 하위 50% ${pct(W.b50.yoy)} : 순자산 증가액의 ${one((100 * (W.top.now - W.top.before + W.up.now - W.up.before)) / [W.top, W.up, W.mid, W.b50].reduce((s, x) => s + x.now - x.before, 0))}%가 상위 10% 몫`,
    q ? `심각한 연체(90일 이상) 전이율 ${f2(hhd.byAge.value("all", qPrev))}% → ${f2(hhd.byAge.value("all", q))}%(${q.replace("Q", "년 ")}분기) : 18~29세 ${f2(hhd.byAge.value("18-29", qPrev))}% → ${f2(hhd.byAge.value("18-29", q))}%로 전 연령 가운데 최고` : "",
    sceM?.delinquency ? `향후 3개월 최소 상환액을 못 낼 확률(설문 응답 평균) : 소득 5만 달러 미만 ${one(sceMonthAvg(sceM.delinquency["Income under 50k"], YEAR))}%, 5만~10만 달러 ${one(sceMonthAvg(sceM.delinquency["Income 50-100k"], YEAR - 1))}% → ${one(sceMonthAvg(sceM.delinquency["Income 50-100k"], YEAR))}%, 10만 달러 초과 ${one(sceMonthAvg(sceM.delinquency["Income Over 100k"], YEAR))}%` : "",
  ].filter(Boolean));
  p.block(() =>
    p.table({
      caption: `집단별 실업률 수준 (%, 1~${unAll.lastMo}월 평균)`,
      spans: [4, 8, 4, 4, 4, 4],
      head: ["구분", "집단", String(YEAR - 2), String(YEAR - 1), String(YEAR), "변화\n(%p)"],
      fmts: [null, null, "0.0", "0.0", "0.0", FMT.pp],
      rows: [["전체", "전체", unAll.before2, unAll.before, unAll.now, unAll.diff], ...UN.map((s) => [s.kind, s.label, s.before2, s.before, s.now, s.diff])],
      bold: [0],
      size: 9.5,
      chart: { kind: "bar", title: `실업률 변화 (%p, ${yy(YEAR - 1)} → ${yy(YEAR)})`, fmt: FMT.pp, legend: false, cats: worse.map((s) => s.label), series: [{ name: "변화", values: worse.map((s) => r2(s.diff)), color: BLUE }] },
    }),
  );
  if (q) {
    const ages = ["18-29", "30-39", "40-49", "50-59", "60-69", "70+", "all"];
    const qq = [`${Number(q.slice(0, 4)) - 2}${q.slice(4)}`, qPrev, q];
    const lab = (x) => `${yy(x.slice(0, 4))}.${x.slice(5)}Q`;
    p.block(() =>
      p.table({
        caption: `연령별 심각한 연체(90일 이상) 전이율 (잔액 대비 %, 4분기 누적) — 전체 대출 / 신용카드`,
        spans: [6, 4, 4, 4, 4, 4, 4, 5, 5],
        head: ["연령", ...qq.map((x) => `전체\n${lab(x)}`), ...qq.map((x) => `카드\n${lab(x)}`), "전체 변화\n(%p)", "카드 변화\n(%p)"],
        fmts: [null, "0.00", "0.00", "0.00", "0.00", "0.00", "0.00", '+0.00;"△"0.00', '+0.00;"△"0.00'],
        rows: ages.map((a) => [a === "all" ? "전체" : a === "70+" ? "70세 이상" : `${a.replace("-", "~")}세`, ...qq.map((x) => hhd.byAge.value(a, x)), ...qq.map((x) => hhd.cardByAge?.value(a, x)), hhd.byAge.value(a, q) - hhd.byAge.value(a, qPrev), (hhd.cardByAge?.value(a, q) ?? NaN) - (hhd.cardByAge?.value(a, qPrev) ?? NaN)]),
        bold: [ages.length - 1],
        size: 9.5,
      }),
    );
  }
  demoExtra(p);
  drivers(p, "demo", "9. " + DRIVER_TITLE);
  p.note(`1의 설문은 응답자가 답한 "지난 12개월 가계 월 지출 변화율"의 중앙값(4·8·12월 조사, 표는 4·8월 평균) : 금액 통계가 아닌 응답. 2의 장바구니 물가는 CE ${CY}년 집단별 지출 비중(현금 기부·보험·연금 납부 제외)에 CPI-U ${YEAR}년 1~${cpi.lastMo}월 상승률을 곱한 추정 : 집단마다 실제로 치르는 가격 차이와 ${YEAR}년 구성 변화는 반영하지 않음. 자가 가구의 주거비는 CE 의 실제 지출(이자·세금 등) 비중에 CPI 주거비 상승률을 적용. 3은 가구당 금액이라 가구원 수 차이 포함, 5분위 점유율 = 5분위 지출 ÷ 다섯 분위 지출 합. CE ${CY}년은 10·11월 면접분이 없어 표본이 작음. 5는 Numerator 가구 패널의 소매지출(뉴욕 연준 집계, 전년 동월비의 기간 평균) : 서비스 지출은 포함되지 않음. 6의 주당 임금은 전일제 임금근로자 중위값(분기, 비계절조정)이라 집단 구성 변화의 영향 포함. 7은 집단의 ${CY}년 지출 구성에 전국 품목별 PCE 명목 증가율을 곱한 값 : 집단별 실제 증가율이 아니라 품목 구성 차이만 반영. 8은 응답자 기준 비율(무응답 제외).`);
}
/** 인구특성별 보강 : 5 가구 패널 소매지출 · 6 임금·순자산 · 7 품목 구성 추정 · 8 생활비 부담 */
function demoExtra(p) {
  const groups = ehi.groups.filter((g) => EHI_KO[g]);
  const E = (sheet, g, y, list) => ehiAvg(sheet, g, y, list);
  const mv = (g) => `${EHI_KO[g][1].replace(/\(.*\)/, "")} ${pct(E(RETAIL_N, g, YEAR - 1))} → ${pct(E(RETAIL_N, g, YEAR))}`;
  const recent = EHI_MONTHS.slice(-3);
  p.band(`5. 집단별 소매지출 (관측) : 뉴욕 연준 가구 패널, ${YEAR}년 1~${EHI_MO}월`);
  p.point(`소득별 명목 소매지출 증가율 : ${["Low Income", "Middle Income", "High Income"].map(mv).join(", ")} : 고소득층일수록 확대, 저소득층은 둔화`, [
    `연령별 증가율 ${["25-34", "35-44", "45-54", "55+"].map(mv).join(", ")}`,
    `인종별 증가율 ${["White", "Black", "Hispanic", "AAPI"].map(mv).join(", ")}`,
    `물가를 뺀 실질 소매지출 증가율(${yy(YEAR)}) : ${["Low Income", "Middle Income", "High Income", "25-34", "55+"].map((g) => `${EHI_KO[g][1].replace(/\(.*\)/, "")} ${pct(E(RETAIL_R, g, YEAR))}`).join(", ")} : 명목 증가분이 대부분 가격`,
    `휘발유 지출 증가율(명목) 저소득 ${pct(E(GAS_N, "Low Income", YEAR))} 대 고소득 ${pct(E(GAS_N, "High Income", YEAR))} : 가격이 ${pct(C("SETB01"))} 오른 가운데 저소득층은 사용량을 더 줄인 것으로 해석`,
    `식음료 지출 증가율(명목) 저소득 ${pct(E(FOOD_N, "Low Income", YEAR - 1))} → ${pct(E(FOOD_N, "Low Income", YEAR))}, 고소득 ${pct(E(FOOD_N, "High Income", YEAR - 1))} → ${pct(E(FOOD_N, "High Income", YEAR))} : 저소득층 식료품 지출 둔화가 가장 큼`,
  ]);
  p.block(() =>
    p.table({
      caption: `집단별 소매지출 증가율 (%, YoY, 1~${EHI_MO}월 평균) — Numerator 가구 패널, 뉴욕 연준 집계`,
      spans: [4, 9, 4, 4, 4, 4, 4, 4, 3],
      head: ["구분", "집단", `소매 명목\n${yy(YEAR - 1)}`, `소매 명목\n${yy(YEAR)}`, "변화\n(%p)", `최근 3개월\n(${recent[0]}~${recent.at(-1)}월)`, `소매 실질\n${yy(YEAR)}`, `휘발유\n명목 ${yy(YEAR)}`, `식음료\n명목 ${yy(YEAR)}`],
      fmts: [null, null, FMT.one, FMT.one, FMT.pp, FMT.one, FMT.one, FMT.one, FMT.one],
      rows: groups.map((g) => [EHI_KO[g][0], EHI_KO[g][1], E(RETAIL_N, g, YEAR - 1), E(RETAIL_N, g, YEAR), E(RETAIL_N, g, YEAR) - E(RETAIL_N, g, YEAR - 1), E(RETAIL_N, g, YEAR, recent), E(RETAIL_R, g, YEAR), E(GAS_N, g, YEAR), E(FOOD_N, g, YEAR)]),
      size: 9.5,
    }),
  );
  p.block(() =>
    p.chartRow(
      [
        pairBar(`집단별 명목 소매지출 증가율 (%, YoY, 1~${EHI_MO}월)`, groups.slice(0, 13).map((g) => [EHI_KO[g][1].replace(/\(.*\)/, "").replace("아시아·태평양계", "아시아계"), E(RETAIL_N, g, YEAR - 1), E(RETAIL_N, g, YEAR)]), {
          labelSize: 7.5,
          series: [{ name: String(YEAR - 1), values: groups.slice(0, 13).map((g) => r1(E(RETAIL_N, g, YEAR - 1))), color: SKY }, { name: String(YEAR), values: groups.slice(0, 13).map((g) => r1(E(RETAIL_N, g, YEAR))), color: BLUE }],
        }),
      ],
      11,
    ),
  );

  // 6. 임금 · 순자산
  const all = earnOf("전체(중위)");
  p.band(`6. 집단별 소득·자산 여건 : 임금은 아래쪽이, 자산은 위쪽이 더 증가`);
  p.point(`전일제 주당 임금(중위) 상승률 ${pct(all.yoyPrev)} → ${pct(all.yoy)} : 하위 25%선 ${pct(earnOf("하위 25%선").yoy)} 대 상위 25%선 ${pct(earnOf("상위 25%선").yoy)}, 상위 10%선 ${pct(earnOf("상위 10%선").yoy)}`, [
    `임금 상승률 : 학력별 고졸 미만 ${pct(earnOf("고졸 미만").yoy)}, 대졸 이상 ${pct(earnOf("대졸 이상").yoy)} / 인종별 히스패닉 ${pct(earnOf("히스패닉").yoy)}, 흑인 ${pct(earnOf("흑인").yoy)} / 연령별 25~34세 ${pct(earnOf("25~34세").yoy)}, 55~64세 ${pct(earnOf("55~64세").yoy)}`,
    `순자산 증가율(${DQ.replace("Q", "년 ")}분기) : 소득 상위 1% ${pct(dfaOf("income", "pct99to100").now)}, 하위 20% ${pct(dfaOf("income", "pct00to20").now)} / 70세 이상 ${pct(dfaOf("age", "age70plus").now)}, 40세 미만 ${pct(dfaOf("age", "ageunder40").now)}`,
    `총자산 중 주식·펀드 비중 : 소득 상위 1% ${one(dfaOf("income", "pct99to100").equity)}%, 40~60% ${one(dfaOf("income", "pct40to60").equity)}%, 하위 20% ${one(dfaOf("income", "pct00to20").equity)}% — 주가 상승(S&P 500 ${pct(F("SP500").yoy)})의 수혜가 상위·고령층에 집중`,
  ]);
  p.block(() =>
    p.table({
      caption: `전일제 임금근로자 주당 임금 수준(달러)과 상승률(%, YoY) (1~${Math.ceil(all.lastMo / 3)}분기 평균)`,
      spans: [5, 8, 4, 4, 4, 4],
      head: ["구분", "집단", `주당 임금\n${yy(YEAR)}(달러)`, `${yy(YEAR - 1)}\n상승률(%)`, `${yy(YEAR)}\n상승률(%)`, "변화\n(%p)"],
      fmts: [null, null, FMT.int, FMT.one, FMT.one, FMT.pp],
      rows: EARN.map((s) => [s.kind, s.label, s.now, s.yoyPrev, s.yoy, s.yoy - s.yoyPrev]),
      bold: [0],
      size: 9.5,
      chart: (() => {
        const list = [...EARN].sort((a, b) => b.yoy - a.yoy);
        return { kind: "bar", title: `주당 임금 상승률 (%, YoY, ${yy(YEAR)})`, fmt: FMT.one, legend: false, labelSize: 8, cats: list.map((s) => s.label.replace("대학 중퇴·전문대", "전문대 등")), series: [{ name: "증가율", values: list.map((s) => r1(s.yoy)), color: BLUE }] };
      })(),
    }),
  );
  p.block(() =>
    p.table({
      caption: `집단별 가계 순자산 (연준 분배 금융계정, ${DQ.replace("Q", "년 ")}분기)`,
      spans: [5, 10, 5, 5, 5, 5, 5],
      head: ["구분", "집단", "순자산\n(조 달러)", `${yy(YEAR - 1)} 증가율\n(%, YoY)`, `${yy(YEAR)} 증가율\n(%, YoY)`, "변화\n(%p)", "총자산 중\n주식 비중(%)"],
      fmts: [null, null, "0.0", FMT.one, FMT.one, FMT.pp, "0.0"],
      rows: dfaRows.map((r) => [r.kindKo, r.label, r.level, r.before, r.now, r.now - r.before, r.equity]),
      size: 9.5,
    }),
  );

  // 7. 품목 구성 추정
  const compoList = [["all", "All consumer units"], ...pumd.chars.income5.map((g) => ["income5", g]), ...pumd.chars.age.map((g) => ["age", g]), ...Object.keys(RACE_KO).map((g) => ["race", g])].map(([c, g]) => compoOf(c, g)).filter(Boolean);
  const cAll = compoList[0], cInc = compoList.filter((c) => c.char === "income5");
  const lowMid = cInc[1], top = cInc.at(-1);
  p.band(`7. 품목 구성으로 본 집단별 증가 요인 (추정) : ${CY}년 지출 구성 × ${YEAR}년 품목별 증가율`);
  p.point(`지출 구성만으로 본 명목 증가율(추정)은 집단 간 ${g2(Math.min(...compoList.map((c) => c.now)))}~${g2(Math.max(...compoList.map((c) => c.now)))}로 비슷 : 달라지는 것은 증가의 내용`, [
    `${groupKo(lowMid.group)} : 휘발유 ${f2(lowMid.parts.gas)}%p·여가·여행 ${f2(lowMid.parts.leisure)}%p / ${groupKo(top.group)} : 휘발유 ${f2(top.parts.gas)}%p·여가·여행 ${f2(top.parts.leisure)}%p`,
    `저·중소득층은 피할 수 없는 지출(휘발유)이, 고소득층은 선택 지출(여가·여행, 뷰티·의류)이 증가분에서 더 큰 몫`,
  ]);
  p.block(() =>
    p.table({
      caption: `집단별 명목 지출 증가율 추정(%, YoY)과 품목군별 기여도(%p) (전체 ${g2(cAll.before)} → ${g2(cAll.now)})`,
      spans: [8, 4, 4, 4, 4, 4, 4, 4, 4],
      head: ["집단", `${yy(YEAR - 1)}\n증가율(%)`, `${yy(YEAR)}\n증가율(%)`, ...COMPO_PARTS.slice(0, 6).map(([, label]) => `${label.split("·")[0]}\n(%p)`)],
      fmts: [null, "0.00", "0.00", ...COMPO_PARTS.slice(0, 6).map(() => "0.00")],
      rows: compoList.map((c) => [c.char === "all" ? "전체 가구" : groupKo(c.group), c.before, c.now, ...COMPO_PARTS.slice(0, 6).map(([k]) => c.parts[k])]),
      bold: [0],
      size: 9.5,
    }),
  );
  p.block(() =>
    p.chartRow(
      [
        { kind: "col", title: `소득 5분위별 증가 기여도 (%p) : 휘발유와 여가·여행`, fmt: "0.00", legend: true, cats: cInc.map((c) => groupKo(c.group).replace(/\(.*\)/, "")), series: [{ name: "휘발유", values: cInc.map((c) => r2(c.parts.gas)), color: ORANGE }, { name: "여가·여행", values: cInc.map((c) => r2(c.parts.leisure)), color: BLUE }] },
        (() => {
          const ages = compoList.filter((c) => c.char === "age");
          return { kind: "col", title: `가구주 연령별 증가 기여도 (%p) : 여가·여행과 의료`, fmt: "0.00", legend: true, labelSize: 8, cats: ages.map((c) => groupKo(c.group).replace("세 미만", "세↓").replace("세 이상", "세↑")), series: [{ name: "여가·여행", values: ages.map((c) => r2(c.parts.leisure)), color: BLUE }, { name: "의료", values: ages.map((c) => r2(c.parts.health)), color: GREEN }] };
        })(),
      ],
      11,
    ),
  );

  // 8. 생활비 부담
  if (htRows.length) {
    const earlyTotal = htopsEarly?.rows.find((r) => r.section === "Total");
    p.band(`8. 생활비 부담 (관측) : 센서스국 가계 동향 조사, ${YEAR}년 11월`);
    p.point(`지난 두 달 통상 생활비를 치르기 다소·매우 어려웠다는 응답 비율 ${one(htTotal.hard)}%${earlyTotal ? `(3월 ${one(earlyTotal.hard)}%)` : ""} : 가구소득 ${htOf("3.5만 달러 미만").label} ${one(htOf("3.5만 달러 미만").hard)}% 대 ${htOf("15만 달러 이상").label} ${one(htOf("15만 달러 이상").hard)}%`, [
      `응답 비율 : 인종별 흑인 ${one(htOf("흑인").hard)}%, 히스패닉 ${one(htOf("히스패닉").hard)}%, 백인 ${one(htOf("백인").hard)}%, 아시아계 ${one(htOf("아시아계").hard)}% / 연령별 35~49세 ${one(htOf("35~49세").hard)}%, 65세 이상 ${one(htOf("65세 이상").hard)}%`,
      `자녀 있는 가구 ${one(htOf("자녀 있음").hard)}%, 대졸 이상 ${one(htOf("대졸 이상").hard)}% 대 고졸 이하 ${one(htOf("고졸 이하").hard)}%`,
    ]);
    const sorted = [...htRows].sort((a, b) => b.hard - a.hard);
    p.block(() =>
      p.table({
        caption: `집단별 생활비 부담 응답 비율 (%, 무응답 제외)`,
        spans: [5, 9, 4, 4],
        head: ["구분", "집단", "다소·매우\n어려움(%)", "매우\n어려움(%)"],
        fmts: [null, null, "0.0", "0.0"],
        rows: [["전체", "전체", htTotal.hard, htTotal.very], ...htRows.map((r) => [r.kind, r.label, r.hard, r.very])],
        bold: [0],
        size: 9.5,
        chart: { kind: "bar", title: `"다소·매우 어려움" 응답 비율 (%)`, fmt: "0.0", legend: false, labelSize: 8, cats: sorted.map((r) => r.label.replace("대학 중퇴·전문대", "전문대 등").replace(" 달러", "달러")), series: [{ name: "응답 비율", values: sorted.map((r) => r1(r.hard)), color: BLUE }] },
      }),
    );
  }
}
function sceMonthAvg(series, y) {
  const vals = Object.entries(series ?? {}).filter(([w]) => w.startsWith(String(y))).map(([, v]) => v);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : NaN;
}

// ════════ 원자료 시트 ════════
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function colName(n) {
  let s = "";
  for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}
const HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`;
const ONE = styles.get({ sz: 11, h: "right", fmt: '#,##0.0;"△"#,##0.0' });
const TWO = styles.get({ sz: 11, h: "right", fmt: '#,##0.00;"△"#,##0.00' });
/** 표 한 장짜리 시트 — rows 의 칸: 글 · 수 · [수, 서식 번호] · { bold: 글 } */
function gridSheet({ name, color, title, head, rows, widths, freeze = 1, numStyle = ONE }) {
  const cell = (ref, v) => {
    if (v === undefined || v === null || v === "" || (typeof v === "number" && !Number.isFinite(v))) return "";
    if (Array.isArray(v)) return Number.isFinite(v[0]) ? `<c r="${ref}" s="${v[1]}"><v>${v[0]}</v></c>` : "";
    if (typeof v === "number") return `<c r="${ref}" s="${numStyle}"><v>${v}</v></c>`;
    const bold = typeof v === "object";
    return `<c r="${ref}" t="inlineStr"${bold ? ' s="1"' : ""}><is><t xml:space="preserve">${esc(bold ? v.bold : v)}</t></is></c>`;
  };
  const body = [
    `<row r="1"><c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">${esc(title)}</t></is></c></row>`,
    `<row r="2">${head.map((h, i) => `<c r="${colName(i)}2" t="inlineStr" s="1"><is><t xml:space="preserve">${esc(h)}</t></is></c>`).join("")}</row>`,
    ...rows.map((cells, at) => `<row r="${at + 3}">${cells.map((v, i) => cell(`${colName(i)}${at + 3}`, v)).join("")}</row>`),
  ].join("");
  const cols = `<cols>${head.map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="${widths[i] ?? widths.at(-1)}" customWidth="1"/>`).join("")}</cols>`;
  const view = `<sheetViews><sheetView workbookViewId="0"><pane xSplit="${freeze}" ySplit="2" topLeftCell="${colName(freeze)}3" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>`;
  return { name, xml: `${HEAD}<sheetPr><tabColor rgb="${color}"/></sheetPr>${view}${cols}<sheetData>${body}</sheetData><autoFilter ref="A2:${colName(head.length - 1)}${rows.length + 2}"/></worksheet>`, charts: [] };
}
const INT = 2; // 천 단위 쉼표(기본 서식 2번)
const raw = [];

// PCE 품목별 — 본표 전 줄
{
  const months = bea.months.filter((p) => p >= `${YEAR - 2}M01`);
  raw.push(
    gridSheet({
      name: "PCE_품목별_2026", color: TAB.pce, freeze: 5,
      title: `BEA 개인소비지출(PCE) 품목별 — 명목(표 2.4.5U)·물가(표 2.4.4U), 월간 계절조정 연율. 증가율은 1~${MO}월 평균의 전년 동기비(%). 오른쪽 달별 값은 명목 금액(백만 달러, 연율)`,
      head: ["줄", "단계", "항목(영문)", "항목(국문)", "계열코드", `${NOW} 금액(십억 달러)`, "PCE 내 비중(%)", `${yy(YEAR - 5)}→${yy(YEAR - 1)} 연평균 증가율(%)`, `${YEAR - 1}년 연간 증가율(%)`, `${PREV} 증가율(%)`, `${NOW} 증가율(%)`, "증가율 변화(%p)", `물가 상승률 ${PREV}(%)`, `물가 상승률 ${NOW}(%)`, `실질 증가율 ${NOW}(%)`, `상반기 증가율(%)`, `최근 3개월 증가율(%)`, `기여도(%p)`, ...months],
      widths: [5, 5, 52, 40, 11, 13, 9, 13, 11, 11, 11, 10, 11, 11, 11, 10, 11, 10, 12],
      rows: bea.main.map((r) => {
        const s = S(r.code);
        const pad = "  ".repeat(r.depth);
        const text = r.depth === 0 ? (t) => ({ bold: t }) : (t) => t;
        return [[r.line, 0], [r.depth, 0], text(pad + r.label), text(PCE_KO[r.label] ? pad + PCE_KO[r.label] : ""), r.code, s.level, [s.share, TWO], s.trend, s.a25, s.g25, s.g26, s.d, s.price25, s.price, s.real, s.h1, s.m3, [s.contrib, TWO], ...months.map((m) => [bea.M.get(r.code)?.get(m), INT])];
      }),
    }),
  );
}
// 세부 품목 순위
raw.push(
  gridSheet({
    name: "PCE_세부품목_순위", color: TAB.pce, freeze: 2,
    title: `세부 품목 순위 — 본표 가장 아래 단계 품목(식품은 묶음) 가운데 연율 ${MIN_LEVEL}0억 달러 이상 ${candidates.length}개, 증가율 변화가 큰 순`,
    head: ["순위", "항목(국문)", "항목(영문)", "계열코드", `${NOW} 금액(십억 달러)`, `${PREV} 증가율(%)`, `${NOW} 증가율(%)`, "증가율 변화(%p)", `물가 상승률 ${NOW}(%)`, `실질 증가율 ${NOW}(%)`, `최근 3개월 증가율(%)`, `기여도(%p)`],
    widths: [6, 40, 52, 11, 13, 11, 11, 10, 11, 11, 11, 10],
    rows: byAccel.map((s, i) => [[i + 1, 0], s.ko, s.label, s.code, s.level, s.g25, s.g26, s.d, s.price, s.real, s.m3, [s.contrib, TWO]]),
  }),
);
// 소비환경 — BEA 소득 + FRED 월간
{
  const from = `${YEAR - 2}-01`;
  const months = [...new Set([...bea.months.map((m) => m.replace("M", "-")), ...Object.values(fred.raw.series).flatMap((s) => Object.keys(s.obs))])].filter((m) => m >= from).sort();
  const beaRows = [["A065RC", "개인소득", "백만 달러(연율)"], ["A034RC", "임금·급여", "백만 달러(연율)"], ["A577RC", "이전소득", "백만 달러(연율)"], ["W055RC", "개인 세금", "백만 달러(연율)"], ["A067RC", "가처분소득", "백만 달러(연율)"], ["A067RX", "실질 가처분소득", "백만 달러(연쇄 2017년)"], ["DPCERC", "개인소비지출(명목)", "백만 달러(연율)"], ["DPCERX", "실질 개인소비지출", "백만 달러(연쇄 2017년)"], ["DPCERG", "PCE 물가지수", "2017=100"], ["A072RC", "개인 저축률", "%"], ["B069RC", "개인 이자 지급", "백만 달러(연율)"]];
  raw.push(
    gridSheet({
      name: "환경지표_월간", color: TAB.env, freeze: 5, numStyle: TWO,
      title: `소비환경 지표 월간 — BEA 개인소득·지출(표 2.6) · FRED(받은 때 ${fred.fetchedAt.slice(0, 10)}). 분기 계열은 분기 첫 달 칸에 값`,
      head: ["묶음", "지표", "단위", "출처", "계열코드", ...months],
      widths: [10, 34, 20, 8, 16, 11],
      rows: [
        ...beaRows.map(([code, name, unit]) => ["소득·지출", name, unit, "BEA", code, ...months.map((m) => bea.M.get(code)?.get(m.replace("-", "M")))]),
        ...Object.entries(fred.raw.series).map(([id, s]) => [s.group, s.name, s.unit, "FRED", id, ...months.map((m) => s.obs[m])]),
      ],
    }),
  );
}
// CPI 품목별
{
  const list = [...cpi.items.values()].filter((i) => cpi.data.has(i.code)).sort((a, b) => a.sort - b.sort);
  const months = Array.from({ length: cpi.lastMo }, (_, i) => i + 1);
  raw.push(
    gridSheet({
      name: "CPI_품목별_2026", color: TAB.cpi, freeze: 4,
      title: `BLS 소비자물가지수(CPI-U, 미국 도시 평균, 비계절조정) — 1~${cpi.lastMo}월 평균의 전년 동기비(%). ${CPI_NOTE}. 오른쪽은 ${YEAR}년 달별 전년 동월비(%)`,
      head: ["단계", "항목(영문)", "항목(국문)", "품목코드", `${yy(YEAR - 1)}.1~${cpi.lastMo}월 상승률(%)`, `${yy(YEAR)}.1~${cpi.lastMo}월 상승률(%)`, "상승률 변화(%p)", ...months.map((m) => `${YEAR}-${String(m).padStart(2, "0")}`)],
      widths: [5, 52, 40, 10, 12, 12, 10, 10],
      rows: list.map((i) => [[i.level, 0], "  ".repeat(i.level) + i.name, CPI_KO[i.name] ? "  ".repeat(i.level) + CPI_KO[i.name] : "", i.code, C(i.code, YEAR - 1), C(i.code), C(i.code) - C(i.code, YEAR - 1), ...months.map((m) => growth(cpi.monthly(i.code, YEAR - 1, m), cpi.monthly(i.code, YEAR, m)))]),
    }),
  );
}
// 뉴욕 연준 설문
{
  const rows = [];
  const add = (topic, item, table) => {
    for (const g of sce.groups) if (table?.[g]) rows.push([topic, item, sce.kind[g], sce.ko[g], ...sce.waves.map((w) => table[g][w])]);
  };
  add("지난 12개월 가계지출 변화율(%, 중앙값)", "", sce.pastChange);
  add("향후 12개월 가계지출 변화 기대(%, 중앙값)", "", sce.expected);
  add("지난 4개월 큰 지출 경험 가구(%)", "전체", sce.largeAny);
  for (const [it, table] of Object.entries(sce.largeItem)) add("지난 4개월 큰 지출 경험 가구(%)", sce.itemKo[it] ?? it, table);
  for (const [it, table] of Object.entries(sce.expectedCat)) add("향후 12개월 지출 변화 기대(%, 품목별)", sce.itemKo[it] ?? it, table);
  for (const [it, table] of Object.entries(sce.needs)) add("향후 12개월 지출 변화 기대(%)", sce.itemKo[it] ?? it, table);
  raw.push(gridSheet({ name: "설문_가계지출_뉴욕연준", color: TAB.env, freeze: 4, title: `뉴욕 연준 소비자기대조사(SCE) 가계지출 설문 — 4·8·12월 조사, 집단별. 출처 : newyorkfed.org/microeconomics/sce/household-spending`, head: ["주제", "품목", "구분", "집단", ...sce.waves], widths: [40, 14, 10, 18, 9], rows }));
}
// 집단별 장바구니
{
  const list = [allBasket, ...incomeB, ...ageB, ...tenureB, ...raceB, ...regionB, ...baskets("generation"), ...baskets("lifestage")];
  const charKo = { all: "전체", income5: "소득 5분위", age: "가구주 연령", tenure: "주거 점유", race: "인종·히스패닉", region: "지역", generation: "세대", lifestage: "가구 유형" };
  raw.push(
    gridSheet({
      name: "집단별_장바구니_추정", color: TAB.ce, freeze: 2, numStyle: TWO,
      title: `집단별 장바구니 물가(추정) — CE ${CY}년 지출 비중(%) × CPI-U ${YEAR}년 1~${cpi.lastMo}월 상승률. 둘째 줄부터 집단, 맨 아래 줄은 품목별 물가 상승률(%)`,
      head: ["구분", "집단", `소비지출 ${CY}(달러)`, "세전소득(달러)", "장바구니 물가 상승률(%)", "휘발유 기여(%p)", ...BASKET.map((b) => `${b[1]} 비중(%)`), ...WHO.map((w) => `${w[1].replace(/\n/g, "")} (달러)`), "화장품·향수·목욕용품 (달러)"],
      widths: [14, 30, 14, 14, 14, 14, 12],
      rows: [
        ...list.map((b) => [charKo[b.char], b.char === "all" ? "전체 가구" : (groupKo(b.group) === b.group ? (GROUP_KO[b.group] ?? b.group) : groupKo(b.group)), [b.base, INT], [b.income, INT], b.infl, b.gasPart, ...BASKET.map(([code]) => 100 * b.w[code]), ...WHO.map(([key]) => [whoVal(b, key), INT]), [b.cosmetics, INT]]),
        [{ bold: "품목별 물가 상승률(%)" }, BASKET.map((b) => b[2].join("+")).join(" / "), "", "", C("SA0"), "", ...BASKET.map(([code]) => itemInfl[code])],
      ],
    }),
  );
}
// 뉴욕 연준 EHI — 집단별 소매지출 월간
{
  const months = ehi.months.filter((m) => m >= `${YEAR - 2}-01`);
  const SHEETS = [[RETAIL_N, "소매지출(명목)"], [RETAIL_R, "소매지출(실질)"], [GAS_N, "휘발유 지출(명목)"], [FOOD_N, "식음료 지출(명목)"], [FOOD_R, "식음료 지출(실질)"]];
  raw.push(
    gridSheet({
      name: "집단별_소매지출_뉴욕연준", color: TAB.env, freeze: 3,
      title: `뉴욕 연준 경제 이질성 지표(EHI) — 집단별 소매지출 전년 동월비(%), Numerator 가구 패널. 출처 : newyorkfed.org/research/economic-heterogeneity-indicators (최근 ${ehi.last})`,
      head: ["지표", "구분", "집단", ...months],
      widths: [20, 9, 26, 9],
      rows: SHEETS.flatMap(([sheet, label]) => ehi.groups.filter((g) => EHI_KO[g]).map((g) => [label, EHI_KO[g][0], EHI_KO[g][1], ...months.map((m) => ehi.yoy(sheet, g, m))])),
    }),
  );
}
// 집단별 임금 · 순자산 · 구성 추정 · 생활비 부담
raw.push(
  gridSheet({
    name: "집단별_임금_순자산_부담", color: TAB.env, freeze: 3, numStyle: TWO,
    title: `집단별 여건 — 주당 임금(BLS, FRED) · 순자산(연준 분배 금융계정 ${DQ}) · 품목 구성 추정(CE ${CY}년 × PCE ${YEAR}년) · 생활비 부담(센서스국 가계 동향 조사 ${YEAR}년 11월)`,
    head: ["자료", "구분", "집단", "수준(임금 달러 · 순자산 조 달러 · 지출 달러 · 응답 비율 %)", `${YEAR - 1}년 증가율(%, YoY)`, `${YEAR}년 증가율(%, YoY)`, "비고"],
    widths: [30, 12, 30, 14, 12, 12, 60],
    rows: [
      ...EARN.map((s) => ["전일제 주당 임금(달러, 증가율은 YoY)", s.kind, s.label, s.now, s.yoyPrev, s.yoy, `FRED ${s.id} · 1~${s.lastMo}월 발표분 평균`]),
      ...dfaRows.map((r) => ["가계 순자산(조 달러, 증가율은 YoY)", r.kindKo, r.label, r.level, r.before, r.now, `주식·펀드 비중 ${r.equity.toFixed(1)}%`]),
      ...["all", "income5", "age", "race", "generation", "tenure", "education", "region"].flatMap((char) => pumd.chars[char].map((g) => compoOf(char, g)).filter(Boolean).map((c) => ["품목 구성으로 본 명목 증가율 추정(%)", char, c.char === "all" ? "전체 가구" : groupKo(c.group), c.base, c.before, c.now, COMPO_PARTS.map(([k, label]) => `${label} ${c.parts[k].toFixed(2)}`).join(" · ")])),
      ...htRows.map((r) => ["생활비 부담 응답 비율(%)", r.kind, r.label, r.hard, "", "", `매우 어려움 ${r.very.toFixed(1)}%`]),
    ],
  }),
);
// 안내
const guideLines = [
  [`美 소비 ${YEAR}년 분석 — 소비환경 · 품목별 · 인구특성별 명목 소비 변화 (식생활 · 뷰티 · 여가 중심)`, true],
  [`만든 날 ${new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)} · 대상 기간 ${YEAR}년 1~${MO}월(PCE 최근 발표분) · 만든 스크립트 scripts/us-consumption-2026.mjs`],
  [""],
  ["탭 색 : 빨강 = 분석(A4 세로 인쇄용) · 파랑 = PCE(BEA) · 보라 = CPI(BLS) · 주황 = 소비환경 지표·설문 · 초록 = 가계지출조사(CE) 집단별 추정 · 회색 = 안내", false],
  [""],
  ["1. 읽는 법", true],
  [`· 증가율은 따로 적지 않으면 ${YEAR}년 1~${MO}월 평균의 전년 동기비(%, YoY), 명목(경상가격) 기준. "변화(%p)"는 ${YEAR - 1}년 같은 기간 증가율과의 차이 — ${YEAR}년에 달라진 정도.`],
  ["· 물가는 품목별 PCE 물가지수(또는 CPI) 상승률, 실질 = (1+명목 증가율) ÷ (1+물가 상승률) − 1. 명목 증가가 가격 때문인지 물량 때문인지 읽는 용도."],
  ["· 감소는 △ 로 표기."],
  [""],
  ["2. 자료", true],
  [`· PCE : 美 경제분석국(BEA) 국민소득생산계정 공개 일괄 파일(${bea.source}/) — 표 2.4.5U(품목별 명목) · 2.4.4U(품목별 물가) · 2.6(월간 개인소득). 월간은 계절조정 연율.`],
  [`· CPI : 美 노동통계국(BLS) CPI-U 원자료(us_consumption/cpi, 사용자가 받아 둔 파일) — 미국 도시 평균, 비계절조정. ${CPI_NOTE}.`],
  [`· 고용 · 금리 · 신용 · 심리 · 자산 · 소매판매 : 세인트루이스 연준 FRED(fredgraph.csv, 받은 때 ${fred.fetchedAt.slice(0, 10)}) — 원출처는 BLS · 연준 · 미시간대 · S&P · 센서스국.`],
  ["· 가계지출 설문 : 뉴욕 연준 소비자기대조사(SCE) Household Spending Survey(4 · 8 · 12월) · SCE 월간. 연체 : 뉴욕 연준 Quarterly Report on Household Debt and Credit."],
  ["· 집단별 소매지출 : 뉴욕 연준 Economic Heterogeneity Indicators(Numerator 가구 패널). 집단별 순자산 : 연준 Distributional Financial Accounts. 집단별 주당 임금 : BLS CPS(FRED). 생활비 부담 : 센서스국 Household Trends and Outlook Pulse Survey."],
  ["· % 표기 : 분석 시트 문장에서 +/△ 부호가 붙은 %는 전년 동기 대비 증감률(YoY), 부호 없는 %는 비중 · 비율 · 수준(저축률 · 실업률 · 금리 · 점유율 · 응답 비율). 표와 그래프는 머리글 · 제목에 증가율 / 상승률 / 비중 / 비율을 적었다. %p 는 증가율끼리의 차이나 기여도."],
  ["· 변화 요인 : us_consumption/research_2026.json — 외부 기관·업계 자료에서 수치를 원문으로 확인한 것만 실었다. 출처는 참고자료 시트."],
  [`· 가계지출조사(CE) : BLS 공개 마이크로데이터 집계(us_consumption/ce_pumd_tables.json) ${CY}년 — 집단별 지출 구성.`],
  [""],
  ["3. 한계 (보고서에 옮길 때 함께 적을 것)", true],
  [`· 가계지출조사는 ${CY}년까지만 발표됐다(${YEAR}년 연간 자료는 ${YEAR + 1}년 하반기 발표). 그래서 ${YEAR}년의 집단별 "실제 지출"은 이 파일에 없다.`],
  ["· 분석_인구특성별의 1(설문)은 응답자가 답한 지출 변화율의 중앙값이고, 2(장바구니 물가)는 지난해 지출 구성에 올해 품목별 물가를 곱한 추정이다 — 집단이 올해 실제로 얼마를 썼는지가 아니다."],
  ["· BEA 는 월간 PCE 의 식품 세부 품목을 소매판매 묶음으로 추계한다 — 같은 묶음 안의 품목(쇠고기 · 돼지고기 · 가금 등)은 명목 증가율이 거의 같게 나온다. 품목별 차이는 CPI 가격으로 봤다."],
  ["· 화장품은 PCE · CPI 모두 \"화장품 · 향수 · 목욕 · 네일 제품\" 한 묶음까지만 발표된다(스킨케어 · 색조 구분 없음)."],
  [`· 월간 PCE 는 뒤에 수정된다(특히 최근 석 달, 해마다 9월의 연간 개정). ${YEAR}년 수치는 잠정치다.`],
  ["· 변화 요인은 외부 자료가 지목한 배경을 같은 방향의 수치와 짝지은 것이다. 요인별 기여 크기를 계량한 것은 아니다. 업계 통계와 BEA 수치가 어긋나는 품목(레저용 보트 · 복권 · 미용실)은 해당 시트에 적어 두었다."],
  ["· 뉴욕 연준 가구 패널은 소매(재화) 지출만 잡는다 — 여가 · 미용 서비스 같은 서비스 지출의 집단별 2026년 값은 여전히 없다. 카드 자료(뱅크오브아메리카)는 하반기에 저소득층 지출 증가율이 더 높다고 보고해 패널과 결이 다르다(인구특성별 9)."],
  [""],
  ["4. 다시 만들기", true],
  ["· node scripts/us-2026-fetch.mjs  (FRED · 뉴욕 연준 자료를 us_consumption/env2026/ 에 다시 받는다)"],
  ["· node scripts/us-consumption-2026.mjs  (BEA 파일을 받아 이 엑셀을 다시 쓴다 — 엑셀에서 열려 있으면 …_새로만든것.xlsx 로 저장)"],
];
const guide = {
  name: "안내",
  xml: `${HEAD}<sheetPr><tabColor rgb="${TAB.guide}"/></sheetPr><cols><col min="1" max="1" width="175" customWidth="1"/></cols><sheetData>${guideLines.map(([text, bold], i) => `<row r="${i + 1}">${text ? `<c r="A${i + 1}" t="inlineStr"${bold ? ' s="1"' : ""}><is><t xml:space="preserve">${esc(text)}</t></is></c>` : ""}</row>`).join("")}</sheetData></worksheet>`,
  charts: [],
};

// ════════ 엑셀 쓰기 ════════
// 참고자료 — 요인 단락의 [번호]
const refSheetData = research
  ? gridSheet({
      name: "참고자료", color: TAB.guide, freeze: 1,
      title: `변화 요인의 출처 — 분석 시트의 [번호]. 수집일 ${research.about.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? ""}. 수치는 원문 페이지에서 확인한 것만 인용(비고에 "2차 인용"이 있으면 원 기관이 아닌 매체가 옮긴 수치)`,
      head: ["번호", "기관·매체", "제목", "날짜", "주소", "비고", "인용한 시트"],
      widths: [6, 30, 70, 12, 80, 50, 40],
      rows: refOrder.map((key, i) => {
        const s = research.sources[key];
        return [[i + 1, 0], s.publisher, s.title, s.date, s.url, s.note ?? "", [...(refSheets.get(key) ?? [])].join(", ")];
      }),
    })
  : null;
const tabXml = `<tabColor rgb="${TAB.analysis}"/>`;
const sheets = [
  ...pages.map((p) => ({ name: p.name, xml: p.xml(tabXml), drawing: p.charts.length ? p.drawingXml() : undefined, charts: p.charts.map((c) => c.xml), printArea: p.printArea })),
  { name: DATA_SHEET, xml: data.xml(`<sheetPr>${tabXml}</sheetPr>`), charts: [] },
  guide,
  ...(refSheetData ? [refSheetData] : []),
  ...raw,
];
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const relsXml = (list) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join("")}</Relationships>`;
const overrides = [];
const files = {};
let chartCount = 0;
sheets.forEach((sheet, i) => {
  files[`xl/worksheets/sheet${i + 1}.xml`] = sheet.xml;
  overrides.push(`<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
  if (!sheet.drawing) return;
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
Object.assign(files, {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${overrides.join("")}</Types>`,
  "_rels/.rels": relsXml([["rId1", "officeDocument", "xl/workbook.xml"]]),
  "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${sheets.map((sheet, i) => `<sheet name="${esc(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${printAreas ? `<definedNames>${printAreas}</definedNames>` : ""}</workbook>`,
  "xl/_rels/workbook.xml.rels": relsXml([...sheets.map((_, i) => [`rId${i + 1}`, "worksheet", `worksheets/sheet${i + 1}.xml`]), [`rId${sheets.length + 1}`, "styles", "styles.xml"]]),
  "xl/styles.xml": styles.xml(),
});
mkdirSync(path.dirname(OUT), { recursive: true });
const bytes = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
let written = OUT;
try {
  writeFileSync(OUT, bytes);
} catch (error) {
  if (error.code !== "EBUSY" && error.code !== "EPERM") throw error;
  written = OUT.replace(/\.xlsx$/, "_새로만든것.xlsx");
  writeFileSync(written, bytes);
  console.error(`⚠ ${path.basename(OUT)} 이 열려 있어 덮어쓰지 못했다 — ${path.basename(written)} 로 저장했다.`);
}
for (const p of pages) console.error(`${p.name.padEnd(14)} ${p.rows.length}줄 · 쪽 ${p.breaks.length + 1} · 그래프 ${p.charts.length} · 쪽 높이 ${[...p.pageHeights, Math.round(p.used)].join("/")}pt`);
console.error(`PCE ${bea.lastM} · CPI ${YEAR}M${cpi.lastMo} · CE ${CY} · 세부 품목 후보 ${candidates.length}개`);
if (process.argv.includes("--text")) {
  // 문장 확인용 — 분석 시트의 글을 그대로 찍는다
  for (const p of pages) {
    console.log(`\n━━━ ${p.name}`);
    for (const row of p.rows) for (const c of row.cells) {
      const m = c.match(/<t xml:space="preserve">([\s\S]*?)<\/t>/);
      if (m && /^(■|·|주 :|※|\d\.)/.test(m[1])) console.log(m[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
    }
  }
}
console.error(`→ ${written}`);
