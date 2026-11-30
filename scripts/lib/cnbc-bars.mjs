/**
 * CNBC 일별 봉(종가) 이력 — 키 없음. 美 국채 10년물 이력용.
 *
 * 블룸버그 `USGG10YR Index`(지표물 수익률, 뉴욕 마감)와 견준 결과(2026-11-30, 232영업일): CNBC `US10Y` 일별 종가는
 * 평균 0.9bp 차·157일이 ±1bp 안, FRED DGS10(재무부 CMT — 지표물이 아니라 곡선에서 뽑은 값, 소수 둘째 자리)은 1.0bp·126일.
 * 완전히 같은 공개 출처는 없다. 실행 시점 시세(lib/market-live.ts 의 US10Y)와 같은 출처라 최근치와 이력의 기준도 같아진다.
 */

/** 뉴욕 날짜 (YYYY-MM-DD) */
function nyDate(ms) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

/**
 * @param {string} symbol 예: "US10Y"
 * @param {string} since YYYY-MM-DD
 * @returns {Promise<{date: string, value: number}[]>} 마감이 끝난 날만 (뉴욕 17:30 이 지난 날)
 */
export async function fetchCnbcDailyCloses(symbol, since) {
  const stamp = (date) => `${date.replaceAll("-", "")}000000`;
  const until = nyDate(Date.now() + 2 * 86_400_000);
  const url = `https://ts-api.cnbc.com/harmony/app/bars/${encodeURIComponent(symbol)}/1D/${stamp(since)}/${stamp(until)}/adjusted/EST5EDT.json`;
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`CNBC ${symbol} HTTP ${res.status}`);
  const bars = (await res.json())?.barData?.priceBars;
  if (!Array.isArray(bars)) throw new Error(`CNBC ${symbol} 응답에 일별 자료가 없습니다`);
  // 아직 거래 중인 날의 봉은 종가가 아니다 — 뉴욕 17:30 이 지난 날까지만
  const lastClosed = nyDate(Date.now() - 17.5 * 3_600_000);
  return bars
    .map((bar) => ({
      date: `${bar.tradeTime.slice(0, 4)}-${bar.tradeTime.slice(4, 6)}-${bar.tradeTime.slice(6, 8)}`,
      value: Number(bar.close),
    }))
    .filter((p) => Number.isFinite(p.value) && p.value > 0 && p.date >= since && p.date <= lastClosed)
    .filter((p) => ![0, 6].includes(new Date(`${p.date}T00:00:00Z`).getUTCDay()))
    .sort((a, b) => a.date.localeCompare(b.date));
}
