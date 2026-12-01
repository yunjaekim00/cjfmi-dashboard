"use client";

import { useSyncExternalStore } from "react";

/*
 * 휴대폰 폭(640px 이하)인가 — SVG 로 직접 그리는 차트가 좌표계를 좁혀 글자가 작아지지 않게 할 때 쓴다.
 * 배치(열 수 · 여백 · 글자 크기)는 app/globals.css 의 "모바일" 구획이 맡고, 여기서는 CSS 로 못 바꾸는 것만 다룬다.
 * 서버에는 화면이 없어 그때는 false — 하이드레이션 뒤 브라우저 값으로 바뀐다(Dashboard 의 ?tab 과 같은 방식).
 */
const NARROW = "(max-width: 640px)";

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function useNarrow(): boolean {
  return useMedia(NARROW);
}
