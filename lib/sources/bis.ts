import type { Point } from "@/lib/types";

/**
 * BIS(국제결제은행) 중앙은행 정책금리 — 일별, 키 없음 (stats.bis.org 의 SDMX API, 자료 흐름 WS_CBPOL).
 * 종합 지표의 미국 · 중국 · 일본 · 유로존 정책금리에 쓴다. 한 곳에서 같은 기준으로 받으려고 BIS 를 골랐다 (2026-12-01 실제 조회로 확인):
 *   US  연준 목표범위의 상단값(아래)       CN  대출우대금리(LPR) 1년
 *   JP  무담보 익일물 콜금리 유도 목표     XM  유로존 — ECB 예금금리(2024-09-18 부터 운영 기준 금리)
 * BIS 가 각 중앙은행 발표를 모아 올리는 자료라 며칠 늦다 — 금리를 바꾼 날 바로 반영되지 않는다. 카드의 날짜가 BIS 의 최신 관측일이다.
 * 한국은 한국은행 ECOS(722Y001)를 그대로 쓴다(당일 반영).
 *
 * 미국은 상단값으로 보여 준다 (사용자 지시, 2026-12-17). BIS 는 목표범위의 중간값을 싣는데, 범위제가 시작된 2008-12-16 부터
 * 범위 폭이 늘 0.25%p 였으므로(2026-12-17 조회: 그날 이후 모든 값이 x.125 · x.375 · x.625 · x.875) 중간값 + 0.125%p 가 상단값이다.
 * 그 전은 목표가 값 하나라 그대로 둔다. 연준이 범위 폭을 바꾸면 아래 상수를 고쳐야 한다.
 */

const BASE = "https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CBPOL/1.0";
const TIMEOUT_MS = 20_000;
/** 미국: 목표범위제 시작일과 중간값 → 상단값 차이(범위 폭 0.25%p 의 절반) */
const US_RANGE_START = "2008-12-16";
const US_MID_TO_UPPER = 0.125;
/** 정책금리는 하루에 한 번도 잘 안 바뀐다 — 6시간 캐시 */
const REVALIDATE_SECONDS = 60 * 60 * 6;

export class BisError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BisError";
  }
}

/** area: BIS 의 지역 코드("US" · "CN" · "JP" · "XM"). start: "YYYY-MM-DD" 이후만 */
export async function fetchBisPolicyRate(area: string, start: string): Promise<Point[]> {
  // detail=dataonly — 설명 글(행마다 수백 자)을 빼고 "FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE" 네 칸만 받는다
  const url = `${BASE}/D.${encodeURIComponent(area)}?startPeriod=${start}&format=csv&detail=dataonly`;
  const res = await fetch(url, {
    headers: { Accept: "text/csv" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    next: { revalidate: REVALIDATE_SECONDS },
  });
  // 그 기간에 관측치가 하나도 없으면 BIS 는 빈 표가 아니라 404 를 준다 (2026-12-08 확인: 인도 · 튀르키예를 startPeriod=2026-11-28 로
  // 조회하면 404, 2025-01-01 로 조회하면 200). 최근분만 다시 받을 때(증분) 새 값이 없는 것이므로 오류가 아니다.
  if (res.status === 404) return [];
  if (!res.ok) throw new BisError(`BIS 응답 오류 (HTTP ${res.status})`);

  const lines = (await res.text()).trim().split(/\r?\n/);
  const header = lines[0]?.split(",") ?? [];
  const dateAt = header.indexOf("TIME_PERIOD");
  const valueAt = header.indexOf("OBS_VALUE");
  if (dateAt < 0 || valueAt < 0) throw new BisError("BIS 응답 형식이 바뀌었습니다(TIME_PERIOD · OBS_VALUE 칸 없음).");

  const points: Point[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    const date = cells[dateAt];
    const value = Number(cells[valueAt]);
    // 값이 비어 있는 날(Number("") === 0 이 되지 않게 빈 칸은 건너뛴다)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") || cells[valueAt] === "" || !Number.isFinite(value)) continue;
    points.push({ date, value: area === "US" && date >= US_RANGE_START ? value + US_MID_TO_UPPER : value });
  }
  return points.sort((a, b) => a.date.localeCompare(b.date));
}
