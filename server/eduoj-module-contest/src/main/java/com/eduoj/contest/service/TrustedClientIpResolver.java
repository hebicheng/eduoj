package com.eduoj.contest.service;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * 从可信代理链中恢复客户端真实 IP。
 *
 * <p>仅当 TCP 对端在 {@code eduoj.security.trusted-proxy-cidrs} 中时才解析
 * {@code Forwarded}/{@code X-Forwarded-For}，避免客户端自行伪造转发头。</p>
 */
@Component
public class TrustedClientIpResolver {

    private final List<CidrRange> trustedProxyRanges;

    public TrustedClientIpResolver(@Value("${eduoj.security.trusted-proxy-cidrs:}") String trustedProxyCidrs) {
        this.trustedProxyRanges = parseRanges(trustedProxyCidrs);
    }

    public String resolve(HttpServletRequest request) {
        String remote = normalize(request == null ? null : request.getRemoteAddr());
        if (remote == null || !isTrusted(remote) || request == null) return remote;

        List<String> chain = forwardedChain(request);
        if (chain.isEmpty()) return remote;
        for (int index = chain.size() - 1; index >= 0; index--) {
            String candidate = chain.get(index);
            if (!isTrusted(candidate)) return candidate;
        }
        return chain.getFirst();
    }

    private List<String> forwardedChain(HttpServletRequest request) {
        String forwarded = request.getHeader("Forwarded");
        List<String> fromForwarded = parseForwarded(forwarded);
        if (!fromForwarded.isEmpty()) return fromForwarded;

        List<String> fromXff = parseDelimited(request.getHeader("X-Forwarded-For"));
        if (!fromXff.isEmpty()) return fromXff;

        return parseDelimited(request.getHeader("X-Real-IP"));
    }

    private List<String> parseForwarded(String raw) {
        if (raw == null || raw.isBlank()) return List.of();
        List<String> out = new ArrayList<>();
        for (String element : raw.split(",")) {
            for (String parameter : element.split(";")) {
                String trimmed = parameter.trim();
                int separator = trimmed.indexOf('=');
                if (separator <= 0 || !"for".equalsIgnoreCase(trimmed.substring(0, separator).trim())) continue;
                String value = trimmed.substring(separator + 1).trim();
                if (value.startsWith("\"") && value.endsWith("\"") && value.length() > 1) {
                    value = value.substring(1, value.length() - 1);
                }
                String normalized = normalize(value);
                if (normalized != null) out.add(normalized);
            }
        }
        return out;
    }

    private List<String> parseDelimited(String raw) {
        if (raw == null || raw.isBlank()) return List.of();
        List<String> out = new ArrayList<>();
        for (String item : raw.split(",")) {
            String normalized = normalize(item);
            if (normalized != null) out.add(normalized);
        }
        return out;
    }

    private boolean isTrusted(String address) {
        if (trustedProxyRanges.isEmpty()) return false;
        try {
            InetAddress inetAddress = InetAddress.getByName(address);
            return trustedProxyRanges.stream().anyMatch(range -> range.includes(inetAddress));
        } catch (UnknownHostException ignored) {
            return false;
        }
    }

    private String normalize(String raw) {
        if (raw == null) return null;
        String value = raw.trim();
        if (value.isEmpty() || "unknown".equalsIgnoreCase(value) || value.startsWith("_")) return null;
        if (value.startsWith("[")) {
            int close = value.indexOf(']');
            if (close > 1) value = value.substring(1, close);
        } else if (value.indexOf(':') == value.lastIndexOf(':')) {
            int colon = value.lastIndexOf(':');
            if (colon > 0 && value.substring(colon + 1).matches("\\d{1,5}")) value = value.substring(0, colon);
        }
        try {
            return InetAddress.getByName(value).getHostAddress();
        } catch (UnknownHostException ignored) {
            return null;
        }
    }

    private List<CidrRange> parseRanges(String raw) {
        if (raw == null || raw.isBlank()) return List.of();
        List<CidrRange> ranges = new ArrayList<>();
        for (String item : raw.split(",")) {
            CidrRange range = CidrRange.parse(item.trim());
            if (range != null) ranges.add(range);
        }
        return Collections.unmodifiableList(ranges);
    }

    private record CidrRange(byte[] network, int prefixLength) {
        static CidrRange parse(String value) {
            if (value == null || value.isBlank()) return null;
            String[] parts = value.split("/", 2);
            try {
                InetAddress address = InetAddress.getByName(parts[0].trim());
                int prefix = parts.length == 2 ? Integer.parseInt(parts[1].trim()) : address.getAddress().length * 8;
                if (prefix < 0 || prefix > address.getAddress().length * 8) return null;
                return new CidrRange(address.getAddress(), prefix);
            } catch (UnknownHostException | NumberFormatException ignored) {
                return null;
            }
        }

        boolean includes(InetAddress address) {
            byte[] candidate = address.getAddress();
            if (candidate.length != network.length) return false;
            int wholeBytes = prefixLength / 8;
            int remainder = prefixLength % 8;
            for (int index = 0; index < wholeBytes; index++) {
                if (network[index] != candidate[index]) return false;
            }
            if (remainder == 0) return true;
            int mask = 0xFF << (8 - remainder);
            return (network[wholeBytes] & mask) == (candidate[wholeBytes] & mask);
        }
    }
}
