import { SERIES, USED_SERIES_IDS, type SeriesDef, type SeriesId } from "@/lib/catalog";
import { thinForTransfer } from "@/lib/downsample";
import { fetchBisPolicyRate } from "@/lib/sources/bis";
import { fetchCnbcSeries, overlayCnbcLive } from "@/lib/sources/cnbc";
import { EcosError, fetchEcosSeries, takeCallStats } from "@/lib/sources/ecos";
import { fetchFredSeries } from "@/lib/sources/fred";
import type { DashboardData, Point, SeriesMap, SourceStatus } from "@/lib/types";

/** 동시에 열어 둘 외부 요청 수. ECOS 를 한꺼번에 수십 개 때리지 않도록 묶는다. */
const CONCURRENCY = 3;

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

function toStamp(iso: string, cycle: "D" | "M"): string {
  return cycle === "D" ? iso.replaceAll("-", "") : iso.slice(0, 7).replace("-", "");
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

/** 카드 전용 계열(recent)이 받는 구간 — 석 달 추세선과 전월대비에 넉넉한 길이 */
const RECENT_DAYS = 130;
/** BIS 정책금리가 받는 구간 — 금리 탭의 차트가 다른 계열처럼 1995년부터 그린다 (응답이 날짜 · 값 두 칸뿐이라 가볍다) */
const POLICY_START = "1995-01-01";

type Options = {
  /**
   * 이 날짜 이후만 받아온다 ("YYYY-MM-DD").
   *
   * 브라우저 폴링은 최근 며칠치만 필요한데, 매번 전체 이력을 다시 받으면
   * 4KB 짜리 응답 하나에 ECOS 호출 수십 번이 나간다. since 가 있으면
   * 조회 구간 자체를 좁혀서 계열당 요청 1건으로 끝낸다.
   */
  since?: string;
};

/** 출처별 조회. ECOS·FRED 는 start 부터, CNBC 는 범위가 정해져 있어 since 만 넘긴다. */
function fetchSeries(def: SeriesDef, options: Options): Promise<Point[]> {
  if (def.source === "ecos") {
    return fetchEcosSeries({
      statCode: def.statCode,
      cycle: def.cycle,
      itemCode1: def.itemCode1,
      start: options.since ? toStamp(options.since, def.cycle) : def.start,
      end: toStamp(today(), def.cycle),
    });
  }
  if (def.source === "fred") return fetchFredSeries(def.seriesId, options.since ?? def.start);
  if (def.source === "bis") return fetchBisPolicyRate(def.area, options.since ?? POLICY_START);
  // 카드 전용 계열은 최근 1년 일별 봉 한 번만 받아 최근 구간만 쓴다
  if (def.recent) return fetchCnbcSeries(def.symbol, { since: options.since ?? daysAgo(RECENT_DAYS), scale: def.scale, recentOnly: true });
  return fetchCnbcSeries(def.symbol, { since: options.since, scale: def.scale });
}

async function loadSeries(
  id: SeriesId,
  options: Options
): Promise<{ id: SeriesId; data: Point[]; status: SourceStatus }> {
  const def: SeriesDef = SERIES[id];
  const incremental = Boolean(options.since);

  try {
    const data = await fetchSeries(def, options);

    return {
      id,
      data,
      // 증분 조회는 연휴에 0건이 나올 수 있으므로 그것만으로 실패로 보지 않는다.
      status: {
        key: id,
        label: def.label,
        ok: incremental || data.length > 0,
        count: data.length,
        message: incremental || data.length ? undefined : "응답에 데이터가 없습니다.",
      },
    };
  } catch (error) {
    const message =
      error instanceof EcosError || error instanceof Error ? error.message : "알 수 없는 오류";
    console.warn(`[${id}] 데이터 조회 실패:`, message);
    return { id, data: [], status: { key: id, label: def.label, ok: false, count: 0, message } };
  }
}

/**
 * 화면에 필요한 모든 계열을 모아 온다.
 * 한 계열이 실패해도 나머지는 그대로 렌더링되고, 실패 사유만 status 로 올라간다.
 *
 * 전체 조회일 때는 최근 5년만 일별 원본이고 그 이전은 LTTB 로 솎아서 보낸다 —
 * 차트가 실제로 그릴 수 있는 점 수를 넘는 만큼은 전송해 봐야 보이지도 않는다.
 */
export async function getDashboardData(options: Options = {}): Promise<DashboardData> {
  const loaded = await mapLimit(USED_SERIES_IDS, CONCURRENCY, (id) => loadSeries(id, options));

  const series: SeriesMap = {};
  for (const entry of loaded) series[entry.id] = entry.data;

  // 환율(CNBC)은 과거가 종가, 오늘(KST)은 실시간 시세 — 증분 조회도 오늘 점을 다시 받아 덮어쓴다.
  await overlayCnbcLive(
    USED_SERIES_IDS.flatMap((id) => {
      const def: SeriesDef = SERIES[id];
      return def.source === "cnbc" ? [{ id, symbol: def.symbol, scale: def.scale, live: def.live }] : [];
    }),
    series
  );

  if (!options.since) {
    for (const id of Object.keys(series)) series[id] = thinForTransfer(series[id]);
  }

  const { liveCalls, memoHits } = takeCallStats();
  if (liveCalls > 0) {
    console.log(
      `[ecos] 실제 호출 ${liveCalls}회 · 프로세스 캐시 적중 ${memoHits}회` +
        (options.since ? ` (증분: ${options.since} 이후)` : " (전체)")
    );
  }

  return {
    series,
    status: loaded.map((entry) => entry.status),
    fetchedAt: new Date().toISOString(),
  };
}
