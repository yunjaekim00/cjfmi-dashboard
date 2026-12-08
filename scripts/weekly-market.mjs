#!/usr/bin/env node
/**
 * 주요국 금융시장 동향 — 차트 6개(최근 1년)와 환율표 자료를 모아 data/<YYMMDD-HHMM>-weekly-market.json 을 쓴다
 * (접두사 = 실행 날짜·시각 KST. 실행마다 새 파일이 생기고, 파일마다 그때의 값이 `snapshot` 으로 남아 다음 보고의 전주比 기준이 된다).
 * Claude Code 의 /weekly 스킬이 실행한다. 차트 정의·계산은 lib/market-shared.ts 와 공유한다
 * (Node 22.18+/24 는 .ts 를 플래그 없이 읽는다).
 *
 *   node scripts/weekly-market.mjs                               # 기준일 = 오늘(KST)
 *   node scripts/weekly-market.mjs --as-of 2026-11-02            # 기준일 지정 (x축 오른쪽 끝)
 *   node scripts/weekly-market.mjs --set sp500=2026-10-30:7580.07 --set wti=2026-10-30:104.12
 *       # 출처(FRED)에 아직 안 올라온 종가를 기사에서 확인해 넣는다. 캐시에 남아 다음 실행에도 쓰이고,
 *       # 출처에 그 날짜가 올라오면 출처 값이 이긴다. 대상: 차트 6개 + dxy·usdcny(파생) + 환율 구성 계열
 *   node scripts/weekly-market.mjs --offline                     # 받지 않고 캐시만으로 다시 만든다 (실시간 시세도 안 받는다)
 *   node scripts/weekly-market.mjs --no-live                     # 실시간 시세 없이 집계치(FRED·ECOS)만으로
 *   node scripts/weekly-market.mjs --baseline 2026-02-27         # 환율표 비교 시점 (기본: 전쟁직전 2/27)
 *   node scripts/weekly-market.mjs --previous 2026-11-18         # 직전 보고일 (기본: 기준일 7일 전) — 전주比의 비교 기준
 *   node scripts/weekly-market.mjs --out /tmp/x.json             # 쓸 파일 경로 지정 (기본 data/<YYMMDD>-weekly-market.json)
 *
 * 자료는 data/market-history.json 에 쌓아 둔다(14개월 + 비교 시점). 실행할 때마다 계열별 마지막 관측일의
 * 2주 전부터만 다시 받으므로 1년치를 매번 처음부터 받지 않는다.
 * 이력 출처: FRED(S&P 500), CNBC 일별 종가(美 10년물), 한국은행 ECOS(KOSPI · 국고채 10년 · 환율), Yahoo(WTI 선물). .env.local 의 ECOS_API_KEY 필요.
 *   원달러와 WTI 는 사용자의 블룸버그 값과 맞춘다(2026-11-30): 원달러는 ECOS 731Y003 종가(02:00 마감 — KRW Curncy 와 평균 0.9원 차),
 *   WTI 는 지금 근월물 계약 하나의 이력(CLA Comdty 와 같은 방식 — scripts/lib/yahoo.mjs). 환율표의 다른 통화 출처는 RAW 의 주석 참고.
 *   보충: KOSPI 는 네이버 일별 시세(ECOS 보다 하루 빠름).
 * 최근치: 기준일이 오늘이면 차트 6개와 환율표 6개의 최근치를 실행 시점 시세로 채운다 (scripts/lib/live-quotes.mjs —
 *   CNBC 시세 JSON · 네이버 금융, 키 없음). 시세는 캐시에 넣지 않으며, 그 날짜의 집계치가 올라오면 다음 실행부터 자연히 대체된다.
 *   못 받은 계열은 집계치가 최근치가 되고 ⚠ 로 알린다. WTI 시세는 선물 근월물이라 현물 이력과 기준이 다르다.
 *
 * stdout: 쓴 파일 경로. stderr: 읽기 좋은 표와 경고(시세 실패 · 출처가 늦어 최근치가 오래됐으면 --set 안내).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

import {
  CHART_SPECS,
  FX_BASELINE,
  FX_SERIES,
  FX_SPECS,
  MARKET_EVENT,
  addMonthsClamped,
  appreciationPct,
  formatSignedPct,
  formatTickDate,
  formatValue,
  formatWeekChange,
  latestOnOrBefore,
  marketWindow,
  pickWeekAgo,
  shiftDays,
} from "../lib/market-shared.ts";
import { LIVE_SOURCES, fetchLiveQuotes, fetchNaverIndexHistory, usCloseDate } from "./lib/live-quotes.mjs";
import { fetchCnbcDailyCloses } from "./lib/cnbc-bars.mjs";
import { fetchPbocUsdCny } from "./lib/pboc.mjs";
import { fetchWtiActiveHistory } from "./lib/yahoo.mjs";

// ── .env.local (있으면) ──
try {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && !(match[1] in process.env)) process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
} catch {
  // 없으면 넘어간다
}

const ECOS_KEY = process.env.ECOS_API_KEY?.trim();

const CACHE_FILE = "data/market-history.json";
const KEEP_MONTHS = 14;
const REFETCH_DAYS = 14;
/** 최근치가 기준일보다 이만큼 넘게 오래됐으면 경고한다 (주말을 끼면 3일이 정상) */
const STALE_DAYS = 3;

/** 원 출처에서 받는 계열. 키는 캐시·--set 에서 쓰는 이름. */
const RAW = {
  sp500: { source: "fred", seriesId: "SP500", label: "FRED SP500" },
  // 블룸버그 USGG10YR(지표물 수익률)에 FRED DGS10(재무부 CMT)보다 가깝다 — scripts/lib/cnbc-bars.mjs
  ust10: { source: "cnbc-bars", symbol: "US10Y", label: "CNBC US10Y 일별 종가" },
  // 블룸버그 CLA Comdty 와 같은 값 — 지금 근월물 계약 하나의 이력. 계약이 바뀌면 이력 전체가 바뀌므로 매번 통째로 받는다
  wti: { source: "yahoo-wti", label: "Yahoo WTI 선물 활성 계약" },
  kospi: { source: "ecos", statCode: "802Y001", itemCode1: "0001000", label: "ECOS 802Y001 KOSPI" },
  ktb10: { source: "ecos", statCode: "817Y002", itemCode1: "010210000", label: "ECOS 817Y002 국고채 10년" },
  // 블룸버그 KRW Curncy 종가에 가장 가까운 공개 계열 — 서울 외환시장 02:00 마감 종가 (매매기준율은 전일 평균이라 하루 늦고 종가도 아니다)
  usdkrw: { source: "ecos", statCode: "731Y003", itemCode1: "0000013", label: "ECOS 731Y003 원/달러 종가(02:00)" },
  // 환율표의 다른 통화도 블룸버그와 같은 기준으로 (2026-11-30, 사용자의 블룸버그 엑셀과 견준 결과는 SKILL.md):
  //   달러인덱스·유로·엔 — CNBC 일별 종가(뉴욕 마감). DXY Curncy · EURUSD · USDJPY 와 거의 같다 (한국은행 고시는 하루 늦은 값이었다)
  //   위안 — 중국 인민은행 고시환율. 블룸버그 시트의 CNYMUSD Curncy 가 이 값이다 (시장 환율이 아니다)
  //   동 — 맞는 일별 종가 출처가 없어 한국은행 고시를 전 영업일 값으로 당겨 쓴다 (고시 = 전일 종가 기준, USDVND 와 평균 0.02% 차)
  dxy: { source: "cnbc-bars", symbol: ".DXY", label: "CNBC .DXY 일별 종가" },
  eurusd: { source: "cnbc-bars", symbol: "EUR=", label: "CNBC EUR= 일별 종가" },
  usdjpy: { source: "cnbc-bars", symbol: "JPY=", label: "CNBC JPY= 일별 종가" },
  usdcny: { source: "pboc", label: "중국 인민은행 고시환율 (chinamoney)" },
  usdvnd: { source: "ecos", statCode: "731Y002", itemCode1: "0000035", shiftPrev: true, label: "ECOS 731Y002 동/달러 (전 영업일로 당김 · 빈 날은 CNBC VND=)" },
};

/**
 * 블룸버그에서 확인한 값으로 고정하는 날짜 — 환율표의 비교 시점(전쟁직전 2026-02-27).
 * 공개 출처는 블룸버그와 하루치 값이 조금씩 다르고(동은 평균 0.02%, 그날은 18동), 비교 시점은 매주 같은 값이 쓰이므로
 * 사용자의 블룸버그 엑셀(documents/금융외환 시장 모니터링2.xlsx, Risk2 시트 24행)의 값을 그대로 쓴다. 출처 값보다 이 값이 이긴다.
 */
const BLOOMBERG_PINS = {
  usdkrw: { "2026-02-27": 1440.2 },
  dxy: { "2026-02-27": 97.608 },
  eurusd: { "2026-02-27": 1.1812 },
  usdjpy: { "2026-02-27": 156.05 },
  usdcny: { "2026-02-27": 6.9228 },
  // 2026-11-27 은 사용자가 블룸버그에서 확인해 알려 준 값(2026-11-30) — 한국은행 고시로는 25,836.5 였다
  usdvnd: { "2026-02-27": 26058, "2026-11-27": 25835 },
};

/** 원 출처 계열에서 계산하는 계열 — 지금은 없다 (달러인덱스·위안도 원 출처에서 바로 받는다) */
const DERIVED = [];

// ───────────────────────── 인자 ─────────────────────────

function todayKst() {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 지금 시각 "HHMM" (KST) — 파일명 접두사용 */
function nowHhmmKst() {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(11, 16).replace(":", "");
}

/** 파일명 접두사 → 정렬 키 (시각 없는 옛 접두사는 "0000") */
function stampKey(name) {
  const match = /^(\d{6})(?:-(\d{4}))?/.exec(name);
  return match ? `${match[1]}${match[2] ?? "0000"}` : "";
}

/**
 * 지난 보고 스냅샷 — data/ 의 market 파일 중 기준일보다 앞선 날의 가장 최근 것. 화면의 "전주比 기준" 기본값과 같다.
 * 스냅샷 절이 없는 옛 파일은 차트·환율표 최근치로 대신한다.
 */
function previousSnapshot(asOf) {
  let names = [];
  try {
    names = readdirSync("data")
      .filter((name) => /^\d{6}(?:-\d{4})?-weekly-market\.json$/.test(name))
      .sort((a, b) => stampKey(a).localeCompare(stampKey(b)));
  } catch {
    return null;
  }
  for (const name of names.reverse()) {
    try {
      const file = JSON.parse(readFileSync(`data/${name}`, "utf8"));
      const at = file.snapshot?.at ?? file.liveAt ?? file.generatedAt;
      const date = new Date(Date.parse(at) + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
      if (!(date < asOf)) continue;
      const values = { ...(file.snapshot?.values ?? {}) };
      if (!file.snapshot) {
        for (const chart of file.charts ?? []) if (chart.latest) values[chart.id] = chart.latest.value;
        for (const item of file.fx?.items ?? []) if (item.latest) values[FX_SERIES[item.id]] = item.latest.value;
      }
      return { prefix: name.replace(/-weekly-market\.json$/, ""), at, values };
    } catch {
      // 깨진 파일은 건너뛴다
    }
  }
  return null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseArgs(argv) {
  const args = { asOf: null, sets: [], offline: false, baseline: null, noLive: false, out: null, previous: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--as-of") args.asOf = argv[++i];
    else if (arg === "--set") args.sets.push(argv[++i]);
    else if (arg.startsWith("--set=")) args.sets.push(arg.slice("--set=".length));
    else if (arg === "--offline") args.offline = true;
    else if (arg === "--no-live") args.noLive = true;
    else if (arg === "--out") args.out = argv[++i];
    else if (arg === "--baseline") args.baseline = argv[++i];
    else if (arg === "--previous") args.previous = argv[++i];
    else if (DATE_RE.test(arg)) args.asOf = arg;
    else throw new Error(`알 수 없는 인자: ${arg}`);
  }
  if (args.asOf && !DATE_RE.test(args.asOf)) throw new Error(`--as-of 는 YYYY-MM-DD 여야 합니다: ${args.asOf}`);
  if (args.previous && !DATE_RE.test(args.previous)) throw new Error(`--previous 는 YYYY-MM-DD 여야 합니다: ${args.previous}`);
  if (args.baseline && !DATE_RE.test(args.baseline)) throw new Error(`--baseline 은 YYYY-MM-DD 여야 합니다: ${args.baseline}`);

  const overrides = args.sets.map((text) => {
    const match = /^([a-z0-9]+)=(\d{4}-\d{2}-\d{2}):(-?[\d.]+)$/.exec(text ?? "");
    if (!match) throw new Error(`--set 형식은 id=YYYY-MM-DD:값 입니다: ${text}`);
    const [, id, date, raw] = match;
    if (!(id in RAW) && !DERIVED.includes(id)) throw new Error(`--set 대상이 아닙니다: ${id} (가능: ${[...Object.keys(RAW), ...DERIVED].join(", ")})`);
    const value = Number(raw);
    if (!Number.isFinite(value)) throw new Error(`--set 값이 숫자가 아닙니다: ${text}`);
    return { id, date, value };
  });

  if (args.out !== null && !args.out) throw new Error("--out 뒤에 파일 경로가 필요합니다");
  return {
    asOf: args.asOf ?? todayKst(),
    overrides,
    offline: args.offline,
    noLive: args.noLive,
    out: args.out,
    baseline: args.baseline ?? FX_BASELINE.date,
    previous: args.previous,
  };
}

// ───────────────────────── 캐시 ─────────────────────────

function loadCache() {
  try {
    const json = JSON.parse(readFileSync(CACHE_FILE, "utf8"));
    if (json && typeof json === "object" && json.series) return json;
  } catch {
    // 없거나 깨졌으면 새로 시작한다
  }
  return { version: 1, updatedAt: null, series: {} };
}

function entryFor(cache, id) {
  const entry = (cache.series[id] ??= { points: [], overrides: {} });
  entry.points ??= [];
  entry.overrides ??= {};
  if (id in RAW) {
    // 출처가 바뀐 계열은 옛 값을 버리고 처음부터 다시 받는다 (다른 종류의 값이 섞이지 않게)
    if (entry.source && entry.source !== RAW[id].label && !entry.source.startsWith(RAW[id].label)) {
      entry.points = [];
      entry.overrides = {};
    }
    entry.source = RAW[id].label;
  }
  return entry;
}

/** 출처 관측치 위에 덮어쓰기를 얹는다 — 출처에 그 날짜가 있으면 출처가 이긴다. */
function effectivePoints(entry) {
  const byDate = new Map(Object.entries(entry.overrides).map(([date, value]) => [date, { date, value, override: true }]));
  for (const point of entry.points) byDate.set(point.date, point);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// ───────────────────────── 조회 ─────────────────────────

async function fetchFred(seriesId, since) {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${seriesId}&cosd=${since}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`FRED HTTP ${res.status}`);
  // 휴일은 값이 "" 또는 "." 로 온다 — Number("") 은 0 이라 숫자 검사로는 걸러지지 않으니 문자열에서 거른다.
  return (await res.text())
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => {
      const [date, raw = ""] = line.split(",");
      return { date, raw: raw.trim() };
    })
    .filter((p) => DATE_RE.test(p.date ?? "") && p.raw !== "" && p.raw !== ".")
    .map((p) => ({ date: p.date, value: Number(p.raw) }))
    .filter((p) => Number.isFinite(p.value));
}

async function fetchEcos({ statCode, itemCode1 }, since, until) {
  if (!ECOS_KEY) throw new Error("ECOS_API_KEY 없음 (.env.local)");
  const start = since.replaceAll("-", "");
  const end = until.replaceAll("-", "");
  const url = `https://ecos.bok.or.kr/api/StatisticSearch/${encodeURIComponent(ECOS_KEY)}/json/kr/1/2000/${statCode}/D/${start}/${end}/${itemCode1}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`ECOS HTTP ${res.status}`);
  const json = await res.json();
  if (json.RESULT) {
    if (json.RESULT.CODE === "INFO-200") return [];
    throw new Error(`ECOS ${json.RESULT.CODE}: ${String(json.RESULT.MESSAGE).split("\n")[0].trim()}`);
  }
  return (json.StatisticSearch?.row ?? [])
    .map((row) => ({
      date: `${row.TIME.slice(0, 4)}-${row.TIME.slice(4, 6)}-${row.TIME.slice(6, 8)}`,
      value: Number(row.DATA_VALUE),
    }))
    .filter((p) => Number.isFinite(p.value))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * 원 출처보다 빨리 올라오는 보충 출처. 원 출처에 아직 없는 날짜만 더한다 (같은 공식 종가라 캐시에 넣는다).
 * 오늘 날짜는 넣지 않는다 — 장중치일 수 있고, 오늘은 실행 시점 시세가 맡는다.
 */
const SUPPLEMENTS = {
  kospi: { label: "네이버 일별", fetch: () => fetchNaverIndexHistory("KOSPI") },
  // 한국 휴일 다음 날에는 고시가 없어 그 전 영업일(예: 2/27) 값이 빈다 — 그런 날만 CNBC 일별 종가로 메운다
  usdvnd: { label: "CNBC VND=", fetch: (since) => fetchCnbcDailyCloses("VND=", since) },
};

/** 직전 평일 (월요일이면 금요일) */
function previousWeekday(date) {
  let day = shiftDays(date, -1);
  while ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) day = shiftDays(day, -1);
  return day;
}

/** 계열 하나를 캐시에 이어 받는다. 실패해도 캐시는 남긴다. */
async function refresh(cache, id, keepFrom, today) {
  const def = RAW[id];
  const entry = entryFor(cache, id);
  const last = entry.points.at(-1)?.date;
  const since = last ? shiftDays(last, -REFETCH_DAYS) : keepFrom;

  let note = "";
  try {
    if (def.source === "yahoo-wti") {
      // 한 계약의 이력을 통째로 바꿔 넣는다 — 근월물이 바뀐 날에는 과거 값도 모두 새 계약의 것이 된다
      const { contract, points } = await fetchWtiActiveHistory(keepFrom);
      const changed = entry.contract && entry.contract !== contract.symbol;
      entry.points = points.filter((p) => p.date < today);
      entry.contract = contract.symbol;
      entry.source = `${def.label} ${contract.symbol}`;
      entry.fetchedAt = new Date().toISOString();
      delete entry.error;
      return `✓ ${contract.name}물 ${entry.points.length}건${changed ? " (근월물이 바뀌어 이력 전체 교체)" : ""}`;
    }
    const fresh =
      def.source === "fred"
        ? await fetchFred(def.seriesId, since)
        : def.source === "cnbc-bars"
          ? await fetchCnbcDailyCloses(def.symbol, since)
          : def.source === "pboc"
            ? await fetchPbocUsdCny(since, today)
            : await fetchEcos(def, since, today);
    // 한국은행 고시(08:30)는 전 영업일 종가 기준이다 — 블룸버그 종가의 날짜와 맞추려고 하루 당긴다
    if (def.shiftPrev) for (const point of fresh) point.date = previousWeekday(point.date);
    const supplement = SUPPLEMENTS[id];
    if (supplement) {
      try {
        const have = new Set(fresh.map((p) => p.date));
        const extra = (await supplement.fetch(since, today)).filter((p) => p.date >= since && p.date < today && !have.has(p.date));
        fresh.push(...extra);
        if (extra.length) note = ` (+${supplement.label} ${extra.length}건)`;
      } catch (error) {
        note = ` (${supplement.label} 실패: ${error instanceof Error ? error.message : error})`;
      }
    }
    const byDate = new Map(entry.points.map((p) => [p.date, p.value]));
    let added = 0;
    for (const point of fresh) {
      if (!byDate.has(point.date)) added += 1;
      byDate.set(point.date, point.value);
    }
    entry.points = [...byDate.entries()]
      .filter(([date]) => date >= keepFrom)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, value]) => ({ date, value }));
    entry.fetchedAt = new Date().toISOString();
    delete entry.error;
    return `✓ ${added}건 추가${note}`;
  } catch (error) {
    entry.error = error instanceof Error ? error.message : String(error);
    return `✗ ${entry.error}${entry.points.length ? " (캐시 사용)" : ""}`;
  }
}

function round(value, digits) {
  return Number(value.toFixed(digits));
}

// ───────────────────────── 표 ─────────────────────────

function fmtDate(date) {
  return date.slice(5).replace("-", "-");
}

/** ISO 시각 → "12:21" (KST) */
function fmtTime(iso) {
  const ms = Date.parse(iso ?? "");
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });
}

function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

// ───────────────────────── main ─────────────────────────

async function main() {
  const { asOf, overrides, offline, noLive, out, baseline, previous: previousArg } = parseArgs(process.argv.slice(2));
  const today = todayKst();
  const { windowStart, ticks } = marketWindow(asOf);
  // 비교 시점(전쟁직전)이 창 밖으로 밀려나도 남아 있도록 보존 구간을 그만큼 넓힌다.
  const keepFrom = [addMonthsClamped(today, -KEEP_MONTHS), shiftDays(baseline, -10), shiftDays(windowStart, -10)].sort()[0];

  if (!existsSync("data")) mkdirSync("data");
  const cache = loadCache();

  // 덮어쓰기 등록
  for (const { id, date, value } of overrides) {
    entryFor(cache, id).overrides[date] = value;
  }

  // 출처에서 이어 받기
  const fetchLog = {};
  if (offline) {
    console.error("(--offline) 캐시만 사용합니다.");
  } else {
    for (const id of Object.keys(RAW)) {
      fetchLog[id] = await refresh(cache, id, keepFrom, today);
    }
  }

  // 블룸버그에서 확인한 비교 시점 값으로 고정한다
  for (const [id, pins] of Object.entries(BLOOMBERG_PINS)) {
    const entry = entryFor(cache, id);
    const byDate = new Map(entry.points.map((p) => [p.date, p.value]));
    for (const [date, value] of Object.entries(pins)) byDate.set(date, value);
    entry.points = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value }));
  }

  // 출처에 올라온 날짜의 덮어쓰기는 지운다 (출처가 이긴다)
  for (const id of Object.keys(cache.series)) {
    const entry = entryFor(cache, id);
    const have = new Set(entry.points.map((p) => p.date));
    for (const date of Object.keys(entry.overrides)) if (have.has(date)) delete entry.overrides[date];
  }


  // ── 실행 시점 시세 (기준일이 오늘일 때만 — 과거 기준일을 다시 만들 땐 집계치만) ──
  const liveWanted = asOf === today && !offline && !noLive;
  let live = { quotes: {}, errors: {}, fetchedAt: null };
  if (liveWanted) {
    // 국고채 3년은 차트에 없지만 각주 기준(스냅샷)에 들어간다
    // 시세 출처가 없는 계열(동)은 이력의 마지막 값이 최근치다
    const ids = [...new Set([...CHART_SPECS.map((spec) => spec.id), ...Object.values(FX_SERIES), "ktb3"])].filter((id) => LIVE_SOURCES[id]);
    live = await fetchLiveQuotes(ids);

    // 뉴욕 마감(16:00 ET) 뒤의 S&P500 시세는 그날 종가 — FRED 가 이틀 늦으므로 덮어쓰기(출처가 올라오면 출처가 이긴다)로
    // 넣어 이력의 빈 날과 "종가 기준" 비교를 메운다. WTI 선물은 정산가가 따로라 넣지 않는다.
    const spQuote = live.quotes.sp500;
    const spDate = spQuote ? usCloseDate(spQuote.time) : null;
    if (spQuote && spDate && spDate < asOf) {
      const entry = entryFor(cache, "sp500");
      if (!entry.points.some((p) => p.date === spDate) && entry.overrides[spDate] === undefined) {
        entry.overrides[spDate] = spQuote.value;
        console.error(`S&P500 ${spDate} 종가 ${spQuote.value} 를 CNBC 마감 시세로 채웠습니다 (FRED 집계 전).`);
      }
    }
  } else if (!offline && !noLive) {
    console.error(`기준일 ${asOf} 이 오늘(${today})이 아니라 실시간 시세는 붙이지 않습니다.`);
  }
  /** 시세가 있으면 기준일 날짜의 점으로 끝에 붙인다 (같은 날짜의 집계치 — 예: 08:30 고시 — 는 시세로 바꾼다) */
  const withLive = (points, id) => {
    const quote = live.quotes[id];
    if (!quote) return { points, live: null };
    return {
      points: [...points.filter((p) => p.date !== asOf), { date: asOf, value: quote.value, live: true }],
      live: { time: quote.time, source: quote.source },
    };
  };
  const fmtLive = (info) => (info?.time ? `${fmtTime(info.time)} 시세` : "시세");

  // ── 차트 ──
  const warnings = [];
  // 직전 보고일 — 따로 지정(--previous)이 없으면 기준일 7일 전. 그날(없으면 그 이전 가장 최근)의 보고 스냅샷이 "지난 보고比"의 기준이다.
  const previousDate = previousArg && previousArg < asOf ? previousArg : shiftDays(asOf, -7);
  const previous = previousSnapshot(shiftDays(previousDate, 1)) ?? previousSnapshot(asOf);
  const chartRows = ["| 차트 | 최근 | 지난주 | 전주비(7일) | 지난 보고比 | 출처 |", "|---|---|---|---|---|---|"];
  const charts = CHART_SPECS.map((spec) => {
    const entry = entryFor(cache, spec.id);
    const { points: all, live: liveInfo } = withLive(effectivePoints(entry).filter((p) => p.date <= asOf), spec.id);
    const points = all.filter((p) => p.date >= windowStart);
    const latest = points.at(-1) ?? null;
    const weekAgo = pickWeekAgo(all, latest);
    const overrideDates = points.filter((p) => p.override).map((p) => p.date);

    const chart = {
      id: spec.id,
      points: points.map(({ date, value }) => ({ date, value })),
      latest: latest ? { date: latest.date, value: latest.value } : null,
      weekAgo: weekAgo ? { date: weekAgo.date, value: weekAgo.value } : null,
      live: liveInfo,
      overrideDates,
    };
    if (!points.length) chart.error = entry.error ?? "자료 없음";

    const sourceNote = `${entry.source ?? ""} ${fetchLog[spec.id] ?? (offline ? "(캐시)" : "")}${liveInfo ? ` · 최근치 ${liveInfo.source}` : ""}`.trim();
    const latestNote = latest ? (latest.live ? `, ${fmtLive(liveInfo)}` : latest.override ? ", 덮어쓰기" : "") : "";
    chartRows.push(
      `| ${spec.title} | ${latest ? `${formatValue(spec, latest.value)} (${fmtDate(latest.date)}${latestNote})` : "-"} | ${
        weekAgo ? `${formatValue(spec, weekAgo.value)} (${fmtDate(weekAgo.date)})` : "-"
      } | ${latest && weekAgo ? formatWeekChange(spec, latest, weekAgo) : "-"} | ${
        latest && previous && previous.values[spec.id] !== undefined
          ? formatWeekChange(spec, latest, { date: previous.at.slice(0, 10), value: previous.values[spec.id] })
          : "-"
      } | ${sourceNote} |`
    );

    if (liveWanted && !liveInfo) {
      warnings.push(`${spec.title}: 실시간 시세를 못 받아 집계치를 최근치로 씁니다 — ${live.errors[spec.id] ?? "원인 불명"}`);
    }
    if (latest && !latest.live && daysBetween(latest.date, asOf) > STALE_DAYS) {
      warnings.push(
        `${spec.title}: 최근치가 ${latest.date} — 기준일보다 ${daysBetween(latest.date, asOf)}일 전입니다. 기사에서 그 뒤 종가를 확인했으면 --set ${spec.id}=YYYY-MM-DD:값 으로 넣으세요.`
      );
    }
    if (chart.error) warnings.push(`${spec.title}: ${chart.error}`);
    return chart;
  });

  // ── 환율표 ──
  const fxRows = ["| 통화 | 최근 | 비교 시점 | 절상(+)/절하(−) | 지난 보고比 |", "|---|---|---|---|---|"];
  const items = FX_SPECS.map((spec) => {
    const entry = entryFor(cache, FX_SERIES[spec.id]);
    const { points: all, live: liveInfo } = withLive(effectivePoints(entry).filter((p) => p.date <= asOf), FX_SERIES[spec.id]);
    const latest = all.at(-1) ?? null;
    const base = latestOnOrBefore(all, baseline);
    const changePct = latest && base ? round(appreciationPct(spec, latest.value, base.value), 2) : null;
    // 화면 환율표 맨 아래 "직전보고일比" — 지난 보고 스냅샷의 그 통화 값 대비
    const previousValue = previous?.values[FX_SERIES[spec.id]];
    const previousPct = latest && previousValue ? round(appreciationPct(spec, latest.value, previousValue), 2) : null;
    fxRows.push(
      `| ${spec.label} | ${latest ? `${formatValue(spec, latest.value)} (${fmtDate(latest.date)}${latest.live ? `, ${fmtLive(liveInfo)}` : ""})` : "-"} | ${
        base ? `${formatValue(spec, base.value)} (${fmtDate(base.date)})` : "-"
      } | ${changePct === null ? "-" : formatSignedPct(changePct, 1, "%")} | ${previousPct === null ? "-" : formatSignedPct(previousPct, 1, "%")} |`
    );
    if (!latest) warnings.push(`환율표 ${spec.label}: 자료 없음 (${entry.error ?? "계산 불가"})`);
    else if (liveWanted && !liveInfo && LIVE_SOURCES[FX_SERIES[spec.id]]) {
      warnings.push(`환율표 ${spec.label}: 실시간 시세를 못 받아 집계치(${latest.date})를 씁니다 — ${live.errors[FX_SERIES[spec.id]] ?? "원인 불명"}`);
    }
    return {
      id: spec.id,
      latest: latest ? { date: latest.date, value: latest.value } : null,
      baseline: base ? { date: base.date, value: base.value } : null,
      changePct,
      live: liveInfo,
    };
  });

  // 이 파일을 쓸 때의 값 — 다음 보고의 전주比 기준. 시세가 없으면(--no-live·과거 기준일) 차트·환율표의 최근치.
  const snapshotValues = {};
  for (const chart of charts) if (chart.latest) snapshotValues[chart.id] = chart.latest.value;
  for (const item of items) if (item.latest) snapshotValues[FX_SERIES[item.id]] = item.latest.value;
  for (const [id, quote] of Object.entries(live.quotes)) snapshotValues[id] = quote.value;

  const output = {
    asOf,
    windowStart,
    generatedAt: new Date().toISOString(),
    liveAt: live.fetchedAt,
    ...(previousArg ? { previousReport: previousDate } : {}),
    event: MARKET_EVENT,
    charts,
    fx: { baselineDate: baseline, baselineLabel: FX_BASELINE.label, items },
    snapshot: { at: live.fetchedAt ?? new Date().toISOString(), values: snapshotValues },
  };

  const stamp = `${asOf.slice(2).replaceAll("-", "")}-${nowHhmmKst()}`;
  const outFile = out ?? `data/${stamp}-weekly-market.json`;
  writeFileSync(outFile, `${JSON.stringify(output, null, 2)}\n`);

  cache.updatedAt = new Date().toISOString();
  writeFileSync(CACHE_FILE, `${JSON.stringify(cache)}\n`);

  console.error(`기준일 ${asOf} · 창 ${windowStart} ~ ${asOf} · 눈금 ${ticks.map(formatTickDate).join(" · ")}`);
  if (live.fetchedAt) {
    const got = Object.keys(live.quotes).length;
    console.error(
      `실행 시점 시세 ${got}/${got + Object.keys(live.errors).length}개 계열 (${fmtTime(live.fetchedAt)} KST · CNBC 시세 JSON · 네이버 금융) — 캐시에는 넣지 않는다`
    );
  }
  console.error(chartRows.join("\n"));
  console.error("※ 원달러 환율의 전주비·지난 보고比는 원화 절상(+)·절하(−) 율 — 부호가 환율 방향과 반대다(+ 면 환율 하락, − 면 환율 상승).");
  console.error(`\n환율표 — ${FX_BASELINE.label}(${fmtDate(baseline)})比`);
  console.error(fxRows.join("\n"));
  if (warnings.length) console.error(`\n${warnings.map((w) => `⚠ ${w}`).join("\n")}`);
  console.error(`\n직전 보고일: ${previousDate}${previousArg ? " (지정)" : " (기본: 일주일 전 — 다르면 --previous YYYY-MM-DD)"}`);
  if (previous) console.error(`지난 보고 스냅샷: ${previous.prefix} (${fmtTime(previous.at)} KST) — 표의 "지난 보고比"가 그 대비. 화면은 직전 보고일에 쓴 보고가 없으면 그날 종가를 쓴다.`);
  console.error(`\n→ ${outFile} 저장 · 캐시 ${CACHE_FILE} 갱신 · 접두사 ${stamp}`);
  console.log(outFile);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
