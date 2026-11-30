import type { Point } from "@/lib/types";

/*
 * 국가데이터처 KOSIS 공유서비스(OpenAPI) — 통계표의 월별 값을 받는다. 인증키는 KOSIS_API_KEY (.env.local).
 *
 * 한국은행 ECOS 에도 같은 표가 실리지만 발표보다 하루 이틀 늦다(2026-11-30: 10월 산업활동동향이 KOSIS 에는 있고 ECOS 에는 없었다).
 * 그래서 소비동향 브리핑은 KOSIS 를 먼저 보고, 키가 없거나 실패하면 ECOS 로 받는다(lib/consumption-brief.ts).
 *
 *   GET /openapi/Param/statisticsParameterData.do?method=getList&apiKey=…&orgId=101&tblId=…
 *       &itmId=T1&objL1=G0+G31+…&prdSe=M&startPrdDe=YYYYMM&endPrdDe=YYYYMM&format=json&jsonVD=Y
 *   → [{ C1, C1_NM, ITM_ID, PRD_DE: "202610", DT: "123.1" }, …]   (오류면 { err, errMsg })
 *   한 번에 4만 셀까지. 분류 코드 여러 개는 "+" 로 잇는다.
 */

const BASE = "https://kosis.kr/openapi/Param/statisticsParameterData.do";
const TIMEOUT_MS = 25_000;

export function kosisKey(): string | null {
  return process.env.KOSIS_API_KEY?.trim() || null;
}

type Row = { C1?: string; PRD_DE?: string; DT?: string };

/**
 * 통계표 하나에서 분류 코드 여러 개의 월별 값. 돌려주는 객체의 키는 분류 코드(C1), 값은 날짜 오름차순의 점(그 달 1일).
 * @param itmId 항목 — 소매판매액지수·서비스업생산지수는 T1 경상 · T2 불변 · T3 계절조정
 */
export async function fetchKosisMonthly(params: {
  orgId: string;
  tblId: string;
  itmId: string;
  codes: string[];
  /** YYYYMM */
  start: string;
  end: string;
}): Promise<Record<string, Point[]>> {
  const key = kosisKey();
  if (!key) throw new Error("KOSIS_API_KEY 가 설정되지 않았습니다.");
  // 분류 코드의 "+" 는 그대로 보내야 한다(구분자) — URLSearchParams 는 %2B 로 바꾸므로 손으로 잇는다
  const url =
    `${BASE}?method=getList&apiKey=${encodeURIComponent(key)}&orgId=${params.orgId}&tblId=${params.tblId}` +
    `&itmId=${params.itmId}&objL1=${params.codes.map(encodeURIComponent).join("+")}&objL2=&format=json&jsonVD=Y` +
    `&prdSe=M&startPrdDe=${params.start}&endPrdDe=${params.end}`;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`KOSIS HTTP ${res.status}`);
  const json = (await res.json()) as Row[] | { err?: string; errMsg?: string };
  if (!Array.isArray(json)) throw new Error(`KOSIS ${json.err ?? ""}: ${json.errMsg ?? "알 수 없는 응답"}`);

  const out: Record<string, Point[]> = {};
  for (const row of json) {
    const value = Number(row.DT);
    if (!row.C1 || !/^\d{6}$/.test(row.PRD_DE ?? "") || !Number.isFinite(value)) continue;
    (out[row.C1] ??= []).push({ date: `${row.PRD_DE!.slice(0, 4)}-${row.PRD_DE!.slice(4, 6)}-01`, value });
  }
  for (const points of Object.values(out)) points.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}
