import { CONSUMPTION_GROUPS, INDUSTRY_CLS_CODE } from "@/lib/consumption-types";
import { EmptyResponseError, fetchNowcastEvents, fetchNowcastSeries, getConsumptionData, type NowcastEvent } from "@/lib/consumption";
import commentaryFile from "@/data/consumption-commentary.json";
import type {
  BriefBlock,
  BriefPeriodView,
  BriefChart,
  BriefInsight,
  BriefKpi,
  BriefMetric,
  BriefOtherRow,
  BriefSection,
  BriefReference,
  BriefTone,
  BriefView,
  ConsumptionBrief,
  ReportChart,
  WeeklyReport,
} from "@/lib/consumption-brief-types";
import { fetchEcosSeries } from "@/lib/sources/ecos";
import { fetchCinemaDaily, fetchCinemaMonthly } from "@/lib/sources/kobis";
import { fetchKosisMonthly, kosisKey } from "@/lib/sources/kosis";
import type { Point, SourceStatus } from "@/lib/types";

/*
 * 국내 소비동향 브리핑 — 지표를 모아 월간·분기로 맞추고, 최근 흐름을 문장으로 풀어 준다 (사용자 지시, 2026-11-30:
 * "그래프만 그리지 말고 최근동향을 해석", 전체·식품(내식·외식)·뷰티·패션·여가는 심층, 나머지는 기본 분석).
 *
 * 자료
 *   월간: 소매판매액지수(ECOS 901Y100) · 서비스업생산지수(901Y038) · 카드 이용금액의 월간환산(나우캐스트 주간 → 월)
 *   분기: 위 셋의 분기 평균 + 민간소비(국민계정 200Y109 원계열 명목) · 가계의 목적별 소비지출(200Y142 원계열 명목)
 *   카드 지출이 명목이므로 견주는 지표도 모두 명목(경상) 기준이다. 불변(물량)은 [가격 효과] 줄과 차트의 보조선으로만 쓴다.
 *
 * 카드 지표의 월간환산 — 사용자의 엑셀(documents/1.0 소매판매_불변 경상.xlsx, "신용카드(주간_인덱스)"·"신용카드(월간변환)"·"신용카드(월간YOY%)")을 따랐다:
 *   ① 나우캐스트의 "2020년 1월 대비 증감률"(wklId=0)을 지수(2020.1=100)로 바꾸고 ② 주 기준일이 속한 달끼리 평균해 월 지수를 만든 뒤
 *   ③ 1년 전 같은 달과 견준다. 달이 아직 덜 찼으면 엑셀의 임시 방식처럼 그 달에 든 주들을 52주 전 같은 주들과 견준다(잠정).
 *
 * 문장은 규칙으로 만든다(직전 대비 방향 · 연속 증감 · 몇 개월來 최고/최저 · 3개월 평균의 흐름 · 카드와 공식 통계의 차 · 경상과 불변의 차).
 * 수치를 그대로 옮긴 사실 문장이라 원인 해석(왜 늘었나)은 하지 않는다.
 */

// ───────────────────────── 지표 정의 ─────────────────────────

type Src =
  | { kind: "retail"; code: string; real?: boolean }
  | { kind: "service"; code: string; real?: boolean }
  | { kind: "card"; code: string | null }
  | { kind: "na"; table: "200Y109" | "200Y142" | "200Y146"; code: string }
  /** 극장 관객수·매출 — 영화진흥위원회 통합전산망(KOBIS) 월별 통계 */
  | { kind: "cinema"; field: "admissions" | "koreanAdmissions" | "sales" };

type Indicator = { name: string; src: Src };

/** 열쇠 → 지표. 이름은 국가데이터처·한국은행 표기를 줄인 것 */
const IND: Record<string, Indicator> = {
  // 소매판매액지수 (경상 = 금액, 불변 = 물량)
  "retail.total": { name: "소매판매", src: { kind: "retail", code: "G0" } },
  "retail.total.real": { name: "소매판매(불변)", src: { kind: "retail", code: "G0", real: true } },
  "retail.food": { name: "음식료품", src: { kind: "retail", code: "G31" } },
  "retail.food.real": { name: "음식료품(불변)", src: { kind: "retail", code: "G31", real: true } },
  "retail.cosmetics": { name: "화장품", src: { kind: "retail", code: "G33" } },
  "retail.cosmetics.real": { name: "화장품(불변)", src: { kind: "retail", code: "G33", real: true } },
  "retail.clothing": { name: "의복", src: { kind: "retail", code: "G21" } },
  "retail.clothing.real": { name: "의복(불변)", src: { kind: "retail", code: "G21", real: true } },
  "retail.shoesbags": { name: "신발 및 가방", src: { kind: "retail", code: "G22" } },
  "retail.shoesbags.real": { name: "신발 및 가방(불변)", src: { kind: "retail", code: "G22", real: true } },
  "retail.shoes": { name: "신발", src: { kind: "retail", code: "G221" } },
  "retail.bags": { name: "가방", src: { kind: "retail", code: "G222" } },
  "retail.hobby": { name: "오락·취미·경기용품", src: { kind: "retail", code: "G23" } },
  "retail.car": { name: "승용차", src: { kind: "retail", code: "G11" } },
  "retail.appliance": { name: "가전제품", src: { kind: "retail", code: "G12" } },
  "retail.telecom": { name: "통신기기 및 컴퓨터", src: { kind: "retail", code: "G13" } },
  "retail.furniture": { name: "가구", src: { kind: "retail", code: "G14" } },
  "retail.medicine": { name: "의약품", src: { kind: "retail", code: "G32" } },
  "retail.books": { name: "서적·문구", src: { kind: "retail", code: "G34" } },
  "retail.fuel": { name: "차량연료", src: { kind: "retail", code: "G35" } },
  // 재화 형태별 — 워드 보고서의 [공식통계] 줄에 쓴다 (ECOS 901Y100 항목 목록으로 확인, 2026-12-22)
  "retail.durable": { name: "내구재", src: { kind: "retail", code: "G1" } },
  "retail.semidurable": { name: "준내구재", src: { kind: "retail", code: "G2" } },
  "retail.nondurable": { name: "비내구재", src: { kind: "retail", code: "G3" } },
  // 서비스업생산지수
  "service.total": { name: "서비스업생산", src: { kind: "service", code: "I51A" } },
  "service.total.real": { name: "서비스업생산(불변)", src: { kind: "service", code: "I51A", real: true } },
  "service.dining": { name: "음식점 및 주점업", src: { kind: "service", code: "I51ADB" } },
  "service.dining.real": { name: "음식점 및 주점업(불변)", src: { kind: "service", code: "I51ADB", real: true } },
  "service.restaurant": { name: "음식점업", src: { kind: "service", code: "I51ADBA" } },
  "service.bar": { name: "주점·비알콜음료점업", src: { kind: "service", code: "I51ADBB" } },
  "service.lodging": { name: "숙박업", src: { kind: "service", code: "I51ADA" } },
  "service.lodging.real": { name: "숙박업(불변)", src: { kind: "service", code: "I51ADA", real: true } },
  "service.leisure": { name: "예술·스포츠·여가", src: { kind: "service", code: "I51AL" } },
  "service.leisure.real": { name: "예술·스포츠·여가(불변)", src: { kind: "service", code: "I51AL", real: true } },
  "service.arts": { name: "창작·예술·여가", src: { kind: "service", code: "I51ALA" } },
  "service.sports": { name: "스포츠", src: { kind: "service", code: "I51ALBA" } },
  "service.amusement": { name: "유원지·기타 오락", src: { kind: "service", code: "I51ALBB" } },
  "service.cinema": { name: "영화·영상 제작·배급·상영", src: { kind: "service", code: "I51AEFA" } },
  "service.cinema.real": { name: "영화·영상 제작·배급·상영(불변)", src: { kind: "service", code: "I51AEFA", real: true } },
  // 극장 관객수 (사용자 지시, 2026-11-30) — 전년동기대비는 관객 수·매출액 자체의 증감률
  "cinema.total": { name: "극장 관객수", src: { kind: "cinema", field: "admissions" } },
  "cinema.korean": { name: "한국영화 관객수", src: { kind: "cinema", field: "koreanAdmissions" } },
  "cinema.sales": { name: "극장 매출액", src: { kind: "cinema", field: "sales" } },
  "service.travel": { name: "여행사·여행보조", src: { kind: "service", code: "I51AIBB" } },
  "service.travel.real": { name: "여행사·여행보조(불변)", src: { kind: "service", code: "I51AIBB", real: true } },
  "service.airpax": { name: "항공 여객 운송", src: { kind: "service", code: "I51ACCA" } },
  "service.beauty": { name: "미용·욕탕", src: { kind: "service", code: "I51AMCA" } },
  "service.beauty.real": { name: "미용·욕탕(불변)", src: { kind: "service", code: "I51AMCA", real: true } },
  "service.trade": { name: "도매 및 소매업", src: { kind: "service", code: "I51AB" } },
  "service.nonstore": { name: "무점포 소매업", src: { kind: "service", code: "I51ABCI" } },
  "service.health": { name: "보건·사회복지", src: { kind: "service", code: "I51AK" } },
  "service.education": { name: "교육 서비스업", src: { kind: "service", code: "I51AJ" } },
  // 카드 이용금액(신한카드, 나우캐스트) — 월간환산
  "card.total": { name: "카드 이용금액", src: { kind: "card", code: null } },
  "card.food": { name: "식료품 및 음료(카드)", src: { kind: "card", code: "01" } },
  "card.dining": { name: "음식 및 음료서비스(카드)", src: { kind: "card", code: "111" } },
  "card.fashion": { name: "의류 및 신발(카드)", src: { kind: "card", code: "03" } },
  "card.leisure": { name: "오락 스포츠 및 문화(카드)", src: { kind: "card", code: "09" } },
  "card.lodging": { name: "숙박 서비스(카드)", src: { kind: "card", code: "112" } },
  "card.health": { name: "보건(카드)", src: { kind: "card", code: "06" } },
  "card.education": { name: "교육서비스(카드)", src: { kind: "card", code: "10" } },
  // 국민계정(분기, 원계열 명목) — 카드 지출·경상지수와 같은 명목 기준. 명목은 속보 때 나오지 않아 실질보다 한 분기 늦다
  "na.private": { name: "민간소비(명목)", src: { kind: "na", table: "200Y109", code: "1010110" } },
  // 가계의 형태별 최종소비지출(원계열, 명목) — 재화는 내구재·준내구재·비내구재, 그리고 서비스 (사용자 지시, 2026-11-30)
  "na.durable": { name: "민간소비 · 내구재", src: { kind: "na", table: "200Y146", code: "10101" } },
  "na.semidurable": { name: "민간소비 · 준내구재", src: { kind: "na", table: "200Y146", code: "10201" } },
  "na.nondurable": { name: "민간소비 · 비내구재", src: { kind: "na", table: "200Y146", code: "10301" } },
  "na.services": { name: "민간소비 · 서비스", src: { kind: "na", table: "200Y146", code: "10401" } },
  "na.food": { name: "식료품·비주류음료 지출", src: { kind: "na", table: "200Y142", code: "10101" } },
  "na.dining": { name: "음식점·숙박 서비스 지출", src: { kind: "na", table: "200Y142", code: "10111" } },
  "na.fashion": { name: "의류·신발 지출", src: { kind: "na", table: "200Y142", code: "10103" } },
  "na.leisure": { name: "오락·스포츠·문화 지출", src: { kind: "na", table: "200Y142", code: "10109" } },
  "na.beauty": { name: "개인미용·기타 상품 지출", src: { kind: "na", table: "200Y142", code: "101122" } },
};

/**
 * 서비스업생산지수의 ECOS 항목코드 → KOSIS 분류코드(표준산업분류). 소매판매액지수는 두 곳의 코드가 같다(G0·G31 …).
 * KOSIS 통계표: 소매판매 DT_1K41012 · 서비스업 DT_1KC2020, 항목 T1 경상 · T2 불변. (2026-11-30 조회로 확인)
 */
const KOSIS_SERVICE_CODE: Record<string, string> = {
  I51A: "T",
  I51ADB: "I56",
  I51ADBA: "I561",
  I51ADBB: "I562",
  I51ADA: "I55",
  I51AL: "R",
  I51ALA: "R90",
  I51ALBA: "R911",
  I51ALBB: "R912",
  I51AEFA: "J59",
  I51AIBB: "N752",
  I51ACCA: "H511",
  I51AMCA: "S961",
  I51AB: "G",
  I51ABCI: "G479",
  I51AK: "Q",
  I51AJ: "P",
};

type Mode = "weekly" | "monthly" | "quarterly";

/** 주간 브리핑 계열 — 나우캐스트의 52주 전 대비 증감률(주간 화면과 같은 자료). ".ma4" 는 그 4주 이동평균 */
const WEEKLY_INDUSTRIES: Array<{ code: string; short: string }> = [
  { code: "total", short: "전체" },
  { code: "01", short: "식료품·음료" },
  { code: "111", short: "음식·음료서비스" },
  { code: "03", short: "의류·신발" },
  { code: "09", short: "오락·스포츠·문화" },
  { code: "112", short: "숙박" },
  { code: "06", short: "보건" },
  { code: "10", short: "교육" },
];
const WEEKLY_NAMES: Record<string, string> = Object.fromEntries(
  WEEKLY_INDUSTRIES.flatMap(({ code, short }) => {
    // 업종 이름을 앞에, 출처는 괄호로 뒤에 — "음식·음료서비스(카드)" (사용자 지시, 2026-12-01: "카드 · 음식…" 꼴을 바꿨다)
    const total = code === "total";
    return [
      [`wk.card.${code}`, total ? "카드 이용금액" : `${short}(카드)`],
      [`wk.card.${code}.ma4`, total ? "카드 이용금액 4주 평균" : `${short} 4주 평균(카드)`],
    ];
  })
);
/**
 * 소비자동향조사(한국은행, ECOS 511Y002 · 전체 99988) — 전년동기대비가 아니라 수준(100 = 장기평균)으로 읽는 지표라 따로 다룬다.
 * 월간·분기 브리핑에 넣는다(사용자 지시, 2026-11-30). 공식 소비 통계보다 한두 달 먼저 나온다.
 */
const CSI: Record<string, { name: string; code: string }> = {
  "csi.ccsi": { name: "소비자심리지수", code: "FME" },
  "csi.spend": { name: "소비지출전망CSI", code: "FMCB" },
  "csi.living": { name: "현재생활형편CSI", code: "FMAA" },
  "csi.income": { name: "가계수입전망CSI", code: "FMCA" },
  "csi.durables": { name: "내구재 지출전망CSI", code: "FMCCA" },
  "csi.clothing": { name: "의류비 지출전망CSI", code: "FMCCB" },
  "csi.dining": { name: "외식비 지출전망CSI", code: "FMCCC" },
  "csi.travel": { name: "여행비 지출전망CSI", code: "FMCCD" },
  "csi.culture": { name: "교양·오락·문화비 지출전망CSI", code: "FMCCG" },
};
const SRC_CSI = "한국은행 소비자동향조사 · ECOS 511Y002 (100 = 장기평균, 100 보다 크면 낙관)";

WEEKLY_NAMES["wk.cinema.total"] = "극장 관객수";
WEEKLY_NAMES["wk.cinema.total.ma4"] = "극장 관객수 4주 평균";
WEEKLY_NAMES["wk.cinema.sales"] = "극장 매출액";

const nameOf = (key: string): string => IND[key]?.name ?? WEEKLY_NAMES[key] ?? CSI[key]?.name ?? key;
/**
 * 수치 칸·차트 범례에 쓰는 이름 — 경상인지 불변인지 카드 실적인지 분명히 한다 (사용자 지시, 2026-12-01).
 * 소매판매액지수·서비스업생산지수의 경상 계열에는 "(경상)"을 붙인다. 불변은 이름에 "(불변)", 카드는 "(카드)"가 이미 있다.
 */
const labelOf = (key: string): string => {
  const src = IND[key]?.src;
  return src && (src.kind === "retail" || src.kind === "service") && !("real" in src && src.real) ? `${nameOf(key)}(경상)` : nameOf(key);
};

const SRC_WEEKLY_CARD = "국가데이터처 나우캐스트 신용카드 이용금액(신한카드) — 52주 전 같은 주 대비";

function weeklySections(): SectionSpec[] {
  // monthly: 주간 차트 옆에 놓는 월간환산 차트 — 그 품목의 소매판매액지수·서비스업생산지수(경상)와 카드 이용금액의 월간환산, 모두 선.
  // 사용자의 엑셀("★ 정리" 시트의 그림)을 따랐다. 온라인쇼핑 선은 뺐다 (사용자 지시, 2026-11-30).
  const card = (code: string, title: string, monthly: BlockSpec["monthly"]): BlockSpec => ({
    title,
    source: SRC_WEEKLY_CARD,
    primary: `wk.card.${code}`,
    // 가맹점 카드매출액은 주간 브리핑에서 모두 뺐다 (사용자 지시, 2026-12-01) — 카드 이용금액과 그 4주 평균만 그린다
    lines: [`wk.card.${code}.ma4`],
    monthly,
  });
  return [
    {
      id: "total",
      title: "전체",
      blocks: [card("total", "카드 이용금액 — 전체", { primary: "retail.total", lines: ["card.total"] })],
    },
    {
      id: "food",
      title: "식품 — 내식 · 외식 (카드 기준)",
      // 내식과 외식을 좌우로 나란히 놓아 견준다 — 가계동향조사의 내식 · 외식 배치와 같게 (사용자 지시, 2026-12-01)
      layout: "pair",
      blocks: [
        card("01", "내식 — 식료품 및 음료", { primary: "retail.food", lines: ["card.food"] }),
        card("111", "외식 — 음식 및 음료서비스", { primary: "service.dining", lines: ["card.dining"] }),
      ],
    },
    { id: "fashion", title: "패션 (카드 기준)", blocks: [card("03", "의류 및 신발", { primary: "retail.clothing", lines: ["card.fashion"] })] },
    { id: "leisure", title: "여가 — 문화 · 극장 · 숙박 (카드 · 극장 관객수 기준)", blocks: [
        card("09", "오락 스포츠 및 문화", { primary: "service.leisure", lines: ["card.leisure"] }),
        {
          title: "(참고) 극장 관객수",
          source: "영화진흥위원회 영화관입장권통합전산망(KOBIS) 일별 총관객수·매출액 — 주 기준일(금요일)까지 7일 합계, 52주 전 같은 주 대비",
          primary: "wk.cinema.total",
          // 극장은 소비의 참고지표 — 카드 실적은 이 블록에 넣지 않는다 (사용자 지시, 2026-11-30)
          lines: ["wk.cinema.total.ma4"],
          details: ["wk.cinema.sales"],
          metricOrder: ["wk.cinema.total", "wk.cinema.total.ma4", "wk.cinema.sales"],
          monthly: { primary: "service.cinema", lines: ["cinema.total"] },
        },
        card("112", "숙박 서비스", { primary: "service.lodging", lines: ["card.lodging"] }),
      ],
    },
  ];
}
const WEEKLY_OTHERS: Array<{ group: string; key: string }> = [
  { group: "카드 이용금액", key: "wk.card.06" },
  { group: "카드 이용금액", key: "wk.card.10" },
];

type BlockSpec = {
  title: string;
  source: string;
  primary: string;
  /** 차트에 선으로 겹치는 지표 */
  lines?: string[];
  /** 수치 칸과 [세부] 문장에 쓰는 하위 항목 */
  details?: string[];
  /** 같은 분야의 카드 지표 — [카드] 문장 */
  card?: string;
  /** 같은 지표의 불변지수 — [가격 효과] 문장 */
  real?: string;
  /** 같은 분야의 지출전망 CSI — [지출전망] 문장 */
  csi?: string;
  /** 수치 칸의 순서를 따로 정할 때 (왼쪽부터) — 없으면 주 지표 · 불변 · 세부 · 선 순서로 네 칸 */
  metricOrder?: string[];
  /** 수치 칸에 공식 통계의 달과 그 뒤의 최근 달을 둘 다 적는다 (극장 관객수) */
  bothPeriods?: boolean;
  /** 주간 브리핑 전용 — 주간 차트 옆에 나란히 놓는 월간환산 차트(primary 와 lines 모두 선, 월간 전년동월비) */
  monthly?: { primary: string; lines: string[] };
};
type SectionSpec = { id: string; title: string; blocks: BlockSpec[]; layout?: "pair" };

const SRC_RETAIL = "국가데이터처 산업활동동향 소매판매액지수(경상) · KOSIS DT_1K41012 (키가 없으면 ECOS 901Y100)";
const SRC_SERVICE = "국가데이터처 산업활동동향 서비스업생산지수(경상) · KOSIS DT_1KC2020 (키가 없으면 ECOS 901Y038)";
const SRC_CARD = "국가데이터처 나우캐스트 신용카드 이용금액(신한카드) — 주간 지수를 월·분기로 평균";
const SRC_NA_TYPE = "한국은행 국민계정 가계의 형태별 최종소비지출(원계열, 명목) · ECOS 200Y146";
const SRC_NA = "한국은행 국민계정(원계열, 명목) · ECOS 200Y109 · 200Y142 — 명목은 잠정치부터 나와 실질 속보보다 한 분기 늦다";

function sections(mode: Mode): SectionSpec[] {
  const q = mode === "quarterly";
  return [
    {
      id: "total",
      title: "전체",
      blocks: [
        ...(q ? [{ title: "민간소비 (국민계정, 명목)", source: SRC_NA, primary: "na.private", lines: ["retail.total"] }] : []),
        q
          ? {
              title: "재화 소비 — 소매판매 · 민간소비(내구재·준내구재·비내구재)",
              source: `${SRC_RETAIL} · ${SRC_NA_TYPE}`,
              primary: "retail.total",
              lines: ["na.durable", "na.semidurable", "na.nondurable"],
              details: ["na.durable", "na.semidurable", "na.nondurable"],
              metricOrder: ["retail.total", "na.durable", "na.semidurable", "na.nondurable"],
              real: "retail.total.real",
              card: "card.total",
            }
          : { title: "재화 소비 — 소매판매", source: SRC_RETAIL, primary: "retail.total", lines: ["retail.total.real"], real: "retail.total.real", card: "card.total" },
        q
          ? {
              title: "서비스 소비 — 서비스업생산 · 민간소비(서비스)",
              source: `${SRC_SERVICE} · ${SRC_NA_TYPE}`,
              primary: "service.total",
              lines: ["service.total.real", "na.services"],
              details: ["na.services"],
              metricOrder: ["service.total", "service.total.real", "na.services"],
              real: "service.total.real",
            }
          : { title: "서비스 소비 — 서비스업생산", source: SRC_SERVICE, primary: "service.total", lines: ["service.total.real"], real: "service.total.real" },
        { title: "카드 이용금액 (월간환산)", source: SRC_CARD, primary: "card.total", lines: ["retail.total"] },
      ],
    },
    {
      id: "food",
      title: "식품 — 내식 · 외식",
      blocks: [
        { title: "내식 — 음식료품 소매판매", source: SRC_RETAIL, primary: "retail.food", lines: ["card.food"], card: "card.food", real: "retail.food.real" },
        {
          title: "외식 — 음식점 및 주점업",
          source: SRC_SERVICE,
          primary: "service.dining",
          lines: ["card.dining"],
          details: ["service.restaurant", "service.bar"],
          card: "card.dining",
          real: "service.dining.real",
          csi: "csi.dining",
        },
        ...(q ? [{ title: "가계 식품 지출 (국민계정)", source: SRC_NA, primary: "na.food", lines: ["na.dining"], details: ["na.dining"] }] : []),
      ],
    },
    {
      id: "beauty",
      title: "뷰티",
      blocks: [
        // 화장품·미용은 경상과 불변만 — 견주던 소매판매·서비스업생산 총지수는 뺐다 (사용자 지시, 2026-12-01)
        { title: "화장품 소매판매", source: SRC_RETAIL, primary: "retail.cosmetics", lines: ["retail.cosmetics.real"], real: "retail.cosmetics.real" },
        { title: "미용 서비스 — 미용·욕탕업", source: SRC_SERVICE, primary: "service.beauty", lines: ["service.beauty.real"], real: "service.beauty.real" },
        ...(q ? [{ title: "가계 개인미용·기타 지출 (국민계정)", source: SRC_NA, primary: "na.beauty" }] : []),
      ],
    },
    {
      id: "fashion",
      title: "패션",
      blocks: [
        { title: "의복 소매판매", source: SRC_RETAIL, primary: "retail.clothing", lines: ["card.fashion"], card: "card.fashion", real: "retail.clothing.real", csi: "csi.clothing" },
        {
          title: "신발 및 가방 소매판매",
          source: SRC_RETAIL,
          primary: "retail.shoesbags",
          lines: ["retail.shoesbags.real", "retail.clothing"],
          details: ["retail.shoes", "retail.bags"],
          real: "retail.shoesbags.real",
        },
        ...(q ? [{ title: "가계 의류·신발 지출 (국민계정)", source: SRC_NA, primary: "na.fashion" }] : []),
      ],
    },
    {
      id: "leisure",
      title: "여가 — 문화 · 극장 · 여행 · 숙박",
      blocks: [
        {
          title: "문화·여가 — 예술·스포츠·여가 서비스업",
          source: SRC_SERVICE,
          primary: "service.leisure",
          lines: ["service.leisure.real", "card.leisure"],
          details: ["service.arts", "service.sports", "service.amusement"],
          metricOrder: ["service.leisure", "service.leisure.real", "service.arts", "service.sports", "service.amusement"],
          card: "card.leisure",
          real: "service.leisure.real",
          csi: "csi.culture",
        },
        {
          title: "(참고) 극장 관객수",
          source: "영화진흥위원회 영화관입장권통합전산망(KOBIS) 월별 총관객수·매출액",
          primary: "cinema.total",
          lines: ["cinema.sales"],
          details: ["cinema.korean", "cinema.sales"],
          // 공식 통계의 달(브리핑이 다루는 달)과 그 뒤에 이미 나온 달을 나란히 — 10월 브리핑이면 10월 실적과 11월 값 (사용자 지시, 2026-12-01)
          metricOrder: ["cinema.total", "cinema.sales"],
          bothPeriods: true,
        },
        {
          title: "극장·콘텐츠 — 영화·영상 제작·배급·상영업",
          source: SRC_SERVICE,
          primary: "service.cinema",
          lines: ["service.cinema.real", "cinema.total"],
          real: "service.cinema.real",
        },
        {
          title: "여행 — 여행사·여행보조 서비스업",
          source: SRC_SERVICE,
          primary: "service.travel",
          lines: ["service.travel.real", "service.airpax"],
          details: ["service.airpax"],
          metricOrder: ["service.travel", "service.travel.real", "service.airpax"],
          real: "service.travel.real",
          csi: "csi.travel",
        },
        {
          title: "숙박 — 숙박업",
          source: SRC_SERVICE,
          primary: "service.lodging",
          lines: ["service.lodging.real", "card.lodging"],
          card: "card.lodging",
          real: "service.lodging.real",
        },
        ...(q ? [{ title: "가계 오락·스포츠·문화 지출 (국민계정)", source: SRC_NA, primary: "na.leisure", lines: ["na.dining"] }] : []),
      ],
    },
  ];
}

/** 심층 분석 분야의 대표 지표 — 핵심 메시지의 강세·약세 순위에 쓴다 */
const CATEGORY_REP: Array<{ label: string; key: string }> = [
  { label: "내식(음식료품)", key: "retail.food" },
  { label: "외식(음식점·주점)", key: "service.dining" },
  { label: "뷰티(화장품)", key: "retail.cosmetics" },
  { label: "패션(의복)", key: "retail.clothing" },
  { label: "여가(예술·스포츠·여가)", key: "service.leisure" },
  { label: "여행(여행사)", key: "service.travel" },
  { label: "숙박", key: "service.lodging" },
];

/** 그 밖의 품목 — 표 한 줄씩 */
const OTHERS: Array<{ group: string; key: string }> = [
  { group: "소매판매", key: "retail.car" },
  { group: "소매판매", key: "retail.appliance" },
  { group: "소매판매", key: "retail.telecom" },
  { group: "소매판매", key: "retail.furniture" },
  { group: "소매판매", key: "retail.hobby" },
  { group: "소매판매", key: "retail.medicine" },
  { group: "소매판매", key: "retail.books" },
  { group: "소매판매", key: "retail.fuel" },
  { group: "서비스업생산", key: "service.trade" },
  { group: "서비스업생산", key: "service.nonstore" },
  { group: "서비스업생산", key: "service.health" },
  { group: "서비스업생산", key: "service.education" },
  { group: "카드 이용금액", key: "card.health" },
  { group: "카드 이용금액", key: "card.education" },
];

// ───────────────────────── 기간 · 계열 ─────────────────────────

/** 전년동기대비 % 계열 — p 는 "2026-09"(월) 또는 "2026Q3"(분기), 오름차순 */
type Yoy = Array<{ p: string; v: number }>;
type Level = Array<{ p: string; v: number }>;

const prevYear = (p: string) => `${Number(p.slice(0, 4)) - 1}${p.slice(4)}`;
const quarterOf = (month: string) => `${month.slice(0, 4)}Q${Math.ceil(Number(month.slice(5, 7)) / 3)}`;

function yoyOf(levels: Level): Yoy {
  const byP = new Map(levels.map((x) => [x.p, x.v]));
  const out: Yoy = [];
  for (const { p, v } of levels) {
    const base = byP.get(prevYear(p));
    if (base === undefined || base === 0) continue;
    out.push({ p, v: Number(((v / base - 1) * 100).toFixed(1)) });
  }
  return out;
}

function monthlyLevels(points: Point[]): Level {
  return points.map((point) => ({ p: point.date.slice(0, 7), v: point.value }));
}

/** 월 지수 → 분기 평균. 석 달이 다 있는 분기만 */
function quarterlyLevels(monthly: Level): Level {
  const groups = new Map<string, number[]>();
  for (const { p, v } of monthly) {
    const key = quarterOf(p);
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  return [...groups]
    .filter(([, values]) => values.length === 3)
    .map(([p, values]) => ({ p, v: values.reduce((a, b) => a + b, 0) / 3 }))
    .sort((a, b) => a.p.localeCompare(b.p));
}

type CardSeries = { monthly: Yoy; quarterly: Yoy; provisional: { p: string; weeks: number } | null };

/** 카드 주간(2020.1 대비 %) → 월간·분기 전년동기대비. 덜 찬 마지막 달은 52주 전 같은 주들과 견준 잠정치 */
function cardSeries(weekly: Point[]): CardSeries {
  if (!weekly.length) return { monthly: [], quarterly: [], provisional: null };
  const index = weekly.map((point) => ({ date: point.date, value: 100 + point.value }));
  const byDate = new Map(index.map((x) => [x.date, x.value]));
  const lastMonth = index.at(-1)!.date.slice(0, 7);
  const lastDate = index.at(-1)!.date;
  // 마지막 주 다음 주가 다음 달이면 그 달은 다 찬 것이다
  const nextWeek = new Date(Date.parse(`${lastDate}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 7);
  const lastComplete = nextWeek !== lastMonth;

  const groups = new Map<string, number[]>();
  for (const { date, value } of index) {
    const key = date.slice(0, 7);
    groups.set(key, [...(groups.get(key) ?? []), value]);
  }
  const avg = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const levels: Level = [...groups]
    .filter(([p]) => p !== lastMonth || lastComplete)
    .map(([p, values]) => ({ p, v: avg(values) }))
    .sort((a, b) => a.p.localeCompare(b.p));
  const monthly = yoyOf(levels);

  let provisional: CardSeries["provisional"] = null;
  if (!lastComplete) {
    const weeks = index.filter((x) => x.date.slice(0, 7) === lastMonth);
    const pairs = weeks
      .map((week) => {
        const yearAgo = new Date(Date.parse(`${week.date}T00:00:00Z`) - 364 * 86_400_000).toISOString().slice(0, 10);
        return { now: week.value, base: byDate.get(yearAgo) };
      })
      .filter((pair): pair is { now: number; base: number } => pair.base !== undefined && pair.base !== 0);
    if (pairs.length) {
      const value = (avg(pairs.map((x) => x.now)) / avg(pairs.map((x) => x.base)) - 1) * 100;
      monthly.push({ p: lastMonth, v: Number(value.toFixed(1)) });
      provisional = { p: lastMonth, weeks: pairs.length };
    }
  }
  return { monthly, quarterly: yoyOf(quarterlyLevels(levels)), provisional };
}

// ───────────────────────── 글 ─────────────────────────

// 감소는 "−" 대신 세모(△)로 적는다 — 통계 보고서의 관행 (사용자 지시, 2026-12-01). 화면의 차트·표도 같다(components/ConsumptionBrief.tsx 의 signed)
const fmt = (value: number) => `${value > 0 ? "+" : value < 0 ? "△" : ""}${Math.abs(value).toFixed(1)}%`;
const fmtGap = (value: number) => `${Math.abs(value).toFixed(1)}%p`;
const toneOf = (value: number, eps = 0.05): BriefTone => (value > eps ? "up" : value < -eps ? "down" : "flat");

/** 받침에 맞춘 조사 — josa("소매판매", "은", "는") */
function josa(word: string, withFinal: string, withoutFinal: string): string {
  const hangul = [...word].reverse().find((ch) => ch >= "가" && ch <= "힣");
  if (!hangul) return withoutFinal;
  return (hangul.charCodeAt(0) - 0xac00) % 28 ? withFinal : withoutFinal;
}
const topic = (word: string) => `${word}${josa(word, "은", "는")}`;
const subject = (word: string) => `${word}${josa(word, "이", "가")}`;

type Words = {
  yoy: string;
  prev: string;
  unit: string;
  /** [추세]에서 견주는 평균의 길이 */
  trend: number;
  /** "같은 달" · "같은 분기" · "같은 주" */
  same: string;
  /** 견주는 지표 문장의 꼬리표 */
  compareTag: string;
  periodText: (p: string) => string;
  chartLabel: (p: string) => string;
};
const WORDS: Record<Mode, Words> = {
  weekly: {
    yoy: "YoY",
    prev: "전주",
    unit: "주",
    trend: 4,
    same: "같은 주",
    compareTag: "비교",
    // "12월 1주차" — 주 기준일(금요일)이 그 달의 몇째 주인지 (사용자 지시, 2026-12-22: "12/4주" 대신)
    periodText: (p) => `${Number(p.slice(5, 7))}월 ${Math.ceil(Number(p.slice(8, 10)) / 7)}주차`,
    chartLabel: (p) => `${Number(p.slice(5, 7))}/${Number(p.slice(8, 10))}`,
  },
  monthly: {
    yoy: "전년동월비",
    prev: "전월",
    unit: "개월",
    trend: 3,
    same: "같은 달",
    compareTag: "카드 비교",
    periodText: (p) => `${Number(p.slice(5, 7))}월`,
    chartLabel: (p) => `${p.slice(2, 4)}.${Number(p.slice(5, 7))}`,
  },
  quarterly: {
    yoy: "전년동기비",
    prev: "전분기",
    unit: "분기",
    trend: 3,
    same: "같은 분기",
    compareTag: "카드 비교",
    periodText: (p) => `${p.slice(5)}분기`,
    chartLabel: (p) => `${p.slice(2, 4)}.${p.slice(5)}Q`,
  },
};

/*
 * [배경] — 왜 늘고 줄었는지는 수치만으로 알 수 없어, 정부 발표·언론 보도에서 확인한 내용을 기간별로 적어 둔 파일을 붙인다
 * (사용자 지시, 2026-11-30: 상위·하위 문장이 같은 내용을 되풀이하지 않게, 등락의 이유를 찾아 넣는다).
 * 그 기간의 글이 없으면 아무것도 붙이지 않는다.
 */
type Commentary = {
  /** 주요 특징 맨 위의 총평 — 배경을 감안해 "어떤 이유로 소비가 어떻게 됐다"를 쓴 문장. {retail.total} 같은 열쇠는 그 기간의 전년동기비로 바뀐다 */
  overall?: string;
  key?: string[];
  sections?: Record<string, string[]>;
  sources?: BriefReference[];
  /**
   * 워드 보고서(주간)의 요약 상자 문장 — 원인을 확인해 쓴 줄만 적는다. 없는 줄은 수치에서 규칙으로 만든다.
   * card 는 "[카드소비]" 뒤의 흐름 한마디("증가세 둔화 지속"), 나머지는 한 줄 전체.
   * {열쇠} 는 그 지표의 최근 값, {열쇠:prev} 는 직전 값, {열쇠:pair} 는 "직전→최근" 으로 바뀐다(월간 열쇠는 월간환산·공식 통계, wk. 열쇠는 주간).
   */
  report?: { card?: string; food?: string; fashion?: string; official?: string };
};
const COMMENTARY = commentaryFile as unknown as Record<"weekly" | "monthly" | "quarterly", Record<string, Commentary> | undefined>;
/**
 * 배경 파일에 써 둔 총평 — 원인은 수치만으로 알 수 없어 사람이 확인해 쓴 문장을 쓴다 (사용자 지시, 2026-11-30:
 * "배경까지 감안해서, 어떠한 이유로 소비가 어떻게 되었다는 뉘앙스로"). 문장 속 {열쇠}는 그 기간의 값으로 바꾼다.
 * 그 기간의 글이 없거나 열쇠의 값을 못 찾으면 null — 부르는 쪽이 규칙으로 만든 총평을 쓴다.
 */
function authoredOverall(mode: Mode, period: string, get: (key: string) => Yoy): string | null {
  const template = COMMENTARY[mode]?.[period]?.overall;
  if (!template) return null;
  let missing = false;
  const text = template.replace(/\{([\w.]+)\}/g, (_, key: string) => {
    const at = get(key).find((x) => x.p === period);
    if (!at) missing = true;
    return at ? fmt(at.v) : "";
  });
  return missing ? null : text;
}

function applyCommentary(view: BriefView, mode: "weekly" | "monthly" | "quarterly", key: string): BriefView {
  const entry = COMMENTARY[mode]?.[key];
  // 워드 보고서 문장(report)만 써 둔 기간은 화면에 붙일 배경이 없다
  if (!entry || (!entry.overall && !entry.key?.length && !entry.sections)) return view;
  for (const section of view.sections) {
    const lines = entry.sections?.[section.id];
    if (lines?.length) section.background = lines;
  }
  // 주요 특징의 [배경]은 한 줄로 합친다 (사용자 지시, 2026-11-30) — 파일에는 문장별로 적혀 있다
  if (entry.key?.length) view.bullets.unshift({ tag: "배경", text: entry.key.join(" / "), tone: "flat" });
  view.references = entry.sources ?? [];
  view.notes = view.notes.map((note) =>
    note.replace(
      "원인 해석은 담지 않는다.",
      entry.overall
        ? "맨 위 총평의 원인 설명과 [배경] 줄만 정부 발표·언론 보도에서 확인한 내용이다(출처는 아래 참고 자료)."
        : "[배경] 줄만 정부 발표·언론 보도에서 확인한 내용이다(출처는 아래 참고 자료)."
    )
  );
  return view;
}

/**
 * 제목 아래 "자료 출처"에 모을 출처 — 블록마다 적던 출처에서 겹치는 것을 걸러 한 번씩만 (사용자 지시, 2026-12-01).
 * 한 블록이 출처 둘을 이어 적은 경우(소매판매 · 국민계정)는 낱개로 나눈다.
 * 줄표 뒤의 셈법 설명("— 52주 전 같은 주 대비")은 뗀다 — 어디 자료인지만 적는다.
 * 통계표 코드도 뗀다 — "ECOS 731Y001"은 "ECOS", "KOSIS DT_1KC2020"은 "KOSIS"까지만 (사용자 지시, 2026-12-01).
 */
function sourcesOf(sections: BriefSection[], extra: string[] = []): string[] {
  const known = [SRC_RETAIL, SRC_SERVICE, SRC_CARD, SRC_NA_TYPE, SRC_NA, SRC_CSI, SRC_WEEKLY_CARD];
  const out: string[] = [];
  const add = (text: string) => {
    // 받아 오는 길의 예비 경로("키가 없으면 ECOS …")도 뗀다 — 화면을 만드는 쪽의 사정이지 읽는 사람이 볼 출처가 아니다
    const name = text
      .split(" — ")[0]
      .replace(/ \(키가 없으면[^)]*\)/, "")
      .replace(/(ECOS|KOSIS)(?:(?: ·)? (?:DT_\w+|\d{3}Y\d{3}))+/g, "$1")
      .trim();
    if (name && !out.includes(name)) out.push(name);
  };
  for (const text of [...sections.flatMap((section) => section.blocks.map((block) => block.source)), ...extra]) {
    let rest = text;
    for (const item of known) {
      if (!rest.includes(item)) continue;
      add(item);
      rest = rest.replace(item, "");
    }
    add(rest.replace(/^[\s·]+|[\s·]+$/g, ""));
  }
  // 소매판매액지수와 서비스업생산지수는 출처가 같아(산업활동동향 · KOSIS) 한 줄로 합친다 (사용자 지시, 2026-12-01)
  const retailAt = out.findIndex((name) => name.includes("산업활동동향 소매판매액지수"));
  const serviceAt = out.findIndex((name) => name.includes("산업활동동향 서비스업생산지수"));
  if (retailAt >= 0 && serviceAt >= 0) {
    const first = Math.min(retailAt, serviceAt);
    out[first] = "국가데이터처 산업활동동향 소매판매액지수 · 서비스업생산지수(경상) · KOSIS";
    out.splice(Math.max(retailAt, serviceAt), 1);
  }
  return out;
}

/** 화면에 나가는 모든 문구 — 줄표 대신 쌍점(사용자 지시, 2026-11-30: "소비 여건 : 날씨·공휴일 · 물가 · 금융") */
function polish<T>(value: T): T {
  if (typeof value === "string") return value.replace(/ — /g, " : ").replace(/\): /g, ") : ") as unknown as T;
  if (Array.isArray(value)) return value.map((item) => polish(item)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = k === "url" ? v : polish(v);
    return out as T;
  }
  return value;
}

/** 직전 기간과 견준 움직임 — "증가폭 확대" 등 */
function moveOf(latest: number, previous: number): { text: string; tone: BriefTone } {
  const diff = latest - previous;
  if (latest > 0 && previous > 0) {
    if (diff > 0.3) return { text: "증가폭 확대", tone: "up" };
    if (diff < -0.3) return { text: "증가폭 축소", tone: "down" };
    return { text: "비슷한 증가세 유지", tone: "flat" };
  }
  if (latest > 0 && previous <= 0) return { text: "증가 전환", tone: "up" };
  if (latest <= 0 && previous > 0) return { text: latest === 0 ? "보합으로 둔화" : "감소 전환", tone: "down" };
  if (diff > 0.3) return { text: "감소폭 축소", tone: "up" };
  if (diff < -0.3) return { text: "감소폭 확대", tone: "down" };
  return { text: "비슷한 감소세 지속", tone: "flat" };
}

/** 끝에서부터 같은 부호가 이어진 기간 수 */
function streakOf(series: Yoy): { n: number; sign: 1 | -1 } | null {
  const last = series.at(-1);
  if (!last || last.v === 0) return null;
  const sign = last.v > 0 ? 1 : -1;
  let n = 0;
  for (let i = series.length - 1; i >= 0 && Math.sign(series[i].v) === sign; i -= 1) n += 1;
  return { n, sign };
}

/** 최근치가 최근 몇 기간 가운데 가장 높은지/낮은지 — 6기간 이상일 때만 */
function extremeOf(series: Yoy): { n: number; kind: "최고" | "최저" } | null {
  const last = series.at(-1);
  if (!last || series.length < 6) return null;
  let high = 1;
  let low = 1;
  for (let i = series.length - 2; i >= 0 && series[i].v < last.v; i -= 1) high += 1;
  for (let i = series.length - 2; i >= 0 && series[i].v > last.v; i -= 1) low += 1;
  const cap = Math.min(series.length, 60);
  if (high >= 6 && high >= low) return { n: Math.min(high, cap), kind: "최고" };
  if (low >= 6) return { n: Math.min(low, cap), kind: "최저" };
  return null;
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

type Ctx = {
  mode: Mode;
  words: Words;
  get: (key: string) => Yoy;
  provisional: Map<string, { p: string; weeks: number }>;
  /** 수준 지표(소비자심리지수 등) — 없으면 빈 배열 */
  level?: (key: string) => Level;
};

const fmtLevel = (value: number) => value.toFixed(1);
/** "103.1로" · "105.0으로" — 끝 숫자의 받침(영·삼·육)에 맞춘다 */
const levelRo = (value: number) => `${fmtLevel(value)}${/[036]$/.test(fmtLevel(value)) ? "으로" : "로"}`;
const fmtAbsPoint = (value: number) => `${Math.abs(value).toFixed(1)}p`;
const fmtPoint = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(1)}p`;

/** 소비자심리지수 블록 — 수준(100 기준)과 전기 대비 변화로 읽는다 */
function sentimentBlockOf(ctx: Ctx): BriefBlock | null {
  const level = ctx.level;
  if (!level) return null;
  const { words } = ctx;
  const ccsi = level("csi.ccsi");
  if (ccsi.length < 2) return null;
  const latest = ccsi.at(-1)!;
  const previous = ccsi.at(-2)!;
  const diff = latest.v - previous.v;
  const period = words.periodText(latest.p);
  const insights: BriefInsight[] = [];

  // 연속 상승·하락, 최근 몇 기간來 최고·최저
  let run = 1;
  for (let i = ccsi.length - 2; i > 0 && Math.sign(ccsi[i].v - ccsi[i - 1].v) === Math.sign(diff) && diff !== 0; i -= 1) run += 1;
  const asYoy: Yoy = ccsi;
  const extreme = extremeOf(asYoy);
  let flow = `소비자심리지수는 ${period} ${levelRo(latest.v)} ${words.prev}(${fmtLevel(previous.v)})보다 ${
    Math.abs(diff) < 0.05 ? "보합" : `${fmtAbsPoint(diff)} ${diff > 0 ? "상승" : "하락"}`
  }, 기준선 100을 ${latest.v >= 100 ? "상회(낙관 우세)" : "하회(비관 우세)"}`;
  if (run >= 3) flow += `, ${run}${words.unit} 연속 ${diff > 0 ? "상승" : "하락"}`;
  if (extreme) flow += ` — 최근 ${extreme.n}${words.unit}來 ${extreme.kind}`;
  insights.push({ tag: "최근 흐름", text: flow, tone: toneOf(diff) });

  if (ccsi.length >= 6) {
    const recent = mean(ccsi.slice(-3).map((x) => x.v));
    const before = mean(ccsi.slice(-6, -3).map((x) => x.v));
    const gap = recent - before;
    insights.push({
      tag: "추세",
      text:
        Math.abs(gap) < 0.5
          ? `최근 3${words.unit} 평균 ${levelRo(recent)} 직전 3${words.unit}(${fmtLevel(before)})와 비슷해 횡보`
          : `최근 3${words.unit} 평균 ${levelRo(recent)} 직전 3${words.unit}(${fmtLevel(before)})보다 ${fmtAbsPoint(gap)} ${gap > 0 ? "높아 개선 흐름" : "낮아 악화 흐름"}`,
      tone: Math.abs(gap) < 0.5 ? "flat" : gap > 0 ? "up" : "down",
    });
  }

  // 구성 지수 — 생활형편 · 가계수입전망 · 소비지출전망
  const parts = ["csi.spend", "csi.living", "csi.income"]
    .map((key) => ({ key, series: level(key) }))
    .filter((item) => item.series.length >= 2 && item.series.at(-1)!.p === latest.p)
    .map((item) => ({ name: nameOf(item.key).replace(/CSI$/, ""), at: item.series.at(-1)!.v, change: item.series.at(-1)!.v - item.series.at(-2)!.v }));
  if (parts.length) {
    insights.push({
      tag: "구성 지수",
      text: parts.map((part) => `${part.name} ${fmtLevel(part.at)}(${fmtPoint(part.change)})`).join(", "),
      tone: "flat",
    });
  }

  // 품목별 지출전망 가운데 가장 높은 것·낮은 것
  const outlooks = ["csi.durables", "csi.clothing", "csi.dining", "csi.travel", "csi.culture"]
    .map((key) => ({ key, series: level(key) }))
    .filter((item) => item.series.length >= 2 && item.series.at(-1)!.p === latest.p)
    .map((item) => ({ name: nameOf(item.key).replace(/ 지출전망CSI$/, ""), at: item.series.at(-1)!.v, change: item.series.at(-1)!.v - item.series.at(-2)!.v }))
    .sort((a, b) => b.at - a.at);
  if (outlooks.length >= 2) {
    const top = outlooks[0];
    const bottom = outlooks.at(-1)!;
    insights.push({
      tag: "품목별 지출전망",
      text: `${subject(top.name)} ${fmtLevel(top.at)}(${fmtPoint(top.change)})로 최고, ${subject(bottom.name)} ${fmtLevel(bottom.at)}(${fmtPoint(bottom.change)})로 최저`,
      tone: "flat",
    });
  }

  // 공식 소비 통계보다 앞선 기간까지 나와 있으면 알린다
  const retail = ctx.get("retail.total").at(-1);
  if (retail && latest.p > retail.p) {
    insights.push({
      tag: "선행성",
      text: `소매판매·서비스업생산은 ${words.periodText(retail.p)}까지 나왔고 심리는 ${period}까지 — ${words.periodText(retail.p)} 이후 심리는 ${
        latest.v > (ccsi.find((x) => x.p === retail.p)?.v ?? latest.v) ? "더 높아진" : latest.v < (ccsi.find((x) => x.p === retail.p)?.v ?? latest.v) ? "더 낮아진" : "같은"
      } 수준`,
      tone: "flat",
    });
  }

  const count = ctx.mode === "quarterly" ? 9 : 13;
  const periods = ccsi.slice(-count).map((x) => x.p);
  const valuesOf = (key: string) => {
    const byP = new Map(level(key).map((x) => [x.p, x.v]));
    return periods.map((p) => (byP.has(p) ? Number((byP.get(p)! - 100).toFixed(1)) : null));
  };
  const spend = level("csi.spend").at(-1);
  const metrics: BriefMetric[] = [
    { label: `소비자심리지수 · ${period}`, value: fmtLevel(latest.v), sub: `${words.prev}比 ${fmtPoint(diff)}`, tone: toneOf(diff) },
    ...(spend && level("csi.spend").length >= 2
      ? [
          {
            label: `소비지출전망CSI · ${words.periodText(spend.p)}`,
            value: fmtLevel(spend.v),
            sub: `${words.prev}比 ${fmtPoint(spend.v - level("csi.spend").at(-2)!.v)}`,
            tone: toneOf(spend.v - level("csi.spend").at(-2)!.v),
          },
        ]
      : []),
  ];
  return {
    title: "소비심리 — 소비자심리지수",
    source: SRC_CSI,
    metrics,
    insights,
    chart: {
      unit: "기준선 100 대비, p",
      periods: periods.map(words.chartLabel),
      bar: { label: "소비자심리지수 − 100", values: valuesOf("csi.ccsi") },
      lines: [{ label: "소비지출전망CSI − 100", values: valuesOf("csi.spend") }],
    },
  };
}

function blockOf(spec: BlockSpec, ctx: Ctx, full = false): BriefBlock | null {
  const { words, get } = ctx;
  const primary = get(spec.primary);
  if (primary.length < 2) return null;
  const name = nameOf(spec.primary);
  const latest = primary.at(-1)!;
  const previous = primary.at(-2)!;
  const move = moveOf(latest.v, previous.v);
  const period = words.periodText(latest.p);
  const provisional = ctx.provisional.get(spec.primary);
  const provisionalNote = provisional && provisional.p === latest.p ? `(${provisional.weeks}주 잠정)` : "";

  const insights: BriefInsight[] = [];

  // [최근 흐름]
  {
    const streak = streakOf(primary);
    const extreme = provisionalNote ? null : extremeOf(primary);
    const extras: string[] = [];
    if (streak && streak.n >= 3) extras.push(`${streak.n}${words.unit} 연속 ${streak.sign > 0 ? "증가" : "감소"}`);
    if (extreme) extras.push(`최근 ${extreme.n}${words.unit}來 ${extreme.kind}`);
    // 구간 요약(⇨)에 든 블록은 수치·방향을 되풀이하지 않는다. 요약에 들지 않은 블록(full)과 잠정치는 수치까지 적는다
    if (full || provisionalNote) {
      extras.unshift(`${topic(name)} ${period} ${words.yoy} ${fmt(latest.v)}${provisionalNote}로 ${words.prev}(${fmt(previous.v)}) 대비 ${move.text}`);
    }
    if (extras.length) insights.push({ tag: "최근 흐름", text: extras.join(", "), tone: move.tone });
  }

  // [추세] 최근 3기간 평균과 직전 3기간 평균
  if (primary.length >= words.trend * 2) {
    const n = words.trend;
    const recent = mean(primary.slice(-n).map((x) => x.v));
    const before = mean(primary.slice(-n * 2, -n).map((x) => x.v));
    const diff = recent - before;
    const text =
      Math.abs(diff) < 0.5
        ? `최근 ${n}${words.unit} 평균 ${fmt(recent)}로 직전 ${n}${words.unit}(${fmt(before)})와 비슷해 횡보`
        : `최근 ${n}${words.unit} 평균 ${fmt(recent)}로 직전 ${n}${words.unit}(${fmt(before)})보다 ${fmtGap(diff)} ${diff > 0 ? "높아 개선 흐름" : "낮아 둔화 흐름"}`;
    insights.push({ tag: "추세", text, tone: Math.abs(diff) < 0.5 ? "flat" : diff > 0 ? "up" : "down" });
  }

  // [가격 효과] 경상(금액)과 불변(물량)의 차
  if (spec.real) {
    const real = get(spec.real).find((x) => x.p === latest.p);
    if (real) {
      const gap = latest.v - real.v;
      let text = `불변(물량) 기준은 ${fmt(real.v)}로 경상과 ${fmtGap(gap)} 차`;
      if (latest.v > 0 && real.v <= 0) text += " — 금액은 늘었지만 물량은 줄어 가격 상승분이 증가를 설명";
      else if (latest.v <= 0 && real.v < latest.v) text += " — 물량 감소가 금액 감소보다 커 가격은 오른 상태";
      else if (gap >= 1.5) text += ` — 증가분 가운데 약 ${fmtGap(gap)}는 가격 상승 몫`;
      else if (gap <= -1.0) text += " — 가격 하락에도 물량이 늘어난 모습";
      else text += " — 가격 영향은 미미, 물량 동반 변동";
      // 견줌 문장은 방향 화살표를 붙이지 않는다(tone flat) — 화살표는 흐름을 말하는 문장에만
      insights.push({ tag: "가격 효과", text, tone: "flat" });
    }
  }

  // [세부] 하위 항목의 강약
  const details = (spec.details ?? [])
    .map((key) => ({ key, name: nameOf(key), series: get(key) }))
    .filter((item) => item.series.length >= 2);
  if (details.length >= 2) {
    const ranked = details.map((item) => ({ name: item.name, at: item.series.at(-1)! })).sort((a, b) => b.at.v - a.at.v);
    const top = ranked[0];
    const bottom = ranked.at(-1)!;
    insights.push({
      tag: "세부",
      text: `${subject(top.name)} ${fmt(top.at.v)}로 최고, ${subject(bottom.name)} ${fmt(bottom.at.v)}로 최저(${words.periodText(top.at.p)} 기준)`,
      tone: "flat",
    });
  } else if (details.length === 1) {
    const item = details[0];
    const at = item.series.at(-1)!;
    const before = item.series.at(-2)!;
    insights.push({
      tag: "세부",
      text: `${topic(item.name)} ${words.periodText(at.p)} ${fmt(at.v)}로 ${words.prev}(${fmt(before.v)})보다 ${moveOf(at.v, before.v).text}`,
      tone: moveOf(at.v, before.v).tone,
    });
  }

  // [규모] 극장 관객수는 증감률만으로는 감이 안 온다 — 관객 수와 매출액의 크기를 함께 적는다
  if (spec.primary === "wk.cinema.total" && ctx.level) {
    const admissions = ctx.level("wk.cinema.total").find((x) => x.p === latest.p);
    const sales = ctx.level("wk.cinema.sales").find((x) => x.p === latest.p);
    if (admissions) {
      insights.push({
        tag: "규모",
        text: `${period} 극장 관객은 ${Math.round(admissions.v / 10_000).toLocaleString("ko-KR")}만 명${sales ? `, 매출액 ${Math.round(sales.v / 100_000_000).toLocaleString("ko-KR")}억원` : ""} (7일 합계)`,
        tone: "flat",
      });
    }
  }
  if (spec.primary === "cinema.total" && ctx.level) {
    const perPeriod = ctx.mode === "quarterly" ? 3 : 1; // 분기 수준은 월 평균으로 들어 있다
    const admissions = ctx.level("cinema.total").find((x) => x.p === latest.p);
    const sales = ctx.level("cinema.sales").find((x) => x.p === latest.p);
    const korean = ctx.level("cinema.korean").find((x) => x.p === latest.p);
    if (admissions) {
      const total = admissions.v * perPeriod;
      let text = `${period} 극장 관객은 ${Math.round(total / 10_000).toLocaleString("ko-KR")}만 명`;
      if (sales) text += `, 매출액 ${Math.round((sales.v * perPeriod) / 100_000_000).toLocaleString("ko-KR")}억원`;
      if (korean) text += ` — 한국영화 비중 ${((korean.v / admissions.v) * 100).toFixed(0)}%`;
      insights.push({ tag: "규모", text, tone: "flat" });
    }
  }

  // [지출전망] 같은 분야의 지출전망 CSI (수준 지표)
  if (spec.csi && ctx.level) {
    const csi = ctx.level(spec.csi);
    if (csi.length >= 2) {
      const at = csi.at(-1)!;
      const change = at.v - csi.at(-2)!.v;
      insights.push({
        tag: "지출전망",
        text: `${nameOf(spec.csi)}는 ${words.periodText(at.p)} ${levelRo(at.v)} ${words.prev}보다 ${Math.abs(change) < 0.05 ? "보합" : `${fmtAbsPoint(change)} ${change > 0 ? "상승" : "하락"}`} — 기준선 100 ${at.v >= 100 ? "상회" : "하회"}`,
        tone: toneOf(change),
      });
    }
  }

  // [카드] 같은 분야 카드 지표 — 같은 기간의 차, 그리고 공식 통계보다 앞선 기간의 속보
  if (spec.card && spec.card !== spec.primary) {
    const card = get(spec.card);
    const cardName = nameOf(spec.card);
    const same = card.find((x) => x.p === latest.p);
    if (same) {
      const gap = same.v - latest.v;
      insights.push({
        tag: words.compareTag,
        text: `${words.same} ${topic(cardName)} ${fmt(same.v)}로 ${name}보다 ${fmtGap(gap)} ${gap >= 0 ? "상회" : "하회"}${
          Math.sign(same.v) !== Math.sign(latest.v) && same.v !== 0 && latest.v !== 0 ? " — 방향 상이" : ""
        }`,
        tone: "flat",
      });
    }
    const ahead = card.filter((x) => x.p > latest.p);
    if (ahead.length) {
      const next = ahead.at(-1)!;
      const base = card.filter((x) => x.p < next.p).at(-1);
      const cardProvisional = ctx.provisional.get(spec.card);
      const tag = cardProvisional && cardProvisional.p === next.p ? `(${cardProvisional.weeks}주 잠정)` : "";
      if (base) {
        const nextMove = moveOf(next.v, base.v);
        insights.push({
          tag: "카드 속보",
          text: `공식 통계가 나오기 전인 ${words.periodText(next.p)} ${topic(cardName)} ${fmt(next.v)}${tag}로 ${words.periodText(base.p)}(${fmt(base.v)})보다 ${nextMove.text}`,
          tone: nextMove.tone,
        });
      }
    }
  }

  // 수치 칸 — 주 지표 + 선·세부 항목(최대 4칸)
  const metricKeys = spec.metricOrder ?? [spec.primary, ...new Set([...(spec.real ? [spec.real] : []), ...(spec.details ?? []), ...(spec.lines ?? [])])].slice(0, 4);
  const metrics: BriefMetric[] = [];
  // 공식 통계(소매판매·서비스업생산)가 나온 마지막 기간 — 브리핑이 다루는 기간
  const official = (get("retail.total").at(-1) ?? get("service.total").at(-1))?.p;
  for (const key of metricKeys) {
    const series = get(key);
    const at = series.at(-1);
    if (!at) continue;
    if (spec.bothPeriods && official && at.p > official) {
      const index = series.findIndex((x) => x.p === official);
      if (index >= 0) {
        const base = series[index];
        const earlier = series[index - 1];
        metrics.push({
          label: `${labelOf(key)} · ${words.periodText(base.p)}`,
          value: fmt(base.v),
          sub: earlier ? `${words.prev} ${fmt(earlier.v)}` : undefined,
          tone: toneOf(base.v),
        });
      }
    }
    const before = series.at(-2);
    const mark = ctx.provisional.get(key)?.p === at.p ? " 잠정" : "";
    metrics.push({
      label: `${labelOf(key)} · ${words.periodText(at.p)}${mark}`,
      value: fmt(at.v),
      sub: before ? `${words.prev} ${fmt(before.v)}` : undefined,
      tone: toneOf(at.v),
    });
  }

  return { title: spec.title, source: spec.source, metrics, insights, chart: chartOf(spec, ctx) };
}

/*
 * 그래프의 사건 표시 — 명절(설·추석)과 지원금·소비쿠폰 지급 (사용자 지시, 2026-11-30). 나우캐스트 포털이 주석으로 다는 사건 목록을 쓴다.
 * 값이 전년동기비라서 1년 전의 사건도 영향을 준다(기저) — 올해 사건은 진하게, 1년 전 같은 때의 사건은 "전년 …"으로 옅게 표시한다.
 * 추석이 작년엔 10월, 올해는 9월이면 9월은 높게 10월은 낮게 나오는 것이 이 표시로 읽힌다.
 */
let chartEvents: NowcastEvent[] = [];
const EVENT_TYPES = new Set(["02", "04"]);

function periodOfDate(date: string, mode: Mode, periods: string[]): number {
  if (mode === "weekly") {
    // 주 기준일(금요일)까지 7일이 한 주
    return periods.findIndex((p) => date <= p && date > new Date(Date.parse(`${p}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10));
  }
  const key = mode === "monthly" ? date.slice(0, 7) : quarterOf(date.slice(0, 7));
  return periods.indexOf(key);
}

function eventsFor(periods: string[], mode: Mode): NonNullable<BriefChart["events"]> {
  const out: NonNullable<BriefChart["events"]> = [];
  const shortName = (name: string) =>
    name
      .replace(/\d{4}년?\s*/g, "")
      .replace(/\s*지급$/, "")
      .trim();
  const shiftYear = (date: string) =>
    mode === "weekly" ? new Date(Date.parse(`${date}T00:00:00Z`) + 364 * 86_400_000).toISOString().slice(0, 10) : `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;
  for (const event of chartEvents) {
    if (!EVENT_TYPES.has(event.type)) continue;
    const name = shortName(event.name);
    const now = periodOfDate(event.start, mode, periods);
    if (now >= 0) out.push({ index: now, label: name });
    const past = periodOfDate(shiftYear(event.start), mode, periods);
    if (past >= 0) out.push({ index: past, label: `전년 ${name}`, past: true });
  }
  // 같은 기간에 올해 사건과 1년 전의 같은 사건이 함께 들면(분기 화면의 설·추석) 기저 차이가 없으니 "전년 …"은 뺀다
  const current = new Set(out.filter((event) => !event.past).map((event) => `${event.index}:${event.label}`));
  return out.filter((event) => !event.past || !current.has(`${event.index}:${event.label.replace(/^전년 /, "")}`)).sort((a, b) => a.index - b.index);
}

function chartOf(spec: BlockSpec, ctx: Ctx, plain = false): BriefChart {
  const { words, get } = ctx;
  const count = ctx.mode === "quarterly" ? 9 : 13;
  const keys = [spec.primary, ...(spec.lines ?? [])];
  const all = [...new Set(keys.flatMap((key) => get(key).map((x) => x.p)))].sort();
  const periods = all.slice(-count);
  const valuesOf = (key: string) => {
    const byP = new Map(get(key).map((x) => [x.p, x.v]));
    return periods.map((p) => byP.get(p) ?? null);
  };
  const provisional = keys.map((key) => ctx.provisional.get(key)).find((item) => item && item.p === periods.at(-1));
  // 같은 지표의 경상과 불변을 함께 그리는 차트 — 둘 다 선으로 그려 추이를 견주기 쉽게 하고, 범례에 "(경상)"·"(불변)"을 밝힌다 (사용자 지시, 2026-11-30)
  const withReal = Boolean(spec.real && (spec.lines ?? []).includes(spec.real) && get(spec.real).length);
  // 범례 — 경상·불변·카드를 밝힌 이름. 주간 브리핑의 월간환산 차트는 범례를 따로 붙이므로 이름 그대로(plain)
  const label = plain ? nameOf : labelOf;
  // 카드 실적과 공식 통계(소매판매·서비스업생산)를 함께 그리는 차트는 모두 선 (사용자 지시, 2026-12-01 — 카드 막대 안을 거쳐 최종 결정).
  // 공식 통계를 첫 계열(bar)로 둔다: 화면이 첫 계열이 끝난 뒤의 구간을 점선으로 그리므로, 공식 통계가 아직 없는 달의 카드 선이 점선이 된다.
  // 주간 브리핑의 월간환산 차트(plain)는 따로 다룬다.
  const cardKey = plain ? undefined : keys.find((key) => key.startsWith("card.") && get(key).length);
  const officialKey = cardKey ? keys.find((key) => key !== cardKey && get(key).length) : undefined;
  const barKey = officialKey ?? spec.primary;
  const lineKeys = keys.filter((key) => key !== barKey && get(key).length);
  return {
    unit: "%, YoY",
    periods: periods.map(words.chartLabel),
    ...(withReal || cardKey ? { allLines: true } : {}),
    ...(cardKey ? { cardMuted: true } : {}),
    bar: { label: label(barKey), values: valuesOf(barKey) },
    lines: lineKeys.map((key) => ({ label: label(key), values: valuesOf(key) })),
    events: eventsFor(periods, ctx.mode),
    ...(provisional ? { provisional: `${words.periodText(provisional.p)} 카드 지표는 ${provisional.weeks}주치 잠정(52주 전 같은 주 대비)` } : {}),
  };
}

function sectionOf(spec: SectionSpec, ctx: Ctx): BriefSection | null {
  const blocks = spec.blocks.map((block, index) => ({ spec: block, built: blockOf(block, ctx, index >= 4) })).filter((x) => x.built !== null);
  if (!blocks.length) return null;
  const parts = blocks.slice(0, 4).map(({ spec: block }) => {
    const series = ctx.get(block.primary);
    const latest = series.at(-1)!;
    const previous = series.at(-2)!;
    // 주간의 식품·패션·여가는 제목에 "(카드 기준)"을 적었으므로 요약 줄에서는 "카드 · " 꼬리표를 뗀다 (사용자 지시, 2026-11-30)
    const name = ctx.mode === "weekly" && spec.id !== "total" ? nameOf(block.primary).replace(/\(카드\)$/, "") : nameOf(block.primary);
    return { name, latest, move: moveOf(latest.v, previous.v) };
  });
  const signs = new Set(parts.map((part) => Math.sign(part.latest.v)));
  const verdict = signs.size > 1 ? "지표별로 엇갈린 흐름" : parts[0].latest.v > 0 ? "전반적으로 증가세" : parts[0].latest.v < 0 ? "전반적으로 부진" : "보합";
  // 기준 기간이 다른 지표(공식 통계보다 한 달 빠른 극장 관객수 등)는 그 기간을 밝힌다
  const basePeriod = parts[0].latest.p;
  const summary = `${parts
    .map((part) => `${part.name} ${fmt(part.latest.v)}(${part.latest.p === basePeriod ? "" : `${ctx.words.periodText(part.latest.p)}, `}${part.move.text})`)
    .join(", ")} — ${verdict}`;
  return {
    id: spec.id,
    title: spec.title,
    summary,
    tone: toneOf(parts[0].latest.v),
    blocks: blocks.map((x) => x.built!) as BriefBlock[],
    ...(spec.layout ? { layout: spec.layout } : {}),
  };
}

function kpiOf(key: string, ctx: Ctx, source: string, definition: string): BriefKpi | null {
  const provisionalAt = ctx.provisional.get(key)?.p;
  const series = ctx.get(key).filter((x) => x.p !== provisionalAt);
  const latest = series.at(-1);
  if (!latest) return null;
  const tail = series.slice(-6);
  const mark = "";
  return {
    label: nameOf(key),
    value: fmt(latest.v),
    caption: `${ctx.words.periodText(latest.p)} · ${ctx.words.yoy}${mark}`,
    tone: toneOf(latest.v),
    periods: tail.map((x) => ctx.words.chartLabel(x.p)),
    values: tail.map((x) => x.v),
    source,
    definition,
  };
}

function otherRowOf(item: { group: string; key: string }, ctx: Ctx): BriefOtherRow | null {
  const series = ctx.get(item.key);
  const latest = series.at(-1);
  if (!latest) return null;
  const previous = series.at(-2);
  const move = previous ? moveOf(latest.v, previous.v) : null;
  const streak = streakOf(series);
  const extreme = extremeOf(series);
  const comment = [
    move?.text,
    streak && streak.n >= 3 ? `${streak.n}${ctx.words.unit} 연속 ${streak.sign > 0 ? "증가" : "감소"}` : null,
    extreme ? `${extreme.n}${ctx.words.unit}來 ${extreme.kind}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const avg = (n: number) => (series.length >= n ? Number(mean(series.slice(-n).map((x) => x.v)).toFixed(1)) : null);
  return {
    group: item.group,
    label: nameOf(item.key).replace(/\((카드|가맹점)\)$/, ""),
    period: ctx.words.periodText(latest.p),
    latest: latest.v,
    previous: previous?.v ?? null,
    avg3: avg(3),
    avg12: avg(ctx.mode === "monthly" ? 12 : ctx.mode === "quarterly" ? 4 : 13),
    spark: series.slice(-13).map((x) => x.v),
    comment,
    tone: move?.tone ?? "flat",
  };
}

function viewOf(
  mode: Mode,
  series: Record<string, Yoy>,
  provisional: Map<string, { p: string; weeks: number }>,
  extraNotes: string[],
  levels: Record<string, Level> = {}
): BriefView | null {
  const words = WORDS[mode];
  const ctx: Ctx = { mode, words, get: (key) => series[key] ?? [], provisional, level: (key) => levels[key] ?? [] };
  const builtSections = sections(mode)
    .map((spec) => sectionOf(spec, ctx))
    .filter((section): section is BriefSection => section !== null);
  if (!builtSections.length) return null;
  const sentiment = sentimentBlockOf(ctx);
  const totalSection = builtSections.find((section) => section.id === "total");
  if (sentiment && totalSection) totalSection.blocks.push(sentiment);
  // 소비 여건 — 전체 구간 바로 뒤에
  const contextAnchor = (ctx.get("retail.total").at(-1) ?? ctx.get("service.total").at(-1) ?? ctx.get("card.total").at(-1))?.p;
  const periodContext = contextAnchor ? periodContextSectionOf(ctx, contextAnchor) : null;
  if (periodContext) builtSections.splice(totalSection ? 1 : 0, 0, periodContext.section);

  const retail = ctx.get("retail.total");
  const service = ctx.get("service.total");
  const anchor = retail.at(-1) ?? service.at(-1) ?? ctx.get("card.total").at(-1);
  if (!anchor) return null;
  const period = words.periodText(anchor.p);
  const year = anchor.p.slice(0, 4);

  // 핵심 메시지
  const ranked = CATEGORY_REP.map((item) => ({ ...item, series: ctx.get(item.key) }))
    .filter((item) => item.series.length >= 2)
    .map((item) => ({ label: item.label, latest: item.series.at(-1)!, previous: item.series.at(-2)! }))
    .sort((a, b) => b.latest.v - a.latest.v);
  const strong = ranked.slice(0, 2);
  const weak = ranked.slice(-2).reverse();
  const r = retail.at(-1);
  const s = service.at(-1);
  let headline = `${period} 소비`;
  if (r && s) {
    const both = r.v > 0 && s.v > 0 ? "모두 증가" : r.v < 0 && s.v < 0 ? "모두 감소" : "엇갈린 흐름";
    headline += `는 재화(소매판매 ${fmt(r.v)})·서비스(서비스업생산 ${fmt(s.v)}) ${both}`;
  } else if (r) headline += `는 소매판매 ${fmt(r.v)}`;
  else if (s) headline += `는 서비스업생산 ${fmt(s.v)}`;
  if (strong.length && weak.length && strong[0].label !== weak[0].label) {
    headline += `, 분야별로는 ${strong.map((x) => `${x.label} ${fmt(x.latest.v)}`).join("·")} ${strong[0].latest.v > 0 ? "강세" : "상대적 양호"}, ${weak
      .map((x) => `${x.label} ${fmt(x.latest.v)}`)
      .join("·")} ${strong[0].latest.v > 0 ? "약세" : "부진"}`;
  }

  const bullets: BriefInsight[] = [];
  /*
   * 총평 — 그 기간의 소비가 어땠는지 한 문장 (사용자 지시, 2026-11-30). 국가데이터처의 소매판매액지수·서비스업생산지수(모두 경상)로 쓰고 카드 지표는 넣지 않는다.
   * 배경 파일에 써 둔 문장("어떤 이유로 소비가 어떻다")이 있으면 그것을, 없으면 재화·서비스 소비의 직전 기간 대비 움직임을 그대로 적는다.
   * "신호 우세·혼재" 같은 판정은 쓰지 않는다 — 신호가 혼재하지 않는 때는 거의 없어 평가가 되지 못한다(사용자 지적, 2026-11-30).
   * 몇 개가 오르고 내렸다는 등락 개수도 적지 않는다. 여건 수치는 개조식 줄로 내린다.
   */
  let overall: string | null = null;
  if (r || s) {
    const moveText = (list: Yoy) => (list.length >= 2 ? moveOf(list.at(-1)!.v, list.at(-2)!.v).text : list.at(-1)!.v >= 0 ? "증가" : "감소");
    const authored = authoredOverall(mode, anchor.p, ctx.get);
    if (authored) overall = authored;
    else if (r && s) {
      const goods = moveText(retail);
      const services = moveText(service);
      overall =
        goods === services
          ? `${period} 재화·서비스 소비 모두 ${goods}(소매판매 ${fmt(r.v)}·서비스업생산 ${fmt(s.v)})`
          : `${period} 재화 소비는 ${goods}(소매판매 ${fmt(r.v)}), 서비스 소비는 ${services}(서비스업생산 ${fmt(s.v)})`;
    } else if (r) overall = `${period} 재화 소비는 ${moveText(retail)}(소매판매 ${fmt(r.v)})`;
    else if (s) overall = `${period} 서비스 소비는 ${moveText(service)}(서비스업생산 ${fmt(s.v)})`;
    if (periodContext) bullets.push(periodContext.bullet);
  }
  if (strong.length) {
    bullets.push({
      tag: "강세 분야",
      text: strong.map((x) => `${x.label} ${fmt(x.latest.v)}(${moveOf(x.latest.v, x.previous.v).text})`).join(", "),
      tone: toneOf(strong[0].latest.v),
    });
  }
  if (weak.length) {
    bullets.push({
      tag: "약세 분야",
      text: weak.map((x) => `${x.label} ${fmt(x.latest.v)}(${moveOf(x.latest.v, x.previous.v).text})`).join(", "),
      tone: toneOf(weak[0].latest.v),
    });
  }
  const card = ctx.get("card.total");
  const cardAhead = card.filter((x) => x.p > anchor.p).at(-1);
  if (cardAhead) {
    const base = card.filter((x) => x.p < cardAhead.p).at(-1);
    const mark = provisional.get("card.total")?.p === cardAhead.p ? `(${provisional.get("card.total")!.weeks}주 잠정)` : "";
    if (base) {
      bullets.push({
        // 꼬리표는 "11월 전망(신용카드 기준)" 꼴 (사용자 지시, 2026-12-01: "카드 속보"를 바꿨다)
        tag: `${words.periodText(cardAhead.p)} 전망(신용카드 기준)`,
        text: `카드 이용금액은 ${fmt(cardAhead.v)}${mark}로 ${words.periodText(base.p)}(${fmt(base.v)})보다 ${moveOf(cardAhead.v, base.v).text}`,
        tone: moveOf(cardAhead.v, base.v).tone,
      });
    }
  }


  const kpis = [
    kpiOf("retail.total", ctx, "국가데이터처 · ECOS 901Y100", "소매판매액지수 총지수(경상, 2020=100)의 전년동기대비"),
    kpiOf("service.total", ctx, "국가데이터처 · ECOS 901Y038", "서비스업생산지수 총지수(경상, 2020=100)의 전년동기대비"),
    kpiOf("card.total", ctx, "국가데이터처 나우캐스트(신한카드)", "신용카드 이용금액 주간 지수(2020.1=100)를 월·분기로 평균한 값의 전년동기대비"),
    ...(mode === "quarterly" ? [kpiOf("na.private", ctx, "한국은행 국민계정 · ECOS 200Y109", "민간 최종소비지출(원계열, 명목)의 전년동기대비 — 명목은 실질 속보보다 한 분기 늦게 나온다")] : []),
  ].filter((kpi): kpi is BriefKpi => kpi !== null);
  const ccsi = levels["csi.ccsi"] ?? [];
  if (ccsi.length >= 2) {
    const at = ccsi.at(-1)!;
    const change = at.v - ccsi.at(-2)!.v;
    const tail = ccsi.slice(-6);
    kpis.push({
      label: "소비자심리지수",
      value: fmtLevel(at.v),
      caption: `${words.periodText(at.p)} · ${words.prev}比 ${fmtPoint(change)}`,
      tone: toneOf(change),
      periods: tail.map((x) => words.chartLabel(x.p)),
      values: tail.map((x) => Number((x.v - 100).toFixed(1))),
      source: "한국은행 소비자동향조사 · ECOS 511Y002",
      definition: "100 = 장기평균. 막대는 기준선 100 대비 차(p)",
    });
    const tone = toneOf(change);
    const anchorCcsi = ccsi.find((x) => x.p === anchor.p);
    bullets.push({
      tag: "소비심리",
      // 브리핑이 다루는 기간의 값도 함께 적는다 — 10월 브리핑이면 10월과 11월 (사용자 지시, 2026-12-01)
      text: `소비자심리지수는 ${anchorCcsi && anchorCcsi.p < at.p ? `${words.periodText(anchorCcsi.p)} ${fmtLevel(anchorCcsi.v)}, ` : ""}${words.periodText(at.p)} ${levelRo(at.v)} ${words.prev}보다 ${Math.abs(change) < 0.05 ? "보합" : `${fmtAbsPoint(change)} ${change > 0 ? "상승" : "하락"}`}, 기준선 100 ${at.v >= 100 ? "상회" : "하회"}`,
      tone,
    });
  }

  return applyCommentary({
    periodLabel: mode === "monthly" ? `${year}년 ${period}` : `${year}년 ${period}`,
    basis:
      mode === "monthly"
        ? "전년동월비 · 모두 명목(경상) 기준 — 소매판매·서비스업생산은 경상지수, 카드는 주간 지수의 월평균"
        : "전년동기비 · 모두 명목(경상) 기준 — 소매판매·서비스업생산·카드는 월 지수의 분기 평균, 민간소비·가계 지출은 국민계정 명목",
    headline: overall ?? headline,
    bullets,
    kpis,
    sections: builtSections,
    others: OTHERS.map((item) => otherRowOf(item, ctx)).filter((row): row is BriefOtherRow => row !== null),
    sources: sourcesOf(builtSections, [SRC_CSI]),
    notes: [
      "문장은 수치에서 규칙으로 뽑은 사실 요약이다 — 직전 대비 방향, 연속 증감, 최근 몇 기간來 최고·최저, 3기간 평균의 흐름, 카드와 공식 통계의 차, 경상과 불변의 차. 원인 해석은 담지 않는다.",
      "맨 위 총평은 배경을 확인해 써 둔 기간에는 이유를 담은 문장이, 아직 써 두지 않은 기간에는 소매판매·서비스업생산(모두 경상)의 직전 기간 대비 움직임만 적은 문장이 나온다.",
      "카드 이용금액은 신한카드 한 곳의 자료라 전체 카드 소비와 수준이 다를 수 있다. 덜 찬 달은 그 달에 든 주들을 52주 전 같은 주들과 견준 잠정치다.",
      ...extraNotes,
    ],
  }, mode, anchor.p);
}

/** 주간 점 → 계열(값은 이미 52주 전 대비 %)과 4주 이동평균 */
function weeklySeriesOf(points: Point[]): { raw: Yoy; ma4: Yoy } {
  // 월말 날짜만 오는 계열(포털이 월간으로만 주는 업종)은 주간 브리핑에서 뺀다
  if (points.length > 1 && points.every((point) => Number(point.date.slice(8, 10)) >= 28)) return { raw: [], ma4: [] };
  const raw: Yoy = points.map((point) => ({ p: point.date, v: Number(point.value.toFixed(1)) }));
  const ma4: Yoy = raw.map((item, index) => (index < 3 ? null : { p: item.p, v: Number(mean(raw.slice(index - 3, index + 1).map((x) => x.v)).toFixed(1)) })).filter((x): x is { p: string; v: number } => x !== null);
  return { raw, ma4 };
}

/*
 * 주간 소비 여건 — 카드 지표와 함께 볼 만한, 그 주의 소비에 영향을 줄 수 있는 것들 (사용자 지시, 2026-11-30).
 *   날씨: 5대 도시(서울·부산·대구·광주·대전) 평균의 주 평균기온·강수 — Open-Meteo 재분석 자료(키 없음)
 *   미세먼지: 서울 PM10·PM2.5 — Open-Meteo 대기질(모형값이라 측정소 값과 다를 수 있다)
 *   물가: 농축수산물 소매가(주별) — aT 농산물유통정보(KAMIS)
 *   금융: KOSPI · 원/달러 환율의 주간 변동
 * 주는 나우캐스트의 주 기준일(금요일)까지 7일. "전년 같은 주"는 364일 전(같은 요일) 주다.
 * 여건과 카드 지표를 나란히 보여 줄 뿐, 영향의 크기를 계산하지는 않는다.
 */
type WeekContext = {
  p: string;
  temp: number | null;
  tempYearAgo: number | null;
  tempPrevWeek: number | null;
  wetDays: number | null;
  precip: number | null;
  wetDaysYearAgo: number | null;
  snowDays: number | null;
  pm10: number | null;
  pm10YearAgo: number | null;
  badAirDays: number | null;
  holidays: number | null;
  holidaysYearAgo: number | null;
  kospi: number | null;
  usdkrw: number | null;
};

const CITIES = [
  [37.57, 126.98],
  [35.18, 129.08],
  [35.87, 128.6],
  [35.16, 126.85],
  [36.35, 127.38],
];
const dayShift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const weekDays = (base: string) => Array.from({ length: 7 }, (_, i) => dayShift(base, i - 6));
const avgOf = (values: Array<number | null | undefined>): number | null => {
  const numbers = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null;
};

async function fetchJsonWithTimeout<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function loadWeekContexts(cardTotal: Point[]): Promise<{ weeks: WeekContext[]; notes: string[] }> {
  const bases = cardTotal.slice(-14).map((point) => point.date);
  const notes: string[] = [];
  if (!bases.length) return { weeks: [], notes };
  const start = dayShift(bases[0], -364 - 7);
  const end = bases.at(-1)!;

  // 날씨 — 5대 도시 평균
  type Daily = { time: string[]; temperature_2m_mean: Array<number | null>; precipitation_sum: Array<number | null>; snowfall_sum: Array<number | null> };
  const weather = new Map<string, { t: number | null; pr: number | null; sn: number | null }>();
  try {
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${CITIES.map((c) => c[0]).join(",")}&longitude=${CITIES.map((c) => c[1]).join(",")}&start_date=${start}&end_date=${end}&daily=temperature_2m_mean,precipitation_sum,snowfall_sum&timezone=Asia%2FSeoul`;
    const json = await fetchJsonWithTimeout<{ daily: Daily } | Array<{ daily: Daily }>>(url);
    const list = Array.isArray(json) ? json : [json];
    const times = list[0]?.daily.time ?? [];
    times.forEach((date, i) => {
      weather.set(date, {
        t: avgOf(list.map((city) => city.daily.temperature_2m_mean[i])),
        pr: avgOf(list.map((city) => city.daily.precipitation_sum[i])),
        sn: avgOf(list.map((city) => city.daily.snowfall_sum[i])),
      });
    });
  } catch (error) {
    notes.push(`날씨 자료를 받지 못했다(${error instanceof Error ? error.message : "오류"}).`);
  }

  // 미세먼지 — 서울, 시간별 값을 일 평균으로
  const air = new Map<string, { pm10: number | null; pm25: number | null }>();
  try {
    const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=37.57&longitude=126.98&start_date=${start}&end_date=${end}&hourly=pm10,pm2_5&timezone=Asia%2FSeoul`;
    const json = await fetchJsonWithTimeout<{ hourly: { time: string[]; pm10: Array<number | null>; pm2_5: Array<number | null> } }>(url);
    const groups = new Map<string, { pm10: number[]; pm25: number[] }>();
    json.hourly.time.forEach((time, i) => {
      const date = time.slice(0, 10);
      const group = groups.get(date) ?? { pm10: [], pm25: [] };
      const a = json.hourly.pm10[i];
      const b = json.hourly.pm2_5[i];
      if (typeof a === "number") group.pm10.push(a);
      if (typeof b === "number") group.pm25.push(b);
      groups.set(date, group);
    });
    for (const [date, group] of groups) air.set(date, { pm10: avgOf(group.pm10), pm25: avgOf(group.pm25) });
  } catch (error) {
    notes.push(`미세먼지 자료를 받지 못했다(${error instanceof Error ? error.message : "오류"}).`);
  }

  // 달력·금융 — KOSPI 일별(쉰 평일 = 공휴일)과 원/달러 환율
  const stamp = (date: string) => date.replaceAll("-", "");
  let kospi: Point[] = [];
  let usdkrw: Point[] = [];
  try {
    [kospi, usdkrw] = await Promise.all([
      fetchEcosSeries({ statCode: "802Y001", cycle: "D", itemCode1: "0001000", start: stamp(dayShift(start, -10)), end: stamp(end) }),
      fetchEcosSeries({ statCode: "731Y001", cycle: "D", itemCode1: "0000001", start: stamp(dayShift(start, -10)), end: stamp(end) }),
    ]);
  } catch (error) {
    notes.push(`KOSPI·환율 일별 자료를 받지 못했다(${error instanceof Error ? error.message : "오류"}).`);
  }
  const tradingDays = new Set(kospi.map((point) => point.date));
  const lastTrading = kospi.at(-1)?.date ?? "";
  const closeOnOrBefore = (points: Point[], date: string) => points.filter((point) => point.date <= date).at(-1)?.value ?? null;
  const weeklyChange = (points: Point[], base: string) => {
    const now = closeOnOrBefore(points, base);
    const before = closeOnOrBefore(points, dayShift(base, -7));
    return now !== null && before ? Number(((now / before - 1) * 100).toFixed(1)) : null;
  };
  const holidaysIn = (base: string): number | null => {
    if (!tradingDays.size || base > lastTrading) return null;
    return weekDays(base).filter((date) => {
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      return dow >= 1 && dow <= 5 && !tradingDays.has(date);
    }).length;
  };
  const statsOf = (base: string) => {
    const days = weekDays(base);
    const wx = days.map((date) => weather.get(date));
    const aq = days.map((date) => air.get(date));
    const has = wx.some((day) => day && day.t !== null);
    return {
      temp: has ? avgOf(wx.map((day) => day?.t)) : null,
      precip: has ? wx.reduce((sum, day) => sum + (day?.pr ?? 0), 0) : null,
      wetDays: has ? wx.filter((day) => (day?.pr ?? 0) >= 1).length : null,
      snowDays: has ? wx.filter((day) => (day?.sn ?? 0) >= 0.1).length : null,
      pm10: avgOf(aq.map((day) => day?.pm10)),
      badAirDays: aq.some((day) => day) ? aq.filter((day) => (day?.pm10 ?? 0) >= 81 || (day?.pm25 ?? 0) >= 36).length : null,
    };
  };
  const round1 = (value: number | null) => (value === null ? null : Number(value.toFixed(1)));

  const weeks: WeekContext[] = bases.map((base) => {
    const now = statsOf(base);
    const yearAgo = statsOf(dayShift(base, -364));
    const prevWeek = statsOf(dayShift(base, -7));
    return {
      p: base,
      temp: round1(now.temp),
      tempYearAgo: round1(yearAgo.temp),
      tempPrevWeek: round1(prevWeek.temp),
      wetDays: now.wetDays,
      precip: round1(now.precip),
      wetDaysYearAgo: yearAgo.wetDays,
      snowDays: now.snowDays,
      pm10: now.pm10 === null ? null : Math.round(now.pm10),
      pm10YearAgo: yearAgo.pm10 === null ? null : Math.round(yearAgo.pm10),
      badAirDays: now.badAirDays,
      holidays: holidaysIn(base),
      holidaysYearAgo: holidaysIn(dayShift(base, -364)),
      kospi: weeklyChange(kospi, base),
      usdkrw: weeklyChange(usdkrw, base),
    };
  });
  return { weeks, notes };
}

/*
 * 농축수산물 소매가(주별) — aT 농산물유통정보(KAMIS)의 "일별 부류별 도·소매가격정보"(dailyPriceByCategoryList, 소매 · 전국 평균).
 * 주 기준일(금요일) 하루의 값과 그 응답에 함께 오는 "1년전" 값으로 품목별 전년비를 만들고, 부류별·전체는 품목들의 중앙값으로 본다
 * (계절 품목이 한두 개 크게 튀어도 흔들리지 않게). 지난 주의 값은 바뀌지 않으므로 기준일별로 기억해 두고 새 주만 받는다.
 * 인증: KAMIS_CERT_KEY · KAMIS_CERT_ID 환경변수. 없으면 KAMIS 가 문서에 내놓은 공개 시험용 값(test)을 쓴다 — 호출 제한이 있을 수 있다.
 */
const PRICE_CATEGORIES: Array<{ code: string; label: string }> = [
  { code: "100", label: "식량작물" },
  { code: "200", label: "채소" },
  { code: "400", label: "과일" },
  { code: "500", label: "축산물" },
  { code: "600", label: "수산물" },
];
/** 문장에 이름으로 올릴 대표 품목 — "품목명|품종에 들어 있는 말"(품종은 비워도 된다). 상품·1+등급처럼 대표 등급 한 줄만 쓴다 */
const PRICE_STAPLES: Array<{ label: string; item: string; kind?: string }> = [
  { label: "쌀", item: "쌀" },
  { label: "배추", item: "배추" },
  { label: "무", item: "무" },
  { label: "양파", item: "양파" },
  { label: "대파", item: "파", kind: "대파" },
  { label: "사과", item: "사과" },
  { label: "배", item: "배" },
  { label: "감귤", item: "감귤" },
  { label: "한우 등심", item: "소", kind: "등심" },
  { label: "돼지 삼겹살", item: "돼지", kind: "삼겹살" },
  { label: "닭고기", item: "닭" },
  { label: "계란", item: "계란" },
  { label: "고등어", item: "고등어" },
  { label: "오징어", item: "오징어" },
];
type PriceRow = { category: string; item: string; kind: string; rank: string; now: number; yearAgo: number };
type PriceWeek = { p: string; all: number | null; byCategory: Record<string, number | null>; staples: Array<{ label: string; yoy: number }>; count: number };
const priceMemo: Map<string, PriceWeek> = ((globalThis as Record<string, unknown>).__kamisWeeks ??= new Map()) as Map<string, PriceWeek>;

const medianOf = (values: number[]): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

async function fetchPriceWeek(base: string): Promise<PriceWeek> {
  const key = process.env.KAMIS_CERT_KEY?.trim() || "test";
  const id = process.env.KAMIS_CERT_ID?.trim() || "test";
  const rows: PriceRow[] = [];
  // 다섯 부류를 동시에 받는다 — 하나씩 받으면 13주 × 5부류가 30초를 넘겨 배포 서버(함수 시간 제한)에서 끊겼다 (2026-11-30)
  await Promise.all(PRICE_CATEGORIES.map(async (category) => {
    const url = `https://www.kamis.or.kr/service/price/xml.do?action=dailyPriceByCategoryList&p_product_cls_code=01&p_country_code=&p_regday=${base}&p_convert_kg_yn=N&p_item_category_code=${category.code}&p_cert_key=${encodeURIComponent(key)}&p_cert_id=${encodeURIComponent(id)}&p_returntype=json`;
    type Item = { item_name?: unknown; kind_name?: unknown; rank?: unknown; dpr1?: unknown; dpr2?: unknown; dpr6?: unknown };
    const json = await fetchJsonWithTimeout<{ data?: { item?: Item[] } | unknown }>(url);
    const items = (json.data as { item?: Item[] } | undefined)?.item;
    if (!Array.isArray(items)) return;
    const num = (raw: unknown) => {
      const value = Number(String(raw ?? "").replace(/,/g, ""));
      return Number.isFinite(value) && value > 0 ? value : null;
    };
    for (const item of items) {
      // 기준일 값이 없으면(휴일) 하루 전 값
      const now = num(item.dpr1) ?? num(item.dpr2);
      const yearAgo = num(item.dpr6);
      if (now === null || yearAgo === null) continue;
      rows.push({ category: category.label, item: String(item.item_name ?? ""), kind: String(item.kind_name ?? ""), rank: String(item.rank ?? ""), now, yearAgo });
    }
  }));
  const yoy = (row: PriceRow) => (row.now / row.yearAgo - 1) * 100;
  const round = (value: number | null) => (value === null ? null : Number(value.toFixed(1)));
  const byCategory: Record<string, number | null> = {};
  for (const category of PRICE_CATEGORIES) byCategory[category.label] = round(medianOf(rows.filter((row) => row.category === category.label).map(yoy)));
  const staples: PriceWeek["staples"] = [];
  for (const staple of PRICE_STAPLES) {
    const match = rows.filter((row) => row.item === staple.item && (!staple.kind || row.kind.includes(staple.kind)));
    // 대표 등급 — 상품 · 1+등급 · 그 밖엔 첫 줄
    const picked = match.find((row) => row.rank === "상품" || row.rank === "1+등급") ?? match[0];
    if (picked) staples.push({ label: staple.label, yoy: Number(yoy(picked).toFixed(1)) });
  }
  return { p: base, all: round(medianOf(rows.map(yoy))), byCategory, staples, count: rows.length };
}

async function loadPriceWeeks(bases: string[]): Promise<{ weeks: PriceWeek[]; note: string | null }> {
  const weeks: PriceWeek[] = [];
  let note: string | null = null;
  // 기억해 둔 주는 그대로 쓰고, 없는 주만 네 개씩 동시에 받는다
  const missing: string[] = [];
  for (const base of bases) {
    const cached = priceMemo.get(base);
    if (cached) weeks.push(cached);
    else missing.push(base);
  }
  await pooled(
    missing.map((base) => async () => {
      try {
        const week = await fetchPriceWeek(base);
        if (week.count) priceMemo.set(base, week);
        weeks.push(week);
      } catch (error) {
        note = `농축수산물 소매가(KAMIS)를 일부 받지 못했다(${error instanceof Error ? error.message : "오류"}).`;
      }
    }),
    4
  );
  return { weeks: weeks.sort((a, b) => a.p.localeCompare(b.p)), note };
}

/** 농축수산물 소매가 블록 */
function priceBlockOf(prices: PriceWeek[], ctx: Ctx, periods13: string[]): { block: BriefBlock; summary: string } | null {
  const latest = prices.filter((week) => week.all !== null).at(-1);
  if (!latest || latest.all === null) return null;
  const words = ctx.words;
  const previous = prices.filter((week) => week.all !== null && week.p < latest.p).at(-1);
  const insights: BriefInsight[] = [];
  let flow = `농축수산물 소매가는 ${words.periodText(latest.p)} 전년 같은 때보다 ${fmt(latest.all)}(품목 ${latest.count}개의 중앙값)`;
  if (previous && previous.all !== null) {
    const gap = latest.all - previous.all;
    flow += `, 전주(${fmt(previous.all)})보다 ${Math.abs(gap) < 0.3 ? "유사한 수준" : `${fmtGap(gap)} ${gap > 0 ? "상승" : "하락"}`}`;
  }
  insights.push({ tag: "장바구니 물가", text: flow, tone: toneOf(latest.all) });
  const categories = PRICE_CATEGORIES.map((category) => ({ label: category.label, v: latest.byCategory[category.label] })).filter(
    (item): item is { label: string; v: number } => typeof item.v === "number"
  );
  if (categories.length) {
    insights.push({ tag: "부류별", text: categories.map((item) => `${item.label} ${fmt(item.v)}`).join(", "), tone: "flat" });
  }
  const ranked = [...latest.staples].sort((a, b) => b.yoy - a.yoy);
  const risers = ranked.filter((item) => item.yoy > 0).slice(0, 3);
  const fallers = ranked.filter((item) => item.yoy < 0).slice(-3).reverse();
  if (risers.length) insights.push({ tag: "오른 품목", text: risers.map((item) => `${item.label} ${fmt(item.yoy)}`).join(", "), tone: "up" });
  if (fallers.length) insights.push({ tag: "내린 품목", text: fallers.map((item) => `${item.label} ${fmt(item.yoy)}`).join(", "), tone: "down" });
  insights.push({ tag: "읽는 법", text: "막대는 농축수산물 소매가의 전년비(품목 중앙값), 선은 카드 식료품·음료 이용금액의 YoY — 값이 올라 금액이 느는지, 물량이 주는지 가늠하는 참고", tone: "flat" });

  const byP = new Map(prices.map((week) => [week.p, week.all]));
  const cardByP = new Map(ctx.get("wk.card.01").map((x) => [x.p, x.v]));
  const metricOf = (label: string, value: number | null | undefined): BriefMetric | null =>
    typeof value === "number" ? { label, value: fmt(value), tone: toneOf(value) } : null;
  const metrics = [
    metricOf(`농축수산물 전체 · ${words.periodText(latest.p)}`, latest.all),
    metricOf("채소", latest.byCategory["채소"]),
    metricOf("축산물", latest.byCategory["축산물"]),
    metricOf("수산물", latest.byCategory["수산물"]),
  ].filter((metric): metric is BriefMetric => metric !== null);
  return {
    summary: `농축수산물 소매가 전년比 ${fmt(latest.all)}`,
    block: {
      title: "장바구니 물가 — 농축수산물 소매가",
      source: "aT 농산물유통정보(KAMIS) 일별 부류별 소매가격 — 주 기준일(금요일)의 전국 평균, 1년 전 같은 날 대비",
      metrics,
      insights,
      chart: {
        unit: "%, YoY",
        periods: periods13.map(words.chartLabel),
        bar: { label: "농축수산물 소매가(품목 중앙값)", values: periods13.map((p) => byP.get(p) ?? null) },
        lines: [{ label: "식료품·음료(카드)", values: periods13.map((p) => cardByP.get(p) ?? null) }],
        events: eventsFor(periods13, "weekly"),
      },
    },
  };
}

const fmtTemp = (value: number) => `${value.toFixed(1)}℃`;
const fmtDeg = (value: number) => `${Math.abs(value).toFixed(1)}℃`;

/** "평일 공휴일(증시 휴장일 기준)은 1일로 전년 같은 주(0일)보다 1일 많음" */
const holidayText = (now: number, ago: number | null, sameLastYear: string) =>
  `평일 공휴일(증시 휴장일 기준)은 ${now}일${
    ago === null ? "" : `로 ${sameLastYear}(${ago}일)${now === ago ? "과 동일" : `보다 ${Math.abs(now - ago)}일 ${now > ago ? "증가" : "감소"}`}`
  }`;

/** 주간 소비 여건 구간 — 날씨·공휴일 · 물가 · 금융 */
function contextSectionOf(weeks: WeekContext[], ctx: Ctx, prices: PriceWeek[] = []): { section: BriefSection; bullet: BriefInsight } | null {
  const latest = weeks.at(-1);
  if (!latest) return null;
  const words = ctx.words;
  const shown = weeks.slice(-13);
  const periods = shown.map((week) => words.chartLabel(week.p));
  const weekEvents = eventsFor(shown.map((week) => week.p), "weekly");
  const cardByP = new Map(ctx.get("wk.card.total").map((x) => [x.p, x.v]));
  const cardLine = { label: "카드 이용금액(%, YoY)", values: shown.map((week) => cardByP.get(week.p) ?? null) };
  const blocks: BriefBlock[] = [];
  const summary: string[] = [];

  // 날씨
  if (latest.temp !== null) {
    const insights: BriefInsight[] = [];
    const metrics: BriefMetric[] = [{ label: "주 평균기온", value: fmtTemp(latest.temp), sub: latest.tempYearAgo !== null ? `전년 같은 주 ${fmtTemp(latest.tempYearAgo)}` : undefined, tone: "flat" }];
    let text = `주 평균기온은 ${fmtTemp(latest.temp)}`;
    if (latest.tempYearAgo !== null) {
      const gap = latest.temp - latest.tempYearAgo;
      text += `로 전년 같은 주(${fmtTemp(latest.tempYearAgo)})보다 ${Math.abs(gap) < 0.5 ? "유사한 수준" : `${fmtDeg(gap)} ${gap > 0 ? "높은 수준" : "낮은 수준"}`}`;
      summary.push(`주 평균기온 ${fmtTemp(latest.temp)}(전년 같은 주比 ${gap >= 0 ? "+" : "−"}${fmtDeg(gap)})`);
    } else summary.push(`주 평균기온 ${fmtTemp(latest.temp)}`);
    if (latest.tempPrevWeek !== null) {
      const gap = latest.temp - latest.tempPrevWeek;
      text += `, 전주(${fmtTemp(latest.tempPrevWeek)}) 대비로는 ${Math.abs(gap) < 0.5 ? "유사한 수준" : `${fmtDeg(gap)} ${gap > 0 ? "상승" : "하락"}`}`;
    }
    insights.push({ tag: "기온", text, tone: "flat" });
    if (latest.wetDays !== null) {
      metrics.push({ label: "비·눈 온 날", value: `${latest.wetDays}일`, sub: latest.precip !== null ? `강수량 ${latest.precip.toFixed(0)}mm` : undefined, tone: "flat" });
      let rain = `비·눈이 온 날(일 강수 1mm 이상)은 ${latest.wetDays}일${latest.precip !== null ? `, 주 강수량 ${latest.precip.toFixed(0)}mm` : ""}`;
      if (latest.wetDaysYearAgo !== null) rain += ` — 전년 같은 주는 ${latest.wetDaysYearAgo}일`;
      if (latest.snowDays) rain += `, 눈 온 날 ${latest.snowDays}일`;
      insights.push({ tag: "강수", text: rain, tone: "flat" });
      summary.push(`비·눈 ${latest.wetDays}일`);
    }
    if (latest.pm10 !== null) {
      metrics.push({
        label: "미세먼지(서울 PM10)",
        value: `${latest.pm10}㎍/㎥`,
        sub: latest.badAirDays !== null ? `나쁨 ${latest.badAirDays}일` : undefined,
        tone: "flat",
      });
      insights.push({
        tag: "미세먼지",
        text: `서울 PM10 주 평균 ${latest.pm10}㎍/㎥${latest.pm10YearAgo !== null ? `(전년 같은 주 ${latest.pm10YearAgo})` : ""}${
          latest.badAirDays !== null ? `, 일 평균이 '나쁨' 기준(PM10 81·PM2.5 36 이상)을 넘은 날 ${latest.badAirDays}일` : ""
        }`,
        tone: "flat",
      });
    }
    // 공휴일 — 날씨와 한 블록에 (사용자 지시, 2026-11-30). 그래프는 날씨만 그린다
    if (latest.holidays !== null) {
      const ago = latest.holidaysYearAgo;
      metrics.push({ label: "평일 공휴일", value: `${latest.holidays}일`, sub: ago !== null ? `전년 같은 주 ${ago}일` : undefined, tone: "flat" });
      insights.push({ tag: "공휴일", text: holidayText(latest.holidays, ago, "전년 같은 주"), tone: "flat" });
      summary.push(`평일 공휴일 ${latest.holidays}일`);
    }
    insights.push({ tag: "읽는 법", text: "막대는 전년 같은 주 대비 기온 차, 선은 카드 이용금액 YoY — 영향의 크기를 계산하지 않은 단순 비교", tone: "flat" });
    blocks.push({
      title: "날씨 · 공휴일 — 5대 도시 평균",
      source: "Open-Meteo 재분석(서울·부산·대구·광주·대전 평균) · 미세먼지는 Open-Meteo 대기질 모형값(서울) · 공휴일은 증시(KOSPI)가 쉰 평일 수",
      metrics,
      insights,
      chart: {
        unit: "막대 ℃ · 선 %, YoY",
        periods,
        bar: { label: "기온 차(전년 같은 주 대비, ℃)", values: shown.map((week) => (week.temp !== null && week.tempYearAgo !== null ? Number((week.temp - week.tempYearAgo).toFixed(1)) : null)) },
        lines: [cardLine],
        events: weekEvents,
      },
    });
  }

  // 날씨가 만든 블록·요약 수 — 끝에서 물가 · 금융 뒤로 돌린다
  const weatherBlocks = blocks.length;
  const weatherSummary = summary.length;

  // 장바구니 물가 — 농축수산물 소매가(주별)
  {
    const built = priceBlockOf(prices, ctx, shown.map((week) => week.p));
    if (built) {
      blocks.push(built.block);
      summary.push(built.summary);
    }
  }

  // 금융 여건 — KOSPI · 원/달러 환율의 주간 변동을 카드 지표와 나란히 (달력(공휴일)은 뺐다 — 사용자 지시, 2026-11-30)
  {
    const insights: BriefInsight[] = [];
    const metrics: BriefMetric[] = [];
    if (latest.kospi !== null) metrics.push({ label: "KOSPI 주간", value: fmt(latest.kospi), tone: toneOf(latest.kospi) });
    if (latest.usdkrw !== null) metrics.push({ label: "원/달러 환율 주간", value: fmt(latest.usdkrw), tone: toneOf(latest.usdkrw) });
    const streakText = (values: Array<number | null>, up: string, down: string) => {
      const numbers = values.filter((v): v is number => v !== null);
      const last = numbers.at(-1);
      if (last === undefined || last === 0) return "";
      let n = 0;
      for (let i = numbers.length - 1; i >= 0 && Math.sign(numbers[i]) === Math.sign(last); i -= 1) n += 1;
      return n >= 2 ? `, ${n}주 연속 ${last > 0 ? up : down}` : "";
    };
    if (latest.kospi !== null) {
      insights.push({
        tag: "KOSPI",
        text: `KOSPI는 주간 ${fmt(latest.kospi)}${streakText(shown.map((week) => week.kospi), "상승", "하락")}`,
        tone: toneOf(latest.kospi),
      });
      summary.push(`KOSPI 주간 ${fmt(latest.kospi)}`);
    }
    if (latest.usdkrw !== null) {
      insights.push({
        tag: "환율",
        text: `원/달러 환율은 주간 ${fmt(latest.usdkrw)}(${latest.usdkrw > 0 ? "원화 약세" : latest.usdkrw < 0 ? "원화 강세" : "보합"})${streakText(shown.map((week) => week.usdkrw), "상승", "하락")}`,
        tone: toneOf(latest.usdkrw),
      });
      summary.push(`원/달러 환율 주간 ${fmt(latest.usdkrw)}`);
    }
    if (metrics.length) {
      insights.push({ tag: "읽는 법", text: "막대는 그 주의 KOSPI·원/달러 환율 변동률(전주 말 대비), 선은 카드 이용금액 YoY — 영향의 크기를 계산하지 않은 단순 비교", tone: "flat" });
      const financeChart = (label: string, values: Array<number | null>): BriefChart => ({ unit: "막대 주간 % · 선 %, YoY", periods, bar: { label, values }, lines: [cardLine], events: weekEvents });
      const charts = [
        ...(latest.kospi !== null ? [financeChart("KOSPI 주간 변동률", shown.map((week) => week.kospi))] : []),
        ...(latest.usdkrw !== null ? [financeChart("원/달러 환율 주간 변동률", shown.map((week) => week.usdkrw))] : []),
      ];
      blocks.push({
        title: "금융 여건 — KOSPI · 원/달러 환율",
        source: "KOSPI 는 ECOS 802Y001 일별 종가, 원/달러 환율은 ECOS 731Y001 매매기준율 — 주 기준일(금요일)까지의 변동",
        metrics,
        insights,
        chart: charts[0],
        charts,
      });
    }
  }
  if (!blocks.length) return null;
  const text = [...summary.slice(weatherSummary), ...summary.slice(0, weatherSummary)].join(", ");
  const ordered = [...blocks.slice(weatherBlocks), ...blocks.slice(0, weatherBlocks)];
  return {
    section: { id: "context", title: "소비 여건 — 물가 · 금융 · 날씨·공휴일", summary: text, tone: "flat", blocks: ordered },
    bullet: { tag: "소비 여건", text, tone: "flat" },
  };
}

/*
 * 월간·분기 소비 여건 — 주간 브리핑의 여건 구간과 같은 뜻(사용자 지시, 2026-11-30). 수준 지표 묶음(levels)에 "ctx.*" 로 넣어 둔다
 * (지난 기간 화면을 만들 때 그 기간까지로 잘리도록).
 *   날씨: 5대 도시 평균 — 평균기온(ctx.temp) · 전년 같은 때와의 차(ctx.tempDiff) · 비·눈 온 날(ctx.wet) · 그 전년 차(ctx.wetDiff)
 *   물가: 소비자물가 전년동기비 — 총지수(ctx.cpi) · 농축수산물(ctx.cpiAgri) · 가공식품(ctx.cpiProcessed) · 외식(ctx.cpiDining)  [ECOS 901Y010]
 *   금융: KOSPI 기간 말 종가의 전기 대비 변동률(ctx.kospi) · 원/달러 환율 기간 평균의 전기 대비 변동률(ctx.usdkrw)
 */
async function loadPeriodContext(): Promise<{ monthly: Record<string, Level>; quarterly: Record<string, Level>; notes: string[] }> {
  const monthly: Record<string, Level> = {};
  const quarterly: Record<string, Level> = {};
  const notes: string[] = [];
  const now = new Date(Date.now() + 9 * 3_600_000);
  const thisMonth = now.toISOString().slice(0, 7);
  const startYear = now.getUTCFullYear() - 3;
  const round1 = (value: number) => Number(value.toFixed(1));
  const prevYearOf = (p: string) => `${Number(p.slice(0, 4)) - 1}${p.slice(4)}`;
  const diffOf = (levels: Level): Level => {
    const byP = new Map(levels.map((x) => [x.p, x.v]));
    return levels.filter((x) => byP.has(prevYearOf(x.p))).map((x) => ({ p: x.p, v: round1(x.v - byP.get(prevYearOf(x.p))!) }));
  };
  const group = <T,>(items: Array<{ p: string; v: T }>): Map<string, T[]> => {
    const out = new Map<string, T[]>();
    for (const item of items) out.set(item.p, [...(out.get(item.p) ?? []), item.v]);
    return out;
  };

  // 날씨 — 다 찬 달만
  try {
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).toISOString().slice(0, 10);
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${CITIES.map((c) => c[0]).join(",")}&longitude=${CITIES.map((c) => c[1]).join(",")}&start_date=${startYear}-01-01&end_date=${end}&daily=temperature_2m_mean,precipitation_sum&timezone=Asia%2FSeoul`;
    type Daily = { time: string[]; temperature_2m_mean: Array<number | null>; precipitation_sum: Array<number | null> };
    const json = await fetchJsonWithTimeout<{ daily: Daily } | Array<{ daily: Daily }>>(url);
    const list = Array.isArray(json) ? json : [json];
    const days = (list[0]?.daily.time ?? []).map((date, i) => ({
      date,
      t: avgOf(list.map((city) => city.daily.temperature_2m_mean[i])),
      pr: avgOf(list.map((city) => city.daily.precipitation_sum[i])),
    }));
    const build = (keyOf: (date: string) => string): { temp: Level; wet: Level } => {
      const temps = group(days.filter((d) => d.t !== null).map((d) => ({ p: keyOf(d.date), v: d.t as number })));
      const wets = group(days.map((d) => ({ p: keyOf(d.date), v: (d.pr ?? 0) >= 1 ? 1 : 0 })));
      return {
        temp: [...temps].map(([p, values]) => ({ p, v: round1(mean(values)) })).sort((a, b) => a.p.localeCompare(b.p)),
        wet: [...wets].map(([p, values]) => ({ p, v: values.reduce((a: number, b: number) => a + b, 0) })).sort((a, b) => a.p.localeCompare(b.p)),
      };
    };
    const m = build((date) => date.slice(0, 7));
    const q = build((date) => quarterOf(date.slice(0, 7)));
    // 분기는 석 달이 다 든 분기만
    const fullQuarters = new Set([...group(m.temp.map((x) => ({ p: quarterOf(x.p), v: 1 })))].filter(([, v]) => v.length === 3).map(([p]) => p));
    monthly["ctx.temp"] = m.temp;
    monthly["ctx.tempDiff"] = diffOf(m.temp);
    monthly["ctx.wet"] = m.wet;
    monthly["ctx.wetDiff"] = diffOf(m.wet);
    quarterly["ctx.temp"] = q.temp.filter((x) => fullQuarters.has(x.p));
    quarterly["ctx.tempDiff"] = diffOf(quarterly["ctx.temp"]);
    quarterly["ctx.wet"] = q.wet.filter((x) => fullQuarters.has(x.p));
    quarterly["ctx.wetDiff"] = diffOf(quarterly["ctx.wet"]);
  } catch (error) {
    notes.push(`날씨 자료를 받지 못했다(${error instanceof Error ? error.message : "오류"}).`);
  }

  // 물가 — 소비자물가지수(특수분류): 총지수 · 농축수산물 · 외식
  const endMonth = thisMonth.replace("-", "");
  try {
    const items: Array<[string, string]> = [
      ["ctx.cpi", "00"],
      ["ctx.cpiAgri", "211"],
      // 가공식품 — ECOS 901Y010 항목 2121 (StatisticItemList 로 확인, 2026-12-01)
      ["ctx.cpiProcessed", "2121"],
      ["ctx.cpiDining", "2231"],
      // 신선식품지수 — ECOS 901Y010 항목 10 (StatisticItemList 로 확인, 2026-12-22). 워드 보고서의 (식생활) 줄에 쓴다
      ["ctx.cpiFresh", "10"],
    ];
    await Promise.all(
      items.map(async ([key, code]) => {
        const points = await fetchEcosSeries({ statCode: "901Y010", cycle: "M", itemCode1: code, start: `${startYear}01`, end: endMonth });
        const levels = monthlyLevels(points);
        monthly[key] = yoyOf(levels);
        quarterly[key] = yoyOf(quarterlyLevels(levels));
      })
    );
  } catch (error) {
    notes.push(`소비자물가 자료를 받지 못했다(${error instanceof Error ? error.message : "오류"}).`);
  }

  // 금융 — KOSPI(기간 말 종가) · 원/달러 환율(기간 평균)의 전기 대비 변동률. 이번 달(덜 찬 달)은 뺀다
  try {
    const stamp = `${startYear}0101`;
    const today = now.toISOString().slice(0, 10).replaceAll("-", "");
    const [kospi, usdkrw] = await Promise.all([
      fetchEcosSeries({ statCode: "802Y001", cycle: "D", itemCode1: "0001000", start: stamp, end: today }),
      fetchEcosSeries({ statCode: "731Y001", cycle: "D", itemCode1: "0000001", start: stamp, end: today }),
    ]);
    const change = (levels: Level): Level => levels.slice(1).map((x, i) => ({ p: x.p, v: round1((x.v / levels[i].v - 1) * 100) }));
    const lastOf = (points: Point[], keyOf: (date: string) => string): Level =>
      [...group(points.map((point) => ({ p: keyOf(point.date), v: point.value })))].map(([p, values]) => ({ p, v: values.at(-1) as number })).sort((a, b) => a.p.localeCompare(b.p));
    const avgLevel = (points: Point[], keyOf: (date: string) => string): Level =>
      [...group(points.map((point) => ({ p: keyOf(point.date), v: point.value })))].map(([p, values]) => ({ p, v: mean(values) })).sort((a, b) => a.p.localeCompare(b.p));
    const monthKey = (date: string) => date.slice(0, 7);
    const quarterKey = (date: string) => quarterOf(date.slice(0, 7));
    const doneMonth = (levels: Level) => levels.filter((x) => x.p < thisMonth);
    const doneQuarter = (levels: Level) => levels.filter((x) => x.p < quarterOf(thisMonth));
    // 공휴일 — KOSPI 가 쉰 평일 수(다 찬 기간만)
    if (kospi.length) {
      const trading = new Set(kospi.map((point) => point.date));
      const closed: string[] = [];
      for (let t = Date.parse(`${kospi[0].date}T00:00:00Z`); ; t += 86_400_000) {
        const date = new Date(t).toISOString().slice(0, 10);
        if (date > kospi.at(-1)!.date) break;
        const dow = new Date(t).getUTCDay();
        if (dow >= 1 && dow <= 5 && !trading.has(date)) closed.push(date);
      }
      const countBy = (keyOf: (date: string) => string, done: (levels: Level) => Level): Level => {
        const keys = [...new Set(kospi.map((point) => keyOf(point.date)))].sort();
        const counts = group(closed.map((date) => ({ p: keyOf(date), v: 1 })));
        return done(keys.map((p) => ({ p, v: counts.get(p)?.length ?? 0 })));
      };
      monthly["ctx.holidays"] = countBy(monthKey, doneMonth);
      monthly["ctx.holidaysDiff"] = diffOf(monthly["ctx.holidays"]);
      quarterly["ctx.holidays"] = countBy(quarterKey, doneQuarter);
      quarterly["ctx.holidaysDiff"] = diffOf(quarterly["ctx.holidays"]);
    }
    monthly["ctx.kospi"] = change(doneMonth(lastOf(kospi, monthKey)));
    monthly["ctx.usdkrw"] = change(doneMonth(avgLevel(usdkrw, monthKey)));
    quarterly["ctx.kospi"] = change(doneQuarter(lastOf(kospi, quarterKey)));
    quarterly["ctx.usdkrw"] = change(doneQuarter(avgLevel(usdkrw, quarterKey)));
  } catch (error) {
    notes.push(`KOSPI·환율 자료를 받지 못했다(${error instanceof Error ? error.message : "오류"}).`);
  }
  return { monthly, quarterly, notes };
}

/** 월간·분기 소비 여건 구간 — 기준 기간(공식 통계의 최근 기간)까지의 값으로 */
function periodContextSectionOf(ctx: Ctx, anchor: string): { section: BriefSection; bullet: BriefInsight } | null {
  const level = ctx.level;
  if (!level) return null;
  const { words } = ctx;
  const upTo = (key: string) => level(key).filter((x) => x.p <= anchor);
  const count = ctx.mode === "quarterly" ? 9 : 13;
  const periodsOf = (key: string) => upTo(key).slice(-count).map((x) => x.p);
  const valuesOn = (key: string, periods: string[]) => {
    const byP = new Map(level(key).map((x) => [x.p, x.v]));
    return periods.map((p) => byP.get(p) ?? null);
  };
  const retailLine = (periods: string[]) => {
    const byP = new Map(ctx.get("retail.total").map((x) => [x.p, x.v]));
    return { label: "소매판매(경상, %, YoY)", values: periods.map((p) => byP.get(p) ?? null) };
  };
  const blocks: BriefBlock[] = [];
  const summary: string[] = [];
  const sameLastYear = ctx.mode === "monthly" ? "전년 같은 달" : "전년 같은 분기";

  // 날씨
  const temp = upTo("ctx.temp").at(-1);
  if (temp) {
    const period = words.periodText(temp.p);
    const diff = upTo("ctx.tempDiff").find((x) => x.p === temp.p);
    const prev = upTo("ctx.temp").at(-2);
    const wet = upTo("ctx.wet").find((x) => x.p === temp.p);
    const wetDiff = upTo("ctx.wetDiff").find((x) => x.p === temp.p);
    const insights: BriefInsight[] = [];
    const metrics: BriefMetric[] = [
      { label: `평균기온 · ${period}`, value: fmtTemp(temp.v), sub: diff ? `${sameLastYear} ${fmtTemp(temp.v - diff.v)}` : undefined, tone: "flat" },
    ];
    let text = `${period} 평균기온은 ${fmtTemp(temp.v)}`;
    if (diff) {
      text += `로 ${sameLastYear}(${fmtTemp(temp.v - diff.v)})보다 ${Math.abs(diff.v) < 0.3 ? "유사한 수준" : `${fmtDeg(diff.v)} ${diff.v > 0 ? "높은 수준" : "낮은 수준"}`}`;
      summary.push(`평균기온 ${fmtTemp(temp.v)}(${sameLastYear}比 ${diff.v >= 0 ? "+" : "−"}${fmtDeg(diff.v)})`);
    } else summary.push(`평균기온 ${fmtTemp(temp.v)}`);
    if (prev) text += `, ${words.prev}(${fmtTemp(prev.v)}) 대비로는 ${fmtDeg(temp.v - prev.v)} ${temp.v >= prev.v ? "상승" : "하락"}`;
    insights.push({ tag: "기온", text, tone: "flat" });
    if (wet) {
      metrics.push({ label: "비·눈 온 날", value: `${wet.v}일`, sub: wetDiff ? `${sameLastYear} ${wet.v - wetDiff.v}일` : undefined, tone: "flat" });
      insights.push({
        tag: "강수",
        text: `비·눈이 온 날(일 강수 1mm 이상)은 ${wet.v}일${wetDiff ? `로 ${sameLastYear}(${wet.v - wetDiff.v}일)보다 ${wetDiff.v === 0 ? "동일" : `${Math.abs(wetDiff.v)}일 ${wetDiff.v > 0 ? "증가" : "감소"}`}` : ""}`,
        tone: "flat",
      });
    }
    const holidays = upTo("ctx.holidays").find((x) => x.p === temp.p);
    if (holidays) {
      const holidaysDiff = upTo("ctx.holidaysDiff").find((x) => x.p === temp.p);
      const ago = holidaysDiff ? holidays.v - holidaysDiff.v : null;
      metrics.push({ label: "평일 공휴일", value: `${holidays.v}일`, sub: ago !== null ? `${sameLastYear} ${ago}일` : undefined, tone: "flat" });
      insights.push({ tag: "공휴일", text: holidayText(holidays.v, ago, sameLastYear), tone: "flat" });
      summary.push(`평일 공휴일 ${holidays.v}일`);
    }
    insights.push({ tag: "읽는 법", text: `막대는 ${sameLastYear} 대비 기온 차, 선은 소매판매 전년동기비 — 영향의 크기를 계산하지 않은 단순 비교`, tone: "flat" });
    const periods = periodsOf("ctx.tempDiff");
    blocks.push({
      title: "날씨 · 공휴일 — 5대 도시 평균",
      source: "Open-Meteo 재분석(서울·부산·대구·광주·대전 평균) · 공휴일은 증시(KOSPI)가 쉰 평일 수",
      metrics,
      insights,
      chart: {
        unit: "막대 ℃ · 선 %, YoY",
        periods: periods.map(words.chartLabel),
        bar: { label: `기온 차(${sameLastYear} 대비, ℃)`, values: valuesOn("ctx.tempDiff", periods) },
        lines: [retailLine(periods)],
        events: eventsFor(periods, ctx.mode),
      },
    });
  }

  // 날씨가 만든 블록·요약 수 — 끝에서 물가 · 금융 뒤로 돌린다
  const weatherBlocks = blocks.length;
  const weatherSummary = summary.length;

  // 물가
  const cpi = upTo("ctx.cpi");
  if (cpi.length >= 2) {
    const at = cpi.at(-1)!;
    const before = cpi.at(-2)!;
    const period = words.periodText(at.p);
    const agri = upTo("ctx.cpiAgri").find((x) => x.p === at.p);
    const agriBefore = upTo("ctx.cpiAgri").find((x) => x.p === before.p);
    const dining = upTo("ctx.cpiDining").find((x) => x.p === at.p);
    const diningBefore = upTo("ctx.cpiDining").find((x) => x.p === before.p);
    const insights: BriefInsight[] = [
      { tag: "소비자물가", text: `${period} 소비자물가는 ${words.yoy} ${fmt(at.v)}로 ${words.prev}(${fmt(before.v)})보다 ${moveOf(at.v, before.v).text}`, tone: moveOf(at.v, before.v).tone },
    ];
    const metrics: BriefMetric[] = [{ label: `소비자물가 · ${period}`, value: fmt(at.v), sub: `${words.prev} ${fmt(before.v)}`, tone: toneOf(at.v) }];
    if (agri) {
      metrics.push({ label: "농축수산물", value: fmt(agri.v), sub: agriBefore ? `${words.prev} ${fmt(agriBefore.v)}` : undefined, tone: toneOf(agri.v) });
      insights.push({
        tag: "농축수산물",
        text: `농축수산물 물가는 ${fmt(agri.v)}${agriBefore ? `로 ${words.prev}(${fmt(agriBefore.v)})보다 ${moveOf(agri.v, agriBefore.v).text}` : ""}`,
        tone: agriBefore ? moveOf(agri.v, agriBefore.v).tone : "flat",
      });
    }
    const processed = upTo("ctx.cpiProcessed").find((x) => x.p === at.p);
    const processedBefore = upTo("ctx.cpiProcessed").find((x) => x.p === before.p);
    if (processed) {
      metrics.push({ label: "가공식품", value: fmt(processed.v), sub: processedBefore ? `${words.prev} ${fmt(processedBefore.v)}` : undefined, tone: toneOf(processed.v) });
      insights.push({
        tag: "가공식품",
        text: `가공식품 물가는 ${fmt(processed.v)}${processedBefore ? `로 ${words.prev}(${fmt(processedBefore.v)})보다 ${moveOf(processed.v, processedBefore.v).text}` : ""}`,
        tone: processedBefore ? moveOf(processed.v, processedBefore.v).tone : "flat",
      });
    }
    if (dining) {
      metrics.push({ label: "외식", value: fmt(dining.v), sub: diningBefore ? `${words.prev} ${fmt(diningBefore.v)}` : undefined, tone: toneOf(dining.v) });
      insights.push({
        tag: "외식",
        text: `외식 물가는 ${fmt(dining.v)}${diningBefore ? `로 ${words.prev}(${fmt(diningBefore.v)})보다 ${moveOf(dining.v, diningBefore.v).text}` : ""}`,
        tone: diningBefore ? moveOf(dining.v, diningBefore.v).tone : "flat",
      });
    }
    const retail = ctx.get("retail.total").find((x) => x.p === at.p);
    if (retail) {
      const gap = retail.v - at.v;
      insights.push({
        tag: "명목과 물가",
        text: `소매판매(경상)는 ${fmt(retail.v)}, 소비자물가는 ${fmt(at.v)} — 명목 증가율이 물가 상승률보다 ${fmtGap(gap)} ${gap >= 0 ? "상회" : "낮아 물량 기준 감소 가능성"}`,
        tone: "flat",
      });
    }
    summary.push(`소비자물가 ${fmt(at.v)}`);
    const periods = periodsOf("ctx.cpi");
    blocks.push({
      title: "물가 — 소비자물가",
      source: "국가데이터처 소비자물가지수(특수분류) · ECOS 901Y010",
      metrics,
      insights,
      chart: {
        unit: "%, YoY",
        periods: periods.map(words.chartLabel),
        bar: { label: "소비자물가", values: valuesOn("ctx.cpi", periods) },
        lines: [{ label: "농축수산물", values: valuesOn("ctx.cpiAgri", periods) }, retailLine(periods)],
        events: eventsFor(periods, ctx.mode),
      },
    });
  }

  // 금융
  const kospi = upTo("ctx.kospi").at(-1);
  const usdkrw = upTo("ctx.usdkrw").at(-1);
  if (kospi || usdkrw) {
    const metrics: BriefMetric[] = [];
    const insights: BriefInsight[] = [];
    const charts: BriefChart[] = [];
    const unitLabel = ctx.mode === "monthly" ? "월간" : "분기";
    if (kospi) {
      metrics.push({ label: `KOSPI ${unitLabel} · ${words.periodText(kospi.p)}`, value: fmt(kospi.v), tone: toneOf(kospi.v) });
      insights.push({ tag: "KOSPI", text: `KOSPI는 ${words.periodText(kospi.p)} 말 기준 ${words.prev} 말보다 ${fmt(kospi.v)}`, tone: toneOf(kospi.v) });
      summary.push(`KOSPI ${fmt(kospi.v)}`);
      const periods = periodsOf("ctx.kospi");
      charts.push({
        unit: `막대 ${unitLabel} % · 선 %, YoY`,
        periods: periods.map(words.chartLabel),
        bar: { label: `KOSPI ${unitLabel} 변동률`, values: valuesOn("ctx.kospi", periods) },
        lines: [retailLine(periods)],
        events: eventsFor(periods, ctx.mode),
      });
    }
    if (usdkrw) {
      metrics.push({ label: `원/달러 환율 ${unitLabel} · ${words.periodText(usdkrw.p)}`, value: fmt(usdkrw.v), tone: toneOf(usdkrw.v) });
      insights.push({
        tag: "환율",
        text: `원/달러 환율(기간 평균)은 ${words.prev}보다 ${fmt(usdkrw.v)}(${usdkrw.v > 0 ? "원화 약세" : usdkrw.v < 0 ? "원화 강세" : "보합"})`,
        tone: toneOf(usdkrw.v),
      });
      summary.push(`원/달러 환율 ${fmt(usdkrw.v)}`);
      const periods = periodsOf("ctx.usdkrw");
      charts.push({
        unit: `막대 ${unitLabel} % · 선 %, YoY`,
        periods: periods.map(words.chartLabel),
        bar: { label: `원/달러 환율 ${unitLabel} 변동률`, values: valuesOn("ctx.usdkrw", periods) },
        lines: [retailLine(periods)],
        events: eventsFor(periods, ctx.mode),
      });
    }
    insights.push({ tag: "읽는 법", text: `막대는 KOSPI(기간 말)·원/달러 환율(기간 평균)의 ${words.prev} 대비 변동률, 선은 소매판매 전년동기비 — 영향의 크기를 계산하지 않은 단순 비교`, tone: "flat" });
    blocks.push({
      title: "금융 여건 — KOSPI · 원/달러 환율",
      source: "KOSPI 는 ECOS 802Y001 일별 종가, 원/달러 환율은 ECOS 731Y001 매매기준율",
      metrics,
      insights,
      chart: charts[0],
      ...(charts.length > 1 ? { charts } : {}),
    });
  }

  if (!blocks.length) return null;
  const text = [...summary.slice(weatherSummary), ...summary.slice(0, weatherSummary)].join(", ");
  const ordered = [...blocks.slice(weatherBlocks), ...blocks.slice(0, weatherBlocks)];
  return {
    section: { id: "context", title: "소비 여건 — 물가 · 금융 · 날씨·공휴일", summary: text, tone: "flat", blocks: ordered },
    bullet: { tag: "소비 여건", text, tone: "flat" },
  };
}

/** 카드 이용금액 4주 평균의 흐름 한마디 — 지금 값과 4주 전 값을 견준다 */
function cardFlowOf(now: number, before: number): string {
  const diff = now - before;
  return Math.abs(diff) < 0.5
    ? now > 0.5 ? "완만한 증가세 유지" : now < -0.5 ? "부진 지속" : "보합권 횡보"
    : diff > 0
      ? now > 0 ? "증가세 확대" : "부진 완화"
      : now > 0 ? "증가세 둔화" : "부진 심화";
}

function weeklyViewOf(
  source: Record<string, Point[]>,
  context: { weeks: WeekContext[]; notes: string[]; prices?: PriceWeek[] } | null = null,
  cinema: { yoy: Record<string, Yoy>; levels: Record<string, Level> } | null = null,
  monthlyRef: {
    series: Record<string, Yoy>;
    provisional: Map<string, { p: string; weeks: number }>;
    levels?: Record<string, Level>;
    /** series 의 극장 관객수 마지막 달이 일별 합계로 만든 잠정치일 때 */
    cinemaProvisional?: { p: string; days: number };
  } | null = null
): BriefView | null {
  const series: Record<string, Yoy> = {};
  for (const { code } of WEEKLY_INDUSTRIES) {
    const built = weeklySeriesOf(source[`card:${code}`] ?? []);
    series[`wk.card.${code}`] = built.raw;
    series[`wk.card.${code}.ma4`] = built.ma4;
  }
  const words = WORDS.weekly;
  if (cinema) Object.assign(series, cinema.yoy);
  const ctx: Ctx = { mode: "weekly", words, get: (key) => series[key] ?? [], provisional: new Map(), level: (key) => cinema?.levels[key] ?? [] };
  const weeklySpecs = weeklySections();
  const builtSections = weeklySpecs
    .map((spec) => sectionOf(spec, ctx))
    .filter((section): section is BriefSection => section !== null);
  // 월간환산 차트를 주간 차트 옆에 — 공식 통계(막대)가 있는 블록만. 카드 월간환산가 공식 통계보다 한두 달 앞서 있어 막대 없는 달에 선만 이어진다
  let monthlyAdded = false;
  if (monthlyRef) {
    const monthlyCtx: Ctx = { mode: "monthly", words: WORDS.monthly, get: (key) => monthlyRef.series[key] ?? [], provisional: monthlyRef.provisional };
    for (const section of builtSections) {
      const sectionSpec = weeklySpecs.find((spec) => spec.id === section.id);
      for (const block of section.blocks) {
        const spec = sectionSpec?.blocks.find((item) => item.title === block.title);
        if (!spec?.monthly || monthlyCtx.get(spec.monthly.primary).length < 2) continue;
        const monthlyChart = chartOf({ title: spec.title, source: spec.source, ...spec.monthly }, monthlyCtx, true);
        // 폭이 절반이라 사건 이름표는 명절만 — 지원금·소비쿠폰까지 적으면 이름표끼리 겹친다(옆의 주간 차트에는 다 있다)
        // 추이를 견주기 쉽게 모두 선으로 (사용자 지시, 2026-11-30) — 공식 통계가 아직 없는 최근 달은 화면이 카드 선을 점선으로 그린다
        monthlyChart.allLines = true;
        // 범례에 출처 통계를 밝힌다 — "음식료품 (소매판매)" · "숙박업 (서비스업생산)", 총지수는 "총지수 (소매판매)" (사용자 지시, 2026-11-30)
        const tagged = new Map<string, string>();
        for (const key of [spec.monthly.primary, ...spec.monthly.lines]) {
          const kind = IND[key]?.src.kind;
          const tag = kind === "retail" ? "소매판매" : kind === "service" ? "서비스업생산" : null;
          if (tag) tagged.set(nameOf(key), `${nameOf(key) === tag ? "총지수" : nameOf(key)} (${tag})`);
        }
        monthlyChart.bar.label = tagged.get(monthlyChart.bar.label) ?? monthlyChart.bar.label;
        for (const line of monthlyChart.lines) line.label = tagged.get(line.label) ?? line.label;
        if (tagged.size) monthlyChart.note = "경상(명목)금액 기준";
        const cinemaProvisional = monthlyRef.cinemaProvisional;
        if (cinemaProvisional && [spec.monthly.primary, ...spec.monthly.lines].includes("cinema.total") && monthlyCtx.get("cinema.total").at(-1)?.p === cinemaProvisional.p) {
          monthlyChart.provisional = `${WORDS.monthly.periodText(cinemaProvisional.p)} 극장 관객수는 1~${cinemaProvisional.days}일 합계 잠정(전년 같은 기간 대비)`;
        }
        monthlyChart.events = monthlyChart.events?.filter((event) => /설날|추석/.test(event.label));
        // 주간 브리핑은 카드 지표가 주인공 — 카드 계열을 가장 눈에 띄게, 견주는 지표는 회색으로 (사용자 지시, 2026-11-30)
        const cardNames = (keys: string[], prefix: string) => keys.filter((key) => key.startsWith(prefix)).map(nameOf);
        const weeklyCard = cardNames([spec.primary, ...(spec.lines ?? [])], "wk.card.");
        const monthlyCard = cardNames([spec.monthly.primary, ...spec.monthly.lines], "card.");
        block.charts = [
          { ...block.chart, title: "주간 (52주 전 같은 주 대비)", ...(weeklyCard.length ? { highlight: weeklyCard } : {}) },
          { ...monthlyChart, title: "월간환산 (전년동월비)", ...(monthlyCard.length ? { highlight: monthlyCard } : {}) },
        ];
        monthlyAdded = true;
      }
    }
  }
  const card = ctx.get("wk.card.total");
  const latest = card.at(-1);
  if (!builtSections.length || !latest || card.length < 2) return null;
  const period = words.periodText(latest.p);
  const cardMa = ctx.get("wk.card.total.ma4").at(-1);

  // 업종 순위는 한 주 값이 크게 튀므로 4주 평균으로 매긴다
  const ranked = WEEKLY_INDUSTRIES.filter((item) => item.code !== "total")
    .map((item) => ({ label: item.short, ma: ctx.get(`wk.card.${item.code}.ma4`).at(-1), raw: ctx.get(`wk.card.${item.code}`).at(-1) }))
    .filter((item): item is { label: string; ma: { p: string; v: number }; raw: { p: string; v: number } } => Boolean(item.ma && item.raw))
    .sort((a, b) => b.ma.v - a.ma.v);
  const strong = ranked.slice(0, 2);
  const weak = ranked.slice(-2).reverse();

  // 포털은 카드 이용금액을 7개 업종만 따로 공표한다(다른 코드는 빈 응답 — 2026-11-30 확인). 전체에는 그 밖의 지출도 들어 있어
  // 전체는 늘었는데 공표 업종은 모두 줄어든 주가 있다. 그럴 땐 "강하다"고 쓰지 않고 감소폭의 크고 작음으로 말한다.
  const allDown = ranked.length > 0 && ranked.every((item) => item.ma.v < 0);
  const allUp = ranked.length > 0 && ranked.every((item) => item.ma.v > 0);
  let headline = `${period} 카드 이용금액은 ${words.yoy} ${fmt(latest.v)}${cardMa ? `(4주 평균 ${fmt(cardMa.v)})` : ""}`;
  if (strong.length && weak.length && strong[0].label !== weak[0].label) {
    const list = (items: typeof strong) => items.map((x) => `${x.label} ${fmt(x.ma.v)}`).join("·");
    headline += allDown
      ? `, 업종별(공표 7개, 4주 평균)로는 모두 감소 — 감소폭은 ${list(weak)}가 최대, ${list(strong)}가 최소`
      : allUp
        ? `, 업종별(4주 평균)로는 모두 증가 — 증가폭은 ${list(strong)}가 최대, ${list(weak)}가 최소`
        : `, 업종별(4주 평균)로는 ${list(strong)} 강세, ${list(weak)} 약세`;
  }
  const bullets: BriefInsight[] = [];
  // 총평 바로 아래 줄 — 총평이 말하지 않는 것만 적는다(전주 대비 움직임). 같은 수치를 되풀이하지 않게 (사용자 지시, 2026-11-30)
  const subHeadline = `카드 이용금액은 ${words.prev}(${fmt(card.at(-2)!.v)}) 대비 ${moveOf(latest.v, card.at(-2)!.v).text}`;
  /*
   * 총평 — 그 주의 소비가 어땠는지 한 문장 (사용자 지시, 2026-11-30). 카드 지표로 쓴다 — 주간 브리핑은 공식 통계가 나오기 전에 먼저 보는 용도다.
   * 배경 파일에 써 둔 문장("어떤 이유로 소비가 어떻다")이 있으면 그것을, 없으면 카드 이용금액 4주 평균의 흐름을 그대로 적는다.
   * "신호 우세·혼재" 같은 판정과 몇 개 업종이 오르고 내렸다는 등락 개수는 쓰지 않는다(사용자 지적, 2026-11-30).
   * 월간환산 추이와 여건 수치는 개조식 줄로 적는다.
   */
  const ma = ctx.get("wk.card.total.ma4");
  let overall: string | null = null;
  let authoredUsed = false;
  {
    let fallback = `${period} 카드 이용금액 ${words.yoy} ${fmt(latest.v)}`;
    if (ma.length >= 5) {
      const now = ma.at(-1)!.v;
      const before = ma.at(-5)!.v;
      const flow = cardFlowOf(now, before);
      fallback = `${period} 카드 소비 ${flow}(${words.yoy} ${fmt(latest.v)}, 4주 평균 ${fmt(now)}·4주 전 ${fmt(before)})`;
    }
    // 카드 이용금액 월간환산의 추이 — 공식 통계가 아직 없는 달을 카드로 먼저 본 값
    const cardMonthly = monthlyRef?.series["card.total"] ?? [];
    if (cardMonthly.length >= 4) {
      const now = cardMonthly.at(-1)!;
      const before = cardMonthly.at(-2)!;
      const prior3 = Number(mean(cardMonthly.slice(-4, -1).map((x) => x.v)).toFixed(1));
      const gap = now.v - prior3;
      const provisional = monthlyRef?.provisional.get("card.total");
      const monthText = WORDS.monthly.periodText;
      const officialLast = monthlyRef?.series["retail.total"]?.at(-1)?.p;
      bullets.push({
        tag: "월간환산 추이",
        // 주간 브리핑은 공식 통계가 나오기 전에 먼저 보는 용도 — 공식 통계가 어느 달까지 나왔는지, 그 뒤의 달은 카드로 먼저 본 값임을 밝힌다 (사용자 지시, 2026-11-30)
        text: `${
          officialLast && officialLast < now.p
            ? `공식 통계(소매판매·서비스업생산)는 ${monthText(officialLast)}까지 발표 — ${monthText(now.p)}은 카드 이용금액 월간환산${provisional?.p === now.p ? `(${provisional.weeks}주치 잠정)` : ""}으로 먼저 본 값 ${fmt(now.v)}`
            : `카드 이용금액 월간환산은 ${monthText(now.p)}${provisional?.p === now.p ? `(${provisional.weeks}주치 잠정)` : ""} ${fmt(now.v)}`
        }, ${monthText(before.p)}(${fmt(before.v)}) 대비 ${moveOf(now.v, before.v).text}, 직전 3개월 평균(${fmt(prior3)})${Math.abs(gap) < 0.5 ? "과 유사한 수준" : gap > 0 ? " 상회" : " 하회"}`,
        tone: Math.abs(gap) < 0.5 ? "flat" : gap > 0 ? "up" : "down",
      });
    }
    const conditions: string[] = [];
    const week = context?.weeks.at(-1);
    if (week && week.kospi !== null) conditions.push(`KOSPI 주간 ${fmt(week.kospi)}`);
    if (week && week.usdkrw !== null) conditions.push(`원/달러 환율 주간 ${fmt(week.usdkrw)}`);
    const price = (context?.prices ?? []).filter((item) => item.all !== null).at(-1);
    if (price && price.all !== null) conditions.push(`농축수산물 소매가 전년比 ${fmt(price.all)}`);
    if (week && week.holidays !== null && week.holidaysYearAgo !== null && week.holidays !== week.holidaysYearAgo) {
      conditions.push(`평일 공휴일 ${week.holidays}일(전년 같은 주 ${week.holidaysYearAgo}일)`);
    }
    if (conditions.length) bullets.push({ tag: "소비 여건", text: conditions.join(", "), tone: "flat" });

    const authored = authoredOverall("weekly", latest.p, ctx.get);
    authoredUsed = authored !== null;
    overall = authored ?? fallback;
  }
  if (allDown && cardMa && cardMa.v >= 0) {
    bullets.push({
      tag: "전체와 업종",
      text: "전체에는 업종별로 공표되지 않는 지출(7개 업종 밖)이 포함돼 전체와 업종별 방향 상이 가능",
      tone: "flat",
    });
  }
  if (strong.length) bullets.push({ tag: allDown ? "감소폭 작은 업종" : "강세 업종", text: strong.map((x) => `${x.label} 4주 평균 ${fmt(x.ma.v)}(최근 주 ${fmt(x.raw.v)})`).join(", "), tone: toneOf(strong[0].ma.v) });
  if (weak.length) bullets.push({ tag: allDown ? "감소폭 큰 업종" : allUp ? "증가폭 작은 업종" : "약세 업종", text: weak.map((x) => `${x.label} 4주 평균 ${fmt(x.ma.v)}(최근 주 ${fmt(x.raw.v)})`).join(", "), tone: toneOf(weak[0].ma.v) });

  const contextBuilt = context ? contextSectionOf(context.weeks, ctx, context.prices ?? []) : null;
  if (contextBuilt) {
    // 전체 구간 바로 뒤에
    builtSections.splice(1, 0, contextBuilt.section);
  }

  const kpis = [
    kpiOf("wk.card.total", ctx, "국가데이터처 나우캐스트(신한카드)", "신용카드 이용금액의 52주 전 같은 주 대비 증감률"),
    kpiOf("wk.card.total.ma4", ctx, "국가데이터처 나우캐스트(신한카드)", "위 증감률의 4주 이동평균"),
  ].filter((kpi): kpi is BriefKpi => kpi !== null);
  // 지표 카드 아래 각주 (사용자 지시, 2026-11-30). 나우캐스트 포털의 지표 소개(nowcastInfo.do)에서 확인한 것만 적는다:
  // 신용카드 이용금액은 "가계 — 가계지출" 부문(신한카드). 포괄 범위의 세부 기준(온라인·해외 결제 포함 여부 등)은 포털에 공개돼 있지 않아 적지 않는다.
  // 카드마다 붙이던 "주) …" 각주는 뺐다 — 같은 설명이 되풀이되지 않게 (사용자 지시, 2026-12-01)

  return applyCommentary({
    // 몇 주차인지 괄호로 (사용자 지시, 2026-12-01) — 주 기준일(금요일)이 그 달의 몇 번째 금요일인지로 센다: 11/13 은 11월 2주차
    periodLabel: `${latest.p.slice(2, 4)}년 ${Number(latest.p.slice(5, 7))}월 ${Math.ceil(Number(latest.p.slice(8, 10)) / 7)}주차(~${Number(latest.p.slice(5, 7))}/${Number(latest.p.slice(8, 10))}일)`,
    basis: "YoY(52주 전 같은 주 대비) · 주 기준일은 금요일 · 한 주 값과 4주 평균을 함께 본다",
    headline: overall ?? headline,
    // 써 둔 총평 아래에는 등락을 되풀이하는 줄을 두지 않는다 — 수치는 바로 아래 지표 카드에 있다
    ...(overall && !authoredUsed ? { subHeadline } : {}),
    bullets,
    kpis,
    sections: builtSections,
    others: WEEKLY_OTHERS.map((item) => otherRowOf(item, ctx)).filter((row): row is BriefOtherRow => row !== null),
    // 월간환산 그래프가 견주는 공식 통계(소매판매 · 서비스업생산)도 함께 적는다
    sources: sourcesOf(builtSections, monthlyAdded ? [SRC_RETAIL, SRC_SERVICE] : []),
    notes: [
      "문장은 수치에서 규칙으로 뽑은 사실 요약이다 — 전주 대비 방향, 연속 증감, 최근 몇 주來 최고·최저, 4주 평균의 흐름. 원인 해석은 담지 않는다.",
      "맨 위 총평은 배경을 확인해 써 둔 주에는 이유를 담은 문장이, 아직 써 두지 않은 주에는 카드 이용금액 4주 평균의 흐름만 적은 문장이 나온다.",
      "주간 값은 명절·연휴가 어느 주에 들었는지에 따라 크게 튄다 — 방향은 4주 평균으로 판단하는 편이 안전하다.",
      "카드 이용금액의 '전체'는 업종 합계가 아니다 — 포털이 따로 공표하는 업종은 7개뿐이고 전체에는 그 밖의 지출이 들어 있어, 전체와 업종별 증감의 방향이 다를 수 있다.",
      "나우캐스트의 업종 분류에는 화장품(뷰티)이 따로 없어 주간 브리핑에는 뷰티 구간이 없다.",
      ...(monthlyAdded
        ? [
            "오른쪽 '월간환산' 그래프는 그 품목의 소매판매액지수·서비스업생산지수(모두 경상)와 카드 이용금액의 월간환산을 전년동월비로 견준 것이다 — 카드는 주간 지수를 달별로 평균했고, 공식 통계는 한두 달 늦게 나와 그 뒤의 달은 카드 선만 점선으로 이어진다. 덜 찬 달의 카드 값은 잠정이다.",
          ]
        : []),
      "소비 여건(물가·금융·날씨)은 카드 지표와 나란히 보여 주는 참고 자료다 — 날씨는 재분석 자료의 5대 도시 평균, 미세먼지는 모형값이라 기상청·에어코리아 관측과 다를 수 있다.",
      ...(context?.notes ?? []),
    ],
  }, "weekly", latest.p);
}

// ───────────────────────── 워드 보고서(주간) ─────────────────────────

/** 워드 보고서의 품목별 그래프 — 양식(documents/consumption-report-template.docx)의 표 순서 그대로 */
const REPORT_CHARTS: Array<{ title: string; clip?: boolean; series: Array<{ key: string; name: string; role: "official" | "real" | "card" }> }> = [
  {
    title: "전체",
    series: [
      { key: "retail.total.real", name: "소매판매(실질)", role: "real" },
      { key: "retail.total", name: "소매판매(명목)", role: "official" },
      { key: "card.total", name: "신용카드 이용", role: "card" },
    ],
  },
  { title: "의류 및 신발", series: [{ key: "retail.clothing", name: "소매판매(명목)", role: "official" }, { key: "card.fashion", name: "신용카드 이용", role: "card" }] },
  { title: "음식료품", clip: true, series: [{ key: "retail.food", name: "소매판매(명목)", role: "official" }, { key: "card.food", name: "신용카드 이용(주류/담배포함)", role: "card" }] },
  { title: "음식서비스", series: [{ key: "service.dining", name: "서비스업 생산(명목)", role: "official" }, { key: "card.dining", name: "신용카드 이용", role: "card" }] },
  { title: "여가서비스", series: [{ key: "service.leisure", name: "서비스업 생산(명목)", role: "official" }, { key: "card.leisure", name: "신용카드 이용", role: "card" }] },
  { title: "숙박서비스", series: [{ key: "service.lodging", name: "서비스업 생산(명목)", role: "official" }, { key: "card.lodging", name: "신용카드 이용", role: "card" }] },
];
const REPORT_MONTHS = 25;
/** [공식통계] 줄에서 "○○·○○ 중심 부진"으로 꼽을 후보 — 소매판매액지수의 주요 품목 */
const REPORT_RETAIL_ITEMS: Array<[string, string]> = [
  ["retail.car", "승용차"],
  ["retail.appliance", "가전"],
  ["retail.telecom", "통신기기"],
  ["retail.furniture", "가구"],
  ["retail.clothing", "의복"],
  ["retail.shoesbags", "신발 및 가방"],
  ["retail.food", "음식료품"],
  ["retail.medicine", "의약품"],
  ["retail.cosmetics", "화장품"],
  ["retail.fuel", "차량연료"],
];

/**
 * 주간 워드 보고서 자료 — 요약 상자의 다섯 줄, 지표 그림 둘(최근 6주), 품목별 월간 그래프 여섯.
 * 문장은 배경 파일의 report 에 써 둔 줄이 있으면 그것을(원인 설명), 없으면 수치에서 규칙으로 만든다(사실만).
 * 그래프·수치·주차는 내려받을 때마다 최근 자료로 바뀐다.
 */
function weeklyReportOf(
  source: Record<string, Point[]>,
  monthly: Record<string, Yoy>,
  extra: Record<string, Level>,
  context: { weeks: WeekContext[]; prices?: PriceWeek[] } | null,
  view: BriefView
): WeeklyReport | null {
  const weekly: Record<string, Yoy> = {};
  for (const { code } of WEEKLY_INDUSTRIES) {
    const built = weeklySeriesOf(source[`card:${code}`] ?? []);
    weekly[`wk.card.${code}`] = built.raw;
    weekly[`wk.card.${code}.ma4`] = built.ma4;
  }
  const raw = weekly["wk.card.total"];
  const ma = weekly["wk.card.total.ma4"];
  const latest = raw.at(-1);
  const cardMonthly = monthly["card.total"] ?? [];
  if (!latest || raw.length < 6 || ma.length < 6 || cardMonthly.length < 2) return null;

  const week = latest.p;
  const weekLabel = `${Number(week.slice(5, 7))}월 ${Math.ceil(Number(week.slice(8, 10)) / 7)}주차`;
  const seriesOf = (key: string): Yoy => (key.startsWith("wk.") ? weekly[key] : monthly[key] ?? extra[key]) ?? [];
  const bare = (value: number) => `${value > 0 ? "+" : value < 0 ? "△" : ""}${Math.abs(value).toFixed(1)}`;
  const pairOf = (series: Yoy) => `${bare(series.at(-2)!.v)}→${fmt(series.at(-1)!.v)}`;
  /** 써 둔 문장의 {열쇠} 를 값으로 — 값을 못 찾으면 null(규칙 문장을 쓴다) */
  const fill = (template: string | undefined): string | null => {
    if (!template) return null;
    let missing = false;
    const text = template.replace(/\{([\w.]+?)(?::(prev|pair))?\}/g, (_, key: string, mode?: string) => {
      const series = seriesOf(key);
      if (!series.length || (mode && series.length < 2)) {
        missing = true;
        return "";
      }
      return mode === "pair" ? pairOf(series) : fmt(series.at(mode === "prev" ? -2 : -1)!.v);
    });
    return missing ? null : text;
  };
  const entry = COMMENTARY.weekly?.[week]?.report;
  const authored: string[] = [];
  const pick = (name: "card" | "food" | "fashion" | "official", auto: string): string => {
    const text = fill(entry?.[name]);
    if (text) authored.push(name);
    return text ?? auto;
  };
  const red = (text: string) => `{{${text}}}`;

  // [카드소비] — 흐름 한마디 + 월간환산 · 4주 평균(4주 전 값)
  const maNow = ma.at(-1)!.v;
  const maBefore = ma.at(-5)!.v;
  const flow = cardFlowOf(maNow, maBefore);
  const flowPrev = cardFlowOf(ma.at(-2)!.v, ma.at(-6)!.v);
  const cardPhrase = pick("card", flow === flowPrev && !flow.endsWith("유지") && !flow.endsWith("지속") && !flow.endsWith("횡보") ? `${flow} 지속` : flow);
  const card = `${cardPhrase}, 월간환산(YoY) ${red(fmt(cardMonthly.at(-1)!.v))}, 4주 평균(YoY) ${red(fmt(maNow))}(4주 前 ${fmt(maBefore)})`;

  // (식생활) — 카드 월간환산(음식료품 · 외식)과 그 달까지 나온 물가(신선식품 · 외식)
  const moveText = (key: string) => {
    const series = seriesOf(key);
    return series.length >= 2 ? moveOf(series.at(-1)!.v, series.at(-2)!.v).text : null;
  };
  const foodParts: string[] = [];
  for (const [cardKey, label, cpiKey, cpiLabel] of [
    ["card.food", "내식소비", "ctx.cpiFresh", "신선식품 물가"],
    ["card.dining", "외식소비", "ctx.cpiDining", "외식물가"],
  ] as const) {
    const now = seriesOf(cardKey).at(-1);
    const move = moveText(cardKey);
    if (!now || !move) continue;
    const cpi = seriesOf(cpiKey).at(-1);
    foodParts.push(`${cpi ? `${cpiLabel} ${cpi.v > 0 ? "상승" : cpi.v < 0 ? "하락" : "보합"}(${fmt(cpi.v)}) 속 ` : ""}${label}(${fmt(now.v)}) ${move}`);
  }
  const food = pick("food", foodParts.join(", "));

  // (의류·신발) — 카드 월간환산의 직전 달 → 이번 달, 기온(전년 같은 주 대비)
  const fashionSeries = seriesOf("card.fashion");
  const weekCtx = context?.weeks.at(-1);
  const tempGap = weekCtx && weekCtx.temp !== null && weekCtx.tempYearAgo !== null ? weekCtx.temp - weekCtx.tempYearAgo : null;
  const fashion = pick(
    "fashion",
    fashionSeries.length >= 2
      ? `${tempGap !== null && Math.abs(tempGap) >= 0.5 ? `전년보다 ${tempGap > 0 ? "높은" : "낮은"} 기온(${tempGap > 0 ? "+" : "△"}${Math.abs(tempGap).toFixed(1)}℃) 속 ` : ""}${moveText("card.fashion")}(${pairOf(fashionSeries)})`
      : ""
  );

  // (소비 여건) — 화면의 [소비 여건] 줄 그대로, 수치만 강조
  // 한 줄에 들어가게 "원/달러 환율 주간"은 "원/달러 주간"으로 줄인다(△ 가 셋이면 넘친다)
  const contextLine = (view.bullets.find((bullet) => bullet.tag === "소비 여건")?.text ?? "").replace("원/달러 환율 주간", "원/달러 주간").replace(/[+△]?\d+(?:\.\d+)?%/g, (value) => red(value));

  // [공식통계] — 가장 최근에 발표된 달의 소매판매(명목)
  const retail = seriesOf("retail.total");
  let officialAuto = "";
  if (retail.length >= 2) {
    const now = retail.at(-1)!;
    const before = retail.at(-2)!;
    const slowed = now.v < before.v;
    const ranked = REPORT_RETAIL_ITEMS.map(([key, label]) => ({ label, at: seriesOf(key).find((x) => x.p === now.p) }))
      .filter((item): item is { label: string; at: { p: string; v: number } } => Boolean(item.at))
      .sort((a, b) => (slowed ? a.at.v - b.at.v : b.at.v - a.at.v))
      .slice(0, 3);
    const types = (["retail.durable", "retail.semidurable", "retail.nondurable"] as const)
      .map((key) => ({ name: nameOf(key), at: seriesOf(key).find((x) => x.p === now.p) }))
      .filter((item) => item.at)
      .map((item) => `${item.name} ${fmt(item.at!.v)}`);
    officialAuto =
      `${WORDS.monthly.periodText(now.p)} 소비는 ${ranked.length ? `${ranked.map((x) => x.label).join("·")} 중심 ${slowed ? "부진" : "호조"}` : ""}` +
      `${types.length ? `(${types.join(" ")})` : ""}${ranked.length ? " 등에 " : " "}명목 ${moveOf(now.v, before.v).text}(${pairOf(retail)})`;
  }
  const official = pick("official", officialAuto);

  // 지표 그림 — 최근 6주
  const tileOf = (label: string, series: Yoy) => {
    const shown = series.slice(-6);
    return { label, value: shown.at(-1)!.v, periods: shown.map((x) => WORDS.weekly.chartLabel(x.p)), values: shown.map((x) => x.v) };
  };

  // 품목별 그래프 — 카드 월간환산의 최근 달까지 25개월
  const lastMonth = cardMonthly.at(-1)!.p;
  const months: string[] = [];
  for (let i = REPORT_MONTHS - 1; i >= 0; i -= 1) {
    const date = new Date(Date.UTC(Number(lastMonth.slice(0, 4)), Number(lastMonth.slice(5, 7)) - 1 - i, 1));
    months.push(date.toISOString().slice(0, 7));
  }
  const charts: ReportChart[] = REPORT_CHARTS.map((spec) => ({
    title: spec.title,
    ...(spec.clip ? { clip: true } : {}),
    months,
    series: spec.series.map((item) => {
      const byP = new Map(seriesOf(item.key).map((x) => [x.p, x.v]));
      return { name: item.name, role: item.role, values: months.map((p) => byP.get(p) ?? null) };
    }),
  }));

  return {
    week,
    weekLabel,
    lines: { card, food, fashion, context: contextLine, official },
    authored,
    tiles: [tileOf("카드 이용금액", raw), tileOf("카드 이용금액 4주 평균", ma)],
    charts,
  };
}

// ───────────────────────── 조회 ─────────────────────────

const TTL_MS = 6 * 60 * 60 * 1000;
const MIN_REFRESH_GAP_MS = 60 * 1000;
const FAIL_BACKOFF_MS = 10 * 60 * 1000;
const CARD_GAP_MS = 350;
/** 전년동기대비와 "최근 N개월來"를 보려면 몇 해가 필요하다 */
const MONTHLY_START = "201901";
const QUARTERLY_START = "2017Q1";

type Memo = {
  brief: ConsumptionBrief | null;
  expiresAt: number;
  attemptedAt: number;
  failedAt: number;
  inflight: Promise<ConsumptionBrief> | null;
  /** 나우캐스트가 막혔을 때 쓰는 지난 카드 주간 자료 */
  cardWeekly: Record<string, Point[]>;
};
const memo: Memo = ((globalThis as Record<string, unknown>).__consumptionBrief ??= {
  brief: null,
  expiresAt: 0,
  attemptedAt: 0,
  failedAt: 0,
  inflight: null,
  cardWeekly: {},
}) as Memo;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 한 번에 몇 개씩만 — ECOS 자체 상한(3분 120회)을 넘지 않게 */
async function pooled<T>(jobs: Array<() => Promise<T>>, size: number): Promise<T[]> {
  const results: T[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, jobs.length) }, async () => {
      while (next < jobs.length) {
        const index = next;
        next += 1;
        results[index] = await jobs[index]();
      }
    })
  );
  return results;
}

async function fetchQuarterlyLevels(table: string, code: string): Promise<Level> {
  const apiKey = process.env.ECOS_API_KEY?.trim();
  if (!apiKey) throw new Error("ECOS_API_KEY 가 설정되지 않았습니다.");
  const now = new Date(Date.now() + 9 * 3_600_000);
  const end = `${now.getUTCFullYear()}Q${Math.ceil((now.getUTCMonth() + 1) / 3)}`;
  const url = `https://ecos.bok.or.kr/api/StatisticSearch/${encodeURIComponent(apiKey)}/json/kr/1/200/${table}/Q/${QUARTERLY_START}/${end}/${code}`;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`ECOS HTTP ${res.status}`);
  const json = (await res.json()) as { StatisticSearch?: { row?: Array<{ TIME: string; DATA_VALUE: string }> }; RESULT?: { CODE: string; MESSAGE: string } };
  if (json.RESULT && json.RESULT.CODE !== "INFO-200") throw new Error(`ECOS ${json.RESULT.CODE}: ${json.RESULT.MESSAGE}`);
  return (json.StatisticSearch?.row ?? [])
    .map((row) => ({ p: row.TIME, v: Number(row.DATA_VALUE) }))
    .filter((x) => /^\d{4}Q[1-4]$/.test(x.p) && Number.isFinite(x.v))
    .sort((a, b) => a.p.localeCompare(b.p));
}

async function build(): Promise<ConsumptionBrief> {
  // 오래 걸리는 조회들을 처음에 한꺼번에 띄운다 — 차례로 받으면 배포 서버에서 60초를 넘겨 끊겼다(504, 2026-11-30).
  // 나우캐스트(주간 화면 자료)는 15초쯤, 여건(날씨·물가·금융)과 극장은 각각 몇 초 걸린다. 아래에서 쓰는 곳에서 기다린다.
  const weeklyDataPromise = getConsumptionData(false).catch(() => null);
  const periodContextPromise = loadPeriodContext().catch((error: unknown) => ({
    monthly: {} as Record<string, Level>,
    quarterly: {} as Record<string, Level>,
    notes: [`소비 여건 자료를 받지 못했다(${error instanceof Error ? error.message : "오류"}).`],
  }));
  const cinemaYear = new Date(Date.now() + 9 * 3_600_000).getUTCFullYear();
  const cinemaMonthlyPromise = fetchCinemaMonthly(cinemaYear - 4, cinemaYear).then(
    (rows) => ({ rows, error: null as string | null }),
    (error: unknown) => ({ rows: [], error: error instanceof Error ? error.message : "알 수 없는 오류" })
  );
  const status: SourceStatus[] = [];
  const endMonth = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 7).replace("-", "");
  const keys = Object.keys(IND);

  // ① ECOS 월간(소매판매·서비스업생산)과 분기(국민계정)
  const monthlyLevel: Record<string, Level> = {};
  const quarterlyLevel: Record<string, Level> = {};

  // ①-0 KOSIS — 발표 당일에 실린다. 표·항목(경상/불변)별로 한 번씩, 네 번이면 다 받는다. 실패하면 아래 ECOS 가 그 계열을 받는다.
  let kosisNote: string | null = null;
  if (kosisKey()) {
    const groups = new Map<string, { tblId: string; itmId: string; items: Array<{ key: string; code: string }> }>();
    for (const key of keys) {
      const src = IND[key].src;
      if (src.kind !== "retail" && src.kind !== "service") continue;
      const code = src.kind === "retail" ? src.code : KOSIS_SERVICE_CODE[src.code];
      if (!code) continue;
      const tblId = src.kind === "retail" ? "DT_1K41012" : "DT_1KC2020";
      const itmId = src.real ? "T2" : "T1";
      const group = groups.get(`${tblId}:${itmId}`) ?? { tblId, itmId, items: [] };
      group.items.push({ key, code });
      groups.set(`${tblId}:${itmId}`, group);
    }
    let got = 0;
    for (const group of groups.values()) {
      try {
        const byCode = await fetchKosisMonthly({
          orgId: "101",
          tblId: group.tblId,
          itmId: group.itmId,
          codes: [...new Set(group.items.map((item) => item.code))],
          start: MONTHLY_START,
          end: endMonth,
        });
        for (const item of group.items) {
          const points = byCode[item.code];
          if (!points?.length) continue;
          monthlyLevel[item.key] = monthlyLevels(points);
          status.push({ key: `brief:${item.key}`, label: IND[item.key].name, ok: true, count: points.length });
          got += 1;
        }
      } catch (error) {
        kosisNote = `KOSIS 조회 실패(${error instanceof Error ? error.message : "오류"}) — 그 계열은 ECOS 로 받았다.`;
      }
    }
    if (!got && !kosisNote) kosisNote = "KOSIS 에서 받은 계열이 없어 ECOS 로 받았다.";
  }

  await pooled(
    keys
      .filter((key) => IND[key].src.kind !== "card")
      .map((key) => async () => {
        const src = IND[key].src;
        if (src.kind === "card" || src.kind === "cinema") return;
        // KOSIS 에서 이미 받은 계열은 건너뛴다
        if (monthlyLevel[key]?.length) return;
        try {
          if (src.kind === "na") {
            quarterlyLevel[key] = await fetchQuarterlyLevels(src.table, src.code);
          } else {
            const retail = src.kind === "retail";
            const points = await fetchEcosSeries({
              statCode: retail ? "901Y100" : "901Y038",
              cycle: "M",
              itemCode1: src.code,
              itemCode2: retail ? (src.real ? "T2" : "T1") : src.real ? "2" : "1",
              start: MONTHLY_START,
              end: endMonth,
            });
            monthlyLevel[key] = monthlyLevels(points);
          }
          const count = (monthlyLevel[key] ?? quarterlyLevel[key] ?? []).length;
          status.push({ key: `brief:${key}`, label: nameOf(key), ok: count > 0, count, message: count ? undefined : "응답에 데이터가 없습니다." });
        } catch (error) {
          status.push({ key: `brief:${key}`, label: nameOf(key), ok: false, count: 0, message: error instanceof Error ? error.message : "알 수 없는 오류" });
        }
      }),
    6
  );

  // ①-2 소비자동향조사 — 수준 지표
  const csiMonthly: Record<string, Level> = {};
  await pooled(
    Object.keys(CSI).map((key) => async () => {
      try {
        const points = await fetchEcosSeries({ statCode: "511Y002", cycle: "M", itemCode1: CSI[key].code, itemCode2: "99988", start: MONTHLY_START, end: endMonth });
        csiMonthly[key] = monthlyLevels(points);
        status.push({ key: `brief:${key}`, label: CSI[key].name, ok: points.length > 0, count: points.length, message: points.length ? undefined : "응답에 데이터가 없습니다." });
      } catch (error) {
        status.push({ key: `brief:${key}`, label: CSI[key].name, ok: false, count: 0, message: error instanceof Error ? error.message : "알 수 없는 오류" });
      }
    }),
    4
  );
  // ①-3 극장 관객수 — KOBIS 월별 통계. 이번 달은 아직 덜 찼으므로 뺀다
  const cinemaLevels: Record<string, Level> = {};
  try {
    const nowKst = new Date(Date.now() + 9 * 3_600_000);
    const thisMonth = nowKst.toISOString().slice(0, 7);
    const cinemaMonthly = await cinemaMonthlyPromise;
    if (cinemaMonthly.error) throw new Error(cinemaMonthly.error);
    const rows = cinemaMonthly.rows.filter((row) => row.month < thisMonth);
    for (const key of keys) {
      const src = IND[key].src;
      if (src.kind !== "cinema") continue;
      monthlyLevel[key] = rows.map((row) => ({ p: row.month, v: row[src.field] }));
      cinemaLevels[key] = monthlyLevel[key];
      status.push({ key: `brief:${key}`, label: IND[key].name, ok: rows.length > 0, count: rows.length, message: rows.length ? undefined : "KOBIS 표를 읽지 못했습니다." });
    }
  } catch (error) {
    status.push({ key: "brief:cinema.total", label: "극장 관객수", ok: false, count: 0, message: error instanceof Error ? error.message : "알 수 없는 오류" });
  }
  Object.assign(csiMonthly, cinemaLevels);

  // ①-4 월간·분기 소비 여건(날씨·물가·금융)
  const periodContext = await periodContextPromise;
  Object.assign(csiMonthly, periodContext.monthly);

  const csiQuarterly: Record<string, Level> = Object.fromEntries(Object.entries(csiMonthly).map(([key, level]) => [key, quarterlyLevels(level)]));

  // ② 카드 주간 지수 — 주간 화면의 조회가 끝난 뒤에 순차로 (포털은 요청이 몰리면 빈 응답을 준다)
  const weeklyData = await weeklyDataPromise;
  const cardWeekly: Record<string, Point[]> = {};
  let throttled: string | null = null;
  for (const key of keys) {
    const src = IND[key].src;
    if (src.kind !== "card") continue;
    if (throttled) {
      status.push({ key: `brief:${key}`, label: nameOf(key), ok: false, count: 0, message: throttled });
      continue;
    }
    try {
      const points = await fetchNowcastSeries("card", src.code, CONSUMPTION_GROUPS.card.clsCode ?? INDUSTRY_CLS_CODE, "0");
      if (points.length) cardWeekly[key] = points;
      status.push({ key: `brief:${key}`, label: nameOf(key), ok: points.length > 0, count: points.length, message: points.length ? undefined : "응답에 데이터가 없습니다." });
      await sleep(CARD_GAP_MS);
    } catch (error) {
      const message = error instanceof Error ? error.message : "알 수 없는 오류";
      if (error instanceof EmptyResponseError) throttled = message;
      status.push({ key: `brief:${key}`, label: nameOf(key), ok: false, count: 0, message });
    }
  }
  // 그래프에 표시할 사건 — 못 받으면 지난번 것을 그대로 쓴다
  if (!throttled) {
    try {
      const events = await fetchNowcastEvents();
      if (events.length) chartEvents = events;
    } catch {
      // 표시가 빠질 뿐이라 조용히 넘어간다
    }
  }

  // 못 받은 카드 계열은 지난 자료로 메운다
  const staleCard: string[] = [];
  for (const key of keys) {
    if (IND[key].src.kind !== "card") continue;
    if (cardWeekly[key]) memo.cardWeekly[key] = cardWeekly[key];
    else if (memo.cardWeekly[key]) {
      cardWeekly[key] = memo.cardWeekly[key];
      staleCard.push(nameOf(key));
    }
  }

  // ③ 월간·분기 전년동기대비로
  const monthly: Record<string, Yoy> = {};
  const quarterly: Record<string, Yoy> = {};
  const provisional = new Map<string, { p: string; weeks: number }>();
  for (const key of keys) {
    const src = IND[key].src;
    if (src.kind === "card") {
      const card = cardSeries(cardWeekly[key] ?? []);
      monthly[key] = card.monthly;
      quarterly[key] = card.quarterly;
      if (card.provisional) provisional.set(key, card.provisional);
    } else if (src.kind === "na") {
      quarterly[key] = yoyOf(quarterlyLevel[key] ?? []);
    } else {
      monthly[key] = yoyOf(monthlyLevel[key] ?? []);
      quarterly[key] = yoyOf(quarterlyLevels(monthlyLevel[key] ?? []));
    }
  }

  const cardNote = Object.keys(cardWeekly).length ? [] : ["카드 이용금액(나우캐스트)을 받지 못해 카드 관련 수치·문장이 빠져 있다."];
  Object.assign(csiQuarterly, periodContext.quarterly);
  cardNote.push(...periodContext.notes);
  if (kosisNote) cardNote.push(kosisNote);
  // 산업활동동향은 다음 달 말에 발표되고 ECOS 에는 그보다 하루 이틀 늦게 실린다 — 발표됐을 때인데 아직 안 실렸으면 화면에 알린다
  {
    const nowKst = new Date(Date.now() + 9 * 3_600_000);
    const expected = new Date(Date.UTC(nowKst.getUTCFullYear(), nowKst.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
    const latestOfficial = monthly["retail.total"]?.at(-1)?.p;
    if (latestOfficial && latestOfficial < expected && nowKst.getUTCDate() >= 28) {
      cardNote.push(
        `${Number(expected.slice(5, 7))}월 산업활동동향(소매판매·서비스업생산)은 발표 시기가 됐지만 ${kosisKey() ? "KOSIS·ECOS" : "한국은행 ECOS"} 에 아직 실리지 않아 ${Number(latestOfficial.slice(5, 7))}월까지만 반영돼 있다 — ECOS 에 올라오면 자동으로 바뀐다.`
      );
    }
  }
  const monthlyView = viewOf("monthly", monthly, provisional, cardNote, csiMonthly);
  const quarterlyView = viewOf("quarterly", quarterly, new Map(), cardNote, csiQuarterly);

  // 기간별 화면 — 올해 1월(1분기)부터 최근 기간까지 (사용자 지시, 2026-11-30). 지난 기간은 그 기간까지의 자료만 남기고 같은 규칙으로 다시 만든다.
  // 공식 통계(소매판매)가 나온 기간이 기준이다 — 새 달이 발표되면 버튼이 하나 늘고, 해가 바뀌면 새해 1월부터 다시 쌓인다.
  const cutAt = <T extends { p: string }>(map: Record<string, T[]>, asOf: string): Record<string, T[]> =>
    Object.fromEntries(Object.entries(map).map(([key, list]) => [key, list.filter((item) => item.p <= asOf)]));
  const PAST_NOTE = "지난 기간의 화면은 그 기간까지의 자료만으로 다시 계산한 것이다 — 이후 수정된 통계값이 반영돼 있어 당시 발표치와 조금 다를 수 있다.";
  const periodViews = (mode: Mode, series: Record<string, Yoy>, levels: Record<string, Level>, latestView: BriefView | null): BriefPeriodView[] => {
    const official = series["retail.total"] ?? [];
    const last = official.at(-1)?.p;
    if (!last || !latestView) return [];
    const year = last.slice(0, 4);
    const out: BriefPeriodView[] = [];
    for (const { p } of official) {
      if (!p.startsWith(year)) continue;
      const view = p === last ? latestView : viewOf(mode, cutAt(series, p), new Map(), [...cardNote, PAST_NOTE], cutAt(levels, p));
      if (view) out.push({ key: p, label: WORDS[mode].periodText(p), view });
    }
    return out;
  };
  const monthlyViews = periodViews("monthly", monthly, csiMonthly, monthlyView);
  const quarterlyViews = periodViews("quarterly", quarterly, csiQuarterly, quarterlyView);
  const weekContext = weeklyData?.series["card:total"]?.length
    ? await loadWeekContexts(weeklyData.series["card:total"]).catch((error: unknown) => ({ weeks: [], notes: [`소비 여건 자료를 받지 못했다(${error instanceof Error ? error.message : "오류"}).`] }))
    : null;
  // 농축수산물 소매가 — 카드 지표의 최근 13주 기준일마다
  let weekContextWithPrices: { weeks: WeekContext[]; notes: string[]; prices?: PriceWeek[] } | null = weekContext;
  if (weekContext && weeklyData?.series["card:total"]?.length) {
    const bases = weeklyData.series["card:total"].slice(-13).map((point) => point.date);
    const priced = await loadPriceWeeks(bases).catch(() => ({ weeks: [] as PriceWeek[], note: "농축수산물 소매가(KAMIS)를 받지 못했다." }));
    weekContextWithPrices = { ...weekContext, prices: priced.weeks, notes: [...weekContext.notes, ...(priced.note ? [priced.note] : [])] };
  }
  // 극장 관객수(주간) — KOBIS 일별 값을 주 기준일까지 7일씩 더하고, 52주 전 같은 주와 견준다
  let weeklyCinema: { yoy: Record<string, Yoy>; levels: Record<string, Level> } | null = null;
  // 이번 달(덜 찬 달)의 극장 관객수 잠정치 — 1일부터 어제까지의 합계를 1년 전 같은 날짜들의 합계와 견준다.
  // 주간 브리핑의 월간환산 그래프에만 쓴다(사용자 지시, 2026-11-30: 극장 그래프도 최근 달까지). 월간 브리핑은 다 찬 달만 쓴다.
  let cinemaMonthProvisional: { p: string; v: number; days: number } | null = null;
  if (weeklyData?.series["card:total"]?.length) {
    try {
      const bases = weeklyData.series["card:total"].slice(-17).map((point) => point.date);
      const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
      const daysOf = (base: string) => Array.from({ length: 7 }, (_, i) => shift(base, i - 6));
      const todayKst = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
      const thisMonth = todayKst.slice(0, 7);
      const months = [
        ...bases.flatMap((base) => [...daysOf(base), ...daysOf(shift(base, -364))].map((date) => date.slice(0, 7))),
        thisMonth,
        prevYear(thisMonth),
      ];
      const daily = await fetchCinemaDaily(months);
      {
        // 오늘 값은 아직 덜 찼으므로 어제까지. 1일부터 빠짐없이 있고 1년 전 같은 날짜가 모두 있을 때만, 그리고 한 주 이상 쌓였을 때만
        const days = [...daily.keys()].filter((date) => date.startsWith(thisMonth) && date < todayKst).sort();
        const before = days.map((date) => daily.get(prevYear(date))?.admissions);
        const complete = days.length >= 7 && days.length === Number(days.at(-1)!.slice(8, 10)) && before.every((value) => typeof value === "number");
        if (complete) {
          const sumNow = days.reduce((sum, date) => sum + daily.get(date)!.admissions, 0);
          const sumBefore = (before as number[]).reduce((a, b) => a + b, 0);
          if (sumNow > 0 && sumBefore > 0) cinemaMonthProvisional = { p: thisMonth, v: Number(((sumNow / sumBefore - 1) * 100).toFixed(1)), days: days.length };
        }
      }
      const sumOf = (base: string, field: "admissions" | "sales"): number | null => {
        const values = daysOf(base).map((date) => daily.get(date)?.[field]);
        return values.every((value) => typeof value === "number") ? (values as number[]).reduce((a, b) => a + b, 0) : null;
      };
      const yoy: Record<string, Yoy> = {};
      const levels: Record<string, Level> = {};
      for (const [key, field] of [
        ["wk.cinema.total", "admissions"],
        ["wk.cinema.sales", "sales"],
      ] as const) {
        yoy[key] = [];
        levels[key] = [];
        for (const base of bases) {
          const now = sumOf(base, field);
          const before = sumOf(shift(base, -364), field);
          if (now === null) continue;
          levels[key].push({ p: base, v: now });
          if (before) yoy[key].push({ p: base, v: Number(((now / before - 1) * 100).toFixed(1)) });
        }
      }
      const raw = yoy["wk.cinema.total"];
      yoy["wk.cinema.total.ma4"] = raw
        .map((item, index) => (index < 3 ? null : { p: item.p, v: Number(mean(raw.slice(index - 3, index + 1).map((x) => x.v)).toFixed(1)) }))
        .filter((x): x is { p: string; v: number } => x !== null);
      weeklyCinema = { yoy, levels };
      status.push({ key: "brief:wk.cinema", label: "극장 관객수(주간)", ok: raw.length > 0, count: raw.length, message: raw.length ? undefined : "KOBIS 일별 표를 읽지 못했습니다." });
    } catch (error) {
      status.push({ key: "brief:wk.cinema", label: "극장 관객수(주간)", ok: false, count: 0, message: error instanceof Error ? error.message : "알 수 없는 오류" });
    }
  }
  const cinemaAdd = cinemaMonthProvisional as { p: string; v: number; days: number } | null;
  const cinemaMonthly = monthly["cinema.total"] ?? [];
  const cinemaExtended = cinemaAdd !== null && cinemaMonthly.length > 0 && cinemaMonthly.at(-1)!.p < cinemaAdd.p;
  const weeklyMonthly = cinemaExtended ? { ...monthly, "cinema.total": [...cinemaMonthly, { p: cinemaAdd.p, v: cinemaAdd.v }] } : monthly;
  const weeklyView = weeklyData
    ? weeklyViewOf(weeklyData.series, weekContextWithPrices, weeklyCinema, {
        series: weeklyMonthly,
        provisional,
        levels: csiMonthly,
        ...(cinemaExtended ? { cinemaProvisional: { p: cinemaAdd.p, days: cinemaAdd.days } } : {}),
      })
    : null;
  if (!monthlyView && !quarterlyView && !weeklyView) {
    throw new Error(status.find((entry) => !entry.ok)?.message ?? "소비동향 브리핑 자료를 받지 못했습니다.");
  }
  // 주간 워드 보고서 자료 — 물가(ctx.cpi…)는 여건 자료에 전년동월비로 들어 있다
  const report = weeklyView && weeklyData ? weeklyReportOf(weeklyData.series, weeklyMonthly, periodContext.monthly, weekContextWithPrices, weeklyView) : null;
  // 주별 화면 — 최근 8주를 주 버튼으로 고른다 (사용자 지시, 2026-12-22). 지난 주는 그 주까지의 자료만 남기고 같은 규칙으로 다시 만든다.
  // 공식 통계는 다음 달 말에 발표되므로, 그 주에 볼 수 있었던 달(주 기준일의 60일 전이 속한 달)까지만 남긴다 — 값은 이후 수정치가 반영된 지금 값이다.
  const weeklyViews: BriefPeriodView[] = [];
  const reports: Record<string, WeeklyReport> = {};
  if (weeklyView && weeklyData) {
    const weeks = weeklyData.series["card:total"].slice(-8).map((point) => point.date);
    const monthBefore = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 7);
    for (const week of weeks) {
      if (week === weeks.at(-1)) {
        weeklyViews.push({ key: week, label: weeklyView.periodLabel, view: weeklyView });
        if (report) reports[week] = report;
        continue;
      }
      try {
        const source = Object.fromEntries(Object.entries(weeklyData.series).map(([key, points]) => [key, points.filter((point) => point.date <= week)]));
        const context = weekContextWithPrices
          ? { weeks: weekContextWithPrices.weeks.filter((x) => x.p <= week), notes: weekContextWithPrices.notes, prices: (weekContextWithPrices.prices ?? []).filter((x) => x.p <= week) }
          : null;
        const cinema = weeklyCinema ? { yoy: cutAt(weeklyCinema.yoy, week), levels: cutAt(weeklyCinema.levels, week) } : null;
        const officialUntil = monthBefore(week, 60);
        const monthlyThen: Record<string, Yoy> = {};
        const provisionalThen = new Map<string, { p: string; weeks: number }>();
        for (const key of keys) {
          const src = IND[key].src;
          if (src.kind === "card") {
            const card = cardSeries((cardWeekly[key] ?? []).filter((point) => point.date <= week));
            monthlyThen[key] = card.monthly;
            if (card.provisional) provisionalThen.set(key, card.provisional);
          } else if (src.kind === "cinema") {
            monthlyThen[key] = (monthly[key] ?? []).filter((x) => x.p < week.slice(0, 7));
          } else if (src.kind !== "na") {
            monthlyThen[key] = (monthly[key] ?? []).filter((x) => x.p <= officialUntil);
          }
        }
        const view = weeklyViewOf(source, context, cinema, { series: monthlyThen, provisional: provisionalThen, levels: csiMonthly });
        if (!view) continue;
        weeklyViews.push({ key: week, label: view.periodLabel, view });
        // 물가는 다음 달 초에 발표된다 — 주 기준일의 32일 전이 속한 달까지
        const built = weeklyReportOf(source, monthlyThen, cutAt(periodContext.monthly, monthBefore(week, 32)), context, view);
        if (built) reports[week] = built;
      } catch {
        // 지난 주 화면 하나를 못 만들어도 나머지는 그대로 낸다
      }
    }
  }
  return polish({
    fetchedAt: new Date().toISOString(),
    report,
    weeklyViews,
    reports,
    weekly: weeklyView,
    monthly: monthlyView,
    quarterly: quarterlyView,
    monthlyViews,
    quarterlyViews,
    status,
    ...(staleCard.length ? { stale: `카드 이용금액 일부(${staleCard.length}개 계열)는 새로 받지 못해 지난 자료를 썼습니다.` } : {}),
  });
}

/**
 * 소비동향 브리핑 한 벌 — 6시간 캐시. force(새로고침)는 마지막 조회 뒤 1분 안이면 무시한다(주간·월간 화면과 같은 규칙).
 * 실패하면 받아 둔 것이 있을 때 그것을 stale 사유와 함께 준다.
 */
export async function getConsumptionBrief(forceRequested = false): Promise<ConsumptionBrief> {
  const now = Date.now();
  const force = forceRequested && now - memo.attemptedAt >= MIN_REFRESH_GAP_MS;
  if (!force && memo.brief && memo.expiresAt > now) return memo.brief;
  if (memo.inflight) return memo.inflight;
  if (!force && memo.failedAt && now - memo.failedAt < FAIL_BACKOFF_MS && memo.brief) return memo.brief;

  memo.attemptedAt = now;
  memo.inflight = (async () => {
    try {
      const brief = await build();
      memo.brief = brief;
      memo.expiresAt = Date.now() + TTL_MS;
      memo.failedAt = 0;
      return brief;
    } catch (error) {
      memo.failedAt = Date.now();
      const message = error instanceof Error ? error.message : "알 수 없는 오류";
      console.warn("[consumption-brief] 조회 실패:", message);
      if (memo.brief) return { ...memo.brief, stale: message };
      throw error;
    } finally {
      memo.inflight = null;
    }
  })();
  return memo.inflight;
}
