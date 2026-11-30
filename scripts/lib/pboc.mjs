/**
 * 위안화 고시환율(중국 인민은행 기준환율, USD/CNY central parity) 이력 — 중국외환거래센터(chinamoney.com.cn), 키 없음.
 *
 * 블룸버그 `CNYMUSD Curncy` 가 이 값이다 — 시장 환율(USDCNY 현물)이 아니다. 사용자의 블룸버그 엑셀과 견주어 확인(2026-11-30):
 * 고시환율은 소수 넷째 자리까지 같고, 현물·교차환율은 0.5~1% 다르다(2/27: 고시 6.9228, 현물 6.85).
 * 조회 제한(2026-11-30 확인): 기간은 1년 이내, pageSize 는 30 까지(더 크면 403) — 그래서 나눠서 천천히 받는다.
 */

const URL_BASE = "https://www.chinamoney.com.cn/ags/ms/cm-u-bk-ccpr/CcprHisNew";
const PAGE_SIZE = 30;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function shift(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

async function page(start, end, pageNum) {
  const url = `${URL_BASE}?startDate=${start}&endDate=${end}&currency=USD/CNY&pageNum=${pageNum}&pageSize=${PAGE_SIZE}`;
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" } });
  if (!res.ok) throw new Error(`chinamoney HTTP ${res.status}`);
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("chinamoney 응답이 JSON 이 아닙니다 (조회 제한일 수 있음)");
  }
  return { records: json.records ?? [], pages: Number(json.data?.pageTotal ?? 1) };
}

/**
 * @param {string} since YYYY-MM-DD
 * @param {string} until YYYY-MM-DD
 * @returns {Promise<{date: string, value: number}[]>} 날짜 오름차순
 */
export async function fetchPbocUsdCny(since, until) {
  const byDate = new Map();
  // 1년 이내로 끊어서
  for (let start = since; start <= until; start = shift(start, 331)) {
    const end = [shift(start, 330), until].sort()[0];
    for (let pageNum = 1, pages = 1; pageNum <= pages && pageNum <= 20; pageNum++) {
      const result = await page(start, end, pageNum);
      pages = result.pages;
      for (const record of result.records) {
        const value = Number(record.values?.[0]);
        if (/^\d{4}-\d{2}-\d{2}$/.test(record.date ?? "") && Number.isFinite(value) && value > 0) byDate.set(record.date, value);
      }
      await sleep(250);
    }
  }
  return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value }));
}
