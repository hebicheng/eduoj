package com.eduoj.infra.mail;

/**
 * 邮件 HTML 模板（06 §4.2）。
 * <p>
 * 全内联样式（邮件客户端不支持 <style>/外部 CSS），品牌风格对齐 Web 端设计语言：
 * 品牌紫 #4f46e5（--brand）、浅灰背景、白色圆角卡片、圆角主按钮、浅灰页脚。
 */
public final class MailTemplate {

    private MailTemplate() {}

    private static final String BRAND = "#4f46e5";
    private static final String BRAND_DARK = "#4338ca";
    private static final String BG = "#f4f5f7";
    private static final String INK = "#1f2333";
    private static final String INK_2 = "#5a5f73";
    private static final String INK_3 = "#9aa0b5";
    private static final String LINE = "#ececf1";

    /** HTML 转义（站点名等来自配置的文本必须转义） */
    public static String esc(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace("\"", "&quot;").replace("'", "&#39;");
    }

    /** 主按钮（href 同样转义） */
    private static String button(String text, String href) {
        return "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" style=\"margin:28px auto 0 auto;\">"
                + "<tr><td style=\"border-radius:12px;background:" + BRAND + ";\">"
                + "<a href=\"" + esc(href) + "\" style=\"display:inline-block;padding:13px 34px;border-radius:12px;"
                + "background:" + BRAND + ";color:#ffffff;font-size:14px;font-weight:600;line-height:1.4;"
                + "text-decoration:none;letter-spacing:.2px;\">" + esc(text) + "</a>"
                + "</td></tr></table>";
    }

    private static String layout(String siteName, String subject, String contentHtml,
                                 String siteUrl, String footerNote) {
        String siteLink = (siteUrl == null || siteUrl.isBlank()) ? "#" : siteUrl;
        return "<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<title>" + esc(subject) + "</title></head>"
                + "<body style=\"margin:0;padding:0;background:" + BG + ";font-family:-apple-system,BlinkMacSystemFont,"
                + "'Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;\">"
                + "<div style=\"padding:36px 16px;\">"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"max-width:600px;margin:0 auto;\">"
                + "  <tr><td style=\"border-radius:16px 16px 0 0;background:linear-gradient(135deg," + BRAND + "," + "#7c5cf0" + ");"
                + "padding:26px 32px;\">"
                + "    <div style=\"font-size:19px;font-weight:700;color:#ffffff;letter-spacing:.3px;\">" + esc(siteName) + "</div>"
                + "    <div style=\"font-size:12.5px;color:rgba(255,255,255,.75);margin-top:3px;\">在线评测与教学一体化平台</div>"
                + "  </td></tr>"
                + "  <tr><td style=\"background:#ffffff;border-left:1px solid " + LINE + ";border-right:1px solid " + LINE + ";"
                + "padding:34px 38px 30px 38px;\">"
                + contentHtml
                + "  </td></tr>"
                + "  <tr><td style=\"background:#fbfbfd;border:1px solid " + LINE + ";border-top:none;"
                + "border-radius:0 0 16px 16px;padding:18px 32px;text-align:center;\">"
                + "    <div style=\"font-size:12px;color:" + INK_3 + ";line-height:1.8;\">"
                + "      <a href=\"" + esc(siteLink) + "\" style=\"color:" + BRAND + ";text-decoration:none;\">" + esc(siteName) + "</a>"
                + (footerNote == null || footerNote.isBlank() ? "" : " · " + esc(footerNote))
                + "    </div>"
                + "    <div style=\"font-size:11px;color:" + INK_3 + ";margin-top:4px;\">此邮件由系统自动发送，请勿直接回复</div>"
                + "  </td></tr>"
                + "</table></div></body></html>";
    }

    /** 密码重置邮件：带一次性链接 + 有效期说明 */
    public static String resetPassword(String siteName, String siteUrl, String resetLink, int expiresMinutes) {
        String content = "<h1 style=\"margin:0 0 14px 0;font-size:19px;color:" + INK + ";font-weight:700;\">重置你的登录密码</h1>"
                + "<p style=\"margin:0 0 10px 0;font-size:14px;color:" + INK_2 + ";line-height:1.8;\">"
                + "我们收到了重置「" + esc(siteName) + "」账号密码的请求。点击下方按钮设置新密码：</p>"
                + button("设置新密码", resetLink)
                + "<p style=\"margin:26px 0 0 0;font-size:12.5px;color:" + INK_3 + ";line-height:1.8;\">"
                + "链接 " + expiresMinutes + " 分钟内有效，且只能使用一次。如果你没有发起此请求，请忽略本邮件，你的密码不会改变。</p>"
                + "<p style=\"margin:10px 0 0 0;font-size:12.5px;color:" + INK_3 + ";line-height:1.8;\">"
                + "如果按钮无法点击，请复制以下链接到浏览器：<br>"
                + "<span style=\"color:" + BRAND_DARK + ";word-break:break-all;\">" + esc(resetLink) + "</span></p>";
        return layout(siteName, "重置密码", content, siteUrl, null);
    }

    /** 测试邮件：验证 SMTP 通 + siteUrl 拼出的链接可用（一次测两项）；siteUrl 未配置时不渲染按钮 */
    public static String test(String siteName, String siteUrl, String link) {
        String content = "<h1 style=\"margin:0 0 14px 0;font-size:19px;color:" + INK + ";font-weight:700;\">邮件配置测试成功</h1>"
                + "<p style=\"margin:0 0 10px 0;font-size:14px;color:" + INK_2 + ";line-height:1.8;\">"
                + "如果你收到了这封邮件，说明 SMTP 服务器、端口、邮箱与授权码配置均正确，系统已可正常发送邮件。</p>";
        if (link == null || link.isBlank()) {
            content += "<p style=\"margin:20px 0 0 0;font-size:13px;color:#b45309;line-height:1.8;background:#fffbeb;"
                    + "border:1px solid #fde68a;border-radius:10px;padding:12px 14px;\">"
                    + "提示：站点访问地址（siteUrl）尚未配置，重置密码/激活等邮件外链将无法生成，请到「站点设置」中补充。</p>";
        } else {
            content += button("访问站点测试链接", link)
                    + "<p style=\"margin:26px 0 0 0;font-size:12.5px;color:" + INK_3 + ";line-height:1.8;\">"
                    + "下方链接由「站点访问地址」配置生成（用于激活、重置密码等邮件外链）。点击可验证该地址可正常访问：<br>"
                    + "<span style=\"color:" + BRAND_DARK + ";word-break:break-all;\">" + esc(link) + "</span></p>";
        }
        return layout(siteName, "测试邮件", content, siteUrl, null);
    }

    /** 注册激活邮件（P1 开放注册时启用） */
    public static String activate(String siteName, String siteUrl, String activateLink, int expiresMinutes) {
        String content = "<h1 style=\"margin:0 0 14px 0;font-size:19px;color:" + INK + ";font-weight:700;\">验证你的邮箱</h1>"
                + "<p style=\"margin:0 0 10px 0;font-size:14px;color:" + INK_2 + ";line-height:1.8;\">"
                + "欢迎加入「" + esc(siteName) + "」！点击下方按钮完成邮箱验证并激活账号：</p>"
                + button("激活账号", activateLink)
                + "<p style=\"margin:26px 0 0 0;font-size:12.5px;color:" + INK_3 + ";line-height:1.8;\">"
                + "链接 " + expiresMinutes + " 分钟内有效，且只能使用一次。如果这不是你的操作，请忽略本邮件。</p>";
        return layout(siteName, "激活账号", content, siteUrl, null);
    }

    /** 修改邮箱确认邮件：确认成功后新邮箱即刻生效 */
    public static String emailChange(String siteName, String siteUrl, String confirmLink, int expiresMinutes) {
        String content = "<h1 style=\"margin:0 0 14px 0;font-size:19px;color:" + INK + ";font-weight:700;\">验证你的新邮箱</h1>"
                + "<p style=\"margin:0 0 10px 0;font-size:14px;color:" + INK_2 + ";line-height:1.8;\">"
                + "你申请将「" + esc(siteName) + "」账号的绑定邮箱修改为新的地址。点击下方按钮完成验证：</p>"
                + button("确认新邮箱", confirmLink)
                + "<p style=\"margin:26px 0 0 0;font-size:12.5px;color:" + INK_3 + ";line-height:1.8;\">"
                + "验证成功后新邮箱即刻生效。链接 " + expiresMinutes + " 分钟内有效，且只能使用一次。"
                + "如果这不是你的操作，请忽略本邮件，你的邮箱不会改变。</p>"
                + "<p style=\"margin:10px 0 0 0;font-size:12.5px;color:" + INK_3 + ";line-height:1.8;\">"
                + "如果按钮无法点击，请复制以下链接到浏览器：<br>"
                + "<span style=\"color:" + BRAND_DARK + ";word-break:break-all;\">" + esc(confirmLink) + "</span></p>";
        return layout(siteName, "验证新邮箱", content, siteUrl, null);
    }
}
