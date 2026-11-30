/*
 * 극장 관객수 — 영화진흥위원회 영화관입장권통합전산망(KOBIS)의 "월별 총관객수 및 매출액" 통계 화면.
 * 공개 API(openapi)는 인증키가 필요해, 누구나 볼 수 있는 통계 화면(findMonthlyTotalList.do)을 읽는다:
 *   ① GET 으로 화면을 열어 세션 쿠키와 CSRFToken 을 받고 ② 같은 주소에 POST(selectYear=YYYY)하면 그 해의 월별 표가 온다.
 *   표의 열: 년월 | 한국(개봉·상영편수·매출액·관객수·점유율) | 외국(같은 다섯) | 전체(개봉·상영편수·매출액·관객수)
 * 화면 구조가 바뀌면 빈 배열이 돌아온다 — 부르는 쪽은 그 지표만 빼고 계속한다. (2026-11-30 확인)
 */

const URL_MONTHLY = "https://www.kobis.or.kr/kobis/business/stat/them/findMonthlyTotalList.do";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const TIMEOUT_MS = 20_000;

export type CinemaMonth = {
  /** "2026-09" */
  month: string;
  /** 전체 관객수(명) */
  admissions: number;
  /** 한국영화 관객수(명) */
  koreanAdmissions: number;
  /** 전체 매출액(원) */
  sales: number;
};

function parseTable(html: string): CinemaMonth[] {
  const body = html.replace(/<script[\s\S]*?<\/script>/g, "");
  const out: CinemaMonth[] = [];
  for (const row of body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((cell) => cell[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
    if (cells.length < 15 || !/^\d{4}-\d{2}$/.test(cells[0])) continue;
    const num = (text: string) => Number(text.replace(/[,%\s]/g, ""));
    const admissions = num(cells[14]);
    const koreanAdmissions = num(cells[4]);
    const sales = num(cells[13]);
    if (![admissions, koreanAdmissions, sales].every(Number.isFinite) || admissions <= 0) continue;
    out.push({ month: cells[0], admissions, koreanAdmissions, sales });
  }
  return out;
}

/** fromYear ~ toYear 의 월별 극장 관객수·매출. 해마다 한 번씩 순차로 받는다 */
export async function fetchCinemaMonthly(fromYear: number, toYear: number): Promise<CinemaMonth[]> {
  const first = await fetch(URL_MONTHLY, { headers: { "User-Agent": UA }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!first.ok) throw new Error(`KOBIS HTTP ${first.status}`);
  const html = await first.text();
  const token = /name="CSRFToken"\s+value="([^"]*)"/.exec(html)?.[1];
  if (!token) throw new Error("KOBIS 화면에서 CSRFToken 을 찾지 못했습니다 (화면 구조 변경?)");
  const cookie = first.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");

  const months = new Map<string, CinemaMonth>();
  for (let year = fromYear; year <= toYear; year += 1) {
    const res = await fetch(URL_MONTHLY, {
      method: "POST",
      headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded", Referer: URL_MONTHLY, ...(cookie ? { Cookie: cookie } : {}) },
      body: new URLSearchParams({ CSRFToken: token, loadVal: "0", searchType: "search", selectYear: String(year), sMovName: "", sMovLang: "" }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`KOBIS HTTP ${res.status}`);
    for (const row of parseTable(await res.text())) months.set(row.month, row);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

// ───────────────────────── 일별 (주간 브리핑용) ─────────────────────────

const URL_DAILY = "https://www.kobis.or.kr/kobis/business/stat/them/findDailyTotalList.do";

export type CinemaDay = { date: string; admissions: number; sales: number };

/** 다 지난 달의 일별 값은 바뀌지 않으므로 달 단위로 기억해 둔다 */
const dailyMemo: Map<string, CinemaDay[]> = ((globalThis as Record<string, unknown>).__kobisDaily ??= new Map()) as Map<string, CinemaDay[]>;

function parseDaily(html: string): CinemaDay[] {
  const body = html.replace(/<script[\s\S]*?<\/script>/g, "");
  const out: CinemaDay[] = [];
  for (const row of body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((cell) => cell[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
    if (cells.length < 15 || !/^\d{4}-\d{2}-\d{2}$/.test(cells[0])) continue;
    const num = (text: string) => Number(text.replace(/[,%\s]/g, ""));
    const admissions = num(cells[14]);
    const sales = num(cells[13]);
    if (!Number.isFinite(admissions) || !Number.isFinite(sales)) continue;
    out.push({ date: cells[0], admissions, sales });
  }
  return out;
}

/**
 * 주어진 달들("2026-11")의 일별 극장 관객수·매출 — 날짜 → 값. "일별 총관객수 및 매출액" 화면(findDailyTotalList.do)을 달마다 한 번씩 읽는다.
 * 이번 달(아직 덜 찬 달)은 기억해 두지 않고 매번 다시 받는다.
 */
export async function fetchCinemaDaily(months: string[]): Promise<Map<string, CinemaDay>> {
  const thisMonth = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 7);
  const wanted = [...new Set(months)].sort();
  const missing = wanted.filter((month) => !dailyMemo.has(month));
  const live = new Map<string, CinemaDay[]>();
  if (missing.length) {
    const first = await fetch(URL_DAILY, { headers: { "User-Agent": UA }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!first.ok) throw new Error(`KOBIS HTTP ${first.status}`);
    const html = await first.text();
    const token = /name="CSRFToken"\s+value="([^"]*)"/.exec(html)?.[1];
    if (!token) throw new Error("KOBIS 화면에서 CSRFToken 을 찾지 못했습니다 (화면 구조 변경?)");
    const cookie = first.headers
      .getSetCookie()
      .map((line) => line.split(";")[0])
      .join("; ");
    for (const month of missing) {
      const res = await fetch(URL_DAILY, {
        method: "POST",
        headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded", Referer: URL_DAILY, ...(cookie ? { Cookie: cookie } : {}) },
        body: new URLSearchParams({
          CSRFToken: token,
          loadVal: "0",
          searchType: "search",
          selectYear: month.slice(0, 4),
          selectMonth: month.slice(5, 7),
          sMovName: "",
          sMovLang: "",
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`KOBIS HTTP ${res.status}`);
      const days = parseDaily(await res.text());
      if (days.length && month < thisMonth) dailyMemo.set(month, days);
      else if (days.length) live.set(month, days);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  const out = new Map<string, CinemaDay>();
  for (const month of wanted) for (const day of dailyMemo.get(month) ?? live.get(month) ?? []) out.set(day.date, day);
  return out;
}
