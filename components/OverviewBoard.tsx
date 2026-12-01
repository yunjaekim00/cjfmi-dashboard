"use client";

import { IndicatorCard } from "@/components/IndicatorCard";
import { CARD_GROUPS } from "@/lib/catalog";
import type { IndicatorSummary } from "@/lib/types";

/*
 * "종합 지표" — 금리 · 주가 · 환율 · 원자재가 네 묶음 (사용자 지시, 2026-12-01).
 * 묶음마다 파랑 띠 제목을 두고, 그 안에서 한국 · 미국 · 중국 · 일본 · 유럽을 줄로 나눠 카드를 놓는다(원자재는 에너지 · 금속 · 농산물).
 * 어느 묶음의 어느 나라인지 한눈에 보이게 — 제목 띠는 브리핑의 구간 머리와 같은 파랑, 나라 이름은 굵은 글씨에 파랑 막대.
 * 카드의 구성과 순서는 lib/catalog.ts 의 CARDS 가 정한다. 못 받아온 지표는 카드가 빠지고, 사유는 위쪽 안내에 뜬다.
 *
 * 왼쪽 바로가기 (사용자 지시, 2026-12-01) — 소비동향 브리핑의 바로가기와 같은 방식이다:
 * 넓은 화면(1180px 이상)에서는 왼쪽에 붙어 따라오고, 좁으면 위에 한 줄로 눕혀 옆으로 밀어 본다.
 * 묶음 네 개만 적는다 — 나라 · 원자재 종류 같은 세부 목록은 두지 않는다(사용자 지시, 2026-12-01).
 */

const groupAnchor = (group: string) => `ov-${group}`;

function jumpTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function OverviewBoard({ indicators }: { indicators: IndicatorSummary[] }) {
  const groups = CARD_GROUPS.flatMap((group) => {
    const cards = indicators.filter((indicator) => indicator.group === group.id);
    if (!cards.length) return [];
    // 줄(나라)의 순서는 카드가 처음 나온 순서
    return [{ ...group, cards, regions: [...new Set(cards.map((card) => card.region))] }];
  });

  return (
    <div className="grid grid-cols-1 gap-3 min-[1180px]:grid-cols-[150px_minmax(0,1fr)] min-[1180px]:items-start min-[1180px]:gap-5">
      <nav
        aria-label="묶음 바로가기"
        className="sticky top-0 z-10 rounded-lg border-2 border-[#9fb2c8] bg-card px-2 py-1.5 shadow-[0_2px_8px_rgba(31,42,55,0.14)] min-[1180px]:top-3 min-[1180px]:max-h-[calc(100vh-24px)] min-[1180px]:overflow-y-auto min-[1180px]:px-2.5 min-[1180px]:py-2.5 min-[1180px]:shadow-none"
      >
        <p className="hidden border-b border-[#bcd7f0] px-1 pb-1.5 text-[14px] font-bold text-[#00539b] min-[1180px]:block">바로가기</p>
        <ul className="flex gap-1 overflow-x-auto min-[1180px]:mt-1.5 min-[1180px]:block min-[1180px]:space-y-1">
          {groups.map((group, index) => (
            <li key={group.id} className="shrink-0">
              <button
                type="button"
                onClick={() => jumpTo(groupAnchor(group.id))}
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[15px] font-bold whitespace-nowrap text-ink hover:bg-[#eef5fc] hover:text-[#00539b]"
              >
                <span className="text-[13px] text-[#006ecd]">{String(index + 1).padStart(2, "0")}</span>
                {group.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-w-0 space-y-7">
        {groups.map((group) => (
          // 바로가기로 옮겨 갔을 때 위쪽이 화면 끝(좁은 화면에서는 위에 붙은 바로가기)에 가리지 않게 여백을 둔다
          <section key={group.id} id={groupAnchor(group.id)} aria-label={group.label} className="scroll-mt-14 min-[1180px]:scroll-mt-3">
            <h2 className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-lg bg-[#006ecd] px-4 py-2 text-white">
              <span className="text-[19px] font-bold">{group.label}</span>
              <span className="text-[14px] text-white/90">{group.note}</span>
            </h2>
            <div className="mt-3 space-y-3">
              {group.regions.map((region) => (
                <div key={region} className="grid grid-cols-1 gap-x-3 gap-y-2 md:grid-cols-[76px_minmax(0,1fr)]">
                  <h3 className="self-start border-l-[5px] border-[#006ecd] pl-2 text-[16px] leading-tight font-bold text-ink md:mt-3.5">
                    {region}
                  </h3>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
                    {group.cards
                      .filter((card) => card.region === region)
                      .map((card) => (
                        <IndicatorCard key={card.id} indicator={card} />
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
