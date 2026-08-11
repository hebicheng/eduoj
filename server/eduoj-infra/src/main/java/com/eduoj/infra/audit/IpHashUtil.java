package com.eduoj.infra.audit;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;

/**
 * 审计 IP 哈希：以 eduoj.security.audit-ip-hash-secret 做 HMAC-SHA256，取前 16 hex。
 * 只落哈希不落明文（与 application.yml 现有配置一致）。
 */
public final class IpHashUtil {

    private IpHashUtil() {}

    public static String hash(String secret, String ip) {
        if (ip == null || ip.isBlank()) return "";
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec((secret == null ? "" : secret).getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] h = mac.doFinal(ip.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(h).substring(0, 16);
        } catch (Exception e) {
            return "unavailable";
        }
    }
}
