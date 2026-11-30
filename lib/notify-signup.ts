import { sendEmail, welcomeEmail, newSignupNotificationEmail } from "@/lib/resend";
import { getSiteUrl } from "@/lib/site-url";

const SITE_URL = getSiteUrl();

/**
 * 신규 가입 시 환영 이메일 + 운영자 알림 이메일 발송.
 * 이메일/비밀번호 가입(app/auth/actions.ts)과 소셜 로그인 첫 가입
 * (app/auth/callback/route.ts) 양쪽에서 공통으로 사용.
 */
export function sendSignupNotifications(email: string, name: string) {
  const slugBase = email.split("@")[0];
  const tmpl = welcomeEmail(name, slugBase, SITE_URL);
  sendEmail({ to: email, ...tmpl }).catch(() => {});

  // OWNER_NOTIFICATION_EMAIL 우선, 미설정 시 ADMIN_EMAIL 폴백.
  // 두 값 모두 비우면 알림이 자동으로 꺼짐 (예: 토스 심사 통과 후).
  const ownerEmail = process.env.OWNER_NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL;
  if (ownerEmail) {
    const adminTmpl = newSignupNotificationEmail(name, email, SITE_URL);
    sendEmail({ to: ownerEmail, ...adminTmpl }).catch((e) =>
      console.error("[signup] 운영자 알림 실패:", e),
    );
  }
}
