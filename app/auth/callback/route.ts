import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseServerClient } from "@/lib/supabase";
import { isSignupBlocked } from "@/lib/blocklist";
import { sendSignupNotifications } from "@/lib/notify-signup";

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // next 파라미터는 반드시 로컬 경로여야 함 (오픈 리다이렉트 방지)
  const rawNext = searchParams.get("next") ?? "/dashboard";
  const next = rawNext.startsWith("/") ? rawNext : "/dashboard";

  if (code) {
    const supabase = await getSupabaseServerClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error && data.user) {
      const user = data.user;
      const email = user.email?.trim().toLowerCase();
      // created_at이 방금(1분 이내)이면 소셜 로그인으로 첫 가입한 경우 —
      // 이메일/비밀번호 가입(app/auth/actions.ts)과 달리 여기선 차단·알림이
      // 한 번도 실행된 적이 없었으므로 동일하게 처리해준다.
      const createdAtMs = user.created_at ? new Date(user.created_at).getTime() : 0;
      const isFirstLogin = Date.now() - createdAtMs < 60_000;

      if (isFirstLogin && email) {
        const admin = adminClient();

        // ── 차단 목록 확인 (이메일 가입과 동일한 기준 적용) ──
        if (await isSignupBlocked(admin, email)) {
          await admin.auth.admin.deleteUser(user.id);
          return NextResponse.redirect(
            `${origin}/auth/login?error=가입이 제한된 이메일입니다.`,
          );
        }

        // ── 환영 이메일 + 운영자 알림 이메일 ──
        const name =
          (user.user_metadata?.name as string | undefined) ||
          (user.user_metadata?.full_name as string | undefined) ||
          email.split("@")[0];
        sendSignupNotifications(email, name);
      }

      // 인증 성공 → 대시보드 또는 next 파라미터로 이동
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  // 인증 실패 → 로그인 페이지로
  return NextResponse.redirect(`${origin}/auth/login?error=인증에 실패했습니다. 다시 시도해주세요.`);
}
