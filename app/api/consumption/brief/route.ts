import type { NextRequest } from "next/server";

import { getConsumptionBrief } from "@/lib/consumption-brief";

/**
 * 국내 소비동향 브리핑(월간·분기 해석) — 소매판매·서비스업생산·카드 월간화·민간소비를 모아 계산하고 문장까지 만들어 준다.
 * GET            캐시(6시간)된 브리핑. 처음엔 ECOS 40여 건과 나우캐스트 8건을 받느라 20초 안팎 걸린다.
 * GET ?refresh=1 새로 받는다. 단, 마지막 조회 뒤 1분 안이면 무시하고 받아 둔 것을 준다.
 */
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const force = request.nextUrl.searchParams.get("refresh") === "1";
  try {
    const brief = await getConsumptionBrief(force);
    return Response.json(brief, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류";
    return Response.json({ error: message }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
