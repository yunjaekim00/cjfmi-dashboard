import type { NextRequest } from "next/server";

import { getConsumptionBrief } from "@/lib/consumption-brief";
import { buildConsumptionReport } from "@/lib/docx-consumption";

/**
 * 주간 소비동향 보고서 한 장을 워드 파일로 내려준다 — 제목 · 날짜 · 요약 다섯 줄 · 지표 그림 둘 · 품목별 그래프 여섯.
 * 양식은 documents/consumption-report-template.docx (사용자가 쓰는 보고서 파일)이고, 글과 그래프만 갈아 끼운다.
 * 자료는 화면의 주간 브리핑(/api/consumption/brief)과 같다 — 내려받을 때의 최근 주 기준으로 그래프·수치·주차가 바뀐다.
 * 원인을 설명하는 문장은 data/consumption-commentary.json 의 그 주 report 에 써 둔 것을 쓰고, 없으면 수치에서 규칙으로 만든다.
 *
 *   GET /api/consumption/docx                    # 가장 최근 주
 *   GET /api/consumption/docx?week=2026-11-27    # 화면에서 고른 주(주 기준일) — 최근 8주 안에서
 */
export const maxDuration = 300;

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  let bytes: Uint8Array;
  let today: string;
  try {
    const brief = await getConsumptionBrief();
    const week = request.nextUrl.searchParams.get("week");
    const report = (week ? brief.reports?.[week] : null) ?? brief.report;
    if (!report) {
      return Response.json({ error: "카드 이용금액(나우캐스트)을 받지 못해 보고서를 만들 수 없습니다. 잠시 뒤 다시 시도하세요." }, { status: 503, headers: NO_STORE });
    }
    today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    bytes = await buildConsumptionReport(report, today);
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류";
    console.warn("[consumption/docx] 생성 실패:", message);
    return Response.json({ error: message }, { status: 502, headers: NO_STORE });
  }

  const stamp = today.slice(2).replaceAll("-", "");
  const koreanName = `[미경연] 소비동향 모니터링 ${stamp}.docx`;

  return new Response(bytes.slice().buffer as ArrayBuffer, {
    headers: {
      ...NO_STORE,
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${stamp}-consumption-report.docx"; filename*=UTF-8''${encodeURIComponent(koreanName)}`,
      "Content-Length": String(bytes.byteLength),
    },
  });
}
