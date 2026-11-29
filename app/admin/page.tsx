import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseServerClient } from "@/lib/supabase";
import { type Plan } from "@/lib/types";
import { getSiteUrl } from "@/lib/site-url";
import PlanSelect from "./PlanSelect";
import SuspendButton from "./SuspendButton";
import AdminDeleteButton from "./AdminDeleteButton";
import RefundStatusButton from "./RefundStatusButton";
import HoverUrlPreview from "@/components/admin/HoverUrlPreview";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const SITE_URL = getSiteUrl();

const adminClient = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

type SortKey = "created_desc" | "created_asc" | "views_desc" | "views_asc" | "expires_soon";

/** 지금으로부터 7일 후 Date 반환 (컴포넌트 외부 — pure 규칙 통과) */
function calcSevenDaysLater() {
  return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
}

/** 날짜를 yy.mm.dd 형식으로 */
function fmtDate(iso: string) {
  const d = new Date(iso);
  const yy = String(d.getFullYear()).slice(2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yy}.${mm}.${dd}`;
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string; q?: string; status?: string; sort?: SortKey }>;
}) {
  // 인증 확인
  const supabase = await getSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.email !== ADMIN_EMAIL) redirect("/dashboard");

  const { plan: planFilter, q, status: statusFilter, sort = "created_desc" } = await searchParams;

  const sevenDaysLater = calcSevenDaysLater();

  // 전체 고객 조회
  let query = adminClient
    .from("profiles")
    .select("id, owner_id, slug, name, shop_name, plan, plan_expires_at, is_active, view_count, created_at, kakao_url, instagram_id, custom_links");

  // 플랜 필터
  if (planFilter && planFilter !== "all") query = query.eq("plan", planFilter);

  // 상태 필터
  if (statusFilter === "active")   query = query.eq("is_active", true);
  if (statusFilter === "inactive") query = query.eq("is_active", false);

  // 통합 검색 (슬러그 + 이름 + 상호)
  if (q) query = query.or(`slug.ilike.%${q}%,name.ilike.%${q}%,shop_name.ilike.%${q}%`);

  // 정렬
  const sortMap: Record<string, { column: string; ascending: boolean }> = {
    created_desc: { column: "created_at",  ascending: false },
    created_asc:  { column: "created_at",  ascending: true  },
    views_desc:   { column: "view_count",  ascending: false },
    views_asc:    { column: "view_count",  ascending: true  },
  };
  const sortCfg = sortMap[sort] ?? sortMap.created_desc;
  query = query.order(sortCfg.column, { ascending: sortCfg.ascending });

  // ── 독립 쿼리 4개를 병렬 실행 (순차 대기 제거) ──────────────
  const [
    { data: rawProfiles },
    { data: subs },
    { data: allProfiles },
    { data: deletedStats },
    { data: refundRequests },
  ] = await Promise.all([
    query,
    adminClient.from("subscriptions").select("plan, amount, status"),
    adminClient.from("profiles").select("plan, is_active, created_at"),
    adminClient
      .from("deleted_accounts")
      .select("plan, days_active, had_paid, had_reviews, deleted_at")
      .order("deleted_at", { ascending: false }),
    adminClient
      .from("refund_requests")
      .select("id, email, plan, order_id, amount, reason, status, created_at")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  // 이메일 맵: owner_id → email (rawProfiles 필요하므로 이후 실행)
  const ownerIds = (rawProfiles ?? [])
    .map((p) => p.owner_id)
    .filter(Boolean) as string[];
  const emailMap: Record<string, string> = {};
  if (ownerIds.length > 0) {
    const { data: authData } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
    (authData?.users ?? []).forEach((u) => {
      if (u.email) emailMap[u.id] = u.email;
    });
  }

  // 만료 임박 필터 (JS 측): 7일 이내
  let profiles = rawProfiles ?? [];
  if (sort === "expires_soon") {
    const soon = sevenDaysLater;
    profiles = profiles
      .filter((p) => p.plan_expires_at && new Date(p.plan_expires_at) <= soon)
      .sort((a, b) =>
        new Date(a.plan_expires_at!).getTime() - new Date(b.plan_expires_at!).getTime()
      );
  }

  // 매출 요약
  const activeRevenue = (subs ?? [])
    .filter((s) => s.status === "active")
    .reduce((sum, s) => sum + (s.amount ?? 0), 0);

  const planCounts = (allProfiles ?? []).reduce<Record<string, number>>((acc, p) => {
    acc[p.plan] = (acc[p.plan] ?? 0) + 1;
    return acc;
  }, {});

  // 가입 통계
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay());
  startOfWeek.setHours(0, 0, 0, 0);

  const joinedThisMonth = (allProfiles ?? []).filter(
    (p) => new Date((p as { created_at: string }).created_at) >= startOfMonth
  ).length;
  const joinedThisWeek = (allProfiles ?? []).filter(
    (p) => new Date((p as { created_at: string }).created_at) >= startOfWeek
  ).length;
  const totalCount = allProfiles?.length ?? 0;
  const paidCount = (planCounts["basic"] ?? 0) + (planCounts["pro"] ?? 0);
  const conversionRate = totalCount > 0 ? Math.round((paidCount / totalCount) * 100) : 0;

  const totalDeleted = deletedStats?.length ?? 0;
  const deletedThisMonth = (deletedStats ?? []).filter((d) => {
    const dt = new Date(d.deleted_at);
    const now = new Date();
    return dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
  }).length;
  const paidChurnCount  = (deletedStats ?? []).filter((d) => d.had_paid).length;
  const avgDaysActive   = totalDeleted > 0
    ? Math.round((deletedStats ?? []).reduce((sum, d) => sum + (d.days_active ?? 0), 0) / totalDeleted)
    : 0;

  const pendingRefundCount = (refundRequests ?? []).filter((r) => r.status === "pending").length;

  // 만료 임박 카운트 (7일 이내)
  const expiresSoonCount = (allProfiles ?? []).filter((p) => {
    const raw = (p as { plan_expires_at?: string }).plan_expires_at;
    if (!raw) return false;
    return new Date(raw) <= sevenDaysLater;
  }).length;

  return (
    <div className="min-h-screen bg-(--secondary)">
      {/* 헤더 */}
      <header className="sticky top-0 z-10 border-b border-gray-100 bg-white/80 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <span className="font-display text-base font-bold text-foreground">
            InstaLink <span className="text-xs font-normal text-(--muted)">관리자</span>
          </span>
          <Link href="/dashboard" className="text-sm text-(--muted) hover:text-foreground">
            ← 내 대시보드
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 flex flex-col gap-6">

        {/* ── 매출 요약 ── */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "전체 고객",    value: allProfiles?.length ?? 0,         unit: "명" },
            { label: "월 예상 매출", value: activeRevenue.toLocaleString(),    unit: "원" },
            { label: "Basic",        value: planCounts["basic"] ?? 0,          unit: "명" },
            { label: "Pro",          value: planCounts["pro"] ?? 0,            unit: "명" },
          ].map((card) => (
            <div key={card.label} className="rounded-2xl bg-white p-4 shadow-[0_2px_12px_rgba(17,24,39,0.06)]">
              <p className="text-xs text-(--muted)">{card.label}</p>
              <p className="mt-1 text-xl font-bold text-foreground">
                {card.value}
                <span className="text-sm font-normal text-(--muted) ml-0.5">{card.unit}</span>
              </p>
            </div>
          ))}
        </div>

        {/* ── 회원 통계 (가입 + 탈퇴) ── */}
        <div className="rounded-2xl bg-white p-5 shadow-[0_2px_12px_rgba(17,24,39,0.06)]">
          <div className="grid grid-cols-2 gap-4 sm:gap-6">
            {/* 가입 통계 */}
            <div>
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-(--muted)">신규 가입</h2>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { label: "이번 달 가입",  value: joinedThisMonth, unit: "명" },
                  { label: "이번 주 가입",  value: joinedThisWeek,  unit: "명" },
                  { label: "유료 전환율",   value: conversionRate,  unit: "%" },
                  { label: "유료 고객",     value: paidCount,       unit: "명" },
                ].map((card) => (
                  <div key={card.label} className="rounded-xl bg-(--secondary) p-3">
                    <p className="text-xs text-(--muted)">{card.label}</p>
                    <p className="mt-1 text-base font-bold text-foreground">
                      {card.value}
                      <span className="text-xs font-normal text-(--muted) ml-0.5">{card.unit}</span>
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* 탈퇴 통계 */}
            <div>
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-(--muted)">탈퇴</h2>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { label: "누적 탈퇴",        value: totalDeleted,     unit: "명" },
                  { label: "이번 달 탈퇴",      value: deletedThisMonth, unit: "명" },
                  { label: "유료 경험 후 탈퇴", value: paidChurnCount,   unit: "명" },
                  { label: "평균 이용 기간",    value: avgDaysActive,    unit: "일" },
                ].map((card) => (
                  <div key={card.label} className="rounded-xl bg-(--secondary) p-3">
                    <p className="text-xs text-(--muted)">{card.label}</p>
                    <p className="mt-1 text-base font-bold text-foreground">
                      {card.value}
                      <span className="text-xs font-normal text-(--muted) ml-0.5">{card.unit}</span>
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* ── 환불 신청 ── */}
        <div className="rounded-2xl bg-white p-5 shadow-[0_2px_12px_rgba(17,24,39,0.06)]">
          <div className="mb-3 flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">환불 신청</h2>
            {pendingRefundCount > 0 && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                대기 {pendingRefundCount}건
              </span>
            )}
          </div>
          {refundRequests && refundRequests.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 text-left text-xs text-(--muted)">
                    <th className="px-3 py-2 font-medium">이메일</th>
                    <th className="px-3 py-2 font-medium">플랜</th>
                    <th className="px-3 py-2 font-medium">주문번호 <span className="opacity-50 font-normal">(토스 콘솔 검색용)</span></th>
                    <th className="px-3 py-2 font-medium">금액</th>
                    <th className="px-3 py-2 font-medium">사유</th>
                    <th className="px-3 py-2 font-medium">신청일</th>
                    <th className="px-3 py-2 font-medium">상태</th>
                  </tr>
                </thead>
                <tbody>
                  {refundRequests.map((r) => (
                    <tr key={r.id} className="border-b border-gray-50">
                      <td className="px-3 py-2.5 text-xs text-foreground">{r.email}</td>
                      <td className="px-3 py-2.5 text-xs capitalize text-foreground">{r.plan}</td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-foreground select-all">{r.order_id || "—"}</td>
                      <td className="px-3 py-2.5 text-xs text-foreground">{r.amount ? `${r.amount.toLocaleString()}원` : "—"}</td>
                      <td className="max-w-[180px] truncate px-3 py-2.5 text-xs text-(--muted)" title={r.reason ?? ""}>
                        {r.reason || "—"}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-(--muted)">{fmtDate(r.created_at)}</td>
                      <td className="px-3 py-2.5">
                        <RefundStatusButton
                          requestId={r.id}
                          initialStatus={r.status === "completed" ? "completed" : "pending"}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-(--muted)">환불 신청이 없습니다.</p>
          )}
          <p className="mt-3 text-xs text-(--muted)">
            처리 순서: ①{" "}
            <a href="https://app.tosspayments.com" target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground">
              토스페이먼츠 콘솔
            </a>
            에서 주문번호로 결제 건 검색 → 결제취소(환불) 진행 → ② 여기서 &ldquo;처리 완료&rdquo; 클릭 (플랜 Free 전환·구독 해지·다음 결제 차단이 자동으로 처리됩니다)
          </p>
        </div>

        {/* ── 필터 바 ── */}
        <div className="rounded-2xl bg-white p-4 shadow-[0_2px_12px_rgba(17,24,39,0.06)] flex flex-col gap-3">
          {/* 검색: form 유지 (텍스트 입력 필요) */}
          <form className="flex gap-2">
            <input
              name="q"
              defaultValue={q}
              placeholder="이름 · 상호명 · 슬러그 검색"
              className="flex-1 rounded-xl border border-gray-200 bg-(--secondary) px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-colors"
            />
            {/* 검색 시 나머지 필터 유지 */}
            {planFilter   && planFilter   !== "all" && <input type="hidden" name="plan"   value={planFilter} />}
            {statusFilter && statusFilter !== "all" && <input type="hidden" name="status" value={statusFilter} />}
            {sort !== "created_desc" && <input type="hidden" name="sort" value={sort} />}
            <button
              type="submit"
              className="rounded-xl bg-foreground px-4 py-2 text-sm font-medium text-white hover:opacity-80 transition-opacity"
            >
              검색
            </button>
          </form>

          {/* 플랜 필터 — a 링크 (hidden input 충돌 방지) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-(--muted) w-8">플랜</span>
            {[
              { value: "all",   label: "전체" },
              { value: "free",  label: "Free" },
              { value: "basic", label: "Basic" },
              { value: "pro",   label: "Pro" },
            ].map(({ value, label }) => {
              const p = new URLSearchParams();
              if (q) p.set("q", q);
              if (value !== "all") p.set("plan", value);
              if (statusFilter && statusFilter !== "all") p.set("status", statusFilter);
              if (sort !== "created_desc") p.set("sort", sort);
              return (
                <a key={value} href={`?${p.toString()}`}
                  className={`rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                    (planFilter ?? "all") === value
                      ? "border-foreground bg-foreground text-white"
                      : "border-gray-200 bg-white text-(--muted) hover:border-gray-400 hover:bg-gray-100 hover:text-foreground"
                  }`}
                >
                  {label}
                  {value !== "all" && (
                    <span className="ml-1 opacity-60">({planCounts[value] ?? 0})</span>
                  )}
                </a>
              );
            })}
          </div>

          {/* 상태 필터 — a 링크 */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-(--muted) w-8">상태</span>
            {[
              { value: "all",      label: "전체" },
              { value: "active",   label: "공개 중" },
              { value: "inactive", label: "비공개" },
            ].map(({ value, label }) => {
              const p = new URLSearchParams();
              if (q) p.set("q", q);
              if (planFilter && planFilter !== "all") p.set("plan", planFilter);
              if (value !== "all") p.set("status", value);
              if (sort !== "created_desc") p.set("sort", sort);
              return (
                <a key={value} href={`?${p.toString()}`}
                  className={`rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                    (statusFilter ?? "all") === value
                      ? "border-foreground bg-foreground text-white"
                      : "border-gray-200 bg-white text-(--muted) hover:border-gray-400 hover:bg-gray-100 hover:text-foreground"
                  }`}
                >
                  {label}
                </a>
              );
            })}
          </div>

          {/* 정렬 — a 링크 */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-(--muted) w-8">정렬</span>
            {[
              { value: "created_desc",  label: "최신 가입순" },
              { value: "created_asc",   label: "오래된 가입순" },
              { value: "views_desc",    label: "조회수 높은순" },
              { value: "views_asc",     label: "조회수 낮은순" },
              { value: "expires_soon",  label: `만료 임박 (${expiresSoonCount}명)` },
            ].map(({ value, label }) => {
              const p = new URLSearchParams();
              if (q) p.set("q", q);
              if (planFilter && planFilter !== "all") p.set("plan", planFilter);
              if (statusFilter && statusFilter !== "all") p.set("status", statusFilter);
              if (value !== "created_desc") p.set("sort", value);
              return (
                <a key={value} href={`?${p.toString()}`}
                  className={`rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                    sort === value
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-gray-200 bg-white text-(--muted) hover:border-blue-400 hover:bg-blue-50 hover:text-blue-600"
                  }`}
                >
                  {label}
                </a>
              );
            })}
          </div>

          {/* 결과 요약 */}
          <p className="text-xs text-(--muted)">
            {q || (planFilter && planFilter !== "all") || (statusFilter && statusFilter !== "all") || sort !== "created_desc"
              ? `${profiles.length}명 표시 중`
              : `전체 ${allProfiles?.length ?? 0}명`}
          </p>
        </div>

        {/* ── 고객 테이블 ── */}
        <div className="overflow-x-auto rounded-2xl bg-white shadow-[0_2px_12px_rgba(17,24,39,0.06)]">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-xs text-(--muted)">
                <th className="px-4 py-3 font-medium">슬러그</th>
                <th className="px-4 py-3 font-medium">이름 / 상호 <span className="opacity-50 font-normal">(클릭 → 이메일)</span></th>
                <th className="px-4 py-3 font-medium">플랜</th>
                <th className="px-4 py-3 font-medium">만료일</th>
                <th className="px-4 py-3 font-medium">상태</th>
                <th className="px-4 py-3 font-medium">조회수</th>
                <th className="px-4 py-3 font-medium">가입일</th>
                <th className="px-4 py-3 font-medium">중지</th>
                <th className="px-4 py-3 font-medium">삭제</th>
                <th className="px-4 py-3 font-medium">외부링크</th>
                <th className="px-4 py-3 font-medium">바로가기</th>
              </tr>
            </thead>
            <tbody>
              {profiles.map((p) => {
                const expiresSoon = p.plan_expires_at
                  && new Date(p.plan_expires_at) <= sevenDaysLater;
                const email = p.owner_id ? (emailMap[p.owner_id] ?? null) : null;
                return (
                  <tr key={p.id} className={`border-b border-gray-50 hover:bg-gray-50/50 ${expiresSoon ? "bg-amber-50/40" : ""}`}>
                    <td className="px-4 py-3 font-mono text-xs text-foreground">{p.slug}</td>
                    <td className="px-4 py-3 text-foreground">
                      <details className="group/email">
                        <summary className="cursor-pointer list-none">
                          <div className="flex flex-col">
                            <span className="group-open/email:text-blue-600 transition-colors">
                              {p.name || "—"}
                            </span>
                            {p.shop_name && p.shop_name !== p.name && (
                              <span className="text-[11px] text-(--muted)">{p.shop_name}</span>
                            )}
                          </div>
                        </summary>
                        <span className="mt-1 block text-[11px] text-blue-500 select-all">
                          {email ?? <span className="text-(--muted) opacity-50">이메일 없음</span>}
                        </span>
                      </details>
                    </td>
                    <td className="px-4 py-3">
                      <PlanSelect profileId={p.id} current={(p.plan ?? "free") as Plan} />
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {p.plan_expires_at ? (
                        <span className={expiresSoon ? "font-semibold text-amber-600" : "text-(--muted)"}>
                          {expiresSoon && "⚠️ "}
                          {fmtDate(p.plan_expires_at)}
                        </span>
                      ) : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        p.is_active ? "bg-green-100 text-green-700" : "bg-gray-100 text-(--muted)"
                      }`}>
                        {p.is_active ? "공개" : "비공개"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-(--muted)">
                      {(p.view_count ?? 0).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-xs text-(--muted)">
                      {fmtDate(p.created_at)}
                    </td>
                    <td className="px-4 py-3">
                      <SuspendButton profileId={p.id} initialActive={p.is_active ?? true} />
                    </td>
                    <td className="px-4 py-3">
                      <AdminDeleteButton
                        profileId={p.id}
                        slug={p.slug}
                        name={p.name || p.shop_name || p.slug}
                        isActive={p.is_active ?? true}
                      />
                    </td>
                    <td className="px-4 py-3">
                      {(() => {
                        const links: { label: string; url: string }[] = [];
                        if (p.kakao_url) links.push({ label: "카카오", url: p.kakao_url });
                        for (const l of (p.custom_links ?? []) as { title?: string; label?: string; url?: string }[]) {
                          if (l?.url) links.push({ label: l.title || l.label || "링크", url: l.url });
                        }
                        if (!links.length) {
                          return <span className="text-[11px] text-(--muted) opacity-50">없음</span>;
                        }
                        return (
                          <details className="group/links">
                            <summary className="cursor-pointer list-none text-xs text-blue-500">
                              🔗 {links.length}개 (클릭 → 주소 보기, 열지 않음)
                            </summary>
                            <ul className="mt-1 flex max-w-[220px] flex-col gap-1">
                              {links.map((l, i) => (
                                <li key={i} className="text-[11px] text-(--muted) break-all select-all">
                                  <HoverUrlPreview url={l.url}>
                                    <span className="font-medium text-foreground">{l.label}</span>: {l.url}
                                  </HoverUrlPreview>
                                </li>
                              ))}
                            </ul>
                          </details>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3">
                      <HoverUrlPreview url={`${SITE_URL}/${p.slug}`}>
                        <a
                          href={`${SITE_URL}/${p.slug}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-500 hover:underline"
                        >
                          보기 →
                        </a>
                      </HoverUrlPreview>
                    </td>
                  </tr>
                );
              })}
              {!profiles.length && (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-sm text-(--muted)">
                    조건에 맞는 고객이 없습니다.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* ── Supabase 삭제 가이드 (접이식 메모) ── */}
        <details className="group rounded-2xl bg-amber-50 border border-amber-200 shadow-[0_2px_12px_rgba(17,24,39,0.04)]">
          <summary className="flex cursor-pointer items-center justify-between px-5 py-4 select-none">
            <div className="flex items-center gap-2">
              <span className="text-base">📋</span>
              <span className="text-sm font-semibold text-amber-800">Supabase 계정 삭제 가이드</span>
              <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-700">메모</span>
            </div>
            <span className="text-amber-500 text-sm transition-transform group-open:rotate-180">▼</span>
          </summary>

          <div className="border-t border-amber-200 px-5 py-4 text-sm text-amber-900 flex flex-col gap-4">
            <p className="text-xs text-amber-700 font-medium">⚠️ 반드시 profiles 먼저 → Auth 유저 삭제 순서로 진행하세요 (역순 시 외래키 오류 발생)</p>

            {/* 방법 1 */}
            <div>
              <p className="font-semibold mb-2">방법 1 — 대시보드 UI (빠름)</p>
              <ol className="flex flex-col gap-1.5 pl-4 list-decimal text-xs leading-relaxed text-amber-800">
                <li>
                  <a href="https://supabase.com" target="_blank" rel="noopener noreferrer"
                    className="underline underline-offset-2 hover:text-amber-950">supabase.com</a>
                  {" "}→ 프로젝트 진입
                </li>
                <li>
                  <strong>Table Editor</strong> → <code className="bg-amber-100 px-1 rounded">profiles</code> 테이블 →
                  상단 <strong>Filter</strong> → <code className="bg-amber-100 px-1 rounded">slug = 삭제할슬러그</code> 검색
                </li>
                <li>해당 행 왼쪽 체크박스 선택 → <strong>Delete row</strong> (휴지통 아이콘)</li>
                <li>
                  <strong>Authentication</strong> → <strong>Users</strong> → 이메일로 검색
                </li>
                <li>해당 유저 오른쪽 <strong>⋯ 메뉴</strong> → <strong>Delete user</strong> 클릭 → 확인</li>
              </ol>
            </div>

            {/* 방법 2 */}
            <div>
              <p className="font-semibold mb-2">방법 2 — SQL Editor (한 번에)</p>
              <pre className="rounded-xl bg-amber-100 px-4 py-3 text-xs text-amber-900 overflow-x-auto whitespace-pre-wrap leading-relaxed">
{`-- 1. profiles 삭제 (슬러그로)
DELETE FROM profiles
WHERE slug = '삭제할슬러그';

-- 2. auth.users 삭제 (이메일로)
DELETE FROM auth.users
WHERE email = '삭제할이메일@example.com';`}
              </pre>
              <p className="mt-1.5 text-xs text-amber-700">
                SQL Editor: Supabase 대시보드 왼쪽 메뉴 → <strong>SQL Editor</strong> → New query → 붙여넣기 후 Run
              </p>
            </div>
          </div>
        </details>
      </main>
    </div>
  );
}
