@AGENTS.md
@docs/PRODUCT_ANALYSIS.md
@docs/ROADMAP.md

# InstaLink — 프로젝트 규칙 (에이전트 필독)

## 프로젝트 개요
소상공인(카페·미용실·PT·필라테스 등)을 위한 인스타그램 프로필 링크 랜딩페이지 SaaS.
링크트리 대신 서비스 소개 + 후기 + 카카오 문의까지 한 번에 담는 1페이지 사이트를 제공한다.

## 현재 상태 (2026-08-01 기준)
Phase A~C 로드맵 완료. 현재 Phase D (첫 20명 유료 고객 확보) — 마케팅 중심.

## 마케팅·제품 방향 (2026-08-01 확정)
- **니즈 우선**: 기능·성능 나열보다 고객 니즈를 예측·파악해 필요한 서비스로 만족감을 주는 것이 목표
- **변화를 그려주기**: 소상공인·PT·강사가 "쓰고 싶게" — 가격·기능은 당연한 전제, 쓰고 나서 달라지는 모습을 보여주는 메시지로
- **바이오링크 본연 + SEO**: 바이오링크 역할에 충실하면서 SEO를 잘 태우는 것이 핵심
- **스레드(Threads) 유입 중심**: 주 홍보 채널이 스레드 → 모바일 반응형 품질이 곧 전환율. UI/UX 개선의 최우선 기준은 모바일

**완료된 핵심 기능**
- `/[slug]` 동적 공개 페이지 + Supabase 연동
- Supabase Auth 회원가입·로그인·온보딩 (3필드 단순화)
- 대시보드 편집 (탭 4개: 내 페이지·서비스·메뉴·사진·후기·설정)
- 편집 미리보기 패널 (데스크탑 iframe / 모바일 버튼)
- 토스페이먼츠 구독 결제 (Free/Pro 2단계, 2026-09-03부터 — Basic 폐지) + 자동 재시도 cron
- 방문자 통계 + 7일 링크 클릭 차트
- 바이럴 배지 (공개 페이지 푸터, Pro만 숨기기 가능)
- Free 플랜 갤러리 3장 허용
- CTA 위계 개선 (메인 full-width + 보조 소형 버튼)
- 에러 바운더리 (`app/error.tsx`, `app/dashboard/error.tsx`, `app/[slug]/error.tsx`)
- 로그인 없이 데모 체험 (`app/demo/page.tsx`)
- 관리자 대시보드, 레퍼럴, QR코드, 주간 리포트 이메일, AI 소개글 추천
- SEO: 업종별 카테고리 7개, JSON-LD, sitemap, GA4
- Pro 풀 디자인 커스텀 (배경·카드·글자·포인트 색상 + 폰트 4종, 프리셋 우선 UX — `components/dashboard/AppearanceCustomizer.tsx`, 공개 페이지는 `app/[slug]/page.tsx`에서 CSS 변수 주입)
- 신규 가입 게시 유도 (비공개 시 대시보드 `QuickStartCard` 인라인 공개) — 예시 링크 자동 시드는 방문 고객에게 로그인 전용 대시보드·범용 인스타그램 링크가 노출되는 문제로 제거함 (2026-07-26)
- 신규 가입 첫 달 Pro 무료 체험 (`lib/trial.ts`) — 첫 게시 시 free 플랜에만 부여, 만료는 `billing/remind` cron(매일)이 자동으로 free 전환. 'Pro 평생 무료(is_mvp)' 이벤트는 2026-07-31 종료, 기존 is_mvp 유저는 영구 무료 유지
- Basic 요금제 폐지 (2026-09-03) — Free/Pro 2단계로 단순화, Pro 월 ₩7,900 → ₩3,000로 대폭 인하("커피 한 잔 값" 포지셔닝). 기존 Basic 유료 가입자는 `supabase/migrations/migrate_basic_to_pro.sql` 실행으로 Pro 전환(구독 청구액도 함께 갱신). `lib/types.ts`의 `basic` 타입·`PLAN_META.basic`은 과거 데이터 호환을 위해 남겨뒀지만 판매 UI(랜딩·`/pricing`·`/billing`)에서는 완전히 제거함
- 랜딩페이지 포지셔닝: "링크 목록"이 아닌 "인스타 바이오에 넣는 미니 홈페이지"(슬로건·서비스·가격·후기·사진) — 바이오링크 개념을 모르는 방문자를 위한 설명 섹션 추가 (`app/page.tsx`)
- 가입 차단 목록(`lib/blocklist.ts`) + 봇 가입 방지 Cloudflare Turnstile(`components/auth/SignUpForm.tsx`, 2026-11-29) — 해외 스팸/무료체험 어뷰징 계정 대응. `NEXT_PUBLIC_TURNSTILE_SITE_KEY` 설정 + Supabase Auth의 Bot and Abuse Protection 활성화 필요(코드만으론 미작동)

## 기술 스택
- **Framework**: Next.js App Router (TypeScript)
- **DB + Auth**: Supabase
- **이미지**: Cloudinary (현재도 사용 중 — URL 형식 유지)
- **결제**: 토스페이먼츠 (빌링키 방식, vercel.json cron으로 자동 재시도)
- **배포**: Vercel (instalink.kkustudio.com)

## 디렉토리 규칙
```
app/
  [slug]/          ← 고객 공개 페이지 (동적 라우팅)
  dashboard/       ← 로그인한 사장님 홈 (통계)
    edit/          ← 편집 폼 (4탭) + 미리보기 패널
    onboarding/    ← 가입 후 최초 설정 (3필드)
    stats/         ← 상세 통계
  demo/            ← 로그인 없이 체험 페이지
  admin/           ← 관리자 대시보드
  billing/         ← 구독 관리
  api/
    profile/       ← Supabase CRUD
    billing/       ← 토스페이먼츠 + cron
    track/         ← 링크 클릭 추적
components/
  ProfilePage.tsx  ← 공개 페이지 UI
  edit/tabs/       ← BasicTab, DesignTab 등 편집 탭
lib/
  supabase.ts      ← Supabase 클라이언트
  types.ts         ← Profile 타입 정의
  plan-limits.ts   ← 플랜별 수량 제한 (Free·Pro, basic은 레거시 데이터 호환용)
```

## Supabase 테이블 구조 (profiles)
```sql
id           uuid primary key
slug         text unique not null   -- URL 식별자 (예: "myshop")
owner_id     uuid references auth.users
name         text                   -- 사장님/가게 이름
shop_name    text                   -- 상호명
tagline      text                   -- 한 줄 소개
description  text                   -- 본문 소개
kakao_url    text                   -- 카카오 오픈채팅 링크
instagram_id text                   -- 인스타 아이디
location     text                   -- 위치
hours        text                   -- 운영시간
image_url    text                   -- Cloudinary 이미지 URL
services     jsonb                  -- [{name, price, note}]
reviews      jsonb                  -- [{text, author}]
is_active    boolean default true   -- 결제 상태 연동
created_at   timestamptz default now()
-- Pro 풀 디자인 커스텀 (테마 위에 CSS 변수로 덮어씀, 모두 nullable)
bg_color     text                   -- 배경색 (--base/--secondary)
card_color   text                   -- 카드·섹션색 (--card)
text_color   text                   -- 글자색 (--foreground, --muted 파생)
accent_color text                   -- 포인트색 (--third)
font_key     text                   -- 폰트 키 (lib/fonts.ts: pretendard|gowun|jua|nanummyeongjo)
-- 그 외 기존 Pro/Basic 커스텀: button_color, button_text_color, section_order, gallery_layout, business_hours, social_links 등 (lib/types.ts 참조)
```
> 새 컬럼 마이그레이션: `supabase/migrations/add_appearance_customization.sql` (배포 전 Supabase에서 실행 필요)

## 코드 작성 규칙
- `any` 타입 절대 금지 — 반드시 `lib/types.ts`의 타입 사용
- 고객 데이터를 코드에 하드코딩 금지 — 반드시 DB에서 조회
- 기존 CSS 클래스명·디자인 변경 금지 (UI는 현재 sample 페이지와 동일하게 유지)
- 이미지는 반드시 `next/image`의 `<Image>` 컴포넌트 사용
- Cloudinary URL 이외의 외부 이미지 도메인 추가 금지
- 서버 컴포넌트 기본, 클라이언트 컴포넌트는 `'use client'` 명시
- 환경변수는 `.env.local` 사용, 코드에 키 하드코딩 금지

## 환경변수 목록
```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
NEXT_PUBLIC_TOSSPAYMENTS_CLIENT_KEY=   -- 토스 API 개별 연동 클라이언트 키 (app/billing/page.tsx)
TOSSPAYMENTS_SECRET_KEY=               -- 토스 API 개별 연동 시크릿 키 (charge/retry/retry-final/success 라우트)
NEXT_PUBLIC_TURNSTILE_SITE_KEY=        -- Cloudflare Turnstile 봇 가입 방지 (components/auth/SignUpForm.tsx). 미설정 시 캡차 없이 기존처럼 동작 — secret key는 Supabase 대시보드(Authentication > Settings > Bot and Abuse Protection)에 등록, 코드에는 불필요
```
> 웹훅(`app/api/billing/webhook/route.ts`)은 시크릿·서명 검증 없음 — 토스가 PAYMENT_STATUS_CHANGED 이벤트엔 secret·서명 헤더를 제공하지 않음(secret은 가상계좌 DEPOSIT_CALLBACK 전용, 서명 헤더는 payout.changed·seller.changed 전용). orderId가 subscriptions 테이블에 존재해야만 처리하는 방식으로 방어.

## 하면 안 되는 것
- `/sample`, `/sample2` 파일 삭제 (레퍼런스용으로 유지)
- 기존 디자인·폰트·색상 변경
- `pages/` 디렉토리 방식으로 롤백
- 불필요한 패키지 추가 (현재 스택으로 해결 가능한 것은 추가 패키지 사용 금지)

## 작업 우선순위 원칙

Phase A~C 완료. 현재는 Phase D (첫 유료 고객 확보) 단계.

작업 요청이 올 때:
1. **수익 직결** — 유료 전환·이탈 방지에 영향 주는 것 최우선
2. **안정성** — 에러 대응, 데이터 정합성
3. **기능 추가** — 위 두 가지 완료 후 검토

## Supabase GRANT 대응 필요 (2026-10-30 기한)
Supabase가 2026-10-30부터 public schema 테이블에 명시적 GRANT를 요구함.
기한 전 추가 필요.
- ✅ `profiles` — `supabase/migrations/add_appearance_customization.sql`에 GRANT 포함 (이 마이그레이션 실행 시 반영)
- ⏳ 남은 대상: `subscriptions`, `link_clicks`, `referral_events`, `feedback_ratings`, `deleted_accounts`
```sql
grant select on public.{table} to anon;
grant select, insert, update, delete on public.{table} to authenticated;
grant select, insert, update, delete on public.{table} to service_role;
```
