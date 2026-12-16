// 美 소비 분석 시트 — 최근 5년판(시작 연도를 늦춘 판: node scripts/us-consumption.mjs --from 2021 --out …)
//
// 2017년부터의 판(us-analysis.mjs)과 지면 도구는 같고, 내용은 따로 쓴다 — 기간이 달라지면 결론이 달라지기 때문이다
// (2017→2025 는 "내식 중심 이동", 2021→2025 는 외식이 더 빨리 늘었다). 사용자 지시(2026-12-11): 식품(가공식품별 · 외식별)과
// 화장품(종류별)을 소득 · 인종 · 가구 구성 · 세대별로 자세히.
//
// 문장은 되도록 자료에서 순위를 매겨 만든다(가장 많이 늘어난 품목 등) — 자료가 바뀌어도 틀린 말이 남지 않게.
// 품목 묶음과 2023년 분류 개편을 잇는 방법은 us-ce-cats.mjs.
import { Styles, Page, ChartData, FMT, money, one, pct, pp, growth, cagr, BLUE, ORANGE, SKY, GREEN, PAGE_PT, DATA_SHEET, CE_ITEMS, SHARE_COLS, GROUP_KO, STRUCT_KO } from "./us-analysis.mjs";
import { FOOD_CATS, AWAY_CATS, BEAUTY_CATS, catValue, checkCats } from "./us-ce-cats.mjs";

const PINK = "E6007E";
const RACE_KO = { "White, not Hispanic": "백인(비히스패닉)", "Black, not Hispanic": "흑인", "Asian, not Hispanic": "아시아계", "Hispanic or Latino": "히스패닉", "Other races, not Hispanic": "기타 인종" };
const INCOME_KO = { "Lowest 20 percent": "1분위(하위 20%)", "Second 20 percent": "2분위", "Third 20 percent": "3분위", "Fourth 20 percent": "4분위", "Highest 20 percent": "5분위(상위 20%)" };
const GEN_KO = { "Born 1945 or earlier": "~1945년생", "Born 1946-1964": "베이비붐(1946~64)", "Born 1965-1980": "X세대(1965~80)", "Born 1981-1996": "밀레니얼(1981~96)", "Born 1997 or later": "Z세대(1997~)" };
const labelOf = (group) => RACE_KO[group] ?? INCOME_KO[group] ?? GEN_KO[group] ?? STRUCT_KO[group] ?? GROUP_KO[group] ?? group;

/** 가구 특성 표의 가공식품 칸 — [머리글, 묶음 키들] */
const FOOD_COLS = [
  ["곡물\n가공", ["cereal"]], ["베이\n커리", ["bread", "cookie", "cake"]], ["가공육", ["procmeat"]], ["가공\n유제품", ["cheese", "icecream", "otherdairy"]], ["냉동\n식품", ["frozen"]],
  ["스낵·\n견과", ["snack"]], ["즉석·\n조리", ["prepared"]], ["캔디·\n당류", ["sweets"]], ["탄산\n음료", ["soda"]], ["커피·\n차", ["coffee"]],
];
const PCE_FOOD = [
  ["DFXARC", "가정 내 식품·음료", true], ["DCBPRC", "  곡물·베이커리"], ["DMAPRC", "  육류·가금류"], ["DFISRC", "  어류·해산물"], ["DMDERC", "  우유·유제품·달걀"], ["DFATRC", "  유지류"], ["DFAVRC", "  신선 과일·채소"], ["DPFVRC", "  가공 과일·채소"],
  ["DSWERC", "  설탕·과자류"], ["DOFDRC", "  기타 식품(달리 분류되지 않은 식품)"], ["DNBVRC", "  비알코올 음료"], ["DAOPRC", "  주류(가정 내)"],
];
const PCE_AWAY = [["DFSERC", "외식(음식 서비스)", true], ["DMLSRC", "  제한 서비스 식당(패스트푸드 등)"], ["DMOERC", "  그 밖의 식당(풀서비스 등)"], ["DMDPRC", "  주점"], ["DMSLRC", "  학교 급식"], ["DAPMRC", "  외식 중 주류"]];
const PCE_BEAUTY = [
  ["DOPCRC", "개인 위생·미용 제품", true], ["DCOSRC", "  화장품·향수·목욕·네일 제품"], ["DOPHRC", "  헤어·구강·면도·기타 제품"], ["DEAPRC", "  전기 미용 기기"],
  ["DPCSRC", "개인 미용 서비스", true], ["DBBBRC", "  미용실·이발소 등"], ["DMPCRC", "  기타 개인 미용 서비스"],
];
const PCE_MAIN = {
  "Motor vehicles and parts": "자동차·부품", "Furnishings and durable household equipment": "가구·가정용 내구재", "Recreational goods and vehicles": "여가용품·레저 차량", "Other durable goods": "기타 내구재",
  "Food and beverages purchased for off-premises consumption": "가정 내 식품·음료", "Clothing and footwear": "의류·신발", "Gasoline and other energy goods": "휘발유·에너지", "Other nondurable goods": "기타 비내구재",
  "Housing and utilities": "주거·공공요금", "Health care": "보건의료", "Transportation services": "운송 서비스", "Recreation services": "여가 서비스", "Food services and accommodations": "외식·숙박",
  "Financial services and insurance": "금융·보험", "Other services": "기타 서비스",
};

export function buildAnalysisRecent({ pumd, pceAnnual, pceMonthly, tabColor, real }) {
  // real 이 있으면 실질판: pumd 는 품목별 CPI 로 나눈 사본(us-ce-real.mjs), pceAnnual · pceMonthly 는 BEA 실질(연쇄가격) 표
  const R = Boolean(real);
  const MODE = R ? "실질" : "명목";
  if (R) {
    // 실질 계열코드는 끝 글자만 다르다(DFXARC → DFXARX) — 명목 코드로 찾을 수 있게 맞춘다
    const norm = (rows) => rows.map((r) => ({ ...r, code: r.code.replace(/X$/, "C") }));
    pceAnnual = norm(pceAnnual);
    pceMonthly = norm(pceMonthly);
  }
  const styles = new Styles();
  const data = new ChartData();
  const tabXml = `<tabColor rgb="${tabColor}"/>`;
  const pages = [];
  const page = (name) => (pages.push(new Page(name, styles, data)), pages.at(-1));

  // ════════ 가계지출조사 ════════
  const years = pumd.years;
  const Y0 = years[0];
  const Y1 = years.at(-1);
  const YL = Y1 - 1; // 가구 수 비중은 이 해까지 — 최근 해 공개 파일은 가구 수가 덜 잡힌다
  const yy = (y) => `'${String(y).slice(2)}`;
  const UNITS = "Consumer units (thousands)";
  const val = (a, y, code) => (code === "GAS" ? (a[y]?.GASFUE ?? a[y]?.GASOIL) : a[y]?.[code]);
  /** 실질판에서 명목 값 묶음(비중 · 물가 상승률 계산용) */
  const nomOf = (a) => real?.nominalOf.get(a) ?? a;
  const USD = R ? `${Y1}년 가격 달러(품목별 CPI로 실질화)` : "경상 달러";
  const TAIL = R ? `CE 는 ${Y1}년 가격 달러(품목별 CPI로 실질화), PCE 는 BEA 연쇄가격` : "가격 상승분 포함";
  const dir = (x) => (x > 1 ? "증가" : x < -1 ? "감소" : "정체");
  // 비중은 실질판에서도 명목 금액으로 계산한다 — 품목마다 다른 지수로 나눈 값은 더해도 상위 항목과 맞지 않는다
  const share = (a, y, code) => (100 * val(nomOf(a), y, code)) / nomOf(a)[y].TOTALE;
  const dShare = (a, code) => share(a, Y1, code) - share(a, Y0, code);
  const all = pumd.annual["all|All consumer units"];
  const cuAll = pumd.cu["all|All consumer units"];
  const income = (cu, y) => cu[y]["Income before taxes"];
  const v = (code, y = Y1) => val(all, y, code);
  const g = (code, a = all) => growth(val(a, Y0, code), val(a, Y1, code));
  const tot = (y) => all[y].TOTALE;
  const over = (a, b) => (a > b ? "상회" : "하회");
  const bad = checkCats(nomOf(all), years); // 합 검증은 명목으로 — 실질 값은 더해도 상위와 맞지 않는다
  if (bad.length) console.error("⚠ 품목 묶음의 합이 상위 항목과 어긋난다:", JSON.stringify(bad));

  // 묶음 값
  const cat = (a, y, codes) => catValue(a[y], codes);
  const catG = (a, codes) => growth(cat(a, Y0, codes), cat(a, Y1, codes));
  const nomG = (codes, a = all) => growth(catValue(nomOf(a)[Y0], codes), catValue(nomOf(a)[Y1], codes));
  /** 물가 상승률 = (1 + 명목 증가율) ÷ (1 + 실질 증가율) − 1 */
  const priceOf = (nominal, realG) => 100 * ((1 + nominal / 100) / (1 + realG / 100) - 1);
  const foodOf = Object.fromEntries(FOOD_CATS.map(([key, label, kind, codes]) => [key, { label, kind, codes }]));
  const awayOf = Object.fromEntries(AWAY_CATS.map(([key, label, codes]) => [key, { label, codes }]));
  const beautyOf = Object.fromEntries(BEAUTY_CATS.map(([key, label, codes]) => [key, { label, codes }]));
  const kindCodes = (kind) => FOOD_CATS.filter((c) => c[2] === kind).flatMap((c) => c[3]);
  const KIND = { P: kindCodes("P"), B: kindCodes("B"), F: kindCodes("F") };
  const keysCodes = (keys) => keys.flatMap((k) => foodOf[k].codes);
  const short = (label) => label.replace(/\(.*\)/, "");

  // 가구 특성
  const groupRows = (char, groups) =>
    (groups ?? pumd.chars[char] ?? [])
      .filter((group) => pumd.annual[`${char}|${group}`]?.[Y1] && pumd.annual[`${char}|${group}`]?.[Y0])
      .map((group) => {
        const a = pumd.annual[`${char}|${group}`];
        const cu = pumd.cu[`${char}|${group}`];
        return { group, label: labelOf(group), a, cu, size: cu[Y1]["People in consumer unit"], t0: a[Y0].TOTALE, t1: a[Y1].TOTALE, growth: growth(a[Y0].TOTALE, a[Y1].TOTALE), inc0: income(cu, Y0), inc1: income(cu, Y1) };
      });
  const CHARS = [
    { char: "income5", title: "소득 5분위", rows: groupRows("income5") },
    { char: "race", title: "인종·히스패닉", rows: groupRows("race", ["White, not Hispanic", "Black, not Hispanic", "Asian, not Hispanic", "Hispanic or Latino"]) },
    { char: "lifestage", title: "가구 구성", rows: groupRows("lifestage") },
    { char: "generation", title: "세대", rows: groupRows("generation") },
  ].filter((c) => c.rows.length);
  const AGE = { char: "age", title: "가구주 연령", rows: groupRows("age") };
  const maxBy = (rows, fn) => rows.reduce((best, r) => (fn(r) > fn(best) ? r : best));
  const minBy = (rows, fn) => rows.reduce((best, r) => (fn(r) < fn(best) ? r : best));

  // ════════ PCE ════════
  const mainEnd = pceAnnual.findIndex((r, i) => i > 0 && r.depth === 0);
  const pceRows = pceAnnual.slice(0, mainEnd < 0 ? undefined : mainEnd);
  const byCode = new Map(pceRows.map((r) => [r.code, r]));
  const monthlyOf = new Map(pceMonthly.map((r) => [r.code, r.series]));
  const total = pceRows[0];
  const months = [...monthlyOf.get(total.code).keys()].sort();
  const lastM = months.at(-1);
  const lastY = Number(lastM.slice(0, 4));
  const lastMo = Number(lastM.slice(5));
  const prevYear = (p) => `${Number(p.slice(0, 4)) - 1}${p.slice(4)}`;
  const ytd = months.filter((p) => p.startsWith(String(lastY)));
  const last3 = months.slice(-3);
  const PY = Math.max(...[...total.series.keys()].map(Number));
  const P0 = Math.min(...[...total.series.keys()].map(Number));
  const mean = (code, periods) => {
    const s = monthlyOf.get(code);
    const list = periods.map((p) => s?.get(p));
    return list.some((x) => x === undefined) ? NaN : list.reduce((a, b) => a + b, 0) / list.length;
  };
  const yoy = (code, periods) => growth(mean(code, periods.map(prevYear)), mean(code, periods));
  const ann = (code, y) => byCode.get(code)?.series?.get(String(y));
  const pStat = (code) => ({ code, a0: ann(code, P0) / 1000, a1: ann(code, PY) / 1000, g: growth(ann(code, P0), ann(code, PY)), cagr: cagr(ann(code, P0), ann(code, PY), PY - P0), last: growth(ann(code, PY - 1), ann(code, PY)), ytd: yoy(code, ytd), m3: yoy(code, last3) });
  const nomMonthlyOf = R ? new Map(real.pceNominalMonthly.map((r) => [r.code, r.series])) : monthlyOf;
  const nomYtd = (code) => {
    const m = (periods) => periods.reduce((sum, q) => sum + (nomMonthlyOf.get(code)?.get(q) ?? NaN), 0) / periods.length;
    return growth(m(ytd.map(prevYear)), m(ytd));
  };
  const priceYtd = (code) => priceOf(nomYtd(code), yoy(code, ytd));
  const monthLabel = (p) => `${p.slice(2, 4)}.${Number(p.slice(5))}`;
  const lineMonths = months.filter((p) => p >= `${lastY - 3}M01` && monthlyOf.get(total.code).has(prevYear(p)));
  const ytdLabel = `${lastY}년 1~${lastMo}월`;
  const m3Label = `최근 3개월(${Number(last3[0].slice(5))}~${lastMo}월)`;
  const yoyLine = (title, list) => ({
    kind: "line", title, cats: lineMonths.map(monthLabel), skip: 6, lastLabel: true, labels: false, fmt: "0.0",
    series: list.map(([code, name, color, pos]) => ({ name, color, pos, values: lineMonths.map((p) => Number(yoy(code, [p]).toFixed(2))) })),
  });
  const pceTable = (p, list, caption) =>
    p.table({
      caption,
      spans: R ? [12, 4, 4, 4, 4, 4, 4, 4] : [14, 4, 4, 4, 4, 5, 5],
      head: ["품목", `${P0}\n(십억 달러)`, `${PY}\n(십억 달러)`, `증가율(%)\n${yy(P0)}→${yy(PY)}`, `${PY}년\n(%)`, `${yy(lastY)}.1~${lastMo}월\n(%)`, `최근 3개월\n(%)`, ...(R ? [`물가(%)\n${yy(lastY)}.1~${lastMo}월`] : [])],
      fmts: [null, FMT.int, FMT.int, FMT.one, FMT.one, FMT.one, FMT.one, FMT.one],
      rows: list.map(([code, label]) => {
        const s = pStat(code);
        return [label, s.a0, s.a1, s.g, s.last, s.ytd, s.m3, ...(R ? [priceYtd(code)] : [])];
      }),
      bold: list.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0),
      size: 9.5,
    });

  const basis = `자료 : BLS 가계지출조사(CE) 공개 마이크로데이터 집계 ${Y0}~${Y1}년(가구당 연평균, 달러) · BEA 개인소비지출(PCE) ${P0}년~${lastY}년 ${lastMo}월(월간은 계절조정 연율) · ${R ? `모두 실질 기준 : CE 는 품목별 소비자물가지수(CPI-U 연평균)로 나눈 ${Y1}년 가격 달러, PCE 는 BEA 연쇄가격(2017년 연쇄 달러)` : "모두 명목(경상가격) 기준"}`;
  const NOTE_REAL = `실질 = 명목 금액 ÷ 품목별 소비자물가지수(CPI-U 연평균), ${Y1}년 가격 기준(${Y1}년 금액은 명목과 같음). 짝지은 지수는 "분석_실질화_기준" 시트. 비중(%)은 명목 금액으로 계산.`;
  const PCE_REAL = `PCE 금액은 2017년 연쇄 달러(세부를 더해도 상위와 맞지 않음), 물가 칸은 명목 증가율과 실질 증가율의 차이로 구한 PCE 물가 상승률.`;
  const NOTE_2023 = `일기조사 품목 분류가 2023년에 개편되어 세부 품목은 옛·새 코드를 묶어 범위를 맞춤. 다만 2023년 값은 개편 첫해라 품목 간 배분이 흔들린 것으로 보여(빵·가공육·가공 과채 급감, 과자·소스 급증 후 복귀) ${Y0}→${Y1}년 비교를 중심으로 볼 것.`;
  const NOTE_SAMPLE = `가구 특성별 세부 품목은 일기조사 표본(${Y1}년 집단별 약 600~5,700 가구·주)에서 나온 값이라 작은 품목·작은 집단일수록 오차가 큼. 가구당 금액이므로 가구원 수 차이도 반영됨.`;

  // 묶음 한 줄: [이름, 해마다 값…, 증가율, 비중, 비중 변화]
  const seriesRow = (label, codes, baseCodes, a = all) => {
    const s = (y) => (baseCodes ? (100 * cat(a, y, codes)) / cat(a, y, baseCodes) : "");
    if (R) return [label, ...years.map((y) => cat(a, y, codes)), catG(a, codes), nomG(codes, a), priceOf(nomG(codes, a), catG(a, codes))];
    return [label, ...years.map((y) => cat(a, y, codes)), catG(a, codes), s(Y1), baseCodes ? s(Y1) - s(Y0) : ""];
  };
  const seriesTable = (p, { caption, first, rows, bold = [], shareHead, chart, size = 9.5 }) =>
    p.table({
      caption: R ? caption.replace(/ — 비중은 .*$/, "").replace("달러)", `${Y1}년 가격 달러)`) : caption,
      spans: chart ? [11, ...years.map(() => 3), 3] : [14, ...years.map(() => 3), 4, 3, 4],
      head: chart ? [first, ...years.map(String), "증가율\n(%)"] : R ? [first, ...years.map(String), `실질 증가율\n${yy(Y0)}→${yy(Y1)}(%)`, "명목\n증가율", "물가\n상승률"] : [first, ...years.map(String), `증가율(%)\n${yy(Y0)}→${yy(Y1)}`, `${shareHead}\n${yy(Y1)}(%)`, "비중 변화\n(%p)"],
      fmts: chart ? [null, ...years.map(() => FMT.int), FMT.one] : R ? [null, ...years.map(() => FMT.int), FMT.one, FMT.one, FMT.one] : [null, ...years.map(() => FMT.int), FMT.one, "0.0", FMT.pp],
      rows: chart ? rows.map((r) => r.slice(0, years.length + 2)) : rows,
      bold,
      size,
      chart,
    });

  // 내식 묶음
  const HOME = ["FOODHO"];
  const foodStats = FOOD_CATS.map(([key, label, kind, codes]) => ({ key, label, kind, codes, v0: cat(all, Y0, codes), v1: cat(all, Y1, codes), g: catG(all, codes) }));
  const procStats = foodStats.filter((s) => s.kind !== "F" && s.key !== "baby").sort((a, b) => b.g - a.g);
  const freshStats = foodStats.filter((s) => s.kind === "F").sort((a, b) => b.g - a.g);
  const kindG = (kind) => catG(all, KIND[kind]);
  const awayStats = AWAY_CATS.map(([key, label, codes]) => ({ key, label, codes, v0: cat(all, Y0, codes), v1: cat(all, Y1, codes), g: catG(all, codes) }));
  const beautyStats = BEAUTY_CATS.map(([key, label, codes]) => ({ key, label, codes, v0: cat(all, Y0, codes), v1: cat(all, Y1, codes), g: catG(all, codes) }));
  const foodAwayShare = (a, y) => (100 * val(nomOf(a), y, "FOODAW")) / val(nomOf(a), y, "FOODTO");
  const A = awayOf;
  const B = beautyOf;
  const list = (stats, n, fmt = (s) => `${short(s.label)} ${pct(s.g)}`) => stats.slice(0, n).map(fmt).join(", ");
  const itemRows = CE_ITEMS.map(([code, label]) => ({ code, label: short(label), a: v(code, Y0), b: v(code), growth: g(code), ng: growth(val(nomOf(all), Y0, code), val(nomOf(all), Y1, code)), s0: share(all, Y0, code), s1: share(all, Y1, code), d: dShare(all, code) }));
  const byChange = [...itemRows].sort((x, y) => y.d - x.d);

  // ══════════════ 1. 요약 ══════════════
  {
    const p = page("분석_요약");
    p.title(`美 소비 최근 5년(${Y0}~${Y1}) : 요약`, basis);
    p.band(`1. 총괄 (가계지출조사, ${Y0}→${Y1})`);
    p.point(
      `가구당 ${R ? "실질 " : ""}지출 ${money(tot(Y0))} → ${money(tot(Y1))}달러(${pct(growth(tot(Y0), tot(Y1)))}), 세전소득 ${pct(growth(income(cuAll, Y0), income(cuAll, Y1)))} : 지출/소득 ${one((100 * tot(Y0)) / income(cuAll, Y0))}% → ${one((100 * tot(Y1)) / income(cuAll, Y1))}%`,
      R ? [`명목 지출 증가율 ${pct(nomG(["TOTALE"]))} 가운데 물가(CPI 전 품목) ${pct(priceOf(nomG(["TOTALE"]), growth(tot(Y0), tot(Y1))))}, 실질 ${pct(growth(tot(Y0), tot(Y1)))} : 늘어난 지출의 대부분은 가격 상승분`] : [],
    );
    p.band(R ? `2. 식품 : 실질 내식 ${dir(g("FOODHO"))}·외식 ${dir(g("FOODAW"))}, 내식 안에서는 가공식품·음료 ${dir(kindG("P"))}, 신선식품 ${dir(kindG("F"))}` : `2. 식품 : 외식이 내식보다 빠르게 증가, 내식 안에서는 신선식품 > 음료 > 가공식품 순`);
    p.point(`식비 ${pct(g("FOODTO"))} : 내식 ${pct(g("FOODHO"))}, 외식 ${pct(g("FOODAW"))}. 식비 중 외식 비중${R ? "(명목)" : ""} ${one(foodAwayShare(all, Y0))}% → ${one(foodAwayShare(all, Y1))}%`, [
      `내식 : 가공식품 ${pct(kindG("P"))}, 음료 ${pct(kindG("B"))}, 신선식품 ${pct(kindG("F"))}(${list(freshStats, 2)})`,
      `가공식품·음료 증가율 상위 : ${list(procStats, R ? 4 : 5)}`,
      `가공식품·음료 증가율 하위 : ${list([...procStats].reverse(), R ? 4 : 5)}`,
    ]);
    p.point(`외식 : 패스트푸드·포장·배달 ${money(cat(all, Y0, A.fast.codes))} → ${money(cat(all, Y1, A.fast.codes))}달러(${pct(catG(all, A.fast.codes))}), 풀서비스 식당 ${money(cat(all, Y0, A.full.codes))} → ${money(cat(all, Y1, A.full.codes))}달러(${pct(catG(all, A.full.codes))})`);
    {
      const inc = CHARS.find((c) => c.char === "income5")?.rows ?? [];
      const race = CHARS.find((c) => c.char === "race")?.rows ?? [];
      const gen = CHARS.find((c) => c.char === "generation")?.rows ?? [];
      const proc = (r, y = Y1) => cat(r.a, y, KIND.P);
      const details = [];
      if (inc.length) details.push(`소득 : 가공식품 지출 증가율 1분위 ${pct(growth(proc(inc[0], Y0), proc(inc[0])))} 대 5분위 ${pct(growth(proc(inc.at(-1), Y0), proc(inc.at(-1))))}, 패스트푸드 ${pct(catG(inc[0].a, A.fast.codes))} 대 ${pct(catG(inc.at(-1).a, A.fast.codes))}`);
      if (race.length) details.push(`인종 : 가공식품 지출(${Y1}) ${race.map((r) => `${r.label} ${money(proc(r))}`).join(", ")}달러`);
      if (details.length) p.point(R && inc.length ? `가구 특성별 : 내식 실질 지출 소득 1분위 ${pct(g("FOODHO", inc[0].a))} 대 5분위 ${pct(g("FOODHO", inc.at(-1).a))}, 외식 ${pct(g("FOODAW", inc[0].a))} 대 ${pct(g("FOODAW", inc.at(-1).a))}` : `가구 특성별 : 소득 1분위는 가공식품·패스트푸드 지출 정체, 증가는 2분위 이상에 집중`, details);
    }
    p.band(`3. 화장품·뷰티`);
    p.point(`개인 위생·미용 ${money(v("PERSCA", Y0))} → ${money(v("PERSCA"))}달러(${pct(g("PERSCA"))}) : ${beautyStats.filter((s) => s.v1 > 40).map((s) => `${short(s.label)} ${pct(s.g)}`).join(", ")}`, [
      `PCE(총액) : 화장품·향수·목욕·네일 제품 ${yy(P0)}→${yy(PY)} ${pct(pStat("DCOSRC").g)}, ${ytdLabel} ${pct(pStat("DCOSRC").ytd)} / 헤어·구강·면도 등 ${pct(pStat("DOPHRC").g)}, ${pct(pStat("DOPHRC").ytd)}`,
    ]);
    p.band(`4. 최근 동향 (PCE, ~${lastY}년 ${lastMo}월)`);
    p.point(`${MODE} PCE ${PY}년 ${pct(pStat(total.code).last)} → ${ytdLabel} ${pct(pStat(total.code).ytd)}, ${m3Label} ${pct(pStat(total.code).m3)}`, [
      `가정 내 식품·음료 ${pct(pStat("DFXARC").ytd)}, 외식 ${pct(pStat("DFSERC").ytd)}(제한 서비스 식당 ${pct(pStat("DMLSRC").ytd)}, 그 밖의 식당 ${pct(pStat("DMOERC").ytd)}), 개인 위생·미용 제품 ${pct(pStat("DOPCRC").ytd)}`,
    ]);
    p.chartRow(
      [
        {
          kind: "col", title: `식품 구성별·외식 형태별 증가율 (%, ${Y0}→${Y1})`, fmt: "0", legend: false, labelSize: 8.5,
          ...(() => {
            const pick = [["가공식품", kindG("P")], ["음료", kindG("B")], ["신선식품", kindG("F")], ["패스트푸드", catG(all, A.fast.codes)], ["풀서비스", catG(all, A.full.codes)], ["화장품", catG(all, B.cosmetics.codes)]];
            return { cats: pick.map((x) => x[0]), series: [{ name: "증가율", values: pick.map((x) => Number(x[1].toFixed(1))), color: BLUE }] };
          })(),
        },
        {
          kind: "line", title: `내식·외식·화장품 지출 (${Y0}=100)`, cats: years.map(String), fmt: "0", labels: false, lastLabel: true, min: 90,
          series: [
            { name: "내식", values: years.map((y) => Number(((100 * v("FOODHO", y)) / v("FOODHO", Y0)).toFixed(1))), color: BLUE, pos: "b" },
            { name: "외식", values: years.map((y) => Number(((100 * v("FOODAW", y)) / v("FOODAW", Y0)).toFixed(1))), color: ORANGE },
            { name: "화장품·향수·목욕용품", values: years.map((y) => Number(((100 * cat(all, y, B.cosmetics.codes)) / cat(all, Y0, B.cosmetics.codes)).toFixed(1))), color: GREEN, pos: "t" },
          ],
        },
      ],
      R ? 9 : 11,
    );
    p.note(R ? `실질 = 명목 금액 ÷ 품목별 CPI-U, ${Y1}년 가격 기준("분석_실질화_기준" 시트). CE ${Y1}년은 10·11월 면접분이 없어 표본이 작음. 세부 품목은 2023년 분류 개편 전후를 묶어 맞춘 값.` : `CE ${Y1}년은 공개 파일에 10·11월 면접분이 없어 표본이 작음. 세부 품목은 2023년 분류 개편 전후를 묶어 맞춘 값(각 시트의 주 참고).`);
  }

  // ══════════════ 2. 총괄 ══════════════
  {
    const p = page("분석_CE_총괄");
    p.title(`가계지출조사 총괄 (${Y0}→${Y1}, ${MODE})`, `자료 : BLS 가계지출조사(CE) 공개 마이크로데이터 집계 · 소비단위(가구)당 연평균 지출, ${USD}`);
    const ratio = (y) => (100 * tot(y)) / income(cuAll, y);
    p.band(`1. 총지출과 소득`);
    p.point(`가구당 연평균 지출 ${money(tot(Y0))} → ${money(tot(Y1))}달러(${pct(growth(tot(Y0), tot(Y1)))}, 연평균 ${pct(cagr(tot(Y0), tot(Y1), Y1 - Y0))}) : 전년비 ${years.slice(1).map((y) => `${y}년 ${pct(growth(tot(y - 1), tot(y)))}`).join(", ")}`, [
      `세전소득 ${money(income(cuAll, Y0))} → ${money(income(cuAll, Y1))}달러(${pct(growth(income(cuAll, Y0), income(cuAll, Y1)))}) : 지출/소득 ${one(ratio(Y0))}% → ${one(ratio(Y1))}%`,
    ]);
    p.table({
      spans: [10, ...years.map(() => 6)],
      head: ["", ...years.map(String)],
      fmts: [null, ...years.map(() => FMT.int)],
      rows: [["총지출(달러)", ...years.map(tot)], ["세전소득(달러)", ...years.map((y) => income(cuAll, y))]],
    });
    p.table({
      spans: [10, ...years.map(() => 6)],
      head: ["", ...years.map(String)],
      fmts: [null, ...years.map(() => FMT.one)],
      rows: [["지출 증가율(%, 전년비)", ...years.map((y, i) => (i ? growth(tot(y - 1), tot(y)) : ""))], ["지출/소득(%)", ...years.map(ratio)]],
    });
    p.band(R ? `2. 항목별 실질 증가율 : 명목 증가율과 물가 상승률` : `2. 항목별 비중 변화`);
    const inc$ = tot(Y1) - tot(Y0);
    const byAdd = [...itemRows].sort((x, y) => y.b - y.a - (x.b - x.a));
    const byReal = [...itemRows].sort((x, y) => y.growth - x.growth);
    p.point(R ? `실질 증가율 상위 : ${byReal.slice(0, 5).map((r) => `${r.label} ${pct(r.growth)}`).join(", ")} / 하위 : ${byReal.slice(-5).reverse().map((r) => `${r.label} ${pct(r.growth)}`).join(", ")}` : `늘어난 지출 ${money(inc$)}달러 가운데 ${byAdd.slice(0, 4).map((r) => `${r.label} ${one((100 * (r.b - r.a)) / inc$)}%`).join(", ")}`, [
      `${R ? "명목 " : ""}비중 확대 : ${byChange.slice(0, 5).map((r) => `${r.label} ${one(r.s0)}% → ${one(r.s1)}%`).join(", ")}`,
      `${R ? "명목 " : ""}비중 축소 : ${byChange.slice(-5).reverse().map((r) => `${r.label} ${one(r.s0)}% → ${one(r.s1)}%`).join(", ")}`,
    ]);
    p.chartRow(
      [
        {
          kind: "line", title: `총지출과 세전소득 (${Y0}=100)`, cats: years.map(String), fmt: "0", labels: false, lastLabel: true, min: 90,
          series: [
            { name: "총지출", values: years.map((y) => Number(((100 * tot(y)) / tot(Y0)).toFixed(1))), color: BLUE, pos: "b" },
            { name: "세전소득", values: years.map((y) => Number(((100 * income(cuAll, y)) / income(cuAll, Y0)).toFixed(1))), color: ORANGE, pos: "t" },
          ],
        },
        {
          kind: "col", title: `주요 항목 증가율 (%, ${Y0}→${Y1})`, fmt: "0", legend: false, labelSize: 8.5,
          ...(() => {
            const pick = [["총지출", growth(tot(Y0), tot(Y1))], ["내식", g("FOODHO")], ["외식", g("FOODAW")], ["주거비", g("SHELTE")], ["의류", g("APPARE")], ["오락", g("ENTRTA")], ["뷰티", g("PERSCA")], ["의료", g("HEALTH")]];
            return { cats: pick.map((x) => x[0]), series: [{ name: "증가율", values: pick.map((x) => Number(x[1].toFixed(1))), color: BLUE }] };
          })(),
        },
      ],
      13,
    );
    p.pageBreak();
    if (R)
      p.table({
        caption: `항목별 가구당 연평균 실질 지출 (${Y1}년 가격 달러, %) — 오른쪽은 실질 증가율이 큰 순`,
        spans: [8, 4, 4, 3, 3, 3],
        head: ["항목", `${Y0}`, `${Y1}`, `실질\n증가율`, `명목\n증가율`, `물가\n상승률`],
        fmts: [null, FMT.int, FMT.int, FMT.one, FMT.one, FMT.one],
        rows: [["총지출", tot(Y0), tot(Y1), growth(tot(Y0), tot(Y1)), nomG(["TOTALE"]), priceOf(nomG(["TOTALE"]), growth(tot(Y0), tot(Y1)))], ...itemRows.map((r) => [r.label, r.a, r.b, r.growth, r.ng, priceOf(r.ng, r.growth)])],
        bold: [0],
        size: 9.5,
        chart: { kind: "bar", title: `실질 증가율 (%, ${Y0}→${Y1}) — 대중교통·항공 제외`, cats: byReal.filter((r) => r.code !== "PUBTRA").map((r) => r.label), series: [{ name: "실질 증가율", values: byReal.filter((r) => r.code !== "PUBTRA").map((r) => Number(r.growth.toFixed(1))), color: BLUE }], fmt: FMT.one, legend: false },
      });
    else p.table({
      caption: `항목별 가구당 연평균 지출과 비중 (달러, %) — 오른쪽은 비중 변화가 큰 순`,
      spans: [9, 4, 4, 3, 3],
      head: ["항목", `${Y0}`, `${Y1}`, `증가율\n(%)`, `변화\n(%p)`],
      fmts: [null, FMT.int, FMT.int, FMT.one, FMT.pp],
      rows: [["총지출", tot(Y0), tot(Y1), growth(tot(Y0), tot(Y1)), ""], ...itemRows.map((r) => [r.label, r.a, r.b, r.growth, r.d])],
      bold: [0],
      size: 9.5,
      chart: { kind: "bar", title: `지출 비중 변화 (%p, ${Y0}→${Y1})`, cats: byChange.map((r) => r.label), series: [{ name: "비중 변화", values: byChange.map((r) => Number(r.d.toFixed(2))), color: BLUE }], fmt: FMT.pp, legend: false },
    });
    if (R) p.note(`${NOTE_REAL} 대중교통·항공은 ${Y0}년 코로나 영향으로 낮았던 값에서 회복한 것. 가사 서비스·기타·현금 기부·보험·연금은 짝이 되는 지수가 없어 전 품목 CPI 로 나눔.`);
  }

  // ══════════════ 3. 가구 특성 ══════════════
  {
    const p = page("분석_CE_가구특성");
    p.title(`가구 특성별 지출 (${Y0}→${Y1}, ${MODE})`, `자료 : BLS 가계지출조사(CE) 공개 마이크로데이터 집계 · 가구당 연평균 지출, ${USD} · 지출/소득은 세전소득 대비`);
    const sets = [AGE, ...CHARS, { char: "tenure", title: "점유형태", rows: groupRows("tenure", ["Homeowner with mortgage", "Homeowner without mortgage", "Renter"]) }, { char: "size", title: "가구원수", rows: groupRows("size") }].filter((c) => c.rows.length);
    sets.forEach((set, i) => {
      p.block(() => {
        const rows = set.rows;
        const top = maxBy(rows, (r) => r.growth);
        const low = minBy(rows, (r) => r.growth);
        const shelter = maxBy(rows, (r) => dShare(r.a, "SHELTE"));
        const away = maxBy(rows, (r) => dShare(r.a, "FOODAW"));
        p.band(`${i + 1}. ${set.title}`);
        const homeHi = maxBy(rows, (r) => g("FOODHO", r.a));
        const homeLo = minBy(rows, (r) => g("FOODHO", r.a));
        const awayHi = maxBy(rows, (r) => g("FOODAW", r.a));
        const awayLo = minBy(rows, (r) => g("FOODAW", r.a));
        if (R) p.point(`실질 지출 증가율 최고 ${top.label} ${pct(top.growth)}, 최저 ${low.label} ${pct(low.growth)} (전체 ${pct(growth(tot(Y0), tot(Y1)))}). 내식 최고 ${homeHi.label} ${pct(g("FOODHO", homeHi.a))}, 최저 ${homeLo.label} ${pct(g("FOODHO", homeLo.a))}. 외식 최고 ${awayHi.label} ${pct(g("FOODAW", awayHi.a))}, 최저 ${awayLo.label} ${pct(g("FOODAW", awayLo.a))}`);
        else p.point(`지출 증가율 최고 ${top.label} ${pct(top.growth)}, 최저 ${low.label} ${pct(low.growth)} (전체 ${pct(growth(tot(Y0), tot(Y1)))}). 주거비 비중 변화 최대 ${shelter.label} ${pp(dShare(shelter.a, "SHELTE"))}, 외식 비중 변화 최대 ${away.label} ${pp(dShare(away.a, "FOODAW"))}`);
        p.table({
          caption: `가구당 연평균 지출과 소득 대비 지출 (달러, %)`,
          spans: [10, 5, 5, 4, 6, 5, 5],
          head: [set.title, `지출 ${Y0}`, `지출 ${Y1}`, "증가율(%)", `세전소득 ${Y1}`, `지출/소득\n${Y0}(%)`, `지출/소득\n${Y1}(%)`],
          fmts: [null, FMT.int, FMT.int, FMT.one, FMT.int, FMT.one, FMT.one],
          rows: rows.map((r) => [r.label, r.t0, r.t1, r.growth, r.inc1, (100 * r.t0) / r.inc0, (100 * r.t1) / r.inc1]),
          size: 9.5,
        });
        p.table({
          caption: R ? `항목별 실질 증가율 (%, ${Y0}→${Y1})` : `항목별 지출 비중 변화 (%p, ${Y0}→${Y1})`,
          spans: [10, ...SHARE_COLS.map(() => 3)],
          head: [set.title, ...SHARE_COLS.map(([, label]) => label)],
          fmts: [null, ...SHARE_COLS.map(() => (R ? FMT.one : FMT.pp))],
          rows: rows.map((r) => [r.label, ...SHARE_COLS.map(([code]) => (R ? g(code, r.a) : dShare(r.a, code)))]),
          size: 9.5,
        });
      });
    });
    p.note(`${R ? `실질 = 항목별 CPI-U 로 나눈 ${Y1}년 가격 기준(모든 집단에 같은 전국 지수 적용), 소득과 총지출은 전 품목 CPI. ` : ""}세대별 증가율에는 같은 세대가 나이 들며 소득·가구원이 늘어난 효과가 섞여 있음(Z세대 가구주는 ${Y0}년 24세 이하 → ${Y1}년 28세 이하). 인종은 가구주 기준이며 히스패닉을 먼저 구분한 뒤 나머지를 인종으로 나눔.`);
  }

  // ══════════════ 4. 인구 · 가구 구조 ══════════════
  if (pumd.chars.lifestage?.every((gr) => pumd.annual[`lifestage|${gr}`]?.[Y0])) {
    const sRows = (char) =>
      pumd.chars[char].map((group) => {
        const a = pumd.annual[`${char}|${group}`];
        const cu = pumd.cu[`${char}|${group}`];
        const sum = (y) => pumd.chars[char].reduce((s, gr) => s + (pumd.cu[`${char}|${gr}`][y]?.[UNITS] ?? 0), 0);
        const w = (y) => (100 * cu[y][UNITS]) / sum(y);
        return { group, label: labelOf(group), a, cu, w, w0: w(Y0), wL: w(YL), t1: a[Y1].TOTALE, growth: growth(a[Y0].TOTALE, a[Y1].TOTALE), inc0: income(cu, Y0), inc1: income(cu, Y1), r0: (100 * a[Y0].TOTALE) / income(cu, Y0), r1: (100 * a[Y1].TOTALE) / income(cu, Y1) };
      });
    const life = sRows("lifestage");
    const ret = sRows("retire");
    const fam = sRows("family2544");
    const kid = sRows("adultchild");
    const cross = sRows("cross");
    const decompose = (rows, code) => {
      let base = 0, comp = 0;
      for (const r of rows) {
        const w0 = r.w(Y0) / 100, w1 = r.w(YL) / 100, x0 = val(r.a, Y0, code) ?? 0, x1 = val(r.a, YL, code) ?? 0;
        base += w0 * x0;
        comp += ((w1 - w0) * (x0 + x1)) / 2;
      }
      return (100 * comp) / base;
    };
    const atHome = (k, y) => (100 * cuAll[y][`People aged ${k} who are a child of the reference person`]) / cuAll[y][`People aged ${k}`];
    const ageShare = (groups, y) => (100 * groups.reduce((s, gr) => s + pumd.cu[`age|${gr}`][y][UNITS], 0)) / cuAll[y][UNITS];
    const trendYears = years.filter((y) => y <= YL);
    const trends = [
      ["가구주 평균 연령(세)", (y) => cuAll[y]["Age of reference person"]],
      ["가구주 65세 이상 가구(%)", (y) => ageShare(["65-74", "75 and older"], y)],
      ["가구주 은퇴 가구(%)", (y) => ret[0].w(y)],
      ["65세 이상 1인 가구(%)", (y) => life[1].w(y)],
      ["65세 미만 1인 가구(%)", (y) => life[0].w(y)],
      ["부부 + 미성년 자녀 가구(%)", (y) => life[4].w(y)],
      ["25~44세 가구주 : 기혼·자녀 있음(%)", (y) => fam[0].w(y)],
      ["25~44세 가구주 : 비혼·자녀 없음(%)", (y) => fam[3].w(y)],
      ["25~34세 중 부모 집 거주(%)", (y) => atHome("25-34", y)],
      ["18~24세 중 부모 집 거주(%)", (y) => atHome("18-24", y)],
    ];
    const p = page("분석_CE_인구구조");
    p.title(`인구·가구 구조와 소비 (${Y0}→${Y1}, ${MODE})`, `자료 : BLS 가계지출조사(CE) 공개 마이크로데이터 집계 · 가구(소비단위) 기준 · 가구 구성 비중과 구성 효과는 ${YL}년까지(${Y1}년 공개 파일은 가구 수 미완)`);
    p.band(`1. 구조 지표 (${Y0}→${YL}) : 4년 사이 변화 폭은 작음`);
    p.point(`가구주 65세 이상 ${one(trends[1][1](Y0))}% → ${one(trends[1][1](YL))}%, 은퇴 가구 ${one(ret[0].w0)}% → ${one(ret[0].wL)}%, 25~44세 가구주 중 비혼·자녀 없음 ${one(fam[3].w0)}% → ${one(fam[3].wL)}%, 25~34세 중 부모 집 거주 ${one(atHome("25-34", Y0))}% → ${one(atHome("25-34", YL))}%`);
    p.table({
      spans: [16, ...trendYears.map(() => 5), 4],
      head: ["지표", ...trendYears.map(String), "변화"],
      fmts: [null, ...trendYears.map(() => "0.0"), FMT.pp],
      rows: trends.map(([label, fn]) => [label, ...trendYears.map(fn), fn(YL) - fn(Y0)]),
      size: 9.5,
    });
    const structTable = (rows, first, caption) =>
      p.table({
        caption,
        spans: [8, 4, 4, 5, 5, 3, 4, 4, 3],
        head: [first, `가구비중\n${yy(Y0)}`, `가구비중\n${yy(YL)}`, `세전소득\n${Y1}`, `지출\n${Y1}`, "지출\n증가율", `지출/소득\n${yy(Y0)}`, `지출/소득\n${yy(Y1)}`, "소득\n증가율"],
        fmts: [null, "0.0", "0.0", FMT.int, FMT.int, FMT.one, "0.0", "0.0", FMT.one],
        rows: rows.map((r) => [r.label, r.w0, r.wL, r.inc1, r.t1, r.growth, r.r0, r.r1, growth(r.inc0, r.inc1)]),
        size: 9.5,
      });
    p.band(`2. 가구 유형별 소비여력`);
    {
      const hi = maxBy(life, (r) => r.r1);
      const lo = minBy(life, (r) => r.r1);
      p.point(`지출/소득(${Y1}) 최고 ${hi.label} ${one(hi.r1)}%, 최저 ${lo.label} ${one(lo.r1)}%. 은퇴 가구 ${one(ret[0].r1)}%, 25~34세 자녀 동거 가구 ${one(kid[0].r1)}%`);
    }
    structTable(life, "가구 유형", `가구 유형 8개 (달러, %)`);
    p.pageBreak();
    structTable([...ret, ...fam.map((r) => ({ ...r, label: r.label.replace("25~44세 : ", "25~44 ") })), kid[0]], "은퇴·결혼·동거", `가구주 은퇴 여부 · 25~44세 가구주의 혼인·자녀(비중은 25~44세 안에서) · 성인 자녀 동거 (달러, %)`);
    {
      const effRows = [["TOTALE", "총지출"], ...CE_ITEMS].map(([code, label]) => ({ code, label: short(label), actual: growth(val(all, Y0, code), val(all, YL, code)), life: decompose(life, code), cross: decompose(cross, code), ret: decompose(ret, code) }));
      const sorted = [effRows[0], ...effRows.slice(1).sort((x, y) => y.cross - x.cross)];
      p.band(`3. 구조 변화가 품목별 지출에 준 영향 (${Y0}→${YL})`);
      p.point(`총지출 ${R ? "실질" : "실제"} 증가율 ${pct(effRows[0].actual)} 가운데 구성 효과는 ${pp(effRows[0].life)}(가구 유형)·${pp(effRows[0].cross)}(연령×가구원수×점유형태) : 이 기간 지출 변화는 거의 전부 같은 유형 가구 안의 변화`);
      p.table({
        caption: `항목별 실제 증가율과 구성 효과 (${Y0}→${YL}, ${R ? "실질, " : ""}${Y0}년 지출 대비 %·%p)`,
        spans: [9, 4, 4, 4, 4],
        head: ["항목", "실제\n증가율", "가구 유형\n(8개)", "연령×가구원\n×점유(12개)", "은퇴 여부\n(3개)"],
        fmts: [null, FMT.one, FMT.pp, FMT.pp, FMT.pp],
        rows: sorted.map((r) => [r.label, r.actual, r.life, r.cross, r.ret]),
        bold: [0],
        size: 9,
        chart: { kind: "bar", title: `구성 효과 : 연령×가구원수×점유형태 (%p)`, cats: sorted.slice(1).map((r) => r.label), fmt: FMT.pp, legend: false, labelSize: 8, series: [{ name: "구성 효과(%p)", values: sorted.slice(1).map((r) => Number(r.cross.toFixed(2))), color: BLUE }] },
      });
      p.note(`구성 효과 = 가구 유형별 평균 지출은 그대로 두고 가구 수 비중만 ${Y0}→${YL}년으로 바꿨을 때의 지출 변화(${Y0}년 지출 대비).`);
    }
  }

  // ══════════════ 5. 식품 — 가공식품 ══════════════
  {
    const p = page("분석_식품_품목별");
    p.title(`식품 지출 상세 : 가공식품·음료·신선식품 (${Y0}→${Y1}, ${MODE})`, `자료 : BLS 가계지출조사(CE) 공개 마이크로데이터 집계 · 가구당 연평균 지출, ${USD}${R ? " · PCE 는 BEA 연쇄가격" : " · 가격 상승분 포함"}`);
    p.band(R ? `1. 식비 총괄 : 실질 식비 ${pct(g("FOODTO"))} — 내식 ${dir(g("FOODHO"))}, 외식 ${dir(g("FOODAW"))}` : `1. 식비 총괄 : 식비 증가율이 총지출 ${over(g("FOODTO"), growth(tot(Y0), tot(Y1)))}, 외식이 내식보다 빠르게 증가`);
    p.point(`식비 ${money(v("FOODTO", Y0))} → ${money(v("FOODTO"))}달러(${pct(g("FOODTO"))}, 총지출 ${pct(growth(tot(Y0), tot(Y1)))}) : ${R ? `명목 ${pct(nomG(["FOODTO"]))} 중 물가 ${pct(priceOf(nomG(["FOODTO"]), g("FOODTO")))}. 명목 기준 ` : ""}총지출 대비 ${one(share(all, Y0, "FOODTO"))}% → ${one(share(all, Y1, "FOODTO"))}%`, [
      `내식 ${money(v("FOODHO", Y0))} → ${money(v("FOODHO"))}달러(${pct(g("FOODHO"))}), 외식 ${money(v("FOODAW", Y0))} → ${money(v("FOODAW"))}달러(${pct(g("FOODAW"))}) : ${R ? `물가 상승률 내식 ${pct(priceOf(nomG(["FOODHO"]), g("FOODHO")))}, 외식 ${pct(priceOf(nomG(["FOODAW"]), g("FOODAW")))}` : `식비 중 외식 비중 ${one(foodAwayShare(all, Y0))}% → ${one(foodAwayShare(all, Y1))}%`}`,
      `내식 구성 : 가공식품 ${money(cat(all, Y0, KIND.P))} → ${money(cat(all, Y1, KIND.P))}달러(${pct(kindG("P"))}), 음료 ${pct(kindG("B"))}, 신선식품 ${pct(kindG("F"))}. 신선식품 증가는 ${list(freshStats, 2)} 중심`,
      `주류 : 가정 내 ${money(v("ALCHOM", Y0))} → ${money(v("ALCHOM"))}달러(${pct(g("ALCHOM"))}), 가정 외 ${money(v("ALCAWA", Y0))} → ${money(v("ALCAWA"))}달러(${pct(g("ALCAWA"))})`,
    ]);
    seriesTable(p, {
      caption: `식비 구성 (가구당 연평균, 달러)`, first: "항목", shareHead: "식비 중",
      rows: [
        seriesRow("식비 전체", ["FOODTO"], null), seriesRow("내식(가정 내 식품)", HOME, ["FOODTO"]), seriesRow("  가공식품", KIND.P, ["FOODTO"]), seriesRow("  음료(비알코올)", KIND.B, ["FOODTO"]), seriesRow("  신선식품", KIND.F, ["FOODTO"]),
        seriesRow("외식", ["FOODAW"], ["FOODTO"]), seriesRow("주류 : 가정 내", ["ALCHOM"], null), seriesRow("주류 : 가정 외", ["ALCAWA"], null),
      ],
      bold: [0, 1, 5],
    });
    p.chartRow(
      [
        {
          kind: "line", title: `내식 구성별·외식 지출 (${Y0}=100)`, cats: years.map(String), fmt: "0", labels: false, lastLabel: true, min: 90,
          series: [["가공식품", KIND.P, BLUE, "b"], ["음료", KIND.B, SKY, "t"], ["신선식품", KIND.F, GREEN, "t"], ["외식", ["FOODAW"], ORANGE, "t"]].map(([name, codes, color, pos]) => ({ name, color, pos, values: years.map((y) => Number(((100 * cat(all, y, codes)) / cat(all, Y0, codes)).toFixed(1))) })),
        },
        {
          kind: "col", title: `내식 구성 (가구당 연평균, 달러)`, cats: years.map(String), fmt: "#,##0", labelSize: 8,
          series: [["가공식품", KIND.P, BLUE], ["음료", KIND.B, SKY], ["신선식품", KIND.F, GREEN]].map(([name, codes, color]) => ({ name, color, values: years.map((y) => Math.round(cat(all, y, codes))) })),
        },
      ],
      13,
    );
    p.pageBreak();
    p.band(R ? `2. 품목별 : 가공식품·음료 ${procStats.length}개 품목 가운데 ${procStats.filter((s) => s.g > 0).length}개만 실질 증가` : `2. 품목별 : 스낵·즉석식품·치즈·탄산음료 등은 확대, 빵·가공육·가공 과채는 정체`);
    p.point(`가공식품·음료 증가율 상위 : ${list(procStats, 6)}`, [
      `하위 : ${list([...procStats].reverse(), 6)}`,
      `금액이 큰 품목(${Y1}) : ${[...procStats].sort((a, b) => b.v1 - a.v1).slice(0, 5).map((s) => `${short(s.label)} ${money(s.v1)}달러`).join(", ")}`,
    ]);
    {
      const rows = [];
      const bold = [];
      for (const [kind, name] of [["P", "가공식품 계"], ["B", "음료(비알코올) 계"], ["F", "신선식품 계"]]) {
        bold.push(rows.length);
        rows.push(seriesRow(name, KIND[kind], HOME));
        for (const c of FOOD_CATS.filter((x) => x[2] === kind)) rows.push(seriesRow(`  ${c[1]}`, c[3], HOME));
      }
      seriesTable(p, { caption: `내식 품목별 지출 (가구당 연평균, 달러) — 비중은 내식 대비`, first: "품목", shareHead: "내식 중", rows, bold, size: 9 });
    }
    p.note(`${R ? `실질 = 품목별 CPI-U 로 나눈 ${Y1}년 가격 기준. 구분별 계는 품목 실질 값의 합. ` : ""}${NOTE_2023}`);
    p.pageBreak();
    p.band(`3. PCE로 본 식품 품목별 총액 : 최근(${ytdLabel})까지`);
    {
      const stats = PCE_FOOD.slice(1).map(([code, label]) => ({ label: label.trim().replace(/\(.*\)/, ""), ...pStat(code) }));
      const byYtd = [...stats].sort((x, y) => y.ytd - x.ytd);
      p.point(`가정 내 식품·음료 ${yy(P0)}→${yy(PY)} ${pct(pStat("DFXARC").g)}, ${PY}년 ${pct(pStat("DFXARC").last)}, ${ytdLabel} ${pct(pStat("DFXARC").ytd)}, ${m3Label} ${pct(pStat("DFXARC").m3)} : 외식(${pct(pStat("DFSERC").ytd)})보다 ${pStat("DFXARC").ytd < pStat("DFSERC").ytd ? "낮은" : "높은"} 증가율`, [
        `${ytdLabel} : ${byYtd.slice(0, 3).map((x) => `${x.label} ${pct(x.ytd)}`).join(", ")} / ${byYtd.slice(-3).reverse().map((x) => `${x.label} ${pct(x.ytd)}`).join(", ")}`,
      ]);
    }
    pceTable(p, PCE_FOOD, `PCE 가정 내 식품·음료 세부 (${MODE}, 전년동기비)`);
    p.chartRow(
      [
        yoyLine(`PCE 전년동월비 (%, ${MODE})`, [["DFXARC", "가정 내 식품·음료", BLUE, "b"], ["DFSERC", "외식", ORANGE, "t"]]),
        yoyLine(`PCE 전년동월비 : 품목 묶음 (%, ${MODE})`, [["DMAPRC", "육류·가금류", BLUE, "b"], ["DCBPRC", "곡물·베이커리", ORANGE, "t"], ["DOFDRC", "기타 식품", GREEN]]),
      ],
      14,
    );
    if (R) p.note(`PCE 는 미국 전체 총액(인구 증가 포함)이고 CE 는 가구당 평균이라 수준과 증가율이 다름. ${PCE_REAL}`);
    else p.note(
      `PCE 는 미국 전체 총액(인구 증가 포함)이고 CE 는 가구당 평균이라 수준과 증가율이 다름. PCE 식품 품목은 묶음 사이에도 증가율이 비슷하고(${yy(P0)}→${yy(PY)} 대부분 17~20%), 더 세부로 가면 쇠고기·돼지고기·가금류가 같은 증가율로 나옴 : ` +
        `품목별 차이는 CE(2쪽)로, PCE 는 식품 전체의 최근 흐름을 보는 용도로 쓸 것.`,
    );
  }

  // ══════════════ 6. 식품 — 가구 특성별 ══════════════
  {
    const p = page("분석_식품_가구특성");
    p.title(`가구 특성별 가공식품 지출 (${Y0}→${Y1}, ${MODE})`, `자료 : BLS 가계지출조사(CE) 공개 마이크로데이터 집계 · 가구당 연평균 지출, ${USD} · 특화지수 = 내식 중 해당 품목 비중 ÷ 전체 가구의 비중 × 100`);
    const colCodes = FOOD_COLS.map(([head, keys]) => [head, keysCodes(keys)]);
    const index = (r, codes) => (100 * (cat(r.a, Y1, codes) / val(r.a, Y1, "FOODHO"))) / (cat(all, Y1, codes) / v("FOODHO"));
    CHARS.forEach((set, i) => {
      if (i) p.pageBreak();
      const rows = set.rows;
      const proc = (r, y = Y1) => cat(r.a, y, KIND.P);
      const hi = maxBy(rows, (r) => proc(r));
      const lo = minBy(rows, (r) => proc(r));
      const gHi = maxBy(rows, (r) => growth(proc(r, Y0), proc(r)));
      const gLo = minBy(rows, (r) => growth(proc(r, Y0), proc(r)));
      p.band(`${i + 1}. ${set.title}별`);
      p.point(`가공식품 지출(${Y1}) : 최고 ${hi.label} ${money(proc(hi))}달러, 최저 ${lo.label} ${money(proc(lo))}달러(${one(proc(hi) / proc(lo))}배). 증가율 최고 ${gHi.label} ${pct(growth(proc(gHi, Y0), proc(gHi)))}, 최저 ${gLo.label} ${pct(growth(proc(gLo, Y0), proc(gLo)))}`);
      // 집단마다 특화지수가 두드러진 품목 — 평균에서 가장 멀리 벗어난 집단 다섯까지
      const notes = rows
        .map((r) => {
          const idx = colCodes.map(([head, codes]) => ({ name: head.replace("\n", ""), v: index(r, codes) })).sort((a, b) => b.v - a.v);
          return { r, idx, spread: idx[0].v - idx.at(-1).v };
        })
        .sort((a, b) => b.spread - a.spread)
        .slice(0, rows.length > 6 ? 2 : 4);
      for (const { r, idx } of rows.map((r) => notes.find((n) => n.r === r)).filter(Boolean))
{
        const high = idx.slice(0, 2).filter((x) => x.v >= 103);
        const low = idx.slice(-2).reverse().filter((x) => x.v <= 97);
        const part = (list) => list.map((x) => `${x.name}(${Math.round(x.v)})`).join(", ");
        if (high.length || low.length) p.text(`· ${r.label} : ${[high.length ? `내식 중 비중이 높은 품목 ${part(high)}` : "", low.length ? `낮은 품목 ${part(low)}` : ""].filter(Boolean).join(" / ")}`, { sz: 10.5, indent: 2 }, { pad: 3 });
      }
      p.table({
        caption: `구성별 지출과 증가율 (${Y1}년 달러, ${Y0}→${Y1} %)`,
        spans: [9, 3, 4, 3, 4, 3, 4, 3, 4, 3],
        head: [set.title, "가구원\n(명)", "가공식품", "증가율", "음료", "증가율", "신선식품", "증가율", "외식", "증가율"],
        fmts: [null, "0.0", FMT.int, FMT.one, FMT.int, FMT.one, FMT.int, FMT.one, FMT.int, FMT.one],
        rows: [...rows, { label: "전체 가구", a: all, size: cuAll[Y1]["People in consumer unit"] }].map((r) => [r.label, r.size, proc(r), growth(proc(r, Y0), proc(r)), cat(r.a, Y1, KIND.B), catG(r.a, KIND.B), cat(r.a, Y1, KIND.F), catG(r.a, KIND.F), val(r.a, Y1, "FOODAW"), growth(val(r.a, Y0, "FOODAW"), val(r.a, Y1, "FOODAW"))]),
        bold: [rows.length],
        size: 9,
      });
      p.table({
        caption: `가공식품·음료 품목별 지출 (${Y1}년, 가구당 달러)`,
        spans: [10, ...colCodes.map(() => 3)],
        head: [set.title, ...colCodes.map(([head]) => head)],
        fmts: [null, ...colCodes.map(() => FMT.int)],
        rows: [...rows, { label: "전체 가구", a: all }].map((r) => [r.label, ...colCodes.map(([, codes]) => cat(r.a, Y1, codes))]),
        bold: [rows.length],
        size: 9,
      });
      p.table({
        caption: `특화지수 (${Y1}년, 전체 가구 = 100)`,
        spans: [10, ...colCodes.map(() => 3)],
        head: [set.title, ...colCodes.map(([head]) => head)],
        fmts: [null, ...colCodes.map(() => "0")],
        rows: rows.map((r) => [r.label, ...colCodes.map(([, codes]) => index(r, codes))]),
        size: 9,
      });
      if (set.char === "generation") p.note(`세대별 증가율에는 같은 세대가 나이 들며 소득·가구원이 늘어난 효과가 섞여 있음.`);
    });
    p.note(`베이커리 = 빵 + 쿠키·크래커 + 케이크·도넛 등, 가공 유제품 = 치즈 + 아이스크림 + 버터·크림·요거트 등. ${NOTE_SAMPLE}`);
  }

  // ══════════════ 7. 외식 ══════════════
  {
    const p = page("분석_외식");
    p.title(`외식 지출 상세 : 이용 형태별·가구 특성별 (${Y0}→${Y1}, ${MODE})`, `자료 : BLS 가계지출조사(CE) 공개 마이크로데이터 집계(가구당 연평균, 달러) · BEA PCE(총액) · ${TAIL}`);
    const fast = (a, y) => cat(a, y, A.fast.codes);
    const full = (a, y) => cat(a, y, A.full.codes);
    const nShare = (codes, y) => (100 * catValue(nomOf(all)[y], codes)) / nomOf(all)[y].FOODAW;
    p.band(`1. 이용 형태별 : 패스트푸드·포장·배달이 풀서비스 식당을 추월`);
    p.point(`외식 ${money(v("FOODAW", Y0))} → ${money(v("FOODAW"))}달러(${pct(g("FOODAW"))}) : 패스트푸드·포장·배달 ${money(fast(all, Y0))} → ${money(fast(all, Y1))}달러(${pct(catG(all, A.fast.codes))}), 풀서비스 식당 ${money(full(all, Y0))} → ${money(full(all, Y1))}달러(${pct(catG(all, A.full.codes))})`, [
      `외식 중 ${R ? "명목 " : ""}비중 : 패스트푸드·포장·배달 ${one(nShare(A.fast.codes, Y0))}% → ${one(nShare(A.fast.codes, Y1))}%, 풀서비스 ${one(nShare(A.full.codes, Y0))}% → ${one(nShare(A.full.codes, Y1))}%${R ? `. 물가 상승률 패스트푸드 ${pct(priceOf(nomG(A.fast.codes), catG(all, A.fast.codes)))}, 풀서비스 ${pct(priceOf(nomG(A.full.codes), catG(all, A.full.codes)))}` : ""}`,
      `여행 중 외식 ${money(cat(all, Y0, A.trip.codes))} → ${money(cat(all, Y1, A.trip.codes))}달러(${pct(catG(all, A.trip.codes))}) : ${Y0}→${Y0 + 1}년에 ${pct(growth(cat(all, Y0, A.trip.codes), cat(all, Y0 + 1, A.trip.codes)))} 늘어난 뒤 완만`,
      `가정 외 주류 ${money(v("ALCAWA", Y0))} → ${money(v("ALCAWA"))}달러(${pct(g("ALCAWA"))}), 가정 내 주류는 ${pct(g("ALCHOM"))}`,
    ]);
    seriesTable(p, {
      caption: `외식 이용 형태별 지출 (가구당 연평균, 달러) — 비중은 외식 대비`, first: "이용 형태", shareHead: "외식 중",
      rows: [seriesRow("외식 계", ["FOODAW"], null), ...AWAY_CATS.map(([, label, codes]) => seriesRow(`  ${label}`, codes, ["FOODAW"])), seriesRow("가정 외 주류(별도)", ["ALCAWA"], null)],
      bold: [0],
    });
    p.chartRow(
      [
        {
          kind: "line", title: `패스트푸드와 풀서비스 식당 (가구당 달러)`, cats: years.map(String), fmt: "#,##0", labels: false, lastLabel: true,
          series: [
            { name: "패스트푸드·포장·배달", values: years.map((y) => Math.round(fast(all, y))), color: BLUE, pos: "t" },
            { name: "풀서비스 식당", values: years.map((y) => Math.round(full(all, y))), color: ORANGE, pos: "b" },
          ],
        },
        yoyLine(`PCE 외식 전년동월비 (%, ${MODE})`, [["DMLSRC", "제한 서비스 식당(패스트푸드 등)", BLUE, "t"], ["DMOERC", "그 밖의 식당(풀서비스 등)", ORANGE, "b"]]),
      ],
      13,
    );
    p.note(`${R ? `실질 = 이용 형태별 CPI-U(제한 서비스 · 풀서비스 등)로 나눈 ${Y1}년 가격 기준. ` : ""}${Y0}년은 끼니(점심·저녁·간식·아침) × 이용 형태로 조사된 값을 이용 형태별로 더한 것, ${Y0 + 1}년부터는 이용 형태별로만 조사. 끼니별 구분은 ${Y0 + 1}년 이후 자료에 없음.`);
    p.pageBreak();
    p.band(`2. PCE로 본 외식 총액 : 최근(${ytdLabel})까지`);
    p.point(`외식(음식 서비스) ${yy(P0)}→${yy(PY)} ${pct(pStat("DFSERC").g)}, ${PY}년 ${pct(pStat("DFSERC").last)}, ${ytdLabel} ${pct(pStat("DFSERC").ytd)}, ${m3Label} ${pct(pStat("DFSERC").m3)}`, [
      `제한 서비스 식당 ${yy(P0)}→${yy(PY)} ${pct(pStat("DMLSRC").g)}, ${ytdLabel} ${pct(pStat("DMLSRC").ytd)} / 그 밖의 식당 ${pct(pStat("DMOERC").g)}, ${pct(pStat("DMOERC").ytd)}`,
    ]);
    pceTable(p, PCE_AWAY, `PCE 외식 세부 (${MODE}, 전년동기비)`);
    if (R) p.note(PCE_REAL);
    p.band(`3. 가구 특성별`);
    CHARS.forEach((set) => {
      p.block(() => {
        const rows = set.rows;
        const hi = maxBy(rows, (r) => val(r.a, Y1, "FOODAW"));
        const lo = minBy(rows, (r) => val(r.a, Y1, "FOODAW"));
        const fastLed = rows.filter((r) => fast(r.a, Y1) > full(r.a, Y1));
        const gHi = maxBy(rows, (r) => catG(r.a, A.fast.codes));
        p.point(`${set.title} : 외식 지출 최고 ${hi.label} ${money(val(hi.a, Y1, "FOODAW"))}달러, 최저 ${lo.label} ${money(val(lo.a, Y1, "FOODAW"))}달러. 패스트푸드가 풀서비스보다 많은 집단 ${fastLed.length ? fastLed.map((r) => r.label.replace(/\(.*\)/, "")).join("·") : "없음"}. 패스트푸드 증가율 최고 ${gHi.label} ${pct(catG(gHi.a, A.fast.codes))}`);
        p.table({
          spans: [9, 4, 3, 3, 3, 4, 3, 4, 3, 4],
          head: [set.title, `외식\n${Y1}`, "증가율", `식비 중\n외식 ${yy(Y0)}`, `식비 중\n외식 ${yy(Y1)}`, `패스트\n푸드 ${yy(Y1)}`, "증가율", `풀서비스\n${yy(Y1)}`, "증가율", `여행 중\n${yy(Y1)}`],
          fmts: [null, FMT.int, FMT.one, "0.0", "0.0", FMT.int, FMT.one, FMT.int, FMT.one, FMT.int],
          rows: [...rows, { label: "전체 가구", a: all }].map((r) => [r.label, val(r.a, Y1, "FOODAW"), growth(val(r.a, Y0, "FOODAW"), val(r.a, Y1, "FOODAW")), foodAwayShare(r.a, Y0), foodAwayShare(r.a, Y1), fast(r.a, Y1), catG(r.a, A.fast.codes), full(r.a, Y1), catG(r.a, A.full.codes), cat(r.a, Y1, A.trip.codes)]),
          bold: [rows.length],
          size: 9.5,
        });
      });
    });
    p.note(`${R ? "증가율은 실질, 식비 중 외식 비중은 명목 금액 기준. " : ""}${NOTE_SAMPLE}`);
  }

  // ══════════════ 8. 화장품 · 뷰티 ══════════════
  {
    const p = page("분석_화장품");
    p.title(`화장품·뷰티 지출 상세 : 종류별·가구 특성별 (${Y0}→${Y1}, ${MODE})`, `자료 : BLS 가계지출조사(CE) 공개 마이크로데이터 집계(가구당 연평균, 달러) · BEA PCE(총액) · ${TAIL}`);
    const cos = (a, y) => cat(a, y, B.cosmetics.codes);
    const svc = (a, y) => cat(a, y, B.service.codes);
    const other = [...B.deo.codes, ...B.device.codes, ...B.wig.codes];
    const peak = years.reduce((best, y) => (cos(all, y) > cos(all, best) ? y : best));
    p.band(`1. 종류별 : 화장품·향수·목욕용품이 가장 빠르게 증가`);
    p.point(`개인 위생·미용 ${money(v("PERSCA", Y0))} → ${money(v("PERSCA"))}달러(${pct(g("PERSCA"))}, 총지출 ${pct(growth(tot(Y0), tot(Y1)))}) : 제품 ${pct(g("PERSPR"))}, 서비스 ${pct(g("PERSSE"))}`, [
      `화장품·향수·목욕용품 ${money(cos(all, Y0))} → ${money(cos(all, Y1))}달러(${pct(catG(all, B.cosmetics.codes))}) : ${peak}년 ${money(cos(all, peak))}달러가 최고, ${R ? `물가 상승률 ${pct(priceOf(nomG(B.cosmetics.codes), catG(all, B.cosmetics.codes)))}(명목 ${pct(nomG(B.cosmetics.codes))})` : `제품 지출의 ${one((100 * cos(all, Y0)) / v("PERSPR", Y0))}% → ${one((100 * cos(all, Y1)) / v("PERSPR"))}%`}`,
      `헤어 제품 ${pct(catG(all, B.hair.codes))}, 구강·면도 용품 ${pct(catG(all, B.oral.codes))}, 데오도란트·여성 위생·기타 ${pct(catG(all, B.deo.codes))}, 미용 서비스 ${money(svc(all, Y0))} → ${money(svc(all, Y1))}달러(${pct(catG(all, B.service.codes))})`,
    ]);
    seriesTable(p, {
      caption: `개인 위생·미용 종류별 지출 (가구당 연평균, 달러) — 비중은 개인 위생·미용 대비`, first: "종류", shareHead: "뷰티 중",
      rows: [seriesRow("개인 위생·미용 계", ["PERSCA"], null), seriesRow("제품 계", ["PERSPR"], ["PERSCA"]), ...BEAUTY_CATS.filter((c) => c[0] !== "service").map(([, label, codes]) => seriesRow(`  ${label}`, codes, ["PERSCA"])), seriesRow("서비스(이·미용, 네일 등)", B.service.codes, ["PERSCA"])],
      bold: [0, 1, 8],
    });
    p.note(`${R ? `실질 = CPI-U "화장품·향수·목욕·네일 제품", "헤어·구강·면도·기타 제품", "이·미용 서비스" 지수로 나눈 ${Y1}년 가격 기준. ` : ""}화장품은 CE·PCE·CPI 모두 "화장품·향수·목욕(·네일) 제품" 한 묶음까지만 공개 : 스킨케어·색조·향수를 나눈 통계는 이 자료들에 없음. 헤어 제품과 구강·면도 용품은 2023년 분류 개편 전후를 묶어 맞춘 값.`);
    p.chartRow(
      [
        {
          kind: "col", title: `종류별 지출 (가구당 달러)`, cats: ["화장품·향수", "헤어", "구강·면도", "데오·기타", "미용 서비스"], fmt: "#,##0", labelSize: 8.5,
          series: [Y0, Y1].map((y, i) => ({ name: String(y), color: i ? BLUE : SKY, values: [B.cosmetics.codes, B.hair.codes, B.oral.codes, other, B.service.codes].map((codes) => Math.round(cat(all, y, codes))) })),
        },
        {
          kind: "line", title: `종류별 지출 (${Y0}=100)`, cats: years.map(String), fmt: "0", labels: false, lastLabel: true, min: 80,
          series: [["화장품·향수·목욕용품", B.cosmetics.codes, BLUE, "t"], ["헤어 제품", B.hair.codes, ORANGE], ["미용 서비스", B.service.codes, GREEN, "b"]].map(([name, codes, color, pos]) => ({ name, color, pos, values: years.map((y) => Number(((100 * cat(all, y, codes)) / cat(all, Y0, codes)).toFixed(1))) })),
        },
      ],
      14,
    );
    p.pageBreak();
    p.band(`2. PCE로 본 총액 : 최근(${ytdLabel})까지`);
    p.point(`화장품·향수·목욕·네일 제품 ${yy(P0)}→${yy(PY)} ${pct(pStat("DCOSRC").g)}, ${PY}년 ${pct(pStat("DCOSRC").last)}, ${ytdLabel} ${pct(pStat("DCOSRC").ytd)}, ${m3Label} ${pct(pStat("DCOSRC").m3)}`, [
      `헤어·구강·면도·기타 제품 ${pct(pStat("DOPHRC").g)}, ${ytdLabel} ${pct(pStat("DOPHRC").ytd)} / 미용실·이발소 등 ${pct(pStat("DBBBRC").g)}, ${pct(pStat("DBBBRC").ytd)}`,
    ]);
    pceTable(p, PCE_BEAUTY, `PCE 개인 위생·미용 세부 (${MODE}, 전년동기비)`);
    p.chartRow([yoyLine(`PCE 전년동월비 (%, ${MODE})`, [["DCOSRC", "화장품·향수·목욕·네일", BLUE, "t"], ["DOPHRC", "헤어·구강·면도 등", ORANGE, "b"], ["DBBBRC", "미용실·이발소 등", GREEN]])], 11);
    p.band(`3. 가구 특성별`);
    p.note(`기타 제품 = 데오도란트·여성 위생·기타 + 전기 미용 기기 + 가발. ${NOTE_SAMPLE}`);
    [AGE, ...CHARS].filter((c) => c.rows.length).forEach((set) => {
      p.block(() => {
        const rows = set.rows;
        const hi = maxBy(rows, (r) => cos(r.a, Y1));
        const lo = minBy(rows, (r) => cos(r.a, Y1));
        const sh = (r) => (100 * cos(r.a, Y1)) / r.a[Y1].TOTALE;
        const shHi = maxBy(rows, sh);
        const gHi = maxBy(rows, (r) => catG(r.a, B.cosmetics.codes));
        p.point(`${set.title} : 화장품·향수·목욕용품 최고 ${hi.label} ${money(cos(hi.a, Y1))}달러, 최저 ${lo.label} ${money(cos(lo.a, Y1))}달러. 총지출 대비 비중 최고 ${shHi.label} ${sh(shHi).toFixed(2)}%, 증가율 최고 ${gHi.label} ${pct(catG(gHi.a, B.cosmetics.codes))}`);
        p.table({
          spans: [9, 4, 3, 4, 3, 3, 3, 4, 3, 4],
          head: [set.title, `화장품·\n향수 ${yy(Y1)}`, "증가율", `총지출\n대비(%)`, `헤어\n${yy(Y1)}`, `구강·\n면도`, `기타\n제품`, `미용\n서비스`, "증가율", `뷰티 계\n${yy(Y1)}`],
          fmts: [null, FMT.int, FMT.one, "0.00", FMT.int, FMT.int, FMT.int, FMT.int, FMT.one, FMT.int],
          rows: [...rows, { label: "전체 가구", a: all }].map((r) => [r.label, cos(r.a, Y1), catG(r.a, B.cosmetics.codes), (100 * cos(r.a, Y1)) / r.a[Y1].TOTALE, cat(r.a, Y1, B.hair.codes), cat(r.a, Y1, B.oral.codes), cat(r.a, Y1, other), svc(r.a, Y1), catG(r.a, B.service.codes), val(r.a, Y1, "PERSCA")]),
          bold: [rows.length],
          size: 9.5,
        });
      });
    });
  }

  // ══════════════ 9. PCE ══════════════
  {
    const p = page("분석_PCE_최근동향");
    p.title(`PCE로 본 최근 소비 (${P0}년~${lastY}년 ${lastMo}월, ${MODE})`, `자료 : BEA 개인소비지출(PCE) ${R ? "품목별 실질 표(2.4.6U) · 연간 및 월간(계절조정 연율), 연쇄가격(2017년 연쇄 달러)" : "품목별 표(2.4.5U) · 연간 및 월간(계절조정 연율), 경상가격"} · 전년동기비`);
    const T = pStat(total.code);
    const mainRows = pceRows.filter((r) => r.depth === 3 && PCE_MAIN[r.label.replace(/\s*\([^)]*\d[^)]*\)\s*$/, "")]).map((r) => ({ label: PCE_MAIN[r.label.replace(/\s*\([^)]*\d[^)]*\)\s*$/, "")], ...pStat(r.code) }));
    const byYtd = [...mainRows].sort((a, b) => b.ytd - a.ytd);
    const big = pceRows.filter((r) => ["Goods", "Durable goods", "Nondurable goods", "Services"].includes(r.label));
    p.band(`1. 총량과 품목`);
    p.point(`${MODE} PCE ${yy(P0)}→${yy(PY)} 연평균 ${pct(T.cagr)}, ${PY}년 ${pct(T.last)}, ${ytdLabel} ${pct(T.ytd)}, ${m3Label} ${pct(T.m3)}`, [
      ...(R ? [`${ytdLabel} 명목 ${pct(nomYtd(total.code))} = 물가 ${pct(priceYtd(total.code))} + 실질 ${pct(T.ytd)}`] : []),
      `${ytdLabel} 증가율 상위 : ${byYtd.slice(0, 4).map((s) => `${s.label} ${pct(s.ytd)}`).join(", ")}`,
      `하위 : ${byYtd.slice(-4).reverse().map((s) => `${s.label} ${pct(s.ytd)}`).join(", ")}`,
    ]);
    pceTable(p, [[total.code, "개인소비지출(PCE)", true], ...big.map((r) => [r.code, { Goods: "재화", "Durable goods": "  내구재", "Nondurable goods": "  비내구재", Services: "서비스" }[r.label], !r.label.includes("urable")]), ...pceRows.filter((r) => r.depth === 3 && PCE_MAIN[r.label.replace(/\s*\([^)]*\d[^)]*\)\s*$/, "")]).map((r) => [r.code, `    ${PCE_MAIN[r.label.replace(/\s*\([^)]*\d[^)]*\)\s*$/, "")]}`])], `PCE 품목별 (${MODE}, 전년동기비)`);
    p.pageBreak();
    p.chartRow(
      [
        yoyLine(`PCE 전년동월비 (%, ${MODE})`, [[total.code, "PCE 전체", BLUE], ...big.filter((r) => r.label === "Goods" || r.label === "Services").map((r) => [r.code, r.label === "Goods" ? "재화" : "서비스", r.label === "Goods" ? ORANGE : GREEN, r.label === "Goods" ? "b" : "t"])]),
        { kind: "bar", title: `품목별 증가율 (%, ${ytdLabel} 전년동기비)`, cats: byYtd.map((s) => s.label), series: [{ name: "증가율", values: byYtd.map((s) => Number(s.ytd.toFixed(1))), color: BLUE }], fmt: FMT.one, legend: false, labelSize: 8 },
      ],
      16,
    );
    p.note(`${R ? `${PCE_REAL} ` : ""}PCE 는 가계가 직접 내지 않는 지출(고용주·정부가 낸 의료비, 자가 귀속임대료 등)을 포함한 미국 전체 총액으로 가계지출조사와 범위가 다름. 식품·외식·화장품의 PCE 세부는 각 시트에 실음.`);
  }

  if (R) {
    const p = page("분석_실질화_기준");
    const ITEM_KO = { TOTALE: "총지출·소득", FOODTO: "식비", ALCHOM: "주류 : 가정 내", ALCAWA: "주류 : 가정 외", GASFUE: "휘발유·연료", PERSPR: "개인 위생·미용 제품", PERSSE: "개인 위생·미용 서비스", ...Object.fromEntries(CE_ITEMS.map(([code, label]) => [code, short(label)])) };
    const ys = real.years;
    const tableOf = (kinds, first, caption) =>
      p.table({
        caption,
        spans: [8, 14, ...ys.map(() => 3), 3],
        head: [first, "나눈 물가지수 (CPI-U 품목 · 코드)", ...ys.map(String), `상승률\n(%)`],
        fmts: [null, null, ...ys.map(() => "0.0"), FMT.one],
        rows: real.rows.filter((r) => kinds.includes(r.kind)).map((r) => [short(r.label ?? ITEM_KO[r.key] ?? r.key), r.items.length > 1 ? `${r.items.length}개 지수 평균 (${r.items.join(" · ")})` : r.cpi.replace(/ 및 /g, "·").replace("(패스트푸드 등)", ""), ...r.index, growth(r.index[0], r.index.at(-1))]),
        size: 9,
      });
    p.title(`실질화 기준 : 품목별로 짝지은 소비자물가지수`, `자료 : BLS 소비자물가지수(CPI-U, 미국 도시 평균, 비계절조정 연평균) · 지수는 ${Y1}년 = 100 으로 바꾼 값 · 상승률은 ${Y0}→${Y1}`);
    p.band(`1. 방법`);
    p.point(`실질 지출 = 명목 지출 × (${Y1}년 지수 ÷ 그 해 지수) : 단위는 ${Y1}년 가격 달러`, [
      `BLS 는 가계지출조사의 실질 값을 내지 않아 이 분석에서 품목마다 가장 가까운 CPI 품목을 짝지은 것. 집단(소득·인종 등)별 물가 차이는 반영하지 못함(모두 전국 평균 지수)`,
      `총지출과 소득은 전 품목 CPI. 큰 항목은 그 항목의 지수로 직접 나누므로 세부 품목 실질 값의 합과 조금 다름. PCE 는 BEA 의 실질(연쇄가격) 값을 그대로 씀`,
    ]);
    p.band(`2. 큰 항목`);
    tableOf(["항목"], "항목", `큰 항목 (${Y1}=100)`);
    p.pageBreak();
    p.band(`3. 내식 품목`);
    tableOf(["내식"], "품목", `내식 품목 (${Y1}=100)`);
    p.note(`가공육은 세 지수(베이컨·소시지 / 햄 / 기타 육류) 배율의 단순 평균. 신선 육류는 "육류·가금류·어류" 지수.`);
    p.pageBreak();
    p.band(`4. 외식·개인 위생·미용`);
    tableOf(["외식", "뷰티"], "품목", `외식 이용 형태 · 뷰티 종류 (${Y1}=100)`);
    p.note(`구내식당·학교 급식은 외식 전체 지수로 나눔 : CPI "직장·학교 급식" 지수는 2022~23년 무상 급식 종료로 급등해 지출 실질화에 맞지 않음.`);
  }

  for (const pg of pages) console.error(`${pg.name.padEnd(16)} 쪽별 높이(pt, 한도 ${PAGE_PT}): ${[...pg.pageHeights, Math.round(pg.used)].join(" · ")}`);
  const sheets = pages.map((pg) => ({ name: pg.name, xml: pg.xml(tabXml), drawing: pg.charts.length ? pg.drawingXml() : null, charts: pg.charts.map((c) => c.xml), printArea: pg.printArea }));
  sheets.push({ name: DATA_SHEET, xml: data.xml(`<sheetPr>${tabXml}</sheetPr>`), drawing: null, charts: [] });
  return { sheets, styles };
}
