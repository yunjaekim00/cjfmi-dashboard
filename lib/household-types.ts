/**
 * "가계동향조사" 화면의 자료 — scripts/household-import.mjs 가 분기 분석 엑셀에서 뽑아 data/household/YYYYQn.json 에 쓴다.
 * 글과 표의 수치는 엑셀이 보여 주는 글자 그대로다(서식까지). 화면은 계산하지 않고 그대로 그린다 — 원자료 보기의 분기별 전년比만 화면에서 나눈다.
 */

export type HouseholdCell = {
  /** 보이는 글자 */
  t: string;
  /** 가로로 차지하는 칸 수 */
  span: number;
  /** 굵은 글씨 = 95% 수준에서 유의 (수치 칸만) */
  bold?: boolean;
  num?: boolean;
  neg?: boolean;
  pos?: boolean;
  /** 이름 앞의 들여쓰기(빈칸 수) — 하위 품목 */
  indent?: number;
};

export type HouseholdChart = {
  title: string;
  /** 차트 위에 적힌 설명 한 줄 */
  caption: string;
  /** 가로 막대 */
  horizontal: boolean;
  categories: string[];
  /** 두 단 축의 위 단("가구주 연령대" · "소득분위") — 묶음이 시작하는 자리에만 글자가 있다 */
  groups?: string[];
  /** 세로축 범위를 못박을 때 [최소, 최대] — 좌우로 놓고 견주는 두 그래프의 눈금을 맞춘다(화면이 채운다) */
  range?: [number, number];
  series: Array<{ name: string; kind: "bar" | "line"; color?: string; values: Array<number | null>; labels: Array<string | null> }>;
};

export type HouseholdBlock =
  /** lines: 다듬은 문장(줄 단위) — data/household/YYYYQn.edit.json 에 써 둔 것. 없으면 text 를 화면이 마디로 나눈다 */
  | { type: "bullet"; text: string; lines?: string[]; /** 줄들이 대등한 나열이라 첫 줄을 굵게 하지 않는다 */ plain?: boolean; subs: Array<{ tag: string; text: string }> }
  | { type: "table"; caption: string; head: HouseholdCell[][]; rows: HouseholdCell[][] }
  | { type: "charts"; items: HouseholdChart[] }
  | { type: "notes"; title: string; items: string[] }
  | { type: "note"; text: string };

export type HouseholdRaw = {
  /** "2022Q1" … 오름차순 */
  quarters: string[];
  groups: Array<{ kind: "전체" | "세대" | "소득"; name: string }>;
  items: Array<{ name: string; cat: string; level: number }>;
  /** 집단 → [품목 순서][분기 순서] 가구당 월평균(원). 비중·가구원수 같은 품목은 그 값 그대로 */
  values: Record<string, Array<Array<number | null>>>;
  samples: Record<string, Array<number | null>>;
  /** 「유의성」 시트 — columns 는 시트의 열 이름 그대로, rows[집단][품목] = 열마다 [값, ±, 유의(1/0)] */
  sig: { columns: string[]; rows: Record<string, Record<string, Array<[number | null, number | null, 0 | 1]>>> };
};

export type HouseholdData = {
  /** "2026Q3" */
  period: string;
  /** "2026년 3분기" */
  label: string;
  /** 원본 엑셀 파일 이름 */
  source: string;
  generatedAt: string;
  title: string;
  basis: string;
  lead: Array<{ tag: string; text: string; lines?: string[] }>;
  /** display: 화면에 적는 구획 이름(다듬은 것) · layout "cards": 문장들을 카드로 나란히(전망처럼 나열이 긴 구획) */
  /**
   * 목차 (사용자 지시, 2026-12-01) — level 1 은 장("1. 26.3Q 총괄"), 2 는 절("2) 세대별"), 3 은 절 안의 품목("식품"). no 는 그 앞의 번호.
   * before 는 이 구획 바로 앞에 제목만 놓는 절("1) 품목별" — 식품·뷰티/패션·여가·그 외를 묶는다).
   */
  sections: Array<{
    title: string;
    display?: string;
    /** "cards": 문장마다 카드(전망) · "two": 문장들을 두 열로(그 외 주요 품목 · 세대별 · 소득 5분위별) */
    /** "digest": 결론 줄만 보이고 세부 근거(하위 줄)는 접어 둔다. 잇달아 나오는 두 문장은 좌우로 (과거 5년 추이) */
    layout?: "cards" | "two" | "digest";
    level?: 1 | 2 | 3;
    no?: string;
    before?: { title: string; no: string; level: 1 | 2 | 3 };
    /** 인쇄할 때의 쪽 — "start": 새 쪽에서 시작, "stay": 앞 구획과 같은 쪽에 붙인다 (뷰티/패션과 여가를 한 쪽에) */
    print?: "start" | "stay";
    blocks: HouseholdBlock[];
  }>;
  raw: HouseholdRaw;
};

export type HouseholdResponse = {
  /** 올라와 있는 분기 — 오름차순 */
  periods: Array<{ key: string; label: string }>;
  data: HouseholdData;
};
