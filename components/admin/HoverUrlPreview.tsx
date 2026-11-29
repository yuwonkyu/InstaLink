"use client";

import { useState, type ReactNode, type MouseEvent } from "react";

type Props = {
  url: string;
  children: ReactNode;
};

/**
 * 마우스를 올리면 커서 옆에 목적지 URL을 떠 있는 말풍선으로 보여준다.
 * 클릭하기 전에 어디로 연결되는지 한눈에 확인할 수 있도록 — 관리자 페이지에서
 * 의심스러운 가입자의 링크를 검토할 때 사용 (브라우저 기본 상태표시줄보다 눈에 잘 띔).
 */
export default function HoverUrlPreview({ url, children }: Props) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  function handleMove(e: MouseEvent<HTMLSpanElement>) {
    setPos({ x: e.clientX, y: e.clientY });
  }

  return (
    <span
      className="relative inline-block"
      onMouseMove={handleMove}
      onMouseLeave={() => setPos(null)}
    >
      {children}
      {pos && (
        <span
          className="pointer-events-none fixed z-50 max-w-[320px] break-all rounded-lg bg-foreground px-2.5 py-1.5 text-xs font-medium text-white shadow-[0_4px_16px_rgba(17,24,39,0.25)]"
          style={{ left: pos.x + 14, top: pos.y + 14 }}
        >
          {url}
        </span>
      )}
    </span>
  );
}
