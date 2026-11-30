import type { NextRequest } from "next/server";

import { getConsumptionBrief } from "@/lib/consumption-brief";

/**
 * 국내 소비동향 브리핑(월간·분기 해석) — 소매판매·서비스업생산·카드 월간환산·민간소비를 모아 계산하고 문장까지 만들어 준다.
 * GET            캐시(6시간)된 브리핑. 처음엔 ECOS 40여 건과 나우캐스트 8건을 받느라 20초 안팎 걸린다.
 * GET ?refresh=1 새로 받는다. 단, 마지막 조회 뒤 1분 안이면 무시하고 받아 둔 것을 준다.
 */
/*
 * 처음 만들 때는 바깥 조회가 150건 안팎이라 오래 걸린다 — 60초로 두었더니 배포 서버에서 FUNCTION_INVOCATION_TIMEOUT(504)이 났다
 * (2026-11-30). 넉넉히 300초로 두고(주간 모니터링 API 와 같다), 만든 결과는 CDN 에 30분 두어 대부분의 방문이 함수를 깨우지 않게 한다.
 * 서버리스에서는 함수 메모리의 캐시가 오래 남지 않으므로 CDN 캐시가 실제 캐시 노릇을 한다.
 */
export const maxDuration = 300;

/** 새로고침(?refresh=1)이 아닌 응답은 CDN 이 30분 들고 있고, 그 뒤 하루까지는 옛 것을 주면서 뒤에서 새로 만든다 */
const CDN_CACHE = "public, max-age=0, s-maxage=1800, stale-while-revalidate=86400";

export async function GET(request: NextRequest) {
  const force = request.nextUrl.searchParams.get("refresh") === "1";
  try {
    const brief = await getConsumptionBrief(force);
    return Response.json(brief, { headers: { "Cache-Control": force || brief.stale ? "no-store" : CDN_CACHE } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류";
    return Response.json({ error: message }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
