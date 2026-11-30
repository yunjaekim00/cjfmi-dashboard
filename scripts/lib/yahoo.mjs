/**
 * Yahoo Finance 일별 종가 — WTI 선물 이력용 (키 없음).
 *
 * 블룸버그 `CLA Comdty`(활성 계약)의 이력은 근월물을 이어 붙인 값이 아니라 **지금 활성인 계약 하나의 과거 가격**이다.
 * 사용자의 블룸버그 엑셀(documents/금융외환 시장 모니터링2.xlsx, 2026-11-02 기준 = 12월물)과 견주어 확인했다(2026-11-30):
 * Yahoo `CLZ26.NYM` 은 249영업일 모두 일치, 근월물 연결(`CL=F`)이나 FRED 쿠싱 현물은 전쟁 뒤 백워데이션 구간에서 20~40달러 높다.
 * 그래서 지금의 근월물이 어느 계약인지 `CL=F` 에서 읽고(shortName "Crude Oil Jan 27"), 그 계약(`CLF27.NYM`)의 이력을 통째로 받는다.
 * 근월물이 바뀌면 이력 전체가 새 계약의 것으로 바뀐다 — 블룸버그 시트를 새로 고쳤을 때와 같다.
 * (블룸버그의 활성 계약은 만기 며칠 전에 다음 달로 넘어가기도 해서, 만기 주간에는 계약이 하루 이틀 어긋날 수 있다.)
 */

const MONTH_CODE = { Jan: "F", Feb: "G", Mar: "H", Apr: "J", May: "K", Jun: "M", Jul: "N", Aug: "Q", Sep: "U", Oct: "V", Nov: "X", Dec: "Z" };
const HEADERS = { "User-Agent": "Mozilla/5.0" };

async function chart(symbol, range) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`;
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`Yahoo ${symbol} HTTP ${res.status}`);
  const result = (await res.json())?.chart?.result?.[0];
  if (!result?.meta) throw new Error(`Yahoo ${symbol} 응답에 자료가 없습니다`);
  return result;
}

/** 뉴욕 날짜 (YYYY-MM-DD) — 일별 봉의 시각은 뉴욕 자정이다 */
function nyDate(epochSeconds) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(epochSeconds * 1000));
}

/** 지금의 WTI 근월물 계약 — { symbol: "CLF27.NYM", name: "Jan 27" } */
export async function wtiFrontContract() {
  const { meta } = await chart("CL=F", "5d");
  const match = /Crude Oil ([A-Z][a-z]{2}) (\d{2})/.exec(meta.shortName ?? "");
  if (!match || !MONTH_CODE[match[1]]) throw new Error(`Yahoo CL=F 에서 근월물 계약을 읽지 못했습니다 ("${meta.shortName ?? ""}")`);
  return { symbol: `CL${MONTH_CODE[match[1]]}${match[2]}.NYM`, name: `${match[1]} ${match[2]}` };
}

/**
 * 지금의 WTI 근월물 계약 하나의 일별 종가(정산가) 이력. 오늘(진행 중인 거래일)의 봉은 뺀다 — 그날은 실행 시점 시세가 맡는다.
 * @returns {Promise<{ contract: {symbol: string, name: string}, points: {date: string, value: number}[] }>}
 */
export async function fetchWtiActiveHistory(since) {
  const contract = await wtiFrontContract();
  const result = await chart(contract.symbol, "2y");
  const closes = result.indicators?.quote?.[0]?.close ?? [];
  const liveAt = result.meta.regularMarketTime;
  const byDate = new Map();
  (result.timestamp ?? []).forEach((ts, i) => {
    const value = closes[i];
    if (value == null || !Number.isFinite(value)) return;
    // 마지막 봉이 지금 거래 중인 것이면(시각이 최근 체결 시각과 같고 뉴욕 자정이 아니다) 종가가 아니다
    const live = i === closes.length - 1 && ts === liveAt && Date.now() / 1000 - ts < 20 * 3600;
    if (live) return;
    const date = nyDate(ts);
    if (date >= since) byDate.set(date, Number(value.toFixed(2)));
  });
  const points = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value }));
  if (!points.length) throw new Error(`Yahoo ${contract.symbol} 이력이 비어 있습니다`);
  return { contract, points };
}
