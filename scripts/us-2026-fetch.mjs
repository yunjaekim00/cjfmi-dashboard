// 美 소비 2026년 분석용 바깥 자료 받기 → us_consumption/env2026/
//   node scripts/us-2026-fetch.mjs
//
// scripts/us-consumption-2026.mjs 가 읽는다. PCE(BEA)와 CPI · 가계지출조사는 여기서 받지 않는다(그 스크립트가 직접 읽는다).
//   fred.json                 세인트루이스 연준 FRED 의 계열(키 없음, fredgraph.csv) — 고용 · 금리 · 신용 · 심리 · 자산 · 소매판매
//   sce-spending.xlsx         뉴욕 연준 소비자기대조사(SCE) 가계지출 설문 — 지난 12개월 지출 증가율 · 큰 지출 경험(연령 · 소득 · 학력별, 4 · 8 · 12월)
//   sce.xlsx                  뉴욕 연준 SCE 월간 — 향후 1년 지출 · 소득 증가 기대, 연체 가능성(연령 · 소득 · 학력별)
//   ehi-national.xlsx · ehi-regional.xlsx   뉴욕 연준 경제 이질성 지표 — 소득 · 연령 · 인종 · 학력 · 거주지별 소매지출(월)
//   htops-spending1*.xlsx     센서스국 가계 동향 조사 — 집단별 생활비 부담
//   dfa.zip                   연준 분배 금융계정(DFA) — 소득 · 연령 · 세대 · 학력 · 인종별 순자산 · 자산 구성(분기)
//   hhd.xlsx                  뉴욕 연준 가계부채 · 신용 보고서 — 연령별 연체 전이율(분기)
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "us_consumption", "env2026");
mkdirSync(OUT, { recursive: true });
const FROM = "2019-01-01";

/** [계열코드, 이름, 묶음, 단위, 월로 바꿀 때 방법(일 · 주간 계열만)] */
export const FRED = [
  // 고용 · 임금
  ["UNRATE", "실업률", "고용", "%"],
  // 전일제 임금근로자 주당 임금(BLS CPS, 분기 · 비계절조정) — 집단별 소득 여건
  ...[
    ["LEU0252881500Q", "전체(중위)"], ["LEU0252911200Q", "하위 10%선"], ["LEU0252911300Q", "하위 25%선"], ["LEU0252911400Q", "상위 25%선"], ["LEU0252911500Q", "상위 10%선"],
    ["LEU0252886300Q", "16~24세"], ["LEU0252888500Q", "25~34세"], ["LEU0252889100Q", "35~44세"], ["LEU0252889700Q", "45~54세"], ["LEU0252890900Q", "55~64세"], ["LEU0252891500Q", "65세 이상"],
    ["LEU0252883600Q", "백인"], ["LEU0252884500Q", "흑인"], ["LEU0254468400Q", "아시아계"], ["LEU0252885400Q", "히스패닉"],
    ["LEU0252916700Q", "고졸 미만"], ["LEU0252917300Q", "고졸"], ["LEU0254929400Q", "대학 중퇴·전문대"], ["LEU0252918500Q", "대졸 이상"],
  ].map(([id, name]) => [id, `주당 임금 : ${name}`, "임금_집단", "달러"]),
  ["PAYEMS", "비농업 취업자 수", "고용", "천 명"],
  ["CES0500000003", "민간 시간당 평균임금", "고용", "달러"],
  ["LNS14000036", "실업률 : 20~24세", "고용_집단", "%"],
  ["LNS14000089", "실업률 : 25~34세", "고용_집단", "%"],
  ["LNS14000091", "실업률 : 35~44세", "고용_집단", "%"],
  ["LNS14000093", "실업률 : 45~54세", "고용_집단", "%"],
  ["LNS14024230", "실업률 : 55세 이상", "고용_집단", "%"],
  ["LNS14000003", "실업률 : 백인", "고용_집단", "%"],
  ["LNS14000006", "실업률 : 흑인", "고용_집단", "%"],
  ["LNS14032183", "실업률 : 아시아계", "고용_집단", "%"],
  ["LNS14000009", "실업률 : 히스패닉", "고용_집단", "%"],
  ["LNS14027659", "실업률 : 고졸 미만(25세 이상)", "고용_집단", "%"],
  ["LNS14027660", "실업률 : 고졸(25세 이상)", "고용_집단", "%"],
  ["LNS14027689", "실업률 : 대학 중퇴·전문대(25세 이상)", "고용_집단", "%"],
  ["LNS14027662", "실업률 : 대졸 이상(25세 이상)", "고용_집단", "%"],
  // 금리 · 신용
  ["FEDFUNDS", "연방기금 실효금리", "금융", "%"],
  ["MORTGAGE30US", "30년 고정 주택담보대출 금리", "금융", "%", "avg"],
  ["TERMCBCCALLNS", "신용카드 금리(상업은행, 전 계좌)", "금융", "%"],
  ["TERMCBAUTO48NS", "신차 대출 금리(상업은행, 48개월)", "금융", "%"],
  ["TOTALSL", "소비자신용 잔액", "금융", "십억 달러"],
  ["REVOLSL", "리볼빙(카드) 신용 잔액", "금융", "십억 달러"],
  ["DRCCLACBS", "신용카드 연체율(상업은행)", "금융", "%"],
  ["DRCLACBS", "소비자대출 연체율(상업은행)", "금융", "%"],
  // 심리 · 자산
  ["UMCSENT", "미시간대 소비자심리지수", "심리", "1966Q1=100"],
  ["MICH", "미시간대 1년 기대인플레이션", "심리", "%"],
  ["SP500", "S&P 500", "자산", "지수", "avg"],
  ["CSUSHPISA", "케이스-실러 전국 주택가격지수", "자산", "2000.1=100"],
  ["GASREGW", "휘발유 소매가격(레귤러)", "물가", "달러/갤런", "avg"],
  // 분배 금융계정(DFA) — 순자산(분기)
  ["WFRBLB50107", "순자산 : 하위 50%", "자산_집단", "백만 달러"],
  ["WFRBLN40080", "순자산 : 50~90%", "자산_집단", "백만 달러"],
  ["WFRBLN09053", "순자산 : 90~99%", "자산_집단", "백만 달러"],
  ["WFRBLT01026", "순자산 : 상위 1%", "자산_집단", "백만 달러"],
  // 소매판매(센서스국 월간, 계절조정, 명목)
  ["RSAFS", "소매·음식서비스 판매 : 전체", "소매", "백만 달러"],
  ["RSMVPD", "자동차·부품 판매점", "소매", "백만 달러"],
  ["RSFHFS", "가구·홈퍼니싱점", "소매", "백만 달러"],
  ["RSEAS", "전자·가전 판매점", "소매", "백만 달러"],
  ["RSBMGESD", "건축자재·원예용품점", "소매", "백만 달러"],
  ["RSDBS", "식료품·음료점", "소매", "백만 달러"],
  ["RSGCS", "식료품점(그로서리)", "소매", "백만 달러"],
  ["RSHPCS", "건강·퍼스널케어점", "소매", "백만 달러"],
  ["RSGASS", "주유소", "소매", "백만 달러"],
  ["RSCCAS", "의류·액세서리점", "소매", "백만 달러"],
  ["RSSGHBMS", "스포츠용품·취미·악기·서점", "소매", "백만 달러"],
  ["RSGMS", "종합소매점", "소매", "백만 달러"],
  ["RSDSELD", "백화점", "소매", "백만 달러"],
  ["RSNSR", "무점포 소매(온라인 등)", "소매", "백만 달러"],
  ["RSFSDP", "음식점·주점", "소매", "백만 달러"],
];

async function get(url, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(90_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (error) {
      if (i + 1 >= tries) throw new Error(`${url} : ${error.message}`);
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
}

const fred = { fetchedAt: new Date().toISOString(), source: "https://fred.stlouisfed.org/graph/fredgraph.csv", series: {} };
const failed = [];
const queue = [...FRED];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let item; (item = queue.shift()); ) {
      const [id, name, group, unit, agg] = item;
      try {
        const text = await (await get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${FROM}${agg ? `&fq=Monthly&fam=${agg}` : ""}`)).text();
        const lines = text.trim().split(/\r?\n/);
        if (!/^observation_date|^DATE/i.test(lines[0])) throw new Error("자료가 아니다");
        const obs = {};
        for (const line of lines.slice(1)) {
          const [date, value] = line.split(",");
          if (value !== "" && value !== "." && Number.isFinite(Number(value))) obs[date.slice(0, 7)] = Number(value);
        }
        if (!Object.keys(obs).length) throw new Error("값이 없다");
        fred.series[id] = { name, group, unit, obs };
      } catch (error) {
        failed.push(`${id}(${name}) ${error.message}`);
      }
    }
  }),
);
writeFileSync(path.join(OUT, "fred.json"), JSON.stringify(fred));
for (const [id, s] of Object.entries(fred.series)) console.error(`${id.padEnd(16)} ${Object.keys(s.obs).sort().at(-1)}  ${s.name}`);

const FILES = [
  ["sce-spending.xlsx", "https://www.newyorkfed.org/medialibrary/media/research/microeconomics/interactive/downloads/sce-household-spending-chart-data.xlsx"],
  ["sce.xlsx", "https://www.newyorkfed.org/medialibrary/Interactives/sce/sce/downloads/data/FRBNY-SCE-Data.xlsx"],
  // 분기마다 파일 이름이 바뀐다(HHD_C_Report_<연도>Q<분기>.xlsx) — 가장 최근 것부터 찾는다
  ["hhd.xlsx", ...["2026Q4", "2026Q3", "2026Q2"].map((q) => `https://www.newyorkfed.org/medialibrary/interactives/householdcredit/data/xls/HHD_C_Report_${q}.xlsx`)],
];
for (const [name, ...urls] of FILES) {
  let done = false;
  for (const url of urls) {
    try {
      const res = await get(url, 2);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.subarray(0, 2).toString() !== "PK") throw new Error("엑셀 파일이 아니다");
      writeFileSync(path.join(OUT, name), bytes);
      writeFileSync(path.join(OUT, `${name}.source.txt`), `${url}\n받은 때 ${new Date().toISOString()}\n`);
      console.error(`${name.padEnd(18)} ${bytes.length} bytes  ${url}`);
      done = true;
      break;
    } catch {
      // 다음 주소로
    }
  }
  if (!done) failed.push(`${name} 을 받지 못했다`);
}
try {
  const url = "https://www.federalreserve.gov/releases/z1/dataviz/download/zips/dfa.zip";
  const bytes = Buffer.from(await (await get(url, 2)).arrayBuffer());
  if (bytes.subarray(0, 2).toString() !== "PK") throw new Error("zip 이 아니다");
  writeFileSync(path.join(OUT, "dfa.zip"), bytes);
  writeFileSync(path.join(OUT, "dfa.zip.source.txt"), `${url}\n받은 때 ${new Date().toISOString()}\n`);
  console.error(`dfa.zip            ${bytes.length} bytes  ${url}`);
} catch (error) {
  failed.push(`dfa.zip 을 받지 못했다 (${error.message})`);
}
// 집단별 2026년 자료 : 뉴욕 연준 경제 이질성 지표(집단별 소매지출) · 센서스국 가계 동향 조사(생활비 부담).
// 센서스국 표는 조사 회차(연도 두 자리 + 월)마다 주소가 다르다 — 새 회차가 나오면 아래 주소의 2611 을 바꾼다.
for (const [name, url] of [
  ["ehi-national.xlsx", "https://www.newyorkfed.org/medialibrary/research/interactives/data/economic-heterogeneity-indicators/downloads/ehi-national-data.xlsx"],
  ["ehi-regional.xlsx", "https://www.newyorkfed.org/medialibrary/research/interactives/data/economic-heterogeneity-indicators/downloads/ehi-regional-data.xlsx"],
  ["htops-spending1.xlsx", "https://www2.census.gov/programs-surveys/demo/tables/hhp/2026/2611/spending1.xlsx"],
  ["htops-spending1-2603.xlsx", "https://www2.census.gov/programs-surveys/demo/tables/hhp/2026/2603/spending1.xlsx"],
]) {
  try {
    const bytes = Buffer.from(await (await get(url, 2)).arrayBuffer());
    if (bytes.subarray(0, 2).toString() !== "PK") throw new Error("xlsx 가 아니다");
    writeFileSync(path.join(OUT, name), bytes);
    writeFileSync(path.join(OUT, `${name}.source.txt`), `${url}\n받은 때 ${new Date().toISOString()}\n`);
    console.error(`${name.padEnd(18)} ${bytes.length} bytes  ${url}`);
  } catch (error) {
    failed.push(`${name} 을 받지 못했다 (${error.message})`);
  }
}
if (failed.length) console.error(`⚠ 못 받은 것 ${failed.length}건 :\n  ${failed.join("\n  ")}`);
console.error(`→ ${OUT}`);
