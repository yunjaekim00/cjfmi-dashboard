import type { MetadataRoute } from "next";

/**
 * 휴대폰에서 "홈 화면에 추가"했을 때의 이름 · 아이콘 · 여는 방식 (사용자 지시, 2026-12-01).
 * 아이콘은 파랑 바탕에 "CJ FMI" 글자와 막대 · 꺾은선 그래프 — public/icons 의 PNG.
 *   아이폰은 app/apple-icon.png 를 쓰고(모서리는 아이폰이 둥글린다), 안드로이드는 여기 적은 192 · 512 를 쓴다.
 *   그림의 내용을 가운데 80% 안에 두어, 안드로이드가 원이나 둥근 사각으로 잘라도(maskable) 글자가 잘리지 않는다.
 * display 가 standalone 이라 아이콘으로 열면 주소창 없이 앱처럼 뜬다.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CJ FMI 경제지표 대시보드",
    short_name: "CJ FMI",
    description: "실물경제 · 금융/외환/원자재시장 지표를 모아 보는 대시보드",
    start_url: "/",
    display: "standalone",
    background_color: "#efefef",
    theme_color: "#006ecd",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
