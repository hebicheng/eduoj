package com.eduoj.infra.mail;

import jakarta.mail.internet.MimeMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.util.Properties;

/**
 * 邮件发送服务（06 §4 邮件通知）。
 * <p>
 * - SMTP 配置来自系统设置（SystemConfigService），动态构建 sender —— 保存配置即刻生效，无需重启
 * - 授权码按用户决策明文存储；前端掩码交互（不回显、留空=不变）
 * - trySend 捕获全部异常并返回可展示的中文原因（连接失败 / 认证失败 / 超时），供「发送测试邮件」验证
 * <p>
 * 注意：每次构建 JavaMailSenderImpl 是为支持运行时改配置；邮件为低频操作（重置密码/激活/通知），成本可接受。
 */
@Service
public class MailService {

    /** 动态 SMTP 配置（来自系统设置） */
    public record MailSettings(
            String host, int port, String encryption,
            String username, String password, String fromName, int timeoutSeconds) {
    }

    public record SendResult(boolean ok, String message) {}

    /**
     * 发送 HTML 邮件。失败抛异常，由调用方决定如何处理。
     */
    public void send(MailSettings s, String to, String subject, String html) throws Exception {
        if (s == null || s.host() == null || s.host().isBlank()) {
            throw new IllegalStateException("SMTP 服务器未配置，请先在系统设置中配置邮件");
        }
        JavaMailSenderImpl sender = new JavaMailSenderImpl();
        sender.setHost(s.host());
        sender.setPort(s.port());
        boolean auth = s.username() != null && !s.username().isBlank();
        if (auth) {
            sender.setUsername(s.username());
            sender.setPassword(s.password() == null ? "" : s.password());
        }
        Properties props = sender.getJavaMailProperties();
        props.put("mail.smtp.auth", String.valueOf(auth));
        props.put("mail.smtp.connectiontimeout", String.valueOf(s.timeoutSeconds() * 1000));
        props.put("mail.smtp.timeout", String.valueOf(s.timeoutSeconds() * 1000));
        props.put("mail.smtp.writetimeout", String.valueOf(s.timeoutSeconds() * 1000));
        String enc = s.encryption() == null ? "" : s.encryption().toUpperCase();
        switch (enc) {
            case "TLS", "SSL" -> props.put("mail.smtp.ssl.enable", "true");
            case "STARTTLS" -> props.put("mail.smtp.starttls.enable", "true");
            default -> { /* 明文连接 */ }
        }

        MimeMessage message = sender.createMimeMessage();
        MimeMessageHelper helper = new MimeMessageHelper(message, StandardCharsets.UTF_8.name());
        helper.setFrom(s.fromName() == null || s.fromName().isBlank()
                ? (auth ? s.username() : "no-reply@eduoj.local")
                : s.fromName() + " <" + (auth ? s.username() : "no-reply@eduoj.local") + ">");
        helper.setTo(to);
        helper.setSubject(subject);
        helper.setText(html, true);
        sender.send(message);
    }

    /**
     * 带结果的发送（测试邮件 / 忘记密码等业务建议使用）。
     * 返回 ok=false + 可读原因，不抛异常。
     */
    public SendResult trySend(MailSettings s, String to, String subject, String html) {
        try {
            send(s, to, subject, html);
            return new SendResult(true, "发送成功");
        } catch (Exception e) {
            return new SendResult(false, humanMessage(e));
        }
    }

    /** 把底层异常翻译成可展示的中文原因 */
    public static String humanMessage(Exception e) {
        Throwable root = e;
        while (root.getCause() != null && root.getCause() != root) root = root.getCause();
        String msg = root.getMessage() == null ? e.getMessage() : root.getMessage();
        String lower = msg == null ? "" : msg.toLowerCase();
        if (lower.contains("unknownhost") || lower.contains("could not connect") || lower.contains("connect timed out")) {
            return "无法连接 SMTP 服务器（" + msg + "）";
        }
        if (lower.contains("authentication") || lower.contains("535") || lower.contains("username and password")) {
            return "SMTP 认证失败，请检查邮箱与授权码";
        }
        if (lower.contains("timeout")) {
            return "SMTP 连接超时，请检查端口与加密方式";
        }
        if (lower.contains("550") || lower.contains("rejected")) {
            return "邮件被服务器拒绝（" + msg + "）";
        }
        return "发送失败：" + (msg == null ? "未知错误" : msg);
    }
}
