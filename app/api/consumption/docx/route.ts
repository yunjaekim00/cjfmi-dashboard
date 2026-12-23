import type { NextRequest } from "next/server";

import { getConsumptionBrief } from "@/lib/consumption-brief";
import type { ConsumptionBrief, WeeklyReport } from "@/lib/consumption-brief-types";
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

/**
 * 화면이 쓰는 /api/consumption/brief 응답을 그대로 받아 쓴다 — 배포 서버에서는 CDN 에 30분 저장돼 있어 바로 온다.
 * 이 함수에서 자료를 처음부터 다시 모으면 40초 넘게 걸려 배포 서버의 시간 제한에 걸린다(2026-12-23 내려받기 실패).
 * 그 응답을 못 받았을 때만 직접 만든다.
 */
async function loadBrief(request: NextRequest): Promise<ConsumptionBrief> {
  try {
    const response = await fetch(new URL("/api/consumption/brief", request.nextUrl.origin), { signal: AbortSignal.timeout(240_000) });
    if (response.ok) {
      const brief = (await response.json()) as ConsumptionBrief;
      if (brief.report) return brief;
    }
  } catch (error) {
    console.warn("[consumption/docx] 브리핑 응답 재사용 실패 — 직접 만듭니다:", error instanceof Error ? error.message : error);
  }
  return getConsumptionBrief();
}

function docxResponse(bytes: Uint8Array, today: string): Response {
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

const kstToday = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * 화면의 내려받기 단추가 쓰는 길 — 화면이 이미 받아 둔 그 주의 보고서 자료(report)를 받아 양식에 끼워 넣기만 한다.
 * 자료를 다시 모으지 않아 1초 안에 끝난다.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { report?: WeeklyReport };
    const report = body?.report;
    if (!report || !report.lines || !Array.isArray(report.charts) || !Array.isArray(report.tiles)) {
      return Response.json({ error: "보고서 자료가 없습니다. 화면을 새로 고친 뒤 다시 시도하세요." }, { status: 400, headers: NO_STORE });
    }
    const today = kstToday();
    return docxResponse(await buildConsumptionReport(report, today), today);
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류";
    console.warn("[consumption/docx] 생성 실패:", message);
    return Response.json({ error: message }, { status: 502, headers: NO_STORE });
  }
}

export async function GET(request: NextRequest) {
  let bytes: Uint8Array;
  let today: string;
  try {
    const brief = await loadBrief(request);
    const week = request.nextUrl.searchParams.get("week");
    const report = (week ? brief.reports?.[week] : null) ?? brief.report;
    if (!report) {
      return Response.json({ error: "카드 이용금액(나우캐스트)을 받지 못해 보고서를 만들 수 없습니다. 잠시 뒤 다시 시도하세요." }, { status: 503, headers: NO_STORE });
    }
    today = kstToday();
    bytes = await buildConsumptionReport(report, today);
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류";
    console.warn("[consumption/docx] 생성 실패:", message);
    return Response.json({ error: message }, { status: 502, headers: NO_STORE });
  }

  return docxResponse(bytes, today);
}
