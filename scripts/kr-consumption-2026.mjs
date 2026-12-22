#!/usr/bin/env node
// 한국 소비 2026년 심층 분석 — 2027년 소비 전망의 바탕 자료 (사용자 지시, 2026-12-22)
//   소비환경 · 품목별 · 식생활 · 뷰티/패션 · 여가 · 인구특성별로 2026년에 달라진 점을 정리하고, 2027년으로 이어질 요인을 가른다.
//   형식은 美 분석(scripts/us-consumption-2026.mjs)과 같다 : 빨간 탭 분석 시트(A4 세로) + 원자료 시트.
//
//   node scripts/kr-2026-fetch.mjs          (KOSIS · ECOS 자료를 kr_consumption/data2026/ 에 받는다)
//   node scripts/kr-consumption-2026.mjs    (엑셀을 쓴다. --text 문장만 찍기 · --out 경로)
//
// 문장 속 수치는 모두 자료에서 계산해 넣는다. 어느 항목을 문장에 올릴지와 "2027년 방향" 판단은 2026-12-22 자료를 보고 사람이 고른 것이다.
// 표기 규칙 : 증감률(전년 동기 대비)은 부호를 붙이고(+5.4% · △1.0%), 비중 · 비율 · 수준은 부호 없이 쓴다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import { Styles, Page, ChartData, FMT, BLUE, ORANGE, SKY, GREEN, DATA_SHEET } from "./lib/us-analysis.mjs";
import { growth, loadHousehold, loadKr, mo, qt } from "./lib/kr-2026-data.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argOf = (flag) => (process.argv.indexOf(flag) > 0 ? process.argv[process.argv.indexOf(flag) + 1] : undefined);
const Y = 2026;
const DIR = path.join(ROOT, "kr_consumption");
const OUT = argOf("--out") ?? path.join(DIR, `KR_consumption_${Y}_분석.xlsx`);

// ════════ 자료 ════════
const k = loadKr(path.join(DIR, "data2026"));
const HH_FILE = path.join(ROOT, "data", "household", `${Y}Q3.json`);
const hh = loadHousehold(HH_FILE);
const research = JSON.parse(readFileSync(path.join(DIR, "research_2026.json"), "utf8"));

const RM = Number(mo.last(k.retail("G0")).slice(4)); // 소매판매 · 서비스업 · 온라인쇼핑의 마지막 달
const CM = Number(mo.last(k.cpi("0")).slice(4)); // 소비자물가의 마지막 달
const QN = Number(qt.last(k.gdp.realNsa.get("1010110")).slice(5)); // 국민계정 · 가계동향의 마지막 분기
if (hh.quarters.at(-1) !== `${Y}Q${QN}`) throw new Error("가계동향조사와 국민계정의 마지막 분기가 다르다");
const yy = (y) => `'${String(y).slice(2)}`;
const NOW = `${yy(Y)}.1~${RM}월`, PREV = `${yy(Y - 1)}.1~${RM}월`;
const QNOW = `${yy(Y)}.1~${QN}분기`, QPREV = `${yy(Y - 1)}.1~${QN}분기`;
const H2 = `7~${RM}월`;

const pct = (v) => (Number.isFinite(v) ? (Math.abs(v) < 0.05 ? "0.0%" : v < 0 ? `△${Math.abs(v).toFixed(1)}%` : `+${v.toFixed(1)}%`) : "-");
const sign = (v) => (Math.abs(v) < 0.05 ? "0.0" : v < 0 ? `△${Math.abs(v).toFixed(1)}` : `+${v.toFixed(1)}`);
const one = (v) => (Number.isFinite(v) ? v.toFixed(1) : "-");
const rate = (v) => (Number.isFinite(v) ? v.toFixed(2) : "-");
const num = (v) => Math.round(v).toLocaleString("en-US");
const r1 = (v) => (Number.isFinite(v) ? Number(v.toFixed(1)) : NaN);
const LEGEND = "표기 : +/△ 붙은 %는 전년 동기 대비 증감률(YoY), 부호 없는 %는 비중·비율·수준";
const move = (s, label) => `${label ? `${label} ` : ""}${pct(s.g25)} → ${pct(s.g26)}`;

const cache = new Map();
const memo = (key, fn) => (cache.has(key) ? cache.get(key) : cache.set(key, fn()).get(key));
/** 지수 계열(소매판매 · 업태 · 서비스업) : 경상 · 불변의 1~RM월 평균 전년 동기비 */
const indexStat = (get, tag) => (code) =>
  memo(`${tag}${code}`, () => {
    const n = get(code, "T1"), r = get(code, "T2");
    if (!n) throw new Error(`${tag} 에 ${code} 가 없다`);
    const g25 = mo.g(n, Y - 1, RM), g26 = mo.g(n, Y, RM);
    return { g25, g26, d: g26 - g25, r25: mo.g(r, Y - 1, RM), r26: mo.g(r, Y, RM), h1: mo.g(n, Y, 6), h2: mo.g(n, Y, RM, 7), rh1: mo.g(r, Y, 6), rh2: mo.g(r, Y, RM, 7), n, r };
  });
const R = indexStat(k.retail, "소매"), CH = indexStat(k.channel, "업태"), SV = indexStat(k.service, "서비스");
/** 온라인쇼핑 거래액 */
const ON = (code) =>
  memo(`온${code}`, () => {
    const s = k.online(code);
    const g25 = mo.g(s, Y - 1, RM), g26 = mo.g(s, Y, RM);
    return { g25, g26, d: g26 - g25, h1: mo.g(s, Y, 6), h2: mo.g(s, Y, RM, 7), level: (mo.avg(s, Y, RM) * RM) / 1e6, mobile: mo.g(k.online(code, "10"), Y, RM), s };
  });
/** 소비자물가 — 품목 이름 또는 코드 */
const P = (key) =>
  memo(`물${key}`, () => {
    const code = k.cpi(key) ? key : k.cpiCode(key);
    const s = k.cpi(code);
    if (!s) throw new Error(`소비자물가에 ${key} 가 없다`);
    const g25 = mo.g(s, Y - 1, CM), g26 = mo.g(s, Y, CM);
    return { g25, g26, d: g26 - g25, h1: mo.g(s, Y, 6), h2: mo.g(s, Y, CM, 7), last: mo.yoy(s, `${Y}${String(CM).padStart(2, "0")}`), s };
  });
const PK = (code) =>
  memo(`성질${code}`, () => {
    const s = k.cpiKind(code);
    const g25 = mo.g(s, Y - 1, CM), g26 = mo.g(s, Y, CM);
    return { g25, g26, d: g26 - g25, h1: mo.g(s, Y, 6), h2: mo.g(s, Y, CM, 7), last: mo.yoy(s, `${Y}${String(CM).padStart(2, "0")}`), s };
  });
/** 국민계정 — 가계 최종소비지출(목적별 · 형태별), 1~QN분기 누계 전년 동기비 */
const N = (kind, code) =>
  memo(`계정${kind}${code}`, () => {
    const n = k.hh[`${kind}Nom`].get(code), r = k.hh[`${kind}Real`].get(code);
    const g25 = qt.g(n, Y - 1, QN), g26 = qt.g(n, Y, QN);
    return { g25, g26, d: g26 - g25, r25: qt.g(r, Y - 1, QN), r26: qt.g(r, Y, QN), q: [1, 2, 3].slice(0, QN).map((q) => qt.yoy(n, `${Y}Q${q}`)), rq: [1, 2, 3].slice(0, QN).map((q) => qt.yoy(r, `${Y}Q${q}`)), level: qt.sum(n, Y, QN) / 1000, n, r };
  });
/** 가계동향조사 — 집단 · 항목의 1~QN분기 평균 전년 동기비 */
const H = (group, item) =>
  memo(`가계${group}${item}`, () => {
    const g25 = hh.g(group, item, Y - 1, QN), g26 = hh.g(group, item, Y, QN);
    return { g25, g26, d: g26 - g25, level: hh.avg(group, item, Y, QN), h1: hh.g(group, item, Y, 2), q3: growth(hh.v(group, item, `${Y - 1}Q${QN}`), hh.v(group, item, `${Y}Q${QN}`)) };
  });
const GROUPS = hh.groups.map((g) => g.name);
const AGE = hh.groups.filter((g) => g.kind === "세대").map((g) => g.name);
const INC = hh.groups.filter((g) => g.kind === "소득").map((g) => g.name);
const I = {
  income: "소득", disp: "처분가능소득(소득−비소비지출)", cons: "소비지출", nonc: "비소비지출", interest: "이자비용", transfer: "이전소득", work: "근로소득", biz: "사업소득",
  food: "식품(내식+외식)", home: "내식(식료품·비주류음료, 건강보조식품 제외)", away: "외식(식사비)", fresh: "농축수산물(곡물·육류·수산·유제품알·과일·채소·해조)", processed: "가공식품·음료",
  bf: "뷰티/패션", fashion: "패션(의류·신발+시계·장신구)", beauty: "뷰티(위생·이미용용품+이미용서비스+이미용기기)",
  leisure: "여가(오락·문화+숙박+방송·콘텐츠)", travel: "여행·숙박(단체·국외여행비+숙박비)", culture: "문화·콘텐츠(문화서비스+방송·콘텐츠+서적·음반 등)", sports: "운동·오락·취미(시설이용+용품+내구재)", pet: "반려동물·화훼(용품+서비스)",
  car: "자동차구입", housing: "주거·수도·광열", health: "보건", edu: "교육", transport: "교통·운송",
};
for (const name of Object.values(I)) if (!hh.items.some((it) => it.name === name)) throw new Error(`가계동향 항목이 없다 : ${name}`);
const apc = (group, y, last = QN, first = 1) => (100 * hh.avg(group, I.cons, y, last, first)) / hh.avg(group, I.disp, y, last, first);

// 금융 · 심리
const F = k.fin;
const M = (m) => `${Y}${String(m).padStart(2, "0")}`;
const baseRate = F.baseRate.get("0101000"), loanHH = F.loanRate.get("BECBLA03"), loanMtg = F.loanRate.get("BECBLA0302");
const kospi = F.kospi.get("1070000"), fx = F.fx.get("0000003|0000100");
const credit = F.hhCredit.get("1000000");
const ccsi = k.csi("FME");
const lastOf = (s) => s.get(mo.last(s));
const lastMoOf = (s) => Number(mo.last(s).slice(4));
const kospiPeak = [...kospi].filter(([t]) => t.startsWith(String(Y))).sort((a, b) => b[1] - a[1])[0];
const travel = { bal: F.bop.get("2C0000"), in: F.bop.get("2C1000"), out: F.bop.get("2C2000") };
const BM = lastMoOf(travel.bal);
const sumMo = (s, y, last) => mo.avg(s, y, last) * last;
const jobsDiff = (age, y = Y) => mo.avg(k.jobs(age), y, CM) - mo.avg(k.jobs(age), y - 1, CM);
const gdpC = { real: k.gdp.realNsa.get("1010110"), nom: k.gdp.nomNsa.get("1010110"), sa: k.gdp.realSa.get("1010110"), gdpReal: k.gdp.realNsa.get("10601") };
const qoq = (s, t) => {
  const y = Number(t.slice(0, 4)), q = Number(t.slice(5));
  return growth(s.get(q === 1 ? `${y - 1}Q4` : `${y}Q${q - 1}`), s.get(t));
};
const QUARTERS = [`${Y - 1}Q3`, `${Y - 1}Q4`, `${Y}Q1`, `${Y}Q2`, `${Y}Q3`].filter((t) => gdpC.real.has(t));
const qLabel = (t) => `${yy(t.slice(0, 4))}.${t.slice(5)}Q`;

// ════════ 시트 쓰기 도구 ════════
{
  const { block, band, point, note, title } = Page.prototype;
  Page.prototype.block = function (fn) {
    if (this.inBlock) return fn();
    this.inBlock = true;
    try {
      block.call(this, () => {
        if (this.pendingBand) {
          const text = this.pendingBand;
          this.pendingBand = null;
          band.call(this, text);
        }
        fn();
      });
    } finally {
      this.inBlock = false;
    }
  };
  Page.prototype.band = function (text) {
    this.pendingBand = text;
  };
  Page.prototype.point = function (head, details) {
    this.block(() => point.call(this, head, details));
  };
  Page.prototype.note = function (value) {
    this.block(() => note.call(this, value));
  };
  Page.prototype.title = function (main, sub) {
    return title.call(this, main, sub.includes("표기 :") ? sub : `${sub} · ${LEGEND}`);
  };
}
const styles = new Styles();
const data = new ChartData();
const TAB = { analysis: "FFE60012", kosis: "FF0000FF", ecos: "FFFF8C00", cpi: "FF7030A0", hh: "FF00A651", guide: "FF808080" };
const pages = [];
const page = (name) => (pages.push(new Page(name, styles, data)), pages.at(-1));
const pairBar = (title, list, extra = {}) => ({
  kind: "col", title, cats: list.map((x) => x[0]), fmt: "0.0", labelSize: 8, legend: true,
  series: [{ name: extra.prev ?? PREV, values: list.map((x) => r1(x[1])), color: SKY }, { name: extra.now ?? NOW, values: list.map((x) => r1(x[2])), color: BLUE }],
  ...extra,
});
const lineMonths = [...k.retail("G0").keys()].filter((t) => t >= `${Y - 2}01`).sort();
const monthName = (t) => `${t.slice(2, 4)}.${Number(t.slice(4))}`;
/** 월별 전년 동월비 꺾은선 — list: [계열(Map), 이름, 색, 라벨 위치] */
const yoyLine = (title, list, extra = {}) => {
  const months = extra.months ?? lineMonths;
  return { kind: "line", title, cats: months.map(monthName), skip: 6, lastLabel: true, labels: false, fmt: "0.0", series: list.map(([s, name, color, pos]) => ({ name, color, pos, values: months.map((t) => r1(mo.yoy(s, t))) })), ...extra };
};
const levelLine = (title, list, extra = {}) => {
  const months = extra.months ?? lineMonths;
  return { kind: "line", title, cats: months.map(monthName), skip: 6, lastLabel: true, labels: false, fmt: extra.fmt ?? "0.0", series: list.map(([s, name, color, pos]) => ({ name, color, pos, values: months.map((t) => s.get(t) ?? NaN) })), ...extra };
};
const boldRows = (list) => list.map((r, i) => (r.bold ? i : -1)).filter((i) => i >= 0);

// ── 변화 요인(외부 자료) : research_2026.json 의 문장에 계산값과 출처 번호를 채워 넣는다 ──
const refOrder = [];
const refSheets = new Map();
let refSheet = "";
function fill(text) {
  return text
    .replace(/\{r:(\w+)\}/g, (_, c) => move(R(c)))
    .replace(/\{rr:(\w+)\}/g, (_, c) => pct(R(c).r26))
    .replace(/\{ch:(\w+)\}/g, (_, c) => move(CH(c)))
    .replace(/\{sv:(\w+)\}/g, (_, c) => move(SV(c)))
    .replace(/\{on:(\w+)\}/g, (_, c) => move(ON(c)))
    .replace(/\{onh2:(\w+)\}/g, (_, c) => pct(ON(c).h2))
    .replace(/\{cpi:([^}]+)\}/g, (_, name) => pct(P(name).g26))
    .replace(/\[([A-Za-z]\w*)\]/g, (all, key) => {
      if (!research.sources[key]) throw new Error(`research_2026.json 에 출처 ${key} 가 없다`);
      if (!refOrder.includes(key)) refOrder.push(key);
      refSheets.set(key, new Set([...(refSheets.get(key) ?? []), refSheet]));
      return `[${refOrder.indexOf(key) + 1}]`;
    });
}
const DRIVER_TITLE = "변화 요인 : 외부 자료로 본 배경 ([번호]는 참고자료 시트)";
function drivers(p, key, title = DRIVER_TITLE) {
  const list = research.sections[key];
  if (!list?.length) return;
  refSheet = p.name;
  p.band(title);
  for (const item of list) p.point(fill(item.head), item.details.map(fill));
}
/** 지수 품목 표 — rows: [코드, 이름, 굵게] */
const IDX_HEAD = ["품목", `${PREV}\n증가율(%)`, `${NOW}\n증가율(%)`, "변화\n(%p)", `불변(물량)\n증가율(%)`, `상반기\n증가율(%)`, `${H2}\n증가율(%)`];
const IDX_SPANS = [13, 5, 5, 4, 5, 4, 4];
const IDX_FMTS = [null, FMT.one, FMT.one, FMT.pp, FMT.one, FMT.one, FMT.one];
const idxTable = (p, stat, list, caption, extra = {}) =>
  p.block(() =>
    p.table({
      caption, spans: IDX_SPANS, head: IDX_HEAD, fmts: IDX_FMTS, size: 9.5,
      rows: list.map(([code, label]) => {
        const s = stat(code);
        return [label, s.g25, s.g26, s.d, s.r26, s.h1, s.h2];
      }),
      bold: list.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0),
      ...extra,
    }),
  );
const IDX_NOTE = `증가율은 1~${RM}월 평균의 전년 동기비(%, YoY), 경상(명목) 기준. 불변은 가격 변동을 뺀 물량 증가율(${NOW}). 변화 = ${NOW} 증가율 − ${PREV} 증가율.`;
/** 소비자물가 품목 표 — list: [품목 이름 또는 코드, 표시 이름, 굵게] */
const cpiTable = (p, list, caption, extra = {}) =>
  p.block(() =>
    p.table({
      caption, spans: extra.spans ?? [12, 5, 5, 4, 5, 5, 4], size: 9.5,
      head: ["품목", `${yy(Y - 1)}.1~${CM}월\n상승률(%)`, `${yy(Y)}.1~${CM}월\n상승률(%)`, "변화\n(%p)", "상반기\n상승률(%)", `7~${CM}월\n상승률(%)`, `${CM}월\n상승률(%)`],
      fmts: [null, FMT.one, FMT.one, FMT.pp, FMT.one, FMT.one, FMT.one],
      rows: list.map(([key, label, , kind]) => {
        const s = kind ? PK(key) : P(key);
        return [label ?? key, s.g25, s.g26, s.d, s.h1, s.h2, s.last];
      }),
      bold: list.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0),
      ...extra,
    }),
  );
/** 가계동향 항목 표 — 전체 가구, list: [항목 이름, 표시 이름, 굵게] */
const hhTable = (p, list, caption, extra = {}) =>
  p.block(() =>
    p.table({
      caption, spans: [14, 5, 5, 5, 4, 4, 3], size: 9.5,
      head: ["항목", `${QNOW}\n월평균(천원)`, `${QPREV}\n증가율(%)`, `${QNOW}\n증가율(%)`, "변화\n(%p)", "상반기\n증가율(%)", `${QN}분기\n(%)`],
      fmts: [null, FMT.int, FMT.one, FMT.one, FMT.pp, FMT.one, FMT.one],
      rows: list.map(([item, label]) => {
        const s = H("전체", item);
        return [label ?? item, s.level / 1000, s.g25, s.g26, s.d, s.h1, s.q3];
      }),
      bold: list.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0),
      ...extra,
    }),
  );
const HH_NOTE = `가계동향조사는 가구당 월평균 지출(명목)의 1~${QN}분기 평균, 전년 동기비(%, YoY). 국가데이터처 마이크로데이터를 직접 집계한 값(전국 1인 이상 가구)으로 공표 통계표와 소수점 아래가 다를 수 있음.`;

const SRC = `자료 : 한국은행 국민계정(~${QN}분기) · 국가데이터처 소매판매·서비스업생산·온라인쇼핑(~${RM}월)·소비자물가(~${CM}월)·가계동향조사(~${QN}분기)`;
const tC = { real: qt.g(gdpC.real, Y, QN), real25: qt.g(gdpC.real, Y - 1, QN), nom: qt.g(gdpC.nom, Y, QN), nom25: qt.g(gdpC.nom, Y - 1, QN) };
const saQ = QUARTERS.filter((t) => t.startsWith(String(Y))).map((t) => qoq(gdpC.sa, t));
const hAll = { income: H("전체", I.income), disp: H("전체", I.disp), cons: H("전체", I.cons), nonc: H("전체", I.nonc), interest: H("전체", I.interest) };
const fc = Object.fromEntries(research.forecasts.map((f) => [f.who, f]));

// ══════════════ 1. 요약 ══════════════
{
  const p = page("분석_요약");
  p.title(`韓 소비 ${Y}년 : 달라진 점과 ${Y + 1}년으로 이어질 요인`, `${SRC} · 명목(경상) 기준 · ${LEGEND}`);

  p.band(`1. 소비환경 : 상반기 확대, 하반기 둔화(상고하저)`);
  p.point(`민간소비 증가율(1~${QN}분기) 명목 ${pct(tC.nom25)} → ${pct(tC.nom)}, 실질 ${pct(tC.real25)} → ${pct(tC.real)} : 실질 전기 대비는 ${saQ.map(pct).join(" → ")}로 ${QN}분기에 감소 전환`, [
    `기준금리 ${rate(baseRate.get(`${Y - 1}12`))}% → ${rate(lastOf(baseRate))}%, 가계대출 금리 ${rate(loanHH.get(`${Y - 1}12`))}% → ${rate(lastOf(loanHH))}% : ${QN}분기 가구 이자비용 ${pct(hAll.interest.q3)}, 처분가능소득 ${pct(hAll.disp.q3)}`,
    `소비자물가 상승률 ${pct(P("0").g25)} → ${pct(P("0").g26)}(석유류 ${pct(PK("2125").g26)}), KOSPI 는 ${Number(kospiPeak[0].slice(4))}월 말 ${num(kospiPeak[1])} → ${lastMoOf(kospi)}월 말 ${num(lastOf(kospi))}`,
  ]);

  p.band(`2. 품목별 : 명목 확대는 유가·외국인 소비·금융 서비스, 내구재는 하반기 감소`);
  p.point(`소매판매액 증가율(경상) ${move(R("G0"))}, 물량(불변)은 ${pct(R("G0").r26)} : 상반기 ${pct(R("G0").h1)} → ${H2} ${pct(R("G0").h2)}`, [
    `확대 : 차량연료 ${move(R("G35"))}, 화장품 ${move(R("G33"))}, 의복 ${move(R("G21"))}, 백화점 ${move(CH("A1"))} / 축소 : 승용차 ${move(R("G11"))}, 대형마트 ${move(CH("A2"))}`,
  ]);

  p.band(`3. 식생활·뷰티·여가 (명목 증가율, 전년 동기 대비)`);
  p.point(`식생활 : 가구 내식 지출 ${move(H("전체", I.home))}, 외식 ${move(H("전체", I.away))}(${QN}분기 ${pct(H("전체", I.away).q3)}), 음식점업 물량 ${pct(SV("I561").r26)}`);
  p.point(`뷰티·패션 : 화장품 판매 ${pct(R("G33").g26)}·백화점 ${pct(CH("A1").g26)}, 가구 패션 지출은 상반기 ${pct(H("전체", I.fashion).h1)} → ${QN}분기 ${pct(H("전체", I.fashion).q3)}`);
  p.point(`여가 : 가구 여가 지출 ${move(H("전체", I.leisure))} : 국제항공료 ${pct(P("국제항공료").g26)} 등 여행비 상승이 지출액 확대, 여행사업 물량은 ${pct(SV("N752").r26)}`);

  p.band(`4. 인구특성별 : 5분위가 지출 증가 주도, 1분위는 소득 정체 속 소비성향 상승`);
  p.point(`소비지출 증가율 ${AGE.map((g) => `${g} ${pct(H(g, I.cons).g26)}`).join(", ")}`, [
    `평균소비성향(처분가능소득 대비) 1분위 ${one(apc("1분위", Y - 1))}% → ${one(apc("1분위", Y))}%, 5분위 ${one(apc("5분위", Y - 1))}% → ${one(apc("5분위", Y))}% : 처분가능소득 증가율 1분위 ${pct(H("1분위", I.disp).g26)}, 5분위 ${pct(H("5분위", I.disp).g26)}`,
  ]);

  p.band(`5. ${Y + 1}년 시사점 : 민간소비 전망 +${fc["한국경제연구원"].c27}~${fc["KDI"].c27}%, 상반기 높은 기저, 하반기 낮은 기저`);
  p.point(`이어질 요인 : 금리·이자 부담, 가공식품·외식 등 2차 물가, 외국인 소비, 온라인·저가 채널 / 약해질 요인 : 유가發 명목 확대, 지원금 효과, 증시 자산효과`, [
    `새로 작용할 요인 : 반도체 호황의 소득 파급(시차), 2027년 예산 +13.3%, 지역사랑상품권 확대 / 위험 : AI 투자 둔화, 중동 재악화, 추가 금리 인상`,
  ]);
  p.block(() =>
    p.chartRow(
      [
        pairBar(`분야별 판매·생산 증가율 (%, YoY, 경상)`, [["음식\n료품", R("G31").g25, R("G31").g26], ["음식점", SV("I561").g25, SV("I561").g26], ["화장품", R("G33").g25, R("G33").g26], ["의복", R("G21").g25, R("G21").g26], ["숙박", SV("I55").g25, SV("I55").g26], ["여가\n서비스", SV("R").g25, SV("R").g26]]),
        yoyLine(`소매판매액 증가율 (%, YoY) : 경상·불변`, [[k.retail("G0", "T1"), "경상", BLUE, "t"], [k.retail("G0", "T2"), "불변", ORANGE, "b"]]),
      ],
      9,
    ),
  );
}

// ══════════════ 1-2. 변화 요인 ══════════════
{
  const p = page("분석_변화요인");
  p.title(`韓 소비 ${Y}년 : 무엇이 왜 달라졌나`, `수치는 국가데이터처·한국은행 통계에서 계산(${PREV} → ${NOW}, %, YoY) · 요인은 기관 발표·기업 실적·보도 본문에서 확인한 것([번호]는 참고자료 시트)`);
  drivers(p, "overview", "주요 변화와 요인");
}

// ══════════════ 2. 소비환경 ══════════════
{
  const p = page("분석_소비환경");
  p.title(`소비환경 (${Y}년)`, `자료 : 한국은행 국민계정·소비자동향조사·금리·가계신용·국제수지(ECOS) · 국가데이터처 소비자물가·경제활동인구조사·가계동향조사 · 두바이유는 FRED(IMF)`);

  p.band(`1. 민간소비 : 명목은 확대, 실질은 분기마다 둔화`);
  const resid = k.hh.typeNom.get("11201"), nonres = k.hh.typeNom.get("11301"), dom = k.hh.typeNom.get("11101");
  p.point(`민간소비 증가율(1~${QN}분기 누계) 명목 ${pct(tC.nom25)} → ${pct(tC.nom)}, 실질 ${pct(tC.real25)} → ${pct(tC.real)} : 분기별 실질은 ${QUARTERS.filter((t) => t.startsWith(String(Y))).map((t) => pct(qt.yoy(gdpC.real, t))).join(" → ")}`, [
    `비거주자(외국인) 국내 소비 ${pct(qt.g(nonres, Y - 1, QN))} → ${pct(qt.g(nonres, Y, QN))}로 급증 : 국내 소비지출(${pct(qt.g(dom, Y, QN))})에서 외국인 몫을 뺀 가계 최종소비지출은 ${pct(N("type", "12101").g26)}`,
    `거주자 국외 소비 ${pct(qt.g(resid, Y - 1, QN))} → ${pct(qt.g(resid, Y, QN))}로 둔화(2분기 ${pct(qt.yoy(resid, `${Y}Q2`))}) : 유가·환율 상승으로 해외여행 위축`,
  ]);
  p.block(() =>
    p.table({
      caption: `민간소비 분기별 증가율 (%, 전년 동기 대비 : 전기 대비 줄만 계절조정 전기비)`,
      spans: [13, 4, 4, 4, 4, 4, 7],
      head: ["항목", ...QUARTERS.map(qLabel), `${QNOW}\n누계`],
      fmts: [null, FMT.one, FMT.one, FMT.one, FMT.one, FMT.one, FMT.one],
      rows: [
        ["민간소비(명목)", ...QUARTERS.map((t) => qt.yoy(gdpC.nom, t)), tC.nom],
        ["민간소비(실질)", ...QUARTERS.map((t) => qt.yoy(gdpC.real, t)), tC.real],
        ["  실질, 전기 대비(계절조정)", ...QUARTERS.map((t) => qoq(gdpC.sa, t)), ""],
        ["국내총생산(실질)", ...QUARTERS.map((t) => qt.yoy(gdpC.gdpReal, t)), qt.g(gdpC.gdpReal, Y, QN)],
        ["국내 소비지출(명목)", ...QUARTERS.map((t) => qt.yoy(dom, t)), qt.g(dom, Y, QN)],
        ["  거주자 국외 소비(명목)", ...QUARTERS.map((t) => qt.yoy(resid, t)), qt.g(resid, Y, QN)],
        ["  비거주자 국내 소비(명목)", ...QUARTERS.map((t) => qt.yoy(nonres, t)), qt.g(nonres, Y, QN)],
      ],
      bold: [0, 1], size: 9.5,
    }),
  );

  p.band(`2. 소득·고용 : ${QN}분기에 처분가능소득 감소 전환, 취업자 증가 폭 축소`);
  const hq = (item) => QUARTERS.map((t) => growth(hh.v("전체", item, `${Number(t.slice(0, 4)) - 1}${t.slice(4)}`), hh.v("전체", item, t)));
  p.point(`가구 소득 증가율 ${pct(hAll.income.g25)} → ${pct(hAll.income.g26)}, 처분가능소득 ${pct(hAll.disp.g25)} → ${pct(hAll.disp.g26)} : 소비지출은 ${pct(hAll.cons.g25)} → ${pct(hAll.cons.g26)}로 소득보다 빠르게 증가, 평균소비성향 ${one(apc("전체", Y - 1))}% → ${one(apc("전체", Y))}%`, [
    `${QN}분기 : 비소비지출 ${pct(hAll.nonc.q3)}(이자비용 ${pct(hAll.interest.q3)}), 이전소득 ${pct(H("전체", I.transfer).q3)}로 처분가능소득 ${pct(hAll.disp.q3)}`,
    `취업자 증가 폭(1~${CM}월 평균, 전년 대비) ${one(jobsDiff("00", Y - 1))}천 명 → ${one(jobsDiff("00"))}천 명 : 15~29세 ${sign(jobsDiff("75"))}천 명, 60세 이상 ${sign(jobsDiff("60", Y - 1))}천 → ${sign(jobsDiff("60"))}천 명`,
  ]);
  const incRows = [[I.income, "소득", 1], [I.work, "  근로소득"], [I.biz, "  사업소득"], [I.transfer, "  이전소득"], [I.nonc, "비소비지출"], [I.interest, "  이자비용"], [I.disp, "처분가능소득", 1], [I.cons, "소비지출", 1]];
  p.block(() =>
    p.table({
      caption: `가구당 월평균 소득·지출 증가율 (%, 전년 동분기 대비, 명목) : 가계동향조사`,
      spans: [9, 4, 4, 4, 4, 4],
      head: ["항목", ...QUARTERS.map(qLabel)],
      fmts: [null, FMT.one, FMT.one, FMT.one, FMT.one, FMT.one],
      rows: incRows.map(([item, label]) => [label, ...hq(item)]),
      bold: incRows.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0), size: 9.5,
      chart: { kind: "col", title: `처분가능소득·소비지출 증가율 (%, YoY)`, cats: QUARTERS.map(qLabel), fmt: "0.0", labels: false, legend: true, series: [{ name: "처분가능소득", values: hq(I.disp).map(r1), color: SKY }, { name: "소비지출", values: hq(I.cons).map(r1), color: BLUE }] },
    }),
  );

  p.band(`3. 물가 : 석유류가 끌어올리고 농산물이 낮춤, 하반기에 가공식품·서비스로 확산`);
  p.point(`소비자물가 상승률 ${pct(P("0").g25)} → ${pct(P("0").g26)} : 석유류 ${pct(PK("2125").g25)} → ${pct(PK("2125").g26)}, 농산물 ${pct(PK("2111").g26)}, 근원(식료품·에너지 제외) ${pct(mo.g(F.cpiSpecial.get("DB"), Y - 1, CM))} → ${pct(mo.g(F.cpiSpecial.get("DB"), Y, CM))}`, [
    `상반기 → 7~${CM}월 : 가공식품 ${pct(PK("2121").h1)} → ${pct(PK("2121").h2)}, 내구재 ${pct(PK("2122").h1)} → ${pct(PK("2122").h2)}, 외식 제외 개인서비스 ${pct(PK("2239").h1)} → ${pct(PK("2239").h2)}`,
    `두바이유 ${one(mo.avg(k.oil, Y - 1, CM))} → ${one(mo.avg(k.oil, Y, CM))}달러(1~${CM}월 평균, 3월 ${one(k.oil.get(M(3)))}달러), 원/달러 평균 ${num(mo.avg(fx, Y - 1, CM))} → ${num(mo.avg(fx, Y, CM))}원(5월 ${num(fx.get(M(5)))}원 → ${CM}월 ${num(fx.get(M(CM)))}원)`,
  ]);
  const kindRows = [["00", "총지수", 1], ["211", "  농축수산물"], ["2111", "    농산물"], ["2112", "    축산물"], ["2113", "    수산물"], ["2121", "  가공식품"], ["2125", "  석유류"], ["2122", "  내구재"], ["213", "  전기·수도·가스"], ["221", "  집세"], ["222", "  공공서비스"], ["2231", "  외식"], ["2239", "  외식 제외 개인서비스"]];
  cpiTable(p, kindRows.map(([c, l, b]) => [c, l, b, "kind"]), `소비자물가 상승률 (%, YoY) : 품목 성질별`);
  {
    const months = [...PK("00").s.keys()].filter((t) => t >= `${Y - 2}01`).sort();
    p.block(() =>
      p.chartRow(
        [
          yoyLine(`석유류·농산물 물가 (%, YoY)`, [[PK("2125").s, "석유류", ORANGE, "t"], [PK("2111").s, "농산물", GREEN, "b"]], { months }),
          yoyLine(`총지수·가공식품·외식 물가 (%, YoY)`, [[PK("00").s, "총지수", BLUE, "b"], [PK("2121").s, "가공식품", ORANGE, "t"], [PK("2231").s, "외식", GREEN, "r"]], { months }),
        ],
        10,
      ),
    );
  }

  p.band(`4. 금리·부채·자산·심리 : 금리 인상 세 차례, 증시는 급등 후 조정`);
  const cq = qt.last(credit);
  p.point(`기준금리 ${rate(baseRate.get(`${Y - 1}12`))}% → ${rate(lastOf(baseRate))}%(7·8·11월 인상), 가계대출 금리(신규) ${rate(loanHH.get(`${Y - 1}12`))}% → ${rate(lastOf(loanHH))}%(${lastMoOf(loanHH)}월), 주택담보대출 ${rate(loanMtg.get(`${Y - 1}12`))}% → ${rate(lastOf(loanMtg))}%`, [
    `가계신용 잔액 ${num(credit.get(cq) / 1000)}조원(${qLabel(cq)} 말, ${pct(qt.yoy(credit, cq))}) : 판매신용 ${pct(qt.yoy(F.hhCredit.get("1200000"), cq))}`,
    `KOSPI(월말) ${num(kospi.get(`${Y - 1}12`))} → ${Number(kospiPeak[0].slice(4))}월 ${num(kospiPeak[1])} → ${lastMoOf(kospi)}월 ${num(lastOf(kospi))} : 서울 아파트 매매가격 ${pct(mo.yoy(F.housePrice.get("P63ACA"), mo.last(F.housePrice.get("P63ACA"))))}(KB, ${lastMoOf(F.housePrice.get("P63ACA"))}월 전년 동월 대비), 전국 주택 ${pct(mo.yoy(F.housePrice.get("P63A"), mo.last(F.housePrice.get("P63A"))))}`,
    `소비자심리지수 1월 ${one(ccsi.get(M(1)))} → 4월 ${one(ccsi.get(M(4)))} → ${lastMoOf(ccsi)}월 ${one(lastOf(ccsi))} : 금리수준전망 지수 ${k.csi("FMBG").get(M(1))} → ${lastOf(k.csi("FMBG"))}, 주택가격전망 ${k.csi("FMFB").get(M(7))}(7월) → ${lastOf(k.csi("FMFB"))}`,
  ]);
  const cols = [`${Y - 1}12`, M(3), M(6), M(9), M(10), M(11)];
  const lv = (s, f = (v) => v) => cols.map((t) => (s.has(t) ? f(s.get(t)) : ""));
  p.block(() =>
    p.table({
      caption: `금융·자산·심리 지표 수준 (금리 %, 지수, 원, 달러)`,
      spans: [9, 3, 3, 3, 3, 3, 3],
      head: ["지표", ...cols.map(monthName)],
      fmts: [null, "0.00", "0.00", "0.00", "0.00", "0.00", "0.00"],
      rows: [["기준금리(%)", ...lv(baseRate)], ["가계대출 금리(%)", ...lv(loanHH)], ["주택담보대출 금리(%)", ...lv(loanMtg)]],
      size: 9.5,
      chart: levelLine(`소비자심리지수 (장기 평균 = 100)`, [[ccsi, "소비자심리지수", BLUE, "t"]], { months: [...ccsi.keys()].filter((t) => t >= `${Y - 2}01`).sort(), min: 80 }),
      minRows: 7,
    }),
  );
  {
    // 위 표의 빈 줄에 지수 · 가격 줄을 서식만 달리해 이어 쓴다
    const top = p.next - 1 - 4 - 1; // 간격 1줄 + 빈 4줄 앞
    const spans = [9, 3, 3, 3, 3, 3, 3];
    const starts = spans.map((_, i) => spans.slice(0, i).reduce((a, b) => a + b, 0));
    const extra = [["KOSPI(월말)", lv(kospi), "#,##0"], ["원/달러(월평균)", lv(fx), "#,##0"], ["두바이유(달러)", lv(k.oil), "0.0"], ["소비자심리지수", lv(ccsi), "0.0"]];
    extra.forEach(([label, vals, fmt], at) => [label, ...vals].forEach((v, i) => p.put(top + 1 + at, starts[i], spans[i], v, { sz: 9.5, border: "all", h: typeof v === "number" ? "right" : i ? "center" : "left", fmt: typeof v === "number" ? fmt : undefined })));
  }

  p.band(`5. 국경 간 소비 : 외국인 지출 급증으로 여행수지 적자 축소`);
  p.point(`여행수입(외국인의 국내 지출) 1~${BM}월 ${num(sumMo(travel.in, Y, BM) / 100)}억 달러(${pct(mo.g(travel.in, Y, BM))}), 여행지급(내국인의 해외 지출) ${num(sumMo(travel.out, Y, BM) / 100)}억 달러(${pct(mo.g(travel.out, Y, BM))}) : 여행수지 적자 ${num(-sumMo(travel.bal, Y - 1, BM) / 100)}억 → ${num(-sumMo(travel.bal, Y, BM) / 100)}억 달러`);
  drivers(p, "env");
  p.note(`가계동향조사는 마이크로데이터 집계(전국 1인 이상). 취업자는 1~${CM}월 평균의 전년 대비 증감. 소비자물가는 2025=100 지수로 계산해 발표 당시(2020=100) 수치와 0.1~0.3%p 다를 수 있음. 두바이유는 IMF 월평균(FRED POILDUBUSDM).`);
}

// ══════════════ 3. 품목별 ══════════════
const PURPOSE = [["10101", "식료품·비주류음료"], ["10102", "주류·담배"], ["10103", "의류·신발"], ["10104", "주거·수도·광열"], ["10105", "가구·가사용품"], ["10106", "보건"], ["10107", "운송"], ["10108", "정보통신"], ["10109", "오락·스포츠·문화"], ["10110", "교육"], ["10111", "음식점·숙박"], ["101121", "보험·금융 서비스"], ["101122", "개인미용·기타"]];
const RETAIL = [["G0", "소매판매 총지수", 1], ["G1", "내구재", 1], ["G11", "  승용차"], ["G111", "    국산 승용차"], ["G112", "    수입 승용차"], ["G12", "  가전제품"], ["G13", "  통신기기·컴퓨터"], ["G14", "  가구"], ["G2", "준내구재", 1], ["G21", "  의복"], ["G22", "  신발·가방"], ["G23", "  오락·취미·경기용품"], ["G3", "비내구재", 1], ["G31", "  음식료품"], ["G32", "  의약품"], ["G33", "  화장품"], ["G34", "  서적·문구"], ["G35", "  차량연료"]];
const CHANNEL = [["A1", "백화점"], ["A2", "대형마트"], ["A3", "면세점"], ["A41", "체인 슈퍼마켓"], ["A42", "일반 슈퍼마켓·잡화점"], ["A5", "편의점"], ["A61", "승용차 소매점"], ["A62", "연료 소매점"], ["A71", "가전·컴퓨터·통신기기 전문점"], ["A72", "의복·신발·가방 전문점"], ["A74", "의약품·화장품 등 전문점"], ["A81", "인터넷쇼핑"], ["A82", "홈쇼핑"]];
const SERVICE = [["T", "서비스업 총지수", 1], ["G47", "소매업(자동차 제외)"], ["I55", "숙박업"], ["I561", "음식점업"], ["I562", "주점·비알코올 음료점업"], ["H511", "항공 여객 운송업"], ["N752", "여행사·여행 보조 서비스업"], ["J59", "영상·오디오 제작·배급업"], ["R90", "창작·예술·여가 서비스업"], ["R911", "스포츠 서비스업"], ["R912", "유원지·기타 오락 서비스업"], ["S961", "미용·욕탕 서비스업"], ["P855", "일반 교습학원"], ["Q86", "보건업"], ["K", "금융·보험업"]];
const ONLINE = [["000", "합계", 1], ["012", "음·식료품"], ["013", "농축수산물"], ["021", "음식서비스(배달)"], ["010", "화장품"], ["005", "의복"], ["006", "신발"], ["007", "가방"], ["008", "패션용품·액세서리"], ["009", "스포츠·레저용품"], ["018", "여행·교통서비스"], ["019", "문화·레저서비스"], ["0021", "가전·전자"], ["0022", "통신기기"], ["001", "컴퓨터·주변기기"], ["014", "생활용품"], ["015", "자동차·자동차용품"], ["017", "애완용품"]];
{
  const p = page("분석_품목별");
  p.title(`품목별 소비 (${Y}년)`, `자료 : 한국은행 국민계정 가계 최종소비지출(목적별·형태별, 원계열) · 국가데이터처 소매판매액지수·서비스업생산지수(2020=100)·온라인쇼핑동향조사`);

  p.band(`1. 국민계정 : 준내구재·비내구재·서비스 모두 확대, 내구재는 ${QN}분기에 감소`);
  const ty = (c) => N("type", c);
  const byD = PURPOSE.map(([c, l]) => ({ l, ...N("purpose", c) })).sort((a, b) => b.d - a.d);
  p.point(`형태별 명목 증가율 : 내구재 ${move(ty("10101"))}, 준내구재 ${move(ty("10201"))}, 비내구재 ${move(ty("10301"))}, 서비스 ${move(ty("10401"))}`, [
    `분기별 : 내구재 ${ty("10101").q.map(pct).join(" → ")}, 서비스 ${ty("10401").q.map(pct).join(" → ")} : 물량(실질)은 내구재 ${pct(ty("10101").r26)}, 서비스 ${pct(ty("10401").r26)}`,
    `목적별 증가율 확대 : ${byD.slice(0, 4).map((s) => `${s.l} ${pct(s.g25)} → ${pct(s.g26)}`).join(", ")}`,
    `목적별 증가율 축소 : ${byD.slice(-3).reverse().map((s) => `${s.l} ${pct(s.g25)} → ${pct(s.g26)}`).join(", ")}`,
  ]);
  const naRows = [["type", "12101", "가계 최종소비지출", 1], ["type", "10101", "내구재", 1], ["type", "10201", "준내구재", 1], ["type", "10301", "비내구재", 1], ["type", "10401", "서비스", 1], ...PURPOSE.map(([c, l]) => ["purpose", c, `  ${l}`])];
  p.block(() =>
    p.table({
      caption: `가계 최종소비지출 증가율 (%, YoY) : 명목, 오른쪽 세 칸은 ${Y}년 분기별 명목`,
      spans: [10, 5, 4, 4, 3, 4, 3, 3, 4],
      head: ["항목", `${QNOW}\n금액(조원)`, `${QPREV}\n증가율(%)`, `${QNOW}\n증가율(%)`, "변화\n(%p)", "실질\n증가율(%)", "1분기", "2분기", `${QN}분기`],
      fmts: [null, FMT.one, FMT.one, FMT.one, FMT.pp, FMT.one, FMT.one, FMT.one, FMT.one],
      rows: naRows.map(([kind, c, l]) => {
        const s = N(kind, c);
        return [l, s.level, s.g25, s.g26, s.d, s.r26, ...s.q];
      }),
      bold: naRows.map((r, i) => (r[3] ? i : -1)).filter((i) => i >= 0), size: 9.5,
    }),
  );
  p.note(`국민계정은 원계열 1~${QN}분기 누계의 전년 동기비. 목적별은 국내 소비지출 기준(외국인의 국내 지출 포함, 내국인의 해외 지출 제외). 보험·금융 서비스의 급증은 증시 거래 확대에 따른 수수료 증가를 반영.`);
  p.block(() =>
    p.chartRow([pairBar(`목적별 명목 증가율 (%, YoY)`, PURPOSE.filter(([c]) => c !== "101121").map(([c], i) => [["식료품", "주류\n담배", "의류\n신발", "주거\n광열", "가구\n가사", "보건", "운송", "정보\n통신", "오락\n문화", "교육", "음식\n숙박", "", "미용\n기타"][PURPOSE.findIndex((x) => x[0] === c)], N("purpose", c).g25, N("purpose", c).g26]), { prev: QPREV, now: QNOW, labelSize: 7 })], 12),
  );

  p.band(`2. 소매판매(재화) : 경상 ${pct(R("G0").g26)}, 물량 ${pct(R("G0").r26)} : 차량연료·의약품·화장품이 주도`);
  p.point(`상반기 ${pct(R("G0").h1)} → ${H2} ${pct(R("G0").h2)}로 둔화 : 내구재 ${pct(R("G1").h1)} → ${pct(R("G1").h2)}(국산 승용차 ${pct(R("G111").h2)}), 준내구재 ${pct(R("G2").h1)} → ${pct(R("G2").h2)}`, [
    `차량연료는 판매액 ${pct(R("G35").g26)}·물량 ${pct(R("G35").r26)} : 가격 상승분만큼 명목 소비가 불어남. 승용차 제외 소매판매는 ${move(R("G01"))}`,
    `수입 승용차 ${pct(R("G112").g26)} 대 국산 ${pct(R("G111").g26)}, 가방 ${pct(R("G222").g26)} 대 신발 ${pct(R("G221").g26)} : 고가품과 대중 품목의 격차`,
  ]);
  idxTable(p, R, RETAIL, `소매판매액지수 증가율 (%, YoY) : 상품군별`);
  p.note(IDX_NOTE);

  p.band(`3. 업태별 : 백화점·온라인 확대, 대형마트 감소`);
  p.point(`백화점 ${move(CH("A1"))}(상반기 ${pct(CH("A1").h1)} → ${H2} ${pct(CH("A1").h2)}), 인터넷쇼핑 ${move(CH("A81"))}, 대형마트 ${move(CH("A2"))}, 면세점 ${move(CH("A3"))}`, [
    `의약품·화장품 등 전문점 ${move(CH("A74"))}, 체인 슈퍼마켓 ${move(CH("A41"))}, 편의점 ${move(CH("A5"))} : 일반 슈퍼마켓·잡화점 ${pct(CH("A42").g26)}, 가전 전문점 ${pct(CH("A71").g26)}`,
  ]);
  idxTable(p, CH, CHANNEL, `소매업태별 판매액지수 증가율 (%, YoY)`);

  p.block(() => {
  p.band(`4. 온라인쇼핑 : 거래액 ${move(ON("000"))}, 화장품·통신기기·문화 서비스 확대, 의복 정체`);
  p.point(`1~${RM}월 거래액 ${one(ON("000").level)}조원 : 화장품 ${move(ON("010"))}, 음·식료품 ${move(ON("012"))}, 음식서비스(배달) ${move(ON("021"))}, 의복 ${move(ON("005"))}`, [
    `문화·레저서비스 ${move(ON("019"))}, 통신기기 ${move(ON("0022"))}, 자동차·자동차용품 ${move(ON("015"))} : 하반기에는 합계 ${pct(ON("000").h1)} → ${pct(ON("000").h2)}로 둔화`,
  ]);
  p.block(() =>
    p.table({
      caption: `온라인쇼핑 거래액 증가율 (%, YoY) : 상품군별`,
      spans: [13, 5, 5, 5, 4, 4, 4],
      head: ["상품군", `${NOW}\n거래액(조원)`, `${PREV}\n증가율(%)`, `${NOW}\n증가율(%)`, "변화\n(%p)", "상반기\n증가율(%)", `${H2}\n증가율(%)`],
      fmts: [null, FMT.one, FMT.one, FMT.one, FMT.pp, FMT.one, FMT.one],
      rows: ONLINE.map(([c, l]) => [l, ON(c).level, ON(c).g25, ON(c).g26, ON(c).d, ON(c).h1, ON(c).h2]),
      bold: [0], size: 9.5,
    }),
  );
  });

  p.block(() => {
  p.band(`5. 서비스업 생산 : 금융·보건·예술 확대, 음식점·미용·여행사는 물량 감소`);
  p.point(`불변(물량) 증가율 : 음식점업 ${pct(SV("I561").r26)}, 미용·욕탕 ${pct(SV("S961").r26)}, 여행사 ${pct(SV("N752").r26)}, 일반 교습학원 ${pct(SV("P855").r26)} 감소 / 창작·예술·여가 ${pct(SV("R90").r26)}, 보건업 ${pct(SV("Q86").r26)}, 금융·보험 ${pct(SV("K").r26)} 증가`, [
    `항공 여객 운송업은 경상 ${move(SV("H511"))}, 물량 ${pct(SV("H511").r26)} : 운임 상승이 매출을 키움`,
  ]);
  idxTable(p, SV, SERVICE, `서비스업생산지수 증가율 (%, YoY) : 소비 관련 업종`);
  });
  drivers(p, "items");
}

// ══════════════ 4. 식생활 ══════════════
{
  const p = page("분석_식생활");
  p.title(`식생활 (${Y}년)`, `자료 : 국가데이터처 가계동향조사 마이크로데이터·소매판매·서비스업생산·온라인쇼핑·소비자물가 · 한국은행 국민계정`);
  const home = H("전체", I.home), away = H("전체", I.away), food = H("전체", I.food);

  p.band(`1. 내식과 외식 : 상반기 외식 우위 → ${QN}분기 내식으로 이동`);
  p.point(`가구 내식 지출 ${move(home)}, 외식 ${move(away)} : ${QN}분기에는 내식 ${pct(home.q3)}, 외식 ${pct(away.q3)}로 역전`, [
    `국민계정 : 식료품·비주류음료 명목 ${move(N("purpose", "10101"))}(실질 ${pct(N("purpose", "10101").r26)}), 음식점·숙박 ${move(N("purpose", "10111"))}(실질 ${pct(N("purpose", "10111").r26)}, ${QN}분기 실질 ${pct(N("purpose", "10111").rq.at(-1))})`,
    `물가 상승률 : 식료품 ${pct(P("A01").g25)} → ${pct(P("A01").g26)}로 둔화, 외식 ${pct(PK("2231").g25)} → ${pct(PK("2231").g26)} : 집밥의 상대 가격이 하락`,
    `식품 지출의 외식 비중 ${one((100 * hh.avg("전체", I.away, Y - 1, QN)) / hh.avg("전체", I.food, Y - 1, QN))}% → ${one((100 * away.level) / food.level)}%, 소비지출 대비 식품 비중 ${one((100 * hh.avg("전체", I.food, Y - 1, QN)) / hh.avg("전체", I.cons, Y - 1, QN))}% → ${one((100 * food.level) / hAll.cons.level)}%`,
  ]);
  const foodItems = [[I.food, "식품(내식+외식)", 1], [I.home, "내식", 1], [I.fresh, "  농축수산물"], ["곡물", "    곡물"], ["육류", "    육류"], ["신선수산동물", "    신선 수산물"], ["유제품 및 알", "    유제품·알"], ["과일 및 과일가공품", "    과일"], ["채소 및 채소가공품", "    채소"], [I.processed, "  가공식품·음료"], ["빵 및 떡류", "    빵·떡"], ["육류가공품(햄·소시지 등)", "    육류가공품"], ["당류 및 과자류", "    당류·과자"], ["기타식품(김치·반찬·즉석·동결식품 등)", "    김치·반찬·즉석식품"], ["커피 및 차", "    커피·차"], [I.away, "외식(식사비)", 1], ["건강보조식품", "건강보조식품"], ["주류", "주류"]];
  hhTable(p, foodItems, `가구당 월평균 식품 지출 (명목) : 전체 가구`);
  p.note(HH_NOTE);

  p.band(`2. 품목 : 육류·빵·과자 지출 확대, 채소·과일은 가격 하락으로 지출 감소`);
  p.point(`육류 지출 ${move(H("전체", "육류"))} : 국산 쇠고기 가격 ${pct(P("국산쇠고기").g26)}, 돼지고기 ${pct(P("국산돼지고기").g26)} / 채소 지출 ${pct(H("전체", "채소 및 채소가공품").g26)} : 채소 가격 ${pct(PK("21112").g26)}`, [
    `빵·떡 ${pct(H("전체", "빵 및 떡류").g26)}, 당류·과자 ${pct(H("전체", "당류 및 과자류").g26)}, 육류가공품 ${pct(H("전체", "육류가공품(햄·소시지 등)").g26)} 확대 : 김치·반찬·즉석식품 ${pct(H("전체", "기타식품(김치·반찬·즉석·동결식품 등)").g26)}, 주류 ${pct(H("전체", "주류").g26)}`,
    `가격 상승률 : 쌀 ${pct(P("쌀").g26)}, 고등어 ${pct(P("고등어").g26)}, 갈치 ${pct(P("갈치").g26)} 상승 / 배추 ${pct(P("배추").g26)}, 무 ${pct(P("무").g26)}, 귤 ${pct(P("귤").g26)} 하락`,
  ]);
  const cpiFood = [["A01", "식료품", 1], ["쌀"], ["빵"], ["라면"], ["국산쇠고기", "국산 쇠고기"], ["수입쇠고기", "수입 쇠고기"], ["국산돼지고기", "국산 돼지고기"], ["닭고기"], ["고등어"], ["달걀"], ["우유"], ["배추"], ["사과"], ["귤"], ["커피"], ["2121", "가공식품", 1, "kind"], ["2231", "외식", 1, "kind"], ["치킨"], ["김밥"], ["햄버거"], ["커피(외식)", "커피(외식)"], ["소주(외식)", "소주(외식)"]].filter(([key, , , kind]) => kind || k.cpi(key) || k.cpiCode(key));
  cpiTable(p, cpiFood, `식품 소비자물가 상승률 (%, YoY)`);

  p.band(`3. 채널 : 온라인 식품과 기업형 슈퍼마켓 확대, 대형마트·동네 슈퍼 감소`);
  p.point(`음식료품 소매판매액 ${move(R("G31"))}(물량 ${pct(R("G31").r26)}) : 온라인 음·식료품 ${move(ON("012"))}, 농축수산물 ${move(ON("013"))}`, [
    `대형마트 ${move(CH("A2"))}, 체인 슈퍼마켓 ${move(CH("A41"))}(${H2} ${pct(CH("A41").h2)}), 편의점 ${move(CH("A5"))}, 일반 슈퍼마켓·잡화점 ${pct(CH("A42").g26)}`,
    `음식점업 생산 : 경상 ${move(SV("I561"))}, 물량 ${pct(SV("I561").rh1)}(상반기) → ${pct(SV("I561").rh2)}(${H2}) : 음식서비스(배달) 거래액 ${move(ON("021"))}로 둔화`,
  ]);
  p.block(() =>
    p.chartRow(
      [
        yoyLine(`음식점업 생산·음식료품 소매판매 (%, YoY, 불변)`, [[k.service("I561", "T2"), "음식점업", BLUE, "b"], [k.retail("G31", "T2"), "음식료품 판매", ORANGE, "t"]]),
        pairBar(`식품 채널별 증가율 (%, YoY, 경상)`, [["대형\n마트", CH("A2").g25, CH("A2").g26], ["체인\n슈퍼", CH("A41").g25, CH("A41").g26], ["편의점", CH("A5").g25, CH("A5").g26], ["온라인\n식품", ON("012").g25, ON("012").g26], ["배달", ON("021").g25, ON("021").g26]]),
      ],
      11,
    ),
  );
  drivers(p, "food");
}

// ══════════════ 5. 뷰티 · 패션 ══════════════
{
  const p = page("분석_뷰티패션");
  p.title(`뷰티·패션 (${Y}년)`, `자료 : 국가데이터처 소매판매·온라인쇼핑·서비스업생산·소비자물가·가계동향조사 마이크로데이터 · 한국은행 국민계정`);
  const beauty = H("전체", I.beauty), fashion = H("전체", I.fashion);

  p.band(`1. 뷰티 : 판매 지표는 호조, 가구 지출은 둔화 : 차이는 외국인 소비`);
  p.point(`화장품 소매판매액 ${move(R("G33"))}(물량 ${pct(R("G33").r26)}), 온라인 화장품 ${move(ON("010"))} : 가구의 뷰티 지출은 ${move(beauty)}`, [
    `가구 지출 : 위생·이미용용품(화장품 포함) ${move(H("전체", "위생 및 이미용용품(화장품 포함)"))}, 이미용서비스 ${move(H("전체", "이미용서비스"))}, 이미용기기 ${move(H("전체", "이미용기기"))}`,
    `의약품·화장품 등 전문점(올리브영·약국 포함) ${move(CH("A74"))}, 면세점 ${move(CH("A3"))} : 화장품 물가 상승률 ${pct(PK("2127").g25)} → ${pct(PK("2127").g26)}로 가격 인상 여지 축소`,
    `미용·욕탕 서비스업 생산 : 경상 ${move(SV("S961"))}, 물량 ${pct(SV("S961").r26)} : 개인 미용 물가 상승률 ${pct(P("L02").g26)}`,
  ]);

  p.band(`2. 패션 : 상반기 호조, 하반기 급랭`);
  p.point(`의복 소매판매액 ${move(R("G21"))} : 상반기 ${pct(R("G21").h1)} → ${H2} ${pct(R("G21").h2)}, 가구의 패션 지출은 상반기 ${pct(fashion.h1)} → ${QN}분기 ${pct(fashion.q3)}`, [
    `국민계정 의류·신발 명목 증가율 분기별 ${N("purpose", "10103").q.map(pct).join(" → ")}, 실질 ${N("purpose", "10103").rq.map(pct).join(" → ")}`,
    `가방 ${move(R("G222"))} 대 신발 ${move(R("G221"))} : 가구의 시계·장신구 지출 ${pct(H("전체", "시계 및 장신구").g26)}, 신발 ${pct(H("전체", "신발").g26)}`,
    `채널 : 백화점 ${move(CH("A1"))}, 의복·신발·가방 전문점 ${move(CH("A72"))}(${H2} ${pct(CH("A72").h2)}), 온라인 의복 ${move(ON("005"))}(${H2} ${pct(ON("005").h2)})`,
  ]);
  const bfItems = [[I.bf, "뷰티·패션", 1], [I.beauty, "뷰티", 1], ["위생 및 이미용용품(화장품 포함)", "  위생·이미용용품(화장품 포함)"], ["이미용서비스", "  이미용서비스"], ["이미용기기", "  이미용기기"], [I.fashion, "패션", 1], ["의류(외의·내의·기타의복)", "  의류"], ["신발", "  신발"], ["의복·신발 서비스(수선·세탁 등)", "  수선·세탁"], ["시계 및 장신구", "  시계·장신구"]];
  hhTable(p, bfItems, `가구당 월평균 뷰티·패션 지출 (명목) : 전체 가구`);
  const bfIdx = [["G33", "화장품(소매판매)", 1], ["G21", "의복", 1], ["G221", "신발"], ["G222", "가방"]];
  idxTable(p, R, bfIdx, `뷰티·패션 소매판매액지수 증가율 (%, YoY)`);
  idxTable(p, CH, [["A1", "백화점"], ["A3", "면세점"], ["A72", "의복·신발·가방 전문점"], ["A74", "의약품·화장품 등 전문점"]], `관련 업태 판매액지수 증가율 (%, YoY)`);
  p.block(() =>
    p.chartRow(
      [
        yoyLine(`화장품·의복 소매판매액 (%, YoY, 경상)`, [[k.retail("G33"), "화장품", BLUE, "t"], [k.retail("G21"), "의복", ORANGE, "b"]]),
        yoyLine(`백화점·면세점 판매액 (%, YoY, 경상)`, [[k.channel("A1"), "백화점", BLUE, "t"], [k.channel("A3"), "면세점", ORANGE, "b"]], { months: lineMonths.filter((t) => t >= `${Y - 1}01`), skip: 3 }),
      ],
      11,
    ),
  );
  const cpiBf = [["C01", "의류", 1], ["C02", "신발", 1], ["2127", "화장품", 1, "kind"], ["L02", "개인 미용", 1], ["미용료"], ["손목시계"], ["세탁료"], ["의복수선료"]].filter(([key, , , kind]) => kind || k.cpi(key) || k.cpiCode(key));
  cpiTable(p, cpiBf, `뷰티·패션 소비자물가 상승률 (%, YoY)`);
  drivers(p, "beauty");
  p.note(`${HH_NOTE} 소매판매·업태 지표에는 외국인 관광객의 구매가 포함되고 가계동향조사에는 포함되지 않음 : 둘의 차이가 외국인 소비의 크기를 가늠하는 단서.`);
}

// ══════════════ 6. 여가 ══════════════
{
  const p = page("분석_여가");
  p.title(`여가 (${Y}년)`, `자료 : 국가데이터처 가계동향조사 마이크로데이터·서비스업생산·온라인쇼핑·소비자물가 · 한국은행 국민계정·국제수지`);
  const leisure = H("전체", I.leisure), trav = H("전체", I.travel);

  p.band(`1. 총괄 : 가구 여가 지출 ${move(leisure)} : 여행비와 취미 내구재 가격이 견인`);
  p.point(`여행·숙박 ${move(trav)}, 문화·콘텐츠 ${move(H("전체", I.culture))}, 운동·오락·취미 ${move(H("전체", I.sports))}, 반려동물·화훼 ${move(H("전체", I.pet))}`, [
    `국민계정 오락·스포츠·문화 : 명목 ${move(N("purpose", "10109"))}, 실질 ${pct(N("purpose", "10109").r25)} → ${pct(N("purpose", "10109").r26)}(분기별 실질 ${N("purpose", "10109").rq.map(pct).join(" → ")})`,
    `오락·문화 물가 상승률 ${pct(P("I").g25)} → ${pct(P("I").g26)} : 단체여행 ${pct(P("I06").g26)}, 기타 오락용품 ${pct(P("I01").g26)}, 오락 서비스 ${pct(P("I03").g26)}`,
  ]);
  const lItems = [[I.leisure, "여가", 1], [I.travel, "여행·숙박", 1], ["단체 및 국외여행비", "  단체·국외여행비"], ["숙박비", "  숙박비"], [I.culture, "문화·콘텐츠", 1], ["문화서비스(공연·극장·관람·강습 등)", "  문화서비스(공연·극장 등)"], ["방송 및 시청각 콘텐츠(OTT·수신료)", "  방송·시청각 콘텐츠(OTT)"], ["서적", "  서적"], [I.sports, "운동·오락·취미", 1], ["운동 및 오락서비스(운동시설·노래방·PC방 등)", "  운동·오락 서비스"], ["캠핑 및 운동관련용품", "  캠핑·운동용품"], ["게임·장난감·취미용품", "  게임·장난감·취미용품"], [I.pet, "반려동물·화훼", 1]];
  hhTable(p, lItems, `가구당 월평균 여가 지출 (명목) : 전체 가구`);

  p.band(`2. 여행 : 비싸진 해외여행, 물량은 감소·금액은 증가`);
  const resid = k.hh.typeNom.get("11201"), residR = k.hh.typeReal.get("11201");
  p.point(`국제항공료 ${pct(P("국제항공료").g26)}, 해외단체여행비 ${pct(P("해외단체여행비").g26)} 상승 : 거주자 국외 소비는 명목 ${pct(qt.g(resid, Y, QN))}, 실질 ${pct(qt.g(residR, Y, QN))}(2분기 실질 ${pct(qt.yoy(residR, `${Y}Q2`))})`, [
    `여행사업 생산 : 경상 ${pct(SV("N752").g26)}, 물량 ${pct(SV("N752").rh1)}(상반기) → ${pct(SV("N752").rh2)}(${H2}) / 항공 여객 운송업 : 경상 ${pct(SV("H511").g26)}, 물량 ${pct(SV("H511").r26)}`,
    `숙박업 생산 : 경상 ${move(SV("I55"))}, 물량 ${pct(SV("I55").r26)} : 호텔 숙박료 ${pct(P("호텔숙박료").g26)}, 국내항공료 ${pct(P("국내항공료").g26)} 상승`,
    `온라인 여행·교통서비스 거래액 ${move(ON("018"))} : 여행지급(국제수지) 1~${BM}월 ${pct(mo.g(travel.out, Y, BM))}`,
  ]);

  p.band(`3. 문화·스포츠·취미 : 관람은 확대, 시설 이용은 감소`);
  p.point(`창작·예술·여가 서비스업 생산(물량) ${pct(SV("R90").r25)} → ${pct(SV("R90").r26)}, 영상·오디오 제작·배급 ${pct(SV("J59").r25)} → ${pct(SV("J59").r26)} / 스포츠 서비스업 ${pct(SV("R911").r26)}, 유원지·오락 ${pct(SV("R912").r26)}`, [
    `온라인 문화·레저서비스(티켓 예매 등) 거래액 ${move(ON("019"))} : 가구의 문화서비스 지출은 ${pct(H("전체", "문화서비스(공연·극장·관람·강습 등)").g26)}, 운동·오락 서비스 ${pct(H("전체", "운동 및 오락서비스(운동시설·노래방·PC방 등)").g26)}`,
    `오락·취미·경기용품 판매액 ${move(R("G23"))}, 물량 ${pct(R("G23").r26)} : 운동용품 가격 ${pct(P("운동용품").g26)}`,
    `IT 기기 : 컴퓨터 가격 ${pct(P("컴퓨터").g26)}, 컴퓨터 판매액 ${pct(R("G132").g26)}·물량 ${pct(R("G132").r26)} / 통신기기 판매액 ${pct(R("G131").g26)}·물량 ${pct(R("G131").r26)}`,
  ]);
  idxTable(p, SV, [["R", "예술·스포츠·여가 서비스업", 1], ["R90", "  창작·예술·여가"], ["R911", "  스포츠 서비스"], ["R912", "  유원지·기타 오락"], ["J59", "영상·오디오 제작·배급"], ["I55", "숙박업"], ["H511", "항공 여객 운송"], ["N752", "여행사·여행 보조"]], `여가 관련 서비스업생산지수 증가율 (%, YoY)`);
  p.note(IDX_NOTE);
  const cpiL = [["I", "오락·문화", 1], ["해외단체여행비", "해외 단체여행비"], ["국내단체여행비", "국내 단체여행비"], ["국제항공료"], ["국내항공료"], ["호텔숙박료", "호텔 숙박료"], ["콘도이용료", "콘도 이용료"], ["영화관람료", "영화 관람료"], ["공연예술관람료", "공연예술 관람료"], ["온라인콘텐츠이용료", "온라인 콘텐츠 이용료"], ["골프장이용료", "골프장 이용료"], ["헬스클럽이용료", "헬스클럽 이용료"], ["운동용품"], ["컴퓨터"], ["휴대전화기", "휴대전화기"], ["반려동물용품", "반려동물용품"]].filter(([key]) => k.cpi(key) || k.cpiCode(key));
  cpiTable(p, cpiL, `여가 소비자물가 상승률 (%, YoY)`);
  p.block(() =>
    p.chartRow(
      [
        yoyLine(`숙박·예술·스포츠 서비스업 생산 (%, YoY, 불변)`, [[k.service("I55", "T2"), "숙박업", ORANGE, "t"], [k.service("R", "T2"), "예술·스포츠·여가", BLUE, "b"]]),
        yoyLine(`국제항공료·해외 단체여행비 (%, YoY)`, [[P("국제항공료").s, "국제항공료", BLUE, "t"], [P("해외단체여행비").s, "해외 단체여행비", ORANGE, "b"]], { months: [...P("국제항공료").s.keys()].filter((t) => t >= `${Y - 2}01`).sort() }),
      ],
      11,
    ),
  );
  drivers(p, "leisure");
}

// ══════════════ 7. 인구특성별 ══════════════
const CATS = [[I.cons, "소비\n지출"], [I.home, "내식"], [I.away, "외식"], [I.fashion, "패션"], [I.beauty, "뷰티"], [I.leisure, "여가"], [I.travel, "여행·\n숙박"], [I.housing, "주거·\n광열"], [I.transport, "교통"], [I.health, "보건"], [I.edu, "교육"]];
{
  const p = page("분석_인구특성별");
  p.title(`인구특성별 소비 (${Y}년 1~${QN}분기)`, `자료 : 국가데이터처 가계동향조사 마이크로데이터 직접 집계(가구주 연령·소득 5분위, 전국 1인 이상 가구, 가구당 월평균·명목) · 한국은행 소비자동향조사 · 국가데이터처 경제활동인구조사`);

  const consRank = [...AGE].sort((a, b) => H(b, I.cons).g26 - H(a, I.cons).g26);
  p.band(`1. 세대별 : ${consRank.slice(0, 3).join("·")}가 지출 확대, ${consRank.at(-1)}는 둔화`);
  p.point(`소비지출 증가율 : ${consRank.map((g) => `${g} ${pct(H(g, I.cons).g25)} → ${pct(H(g, I.cons).g26)}`).join(", ")}`, [
    `처분가능소득 증가율 : ${AGE.map((g) => `${g} ${pct(H(g, I.disp).g26)}`).join(", ")} : 30·50대는 소득이 정체한 가운데 지출이 늘어 소비성향 상승`,
    `이자비용 증가율 : 40대 ${pct(H("40대", I.interest).g26)}, 50대 ${pct(H("50대", I.interest).g26)} : 주택담보대출을 진 중년층에 금리 인상 부담 집중`,
    `자동차 구입이 세대별 지출을 좌우 : 30대 ${pct(H("30대", I.car).g26)}, 50대 ${pct(H("50대", I.car).g26)}, 40대 ${pct(H("40대", I.car).g26)}, 60대 ${pct(H("60대", I.car).g26)}`,
  ]);
  const grpRow = (g) => [g, H(g, I.income).level / 1000, H(g, I.income).g26, H(g, I.disp).g26, H(g, I.cons).level / 1000, H(g, I.cons).g25, H(g, I.cons).g26, apc(g, Y - 1), apc(g, Y), apc(g, Y) - apc(g, Y - 1)];
  const GRP_HEAD = ["집단", "소득\n(천원)", "소득\n증가율(%)", "처분가능\n증가율(%)", "소비지출\n(천원)", `${yy(Y - 1)} 소비\n증가율(%)`, `${yy(Y)} 소비\n증가율(%)`, `${yy(Y - 1)} 소비\n성향(%)`, `${yy(Y)} 소비\n성향(%)`, "변화\n(%p)"];
  const GRP_SPANS = [6, 4, 4, 4, 4, 4, 4, 4, 3, 3];
  const GRP_FMTS = [null, FMT.int, FMT.one, FMT.one, FMT.int, FMT.one, FMT.one, "0.0", "0.0", FMT.pp];
  p.block(() => p.table({ caption: `세대별 소득·소비 (1~${QN}분기 평균, 증가율은 %, YoY) : 소비성향 = 소비지출 ÷ 처분가능소득`, spans: GRP_SPANS, head: GRP_HEAD, fmts: GRP_FMTS, rows: ["전체", ...AGE].map(grpRow), bold: [0], size: 9.5 }));
  p.block(() =>
    p.table({
      caption: `세대별 분야별 지출 증가율 (%, YoY, ${QNOW})`,
      spans: [7, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
      head: ["집단", ...CATS.map((c) => c[1])],
      fmts: [null, ...CATS.map(() => FMT.one)],
      rows: ["전체", ...AGE].map((g) => [g, ...CATS.map(([item]) => H(g, item).g26)]),
      bold: [0], size: 9.5,
    }),
  );
  p.point(`식생활 : 내식 지출은 29세 이하 ${pct(H("29세 이하", I.home).g26)}·40대 ${pct(H("40대", I.home).g26)}에서 확대, 외식은 70세 이상 ${pct(H("70세 이상", I.away).g26)}·40대 ${pct(H("40대", I.away).g26)} 확대, 30대는 ${pct(H("30대", I.away).g26)}로 정체`);
  p.point(`뷰티·패션 : 30대(패션 ${pct(H("30대", I.fashion).g26)}, 뷰티 ${pct(H("30대", I.beauty).g26)})와 70세 이상(패션 ${pct(H("70세 이상", I.fashion).g26)}, 뷰티 ${pct(H("70세 이상", I.beauty).g26)}) 확대 : 29세 이하는 패션 ${pct(H("29세 이하", I.fashion).g26)}, 60대는 ${pct(H("60대", I.fashion).g26)}로 감소`);
  p.point(`여가 : 60대 여행·숙박 ${pct(H("60대", I.travel).g26)}, 29세 이하 ${pct(H("29세 이하", I.travel).g26)}, 40대 ${pct(H("40대", I.travel).g26)} 확대 : 30대는 여가 ${pct(H("30대", I.leisure).g26)}, 50대 여행·숙박 ${pct(H("50대", I.travel).g26)}`);
  p.block(() =>
    p.chartRow(
      [
        pairBar(`세대별 소비지출 증가율 (%, YoY)`, AGE.map((g) => [g.replace(" 이하", "↓").replace(" 이상", "↑"), H(g, I.cons).g25, H(g, I.cons).g26]), { prev: QPREV, now: QNOW }),
        { kind: "col", title: `세대별 식생활·뷰티패션·여가 증가율 (%, YoY, ${QNOW})`, cats: AGE.map((g) => g.replace(" 이하", "↓").replace(" 이상", "↑")), fmt: "0.0", labelSize: 7, legend: true, series: [{ name: "식품", values: AGE.map((g) => r1(H(g, I.food).g26)), color: BLUE }, { name: "뷰티·패션", values: AGE.map((g) => r1(H(g, I.bf).g26)), color: ORANGE }, { name: "여가", values: AGE.map((g) => r1(H(g, I.leisure).g26)), color: GREEN }] },
      ],
      11,
    ),
  );

  p.band(`2. 소득 분위별 : 1분위는 처분가능소득 정체에도 지출 증가, 5분위가 증가분의 과반`);
  const share5 = (100 * (hh.avg("5분위", I.cons, Y, QN) - hh.avg("5분위", I.cons, Y - 1, QN))) / INC.reduce((s, g) => s + hh.avg(g, I.cons, Y, QN) - hh.avg(g, I.cons, Y - 1, QN), 0);
  p.point(`처분가능소득 증가율 : ${INC.map((g) => `${g} ${pct(H(g, I.disp).g26)}`).join(", ")} / 소비지출 증가율 : ${INC.map((g) => `${g} ${pct(H(g, I.cons).g26)}`).join(", ")}`, [
    `평균소비성향 : 1분위 ${one(apc("1분위", Y - 1))}% → ${one(apc("1분위", Y))}%(적자 확대), 5분위 ${one(apc("5분위", Y - 1))}% → ${one(apc("5분위", Y))}% : 다섯 분위 소비지출 증가액 가운데 5분위 몫 ${one(share5)}%`,
    `1분위 근로소득 ${pct(H("1분위", I.work).g26)}, 비소비지출 ${pct(H("1분위", I.nonc).g26)}(이자비용 ${pct(H("1분위", I.interest).g26)}) : ${QN}분기 처분가능소득 ${pct(H("1분위", I.disp).q3)}`,
    `${QN}분기 소비지출 : ${INC.map((g) => `${g} ${pct(H(g, I.cons).q3)}`).join(", ")}`,
  ]);
  p.block(() => p.table({ caption: `소득 분위별 소득·소비 (1~${QN}분기 평균, 증가율은 %, YoY)`, spans: GRP_SPANS, head: GRP_HEAD, fmts: GRP_FMTS, rows: INC.map(grpRow), size: 9.5 }));
  p.block(() =>
    p.table({
      caption: `소득 분위별 분야별 지출 증가율 (%, YoY, ${QNOW})`,
      spans: [7, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
      head: ["집단", ...CATS.map((c) => c[1])],
      fmts: [null, ...CATS.map(() => FMT.one)],
      rows: INC.map((g) => [g, ...CATS.map(([item]) => H(g, item).g26)]),
      size: 9.5,
    }),
  );
  p.point(`식생활 : 외식은 1분위 ${pct(H("1분위", I.away).g26)}·2분위 ${pct(H("2분위", I.away).g26)}, 5분위 ${pct(H("5분위", I.away).g26)} / 내식은 1분위 ${pct(H("1분위", I.home).g26)}, 5분위 ${pct(H("5분위", I.home).g26)}`);
  p.point(`뷰티·패션·여가 : 5분위 패션 ${pct(H("5분위", I.fashion).g26)}, 여가 ${pct(H("5분위", I.leisure).g26)}(여행·숙박 ${pct(H("5분위", I.travel).g26)}) / 1분위 패션 ${pct(H("1분위", I.fashion).g26)}, 뷰티 ${pct(H("1분위", I.beauty).g26)}, 여가 ${pct(H("1분위", I.leisure).g26)}`);
  p.block(() =>
    p.chartRow(
      [
        { kind: "col", title: `분위별 처분가능소득·소비지출 증가율 (%, YoY, ${QNOW})`, cats: INC, fmt: "0.0", labelSize: 8, legend: true, series: [{ name: "처분가능소득", values: INC.map((g) => r1(H(g, I.disp).g26)), color: SKY }, { name: "소비지출", values: INC.map((g) => r1(H(g, I.cons).g26)), color: BLUE }] },
        { kind: "col", title: `분위별 평균소비성향 (%, 처분가능소득 대비)`, cats: INC, fmt: "0.0", labelSize: 8, legend: true, series: [{ name: QPREV, values: INC.map((g) => r1(apc(g, Y - 1))), color: SKY }, { name: QNOW, values: INC.map((g) => r1(apc(g, Y))), color: BLUE }] },
      ],
      11,
    ),
  );

  p.band(`3. 심리·고용 : 고소득·봉급생활자는 개선, 저소득층·자영업자는 정체`);
  const csiG = (code, g, y) => mo.avg(k.csi(code, g), y, CM);
  const CSI_GROUPS = [["B1001", "40세 미만"], ["B1002", "40대"], ["B1003", "50대"], ["B1004", "60대"], ["B1005", "70세 이상"], ["C0001", "봉급생활자"], ["C0002", "자영업자"], ["D0001", "월소득 100만원 미만"], ["D0004", "300만~400만원"], ["D0006", "500만원 이상"], ["E0001", "자가"], ["E0002", "임차 등"]];
  p.point(`현재생활형편 지수(1~${CM}월 평균) : 월소득 500만원 이상 ${one(csiG("FMAA", "D0006", Y - 1))} → ${one(csiG("FMAA", "D0006", Y))}, 100만원 미만 ${one(csiG("FMAA", "D0001", Y - 1))} → ${one(csiG("FMAA", "D0001", Y))} / 봉급생활자 ${one(csiG("FMAA", "C0001", Y))}, 자영업자 ${one(csiG("FMAA", "C0002", Y))}`, [
    `소비지출전망 지수 : 40세 미만 ${one(csiG("FMCB", "B1001", Y))}, 70세 이상 ${one(csiG("FMCB", "B1005", Y))} : ${CM}월에는 100만원 미만 ${k.csi("FMCB", "D0001").get(M(CM))}, 500만원 이상 ${k.csi("FMCB", "D0006").get(M(CM))}`,
    `취업자 증감(1~${CM}월 평균, 전년 대비) : 15~29세 ${sign(jobsDiff("75"))}천, 30대 ${sign(jobsDiff("30"))}천, 40대 ${sign(jobsDiff("40"))}천, 50대 ${sign(jobsDiff("50"))}천, 60세 이상 ${sign(jobsDiff("60"))}천 명`,
  ]);
  p.block(() =>
    p.table({
      caption: `소비자동향지수 집단별 (1~${CM}월 평균, 100보다 크면 낙관이 우세) : 한국은행`,
      spans: [10, 5, 5, 5, 5, 5, 5],
      head: ["집단", `${yy(Y - 1)} 현재\n생활형편`, `${yy(Y)} 현재\n생활형편`, `${yy(Y - 1)} 소비\n지출전망`, `${yy(Y)} 소비\n지출전망`, `${yy(Y)} 가계\n수입전망`, `${CM}월 소비\n지출전망`],
      fmts: [null, "0.0", "0.0", "0.0", "0.0", "0.0", "0"],
      rows: CSI_GROUPS.map(([g, label]) => [label, csiG("FMAA", g, Y - 1), csiG("FMAA", g, Y), csiG("FMCB", g, Y - 1), csiG("FMCB", g, Y), csiG("FMCA", g, Y), k.csi("FMCB", g).get(M(CM))]),
      size: 9.5,
    }),
  );
  drivers(p, "demo");
  p.note(`가계동향조사는 마이크로데이터 집계(1~${QN}분기 평균). 29세 이하(표본 ${num(hh.raw.samples["29세 이하"].at(-1))}가구)와 자동차 구입 등 세부 항목은 표본이 적어 변동이 큼.`);
}

// ══════════════ 8. 2027년 전망 ══════════════
{
  const p = page(`분석_${Y + 1}전망`);
  refSheet = p.name;
  p.title(`${Y + 1}년 소비 전망을 위한 정리`, `${Y}년 수치는 이 파일의 계산값 · 기관 전망과 정책은 본문으로 확인한 것([번호]는 참고자료 시트) · "방향"은 수치와 기관 자료를 바탕으로 한 작성자 판단`);

  p.band(`1. 기관 전망 : ${Y + 1}년 민간소비 +${fc["한국경제연구원"].c27}~${fc["KDI"].c27}%, ${Y}년(+${fc["KDI"].c26}~${fc["한국경제연구원"].c26}%)보다 확대`);
  const refNo = (key) => fill(`[${key}]`);
  p.block(() =>
    p.table({
      caption: `주요 기관의 한국 경제 전망 (실질 증가율 %, 물가는 소비자물가 상승률 %) : 빈칸은 본문에서 확인하지 못한 값`,
      spans: [9, 4, 5, 5, 5, 5, 4, 3],
      head: ["기관", "발표일", `${Y}\n성장률`, `${Y}\n민간소비`, `${Y + 1}\n성장률`, `${Y + 1}\n민간소비`, `${Y + 1}\n물가`, "출처"],
      fmts: [null, null, "0.0", "0.0", "0.0", "0.0", "0.0", null],
      rows: research.forecasts.map((f) => [f.who, f.date, f.gdp26 ?? "", f.c26 ?? "", f.gdp27 ?? "", f.c27 ?? "", f.cpi27 ?? "", refNo(f.src)]),
      size: 9.5,
    }),
  );
  p.point(`${Y}년 실적과의 거리 : 민간소비 실질 증가율 1~${QN}분기 누계 ${pct(tC.real)}, ${QN}분기 ${pct(qt.yoy(gdpC.real, `${Y}Q${QN}`))} : 기관의 연간 전망 +${fc["KDI"].c26}%는 4분기 증가율이 누계보다 낮을 것을 전제`, [
    `${Y}년 실질 전기 대비 증가율은 ${saQ.map(pct).join(" → ")}로 하락세 : ${Y + 1}년 전망치는 이 흐름의 반전을 전제`,
  ]);

  {
    const qs = [...gdpC.real.keys()].filter((t) => t >= `${Y - 2}Q1`).sort();
    const who = research.forecasts.filter((x) => x.c26 && x.c27);
    p.block(() =>
      p.chartRow(
        [
          { kind: "col", title: `민간소비 실질 증가율 (%, 전년 동기 대비)`, cats: qs.map(qLabel), fmt: "0.0", labelSize: 8, legend: false, series: [{ name: "민간소비(실질)", values: qs.map((t) => r1(qt.yoy(gdpC.real, t))), color: BLUE }] },
          { kind: "col", title: `기관별 민간소비 전망 (실질 증가율 %)`, cats: who.map((x) => x.who), fmt: "0.0", labelSize: 9, legend: true, series: [{ name: `${Y}년`, values: who.map((x) => x.c26), color: SKY }, { name: `${Y + 1}년`, values: who.map((x) => x.c27), color: BLUE }] },
        ],
        11,
      ),
    );
  }

  p.block(() => {
  p.band(`2. 기저효과 달력 : ${Y}년 상반기는 높고 하반기는 낮음`);
  const base = [
    ["소매판매(경상)", R("G0").h1, R("G0").h2], ["  내구재", R("G1").h1, R("G1").h2], ["  승용차", R("G11").h1, R("G11").h2], ["  의복", R("G21").h1, R("G21").h2], ["  화장품", R("G33").h1, R("G33").h2], ["  음식료품", R("G31").h1, R("G31").h2], ["  차량연료", R("G35").h1, R("G35").h2],
    ["백화점", CH("A1").h1, CH("A1").h2], ["대형마트", CH("A2").h1, CH("A2").h2], ["인터넷쇼핑", CH("A81").h1, CH("A81").h2],
    ["음식점업 생산(불변)", SV("I561").rh1, SV("I561").rh2], ["숙박업 생산(불변)", SV("I55").rh1, SV("I55").rh2], ["예술·스포츠·여가(불변)", SV("R").rh1, SV("R").rh2], ["여행사업 생산(불변)", SV("N752").rh1, SV("N752").rh2],
    ["물가 : 석유류", PK("2125").h1, PK("2125").h2], ["물가 : 가공식품", PK("2121").h1, PK("2121").h2], ["물가 : 농산물", PK("2111").h1, PK("2111").h2], ["물가 : 외식", PK("2231").h1, PK("2231").h2],
  ];
  const oilFrom = Array.from({ length: CM }, (_, i) => i + 1).find((m) => mo.yoy(PK("2125").s, M(m)) >= 10);
  const baseWord = (a, b) => (a - b > 1.5 ? "상반기 기저 높음" : b - a > 1.5 ? "하반기 기저 높음" : "고른 편");
  p.point(`${Y}년 증가율이 상반기에 높고 하반기에 낮았던 품목은 ${Y + 1}년 상반기 전년 동기비가 낮게, 하반기는 높게 나오기 쉬움 : 소매판매 ${pct(R("G0").h1)} → ${pct(R("G0").h2)}, 백화점 ${pct(CH("A1").h1)} → ${pct(CH("A1").h2)}, 의복 ${pct(R("G21").h1)} → ${pct(R("G21").h2)}`, [
    `반대로 대형마트 ${pct(CH("A2").h1)} → ${pct(CH("A2").h2)}, 체인 슈퍼마켓 ${pct(CH("A41").h1)} → ${pct(CH("A41").h2)}는 하반기가 높아 ${Y + 1}년 하반기 기저 부담 : 가공식품 물가도 ${pct(PK("2121").h1)} → ${pct(PK("2121").h2)}로 하반기에 상승`,
    `석유류 물가는 ${Y}년 ${oilFrom}월부터 두 자릿수 상승(전년 동월 대비) : 유가가 현 수준이면 ${Y + 1}년 2분기부터 전년 동기비가 하락으로 전환, 차량연료 판매액(${pct(R("G35").g26)})의 명목 기여 소멸`,
  ]);
  p.block(() =>
    p.table({
      caption: `${Y}년 상반기·하반기 증가율 (%, YoY) : ${Y + 1}년 기저`,
      spans: [12, 6, 6, 5, 11],
      head: ["지표", `${yy(Y)} 상반기\n증가율(%)`, `${yy(Y)} 7월 이후\n증가율(%)`, "차이\n(%p)", `${Y + 1}년 기저`],
      fmts: [null, FMT.one, FMT.one, FMT.pp, null],
      rows: base.map(([l, a, b]) => [l, a, b, b - a, baseWord(a, b)]),
      size: 9.5,
    }),
  );
  p.note(`7월 이후 = 소매판매·서비스업은 7~${RM}월, 물가는 7~${CM}월. "기저"는 2026년 증가율의 높낮이만 본 것으로, 2027년 증가율 자체의 전망이 아님.`);
  });

  p.band(`3. ${Y + 1}년에도 이어질 요인`);
  p.point(`금리·이자 부담(하방) : 가계대출 금리 ${rate(loanHH.get(`${Y - 1}12`))}% → ${rate(lastOf(loanHH))}%, 가구 이자비용 ${pct(hAll.interest.g26)} : 금리 인상은 변동금리·만기 갱신을 거쳐 ${Y + 1}년 이자 지급에 본격 반영`, [
    `부담이 큰 집단 : 40대(이자비용 ${pct(H("40대", I.interest).g26)})·50대(${pct(H("50대", I.interest).g26)}), 1분위(${pct(H("1분위", I.interest).g26)})`,
  ]);
  p.point(`2차 물가(하방) : 가공식품 ${pct(PK("2121").last)}, 외식 ${pct(PK("2231").last)}, 외식 제외 개인서비스 ${pct(PK("2239").last)}(${CM}월) : 유가가 내려도 늦게 꺾이는 품목`);
  p.point(`외국인 소비(상방) : 비거주자 국내 소비 ${pct(qt.g(k.hh.typeNom.get("11301"), Y, QN))}, 화장품·백화점·숙박 지표를 지지 : 다만 ${QN}분기 증가율은 ${pct(qt.yoy(k.hh.typeNom.get("11301"), `${Y}Q${QN}`))}로 둔화, 중국 단체 무비자·환율이 변수`);
  p.point(`채널 이동(구조) : 인터넷쇼핑 ${pct(CH("A81").g26)}, 대형마트 ${pct(CH("A2").g26)}, 온라인 식품 ${pct(ON("012").g26)} : 대형마트 재편 결과에 따라 슈퍼·경쟁 마트의 반사이익 지속 여부 결정`);
  p.point(`집밥 회귀(구조) : ${QN}분기 내식 ${pct(H("전체", I.home).q3)}, 외식 ${pct(H("전체", I.away).q3)} : 외식 물가가 식료품보다 빠르게 오르는 한 지속`);
  p.point(`소득 격차(구조) : 1분위 처분가능소득 ${pct(H("1분위", I.disp).g26)}·소비성향 ${one(apc("1분위", Y))}%, 저소득층은 지출을 더 늘릴 여력이 없음 : 소비 증가는 상위 분위와 지원책에 의존`);

  p.band(`4. 약해지거나 사라질 요인`);
  p.point(`유가發 명목 확대 : 석유류 물가 ${pct(PK("2125").g26)}, 차량연료 판매액 ${pct(R("G35").g26)}(물량 ${pct(R("G35").r26)}) : 명목 소매판매 증가율을 끌어올린 가격 효과가 빠지면 명목은 낮아지고 실질 구매력은 회복`);
  p.point(`지원금 효과와 그 반락 : 2분기 이전소득 ${pct(growth(hh.v("전체", I.transfer, `${Y - 1}Q2`), hh.v("전체", I.transfer, `${Y}Q2`)))} → ${QN}분기 ${pct(H("전체", I.transfer).q3)} : ${Y + 1}년 2분기는 높은 기저, 3분기는 낮은 기저`);
  p.point(`증시 자산효과 : KOSPI ${Number(kospiPeak[0].slice(4))}월 말 ${num(kospiPeak[1])} → ${lastMoOf(kospi)}월 말 ${num(lastOf(kospi))}, 백화점 ${pct(CH("A1").h1)} → ${pct(CH("A1").h2)}, 수입 승용차 ${pct(R("G112").h1)} → ${pct(R("G112").h2)} : 고가품 소비는 ${Y + 1}년 상반기 높은 기저`);
  p.point(`해외여행 비용 급등 : 국제항공료 ${pct(P("국제항공료").g26)}, 원/달러 5월 ${num(fx.get(M(5)))}원 → ${CM}월 ${num(fx.get(M(CM)))}원 : 비용이 내려가면 해외여행 물량 회복, 국내 숙박·여가로 돌았던 수요는 일부 유출`);
  p.point(`승용차 : 판매액 상반기 ${pct(R("G11").h1)} → ${H2} ${pct(R("G11").h2)}, 국산 ${pct(R("G111").h2)} : 생산 차질에 따른 부진이면 ${Y + 1}년 회복 여지`);

  drivers(p, "outlook", `5. 기관·정책 자료로 본 ${Y + 1}년 여건 ([번호]는 참고자료 시트)`);

  p.band(`6. 분야별 ${Y + 1}년 점검 사항 (작성자 판단)`);
  p.point(`식생활 : 내식 우위 지속, 가공식품·외식 가격은 상반기까지 상승세, 농산물은 ${Y}년 하락(${pct(PK("2111").g26)})의 기저로 반등 여지`, [
    `점검 : 대형마트 재편, 온라인 식품 성장률(${pct(ON("012").g26)}) 유지 여부, 주점·한식 등 외식 물량 감소(음식점업 불변 ${pct(SV("I561").rh2)})의 바닥`,
  ]);
  p.point(`뷰티·패션 : 화장품은 외국인 수요가 좌우, 내국인 지출은 저가 채널 중심 / 패션은 상반기 높은 기저(의복 ${pct(R("G21").h1)})와 상위 브랜드 쏠림`, [
    `점검 : 방한객 증가세와 중국 단체 무비자, 백화점 명품·주얼리 증가율 둔화, 가구 패션 지출의 ${QN}분기 감소(${pct(H("전체", I.fashion).q3)}) 지속 여부`,
  ]);
  p.point(`여가 : 해외여행은 비용 하락으로 물량 회복 여지, 영화·공연은 흥행작 기저 부담, IT 기기는 가격 상승 지속 여부가 변수`, [
    `점검 : 유류할증료·환율, 공휴일 +2일, 가구 여가 지출의 세대 차(60대 여행·숙박 ${pct(H("60대", I.travel).g26)} 대 30대 여가 ${pct(H("30대", I.leisure).g26)})`,
  ]);
  p.point(`인구특성 : 소비 증가의 주체는 5분위·중장년, 제약 집단은 1분위·청년·자영업 가구`, [
    `점검 : 반도체 호황의 임금·성과급 파급 범위, 취업자 증가 폭(${one(jobsDiff("00") / 10)}만 명 → 기관 전망 20만 명), 청년 고용, 이자 부담 완화책(취약차주 지원 1.2조원)의 효과`,
  ]);
  p.note(`3·4·6의 "방향"과 "점검"은 2026년 수치와 기관 자료를 연결한 작성자의 해석이며 기관의 공식 전망이 아님. 기관 전망은 발표 시점이 다르므로 서로 견줄 때 발표일을 함께 볼 것(9~10월 전망과 11~12월 전망은 전제가 다름).`);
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
const INT = 2;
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
const raw = [];
const names = (rows, c = "c1", n = "n1") => {
  const m = new Map();
  for (const r of rows) if (!m.has(r[c])) m.set(r[c], r[n]);
  return m;
};
// 국민계정
{
  const quarters = [...k.hh.typeNom.get("12101").keys()].sort();
  const rows = [];
  for (const [kind, label] of [["type", "형태별"], ["purpose", "목적별"]]) {
    for (const [code, name] of names(k.raw.hhcons[`${kind}Nom`])) {
      const s = N(kind, code);
      rows.push([label, name, "명목", code, s.level, s.g25, s.g26, s.d, ...quarters.map((t) => [s.n.get(t), INT])]);
      rows.push([label, name, "실질", code, "", s.r25, s.r26, s.r26 - s.r25, ...quarters.map((t) => [s.r.get(t), INT])]);
    }
  }
  for (const [code, name] of [["1010110", "민간소비"], ["10601", "국내총생산"]]) for (const [key, label] of [["nomNsa", "명목"], ["realNsa", "실질"], ["realSa", "실질(계절조정)"]]) {
    const s = k.gdp[key].get(code);
    rows.push(["지출 국민소득", name, label, code, "", qt.g(s, Y - 1, QN), qt.g(s, Y, QN), qt.g(s, Y, QN) - qt.g(s, Y - 1, QN), ...quarters.map((t) => [s.get(t), INT])]);
  }
  raw.push(gridSheet({ name: "국민계정_가계소비", color: TAB.ecos, freeze: 4, title: `한국은행 국민계정 : 가계 최종소비지출 목적별·형태별(ECOS 200Y142/143/146/147, 원계열)·국내총생산에 대한 지출(200Y108~110). 증가율은 1~${QN}분기 누계의 전년 동기비(%). 오른쪽은 분기별 금액(십억원)`, head: ["구분", "항목", "가격", "코드", `${QNOW} 금액(조원)`, `${QPREV} 증가율(%)`, `${QNOW} 증가율(%)`, "증가율 변화(%p)", ...quarters], widths: [14, 34, 14, 10, 14, 12, 12, 12, 11], rows }));
}
// 지수 시트(소매판매 · 업태 · 서비스업)
const idxSheet = (name, title, rowsAll, stat, get) => {
  const months = [...new Set(rowsAll.map((r) => r.t))].filter((t) => t >= `${Y - 2}01`).sort();
  const rows = [];
  for (const [code, label] of names(rowsAll)) {
    const s = stat(code);
    rows.push([code, label, "경상", s.g25, s.g26, s.d, s.h1, s.h2, ...months.map((t) => get(code, "T1").get(t))]);
    rows.push([code, label, "불변", s.r25, s.r26, s.r26 - s.r25, s.rh1, s.rh2, ...months.map((t) => get(code, "T2").get(t))]);
  }
  return gridSheet({ name, color: TAB.kosis, freeze: 3, title, head: ["코드", "항목", "가격", `${PREV} 증가율(%)`, `${NOW} 증가율(%)`, "증가율 변화(%p)", `${yy(Y)} 상반기 증가율(%)`, `${yy(Y)} ${H2} 증가율(%)`, ...months], widths: [7, 34, 7, 12, 12, 12, 12, 12, 9], rows });
};
raw.push(idxSheet("소매판매_상품군", `국가데이터처 소매판매액지수(재별·상품군별, 2020=100) : KOSIS DT_1K41012. 증가율은 1~${RM}월 평균의 전년 동기비(%). 오른쪽은 월별 지수`, k.retailRows, R, k.retail));
raw.push(idxSheet("소매판매_업태", `국가데이터처 소매업태별 판매액지수(2020=100) : KOSIS DT_1K41013. 증가율은 1~${RM}월 평균의 전년 동기비(%). 오른쪽은 월별 지수`, k.channelRows, CH, k.channel));
raw.push(idxSheet("서비스업생산", `국가데이터처 서비스업생산지수(2020=100) : KOSIS DT_1KC2020, 소비 관련 업종. 증가율은 1~${RM}월 평균의 전년 동기비(%). 오른쪽은 월별 지수`, k.serviceRows, SV, k.service));
// 온라인쇼핑
{
  const months = [...k.online("000").keys()].filter((t) => t >= `${Y - 2}01`).sort();
  raw.push(
    gridSheet({
      name: "온라인쇼핑_상품군", color: TAB.kosis, freeze: 2,
      title: `국가데이터처 온라인쇼핑동향조사 상품군별 거래액 : KOSIS DT_1KE10071. 증가율은 1~${RM}월 합계의 전년 동기비(%). 오른쪽은 월별 거래액(백만원)`,
      head: ["코드", "상품군", `${NOW} 거래액(조원)`, `${PREV} 증가율(%)`, `${NOW} 증가율(%)`, "증가율 변화(%p)", `${yy(Y)} 상반기 증가율(%)`, `${yy(Y)} ${H2} 증가율(%)`, `모바일 ${NOW} 증가율(%)`, ...months],
      widths: [7, 30, 14, 12, 12, 12, 12, 12, 12, 11],
      rows: [...names(k.raw.online.rows)].map(([code, label]) => {
        const s = ON(code);
        return [code, label, s.level, s.g25, s.g26, s.d, s.h1, s.h2, s.mobile, ...months.map((t) => [s.s.get(t), INT])];
      }),
    }),
  );
}
// 소비자물가
{
  const codes = k.cpiCodes().sort();
  const months = Array.from({ length: CM }, (_, i) => M(i + 1));
  raw.push(
    gridSheet({
      name: "소비자물가_품목별", color: TAB.cpi, freeze: 2,
      title: `국가데이터처 소비자물가지수(지출목적별, 품목 포함, 2025=100, 전국) : KOSIS DT_1M25001. 상승률은 1~${CM}월 평균의 전년 동기비(%). 오른쪽은 ${Y}년 월별 전년 동월비(%)`,
      head: ["코드", "품목", `${yy(Y - 1)}.1~${CM}월 상승률(%)`, `${yy(Y)}.1~${CM}월 상승률(%)`, "상승률 변화(%p)", `${yy(Y)} 상반기 상승률(%)`, `${yy(Y)} 7~${CM}월 상승률(%)`, ...months],
      widths: [9, 34, 12, 12, 12, 12, 12, 9],
      rows: codes.map((code) => {
        const s = P(code);
        const label = "  ".repeat(Math.min(3, Math.max(0, code.length - 1))) + k.cpiNameOf(code);
        return [code, code.length <= 1 ? { bold: label } : label, s.g25, s.g26, s.d, s.h1, s.h2, ...months.map((t) => mo.yoy(s.s, t))];
      }),
    }),
  );
}
// 환경지표 월간
{
  const months = [...baseRate.keys()].filter((t) => t >= `${Y - 2}01`).sort();
  const row = (group, label, unit, src, s) => [group, label, unit, src, ...months.map((t) => s?.get(t))];
  const CSI = [["FME", "소비자심리지수"], ["FMAA", "현재생활형편"], ["FMBA", "생활형편전망"], ["FMCA", "가계수입전망"], ["FMCB", "소비지출전망"], ["FMCCA", "내구재 지출전망"], ["FMCCB", "의류비 지출전망"], ["FMCCC", "외식비 지출전망"], ["FMCCD", "여행비 지출전망"], ["FMCCG", "교양·오락·문화비 지출전망"], ["FMFA", "물가수준전망(1년 후)"], ["FMFB", "주택가격전망"], ["FMFC", "임금수준전망"], ["FMBG", "금리수준전망"]];
  raw.push(
    gridSheet({
      name: "환경지표_월간", color: TAB.ecos, freeze: 4, numStyle: TWO,
      title: `소비환경 지표 월간 : 한국은행 ECOS(금리 722Y001·121Y006, 주가 901Y014, 환율 731Y006, 주택가격 901Y062, 국제수지 301Y013, 소비자동향 511Y002) · 국가데이터처(취업자, 물가) · FRED(두바이유)`,
      head: ["묶음", "지표", "단위", "출처", ...months],
      widths: [10, 30, 14, 12, 10],
      rows: [
        row("금리", "한국은행 기준금리", "%", "ECOS", baseRate), row("금리", "가계대출 금리(신규)", "%", "ECOS", loanHH), row("금리", "주택담보대출 금리(신규)", "%", "ECOS", loanMtg), row("금리", "일반신용대출 금리(신규)", "%", "ECOS", F.loanRate.get("BECBLA03051")),
        row("자산", "KOSPI(월말 종가)", "지수", "ECOS", kospi), row("자산", "주택매매가격 전국(KB)", "지수", "ECOS", F.housePrice.get("P63A")), row("자산", "아파트 매매가격 서울(KB)", "지수", "ECOS", F.housePrice.get("P63ACA")),
        row("대외", "원/달러(월평균, 종가)", "원", "ECOS", fx), row("대외", "두바이유(월평균)", "달러/배럴", "FRED", k.oil), row("대외", "여행수입", "백만 달러", "ECOS", travel.in), row("대외", "여행지급", "백만 달러", "ECOS", travel.out), row("대외", "여행수지", "백만 달러", "ECOS", travel.bal),
        row("물가", "소비자물가 총지수", "2025=100", "KOSIS", P("0").s), row("물가", "석유류", "2025=100", "KOSIS", PK("2125").s), row("물가", "가공식품", "2025=100", "KOSIS", PK("2121").s), row("물가", "농산물", "2025=100", "KOSIS", PK("2111").s), row("물가", "외식", "2025=100", "KOSIS", PK("2231").s),
        ...[["00", "전체"], ["75", "15~29세"], ["30", "30대"], ["40", "40대"], ["50", "50대"], ["60", "60세 이상"]].map(([a, l]) => row("고용", `취업자 ${l}`, "천 명", "KOSIS", k.jobs(a))),
        ...CSI.map(([c, l]) => row("심리", l, "지수", "ECOS", k.csi(c))),
      ],
    }),
  );
}
// 소비자심리 집단별
{
  const months = [...ccsi.keys()].filter((t) => t >= `${Y - 1}01`).sort();
  const groups = names(k.raw.csi.rows, "c2", "n2");
  const rows = [];
  for (const [code, label] of [["FMAA", "현재생활형편"], ["FMBA", "생활형편전망"], ["FMCA", "가계수입전망"], ["FMCB", "소비지출전망"], ["FMCCC", "외식비 지출전망"], ["FMCCB", "의류비 지출전망"], ["FMCCD", "여행비 지출전망"], ["FMCCG", "교양·오락·문화비 지출전망"]]) for (const [g, gl] of groups) {
    const s = k.csi(code, g);
    if (s) rows.push([label, gl, mo.avg(s, Y - 1, CM), mo.avg(s, Y, CM), mo.avg(s, Y, CM) - mo.avg(s, Y - 1, CM), ...months.map((t) => s.get(t))]);
  }
  raw.push(gridSheet({ name: "소비자심리_집단별", color: TAB.ecos, freeze: 2, title: `한국은행 소비자동향조사(ECOS 511Y002) 집단별 지수 : 100보다 크면 낙관 응답이 우세. 평균은 1~${CM}월`, head: ["지수", "집단", `${Y - 1}년 평균`, `${Y}년 평균`, "차이", ...months], widths: [26, 18, 12, 12, 10, 9], rows }));
}
// 가계동향 집단별
{
  const rows = [];
  for (const it of hh.items) for (const g of GROUPS) {
    const s = H(g, it.name);
    rows.push([it.cat, "  ".repeat(Math.max(0, it.level - 1)) + it.name, g, [s.level, INT], s.g25, s.g26, s.d, s.h1, s.q3, ...hh.quarters.map((q) => [hh.v(g, it.name, q), INT])]);
  }
  raw.push(gridSheet({ name: "가계동향_집단별", color: TAB.hh, freeze: 3, title: `국가데이터처 가계동향조사 마이크로데이터 집계(data/household/${Y}Q${QN}.json) : 가구당 월평균(원, 명목), 전국 1인 이상 가구. 증가율은 1~${QN}분기 평균의 전년 동기비(%). 오른쪽은 분기별 금액`, head: ["분류", "항목", "집단", `${QNOW} 월평균(원)`, `${QPREV} 증가율(%)`, `${QNOW} 증가율(%)`, "증가율 변화(%p)", `${yy(Y)} 상반기 증가율(%)`, `${yy(Y)} ${QN}분기 증가율(%)`, ...hh.quarters], widths: [14, 44, 10, 14, 12, 12, 12, 12, 12, 11], rows }));
}
// 안내
const guideLines = [
  [`韓 소비 ${Y}년 분석 : 소비환경 · 품목별 · 식생활 · 뷰티/패션 · 여가 · 인구특성별 변화와 ${Y + 1}년 전망을 위한 정리`, true],
  [`만든 날 ${new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)} · 대상 기간 ${Y}년(국민계정·가계동향 1~${QN}분기, 소매판매·서비스업·온라인쇼핑 1~${RM}월, 소비자물가 1~${CM}월) · 만든 스크립트 scripts/kr-consumption-2026.mjs`],
  [""],
  ["탭 색 : 빨강 = 분석(A4 세로 인쇄용) · 파랑 = 국가데이터처 판매·생산 통계 · 보라 = 소비자물가 · 주황 = 한국은행(국민계정·금융·심리) · 초록 = 가계동향조사 · 회색 = 안내·참고자료", false],
  [""],
  ["1. 읽는 법", true],
  [`· 증가율은 따로 적지 않으면 그 통계의 ${Y}년 누계(평균)의 전년 동기비(%, YoY), 명목(경상) 기준. "변화(%p)"는 ${Y - 1}년 같은 기간 증가율과의 차이.`],
  ["· 통계마다 최근 시점이 다르다 : 표 머리글과 시트 제목의 기간을 볼 것. 상반기/하반기 비교에서 하반기는 그 통계의 7월~최근 월."],
  ["· 불변(물량) = 가격 변동을 뺀 증가율. 명목 증가가 가격 때문인지 물량 때문인지 읽는 용도."],
  ["· % 표기 : 분석 시트 문장에서 +/△ 부호가 붙은 %는 전년 동기 대비 증감률(YoY), 부호 없는 %는 비중 · 비율 · 수준(금리 · 소비성향 · 점유율). 표와 그래프는 머리글 · 제목에 증가율 / 상승률 / 비중을 적었다. %p 는 증가율끼리의 차이. 감소는 △."],
  [""],
  ["2. 자료", true],
  ["· 국민계정 : 한국은행 ECOS : 가계 최종소비지출 목적별(200Y142 명목 · 200Y143 실질) · 형태별(200Y146 · 200Y147), 국내총생산에 대한 지출(200Y108~110). 원계열, 3분기는 잠정치."],
  ["· 소매판매 · 서비스업생산 · 온라인쇼핑 : 국가데이터처 KOSIS : DT_1K41012(상품군) · DT_1K41013(업태) · DT_1KC2020(서비스업) · DT_1KE10071(온라인). 지수는 2020=100."],
  ["· 소비자물가 : KOSIS DT_1M25001(지출목적별, 품목 포함) · DT_1M25002(품목 성질별), 2025=100."],
  ["· 가계동향조사 : 국가데이터처 마이크로데이터를 직접 집계한 data/household 파일(대시보드 '가계동향' 탭과 같은 자료). 세대 = 가구주 연령, 소득 분위 = 분기별 가구소득 5분위."],
  ["· 금융 · 심리 · 대외 : 한국은행 ECOS(기준금리 · 예금은행 대출금리 · 가계신용 · 주가 · 환율 · KB 주택가격 · 국제수지 · 소비자동향조사), 취업자는 KOSIS DT_1DA7024S, 두바이유는 FRED(IMF)."],
  ["· 변화 요인 · 전망 : kr_consumption/research_2026.json : 기관 발표 · 기업 실적 · 보도 본문에서 수치를 확인한 것만 실었다. 출처는 참고자료 시트."],
  [""],
  ["3. 한계 (보고서에 옮길 때 함께 적을 것)", true],
  [`· ${Y}년은 아직 끝나지 않았다 : 4분기 국민계정 · 가계동향, 11~12월 소매판매는 이 파일에 없다. 연간 수치로 옮기지 말 것.`],
  ["· 소비자물가는 2025=100 개편 지수로 계산했다. 발표 당시(2020=100 기준) 보도 수치와 0.1~0.3%p 다를 수 있다. 참고자료에서 인용한 월별 물가는 발표 당시 수치다."],
  ["· 가계동향조사 값은 마이크로데이터 집계라 공표 통계표와 소수점 아래가 다를 수 있고, 29세 이하 가구와 세부 항목(자동차 구입 · 교육 · 이미용기기 등)은 표본이 적어 변동이 크다."],
  ["· 소매판매 · 업태 · 서비스업 지표에는 외국인 관광객의 지출이 섞여 있다. 내국인만의 지출은 가계동향조사와 국민계정의 '가계 최종소비지출'로 본다."],
  ["· 외부 자료 가운데 '언론 보도 경유'로 표시한 것은 기관 원문(PDF 통계표)이 아니라 보도 본문에서 확인한 수치다. 한국은행 경제전망 원문은 열지 못했다. 보고서에 옮기기 전 원문 대조를 권한다."],
  ["· 전망 시트의 '이어질 요인 · 약해질 요인 · 점검 사항'은 작성자의 해석이다. 기저효과 표는 2026년 증가율의 높낮이만 보여 주며 2027년 증가율의 전망이 아니다."],
  ["· 변화 요인은 외부 자료가 지목한 배경을 같은 방향의 수치와 짝지은 것이다. 요인별 기여 크기를 계량한 것은 아니다."],
  [""],
  ["4. 다시 만들기", true],
  ["· node scripts/kr-2026-fetch.mjs  (KOSIS · ECOS · FRED 자료를 kr_consumption/data2026/ 에 다시 받는다 : .env.local 의 KOSIS_API_KEY · ECOS_API_KEY 필요)"],
  ["· node scripts/kr-consumption-2026.mjs  (이 엑셀을 다시 쓴다 : 엑셀에서 열려 있으면 …_새로만든것.xlsx 로 저장)"],
];
const guide = {
  name: "안내",
  xml: `${HEAD}<sheetPr><tabColor rgb="${TAB.guide}"/></sheetPr><cols><col min="1" max="1" width="175" customWidth="1"/></cols><sheetData>${guideLines.map(([text, bold], i) => `<row r="${i + 1}">${text ? `<c r="A${i + 1}" t="inlineStr"${bold ? ' s="1"' : ""}><is><t xml:space="preserve">${esc(text)}</t></is></c>` : ""}</row>`).join("")}</sheetData></worksheet>`,
  charts: [],
};
const refSheetData = gridSheet({
  name: "참고자료", color: TAB.guide, freeze: 1,
  title: `변화 요인·전망의 출처 : 분석 시트의 [번호]. 수집일 ${research.about.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? ""}. 수치는 페이지 본문에서 확인한 것만 인용(비고에 "언론 보도 경유"가 있으면 기관 원문이 아닌 보도로 확인한 수치)`,
  head: ["번호", "기관·매체", "제목", "날짜", "주소", "비고", "인용한 시트"],
  widths: [6, 34, 60, 12, 80, 50, 40],
  rows: refOrder.map((key, i) => {
    const s = research.sources[key];
    return [[i + 1, 0], s.publisher, s.title, s.date, s.url, s.note ?? "", [...(refSheets.get(key) ?? [])].join(", ")];
  }),
});

// ════════ 엑셀 쓰기 ════════
const tabXml = `<tabColor rgb="${TAB.analysis}"/>`;
const sheets = [
  ...pages.map((p) => ({ name: p.name, xml: p.xml(tabXml), drawing: p.charts.length ? p.drawingXml() : undefined, charts: p.charts.map((c) => c.xml), printArea: p.printArea })),
  { name: DATA_SHEET, xml: data.xml(`<sheetPr>${tabXml}</sheetPr>`), charts: [] },
  guide,
  refSheetData,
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
  files[`xl/drawings/_rels/drawing${i + 1}.xml.rels`] = relsXml(sheet.charts.map((_, n) => [`rId${n + 1}`, "chart", `../charts/chart${chartCount + n + 1}.xml`]));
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
const bytes = zipSync(Object.fromEntries(Object.entries(files).map(([name, v]) => [name, strToU8(v)])));
let written = OUT;
try {
  writeFileSync(OUT, bytes);
} catch (error) {
  if (error.code !== "EBUSY" && error.code !== "EPERM") throw error;
  written = OUT.replace(/\.xlsx$/, "_새로만든것.xlsx");
  writeFileSync(written, bytes);
  console.error(`⚠ ${path.basename(OUT)} 이 열려 있어 덮어쓰지 못했다 : ${path.basename(written)} 로 저장했다.`);
}
for (const p of pages) console.error(`${p.name.padEnd(14)} ${p.rows.length}줄 · 쪽 ${p.breaks.length + 1} · 그래프 ${p.charts.length} · 쪽 높이 ${[...p.pageHeights, Math.round(p.used)].join("/")}pt`);
console.error(`국민계정 ~${QN}분기 · 소매판매 ~${RM}월 · 물가 ~${CM}월 · 출처 ${refOrder.length}건(전체 ${Object.keys(research.sources).length}건)`);
if (process.argv.includes("--text")) {
  for (const p of pages) {
    console.log(`\n━━━ ${p.name}`);
    for (const row of p.rows) for (const c of row.cells) {
      const m = c.match(/<t xml:space="preserve">([\s\S]*?)<\/t>/);
      if (m && /^(■|·|주 :|※|\d\.)/.test(m[1])) console.log(m[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
    }
  }
}
console.error(`→ ${written}`);
