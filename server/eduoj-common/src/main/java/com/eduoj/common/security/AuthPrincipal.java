package com.eduoj.common.security;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * 登录主体:JWT 解析后放入 SecurityContext(00-接口总约定 §4)。
 * 放在 common 供各业务模块读取(模块间不直接依赖 user 模块)。
 * roles 来自 token;能力按角色模板计算(个人附加授权 extraGrants 不在 token 里,
 * 需要精确判定时由业务查 DB;P1 的 own/all 域判定按角色能力足够)。
 */
public record AuthPrincipal(Long userId, List<String> roles, String tokenId) {

    /** 是否拥有某能力码(按角色默认模板并集) */
    public boolean can(String capability) {
        return capabilities().contains(capability);
    }

    public Set<String> capabilities() {
        Set<String> caps = new LinkedHashSet<>();
        for (String r : roles) {
            try {
                caps.addAll(Role.defaultCapabilities(Role.valueOf(r.toUpperCase())));
            } catch (IllegalArgumentException ignored) {
                // 未知角色跳过
            }
        }
        return caps;
    }
}
