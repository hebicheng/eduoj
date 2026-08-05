package com.eduoj.common.security;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;

/**
 * 共享安全校验工具(接口总约定 §14.1)。
 *
 * <p>把散落在各模块的通用"是否存在 / 是否属于你 / 状态是否允许"校验收拢到此,
 * 避免每个 Service 各自实现一套导致遗漏或口径不一。
 *
 * <p>三层安全体系:<ul>
 *   <li>第 1 层 Spring Security: 认证 + 白名单 + 角色 → SecurityConfig</li>
 *   <li><b>第 2 层 本类: 资源存在性 + 归属 + 状态等通用校验</b></li>
 *   <li>第 3 层 Resolver: 上下文权限(contest/homework/exam) → SubmissionContextResolver</li>
 * </ul>
 *
 * <p>使用示例:<pre>{@code
 *   ProblemEntity p = SecurityChecks.requireExists(problemMapper.selectById(id), "题目");
 *   SecurityChecks.requireOwner(p, userId, canManageAll);
 * }</pre>
 */
public final class SecurityChecks {

    private SecurityChecks() {}

    /**
     * 要求资源存在,否则 404。
     *
     * @param resource 待校验资源
     * @param name     资源名称(用于错误消息,如 "题目"/"比赛"/"作业")
     * @return 原资源(链式调用)
     * @throws ApiException NOT_FOUND
     */
    public static <T> T requireExists(T resource, String name) {
        if (resource == null) throw ApiException.notFound(name + "不存在");
        return resource;
    }

    /**
     * 要求当前用户是资源所有者或管理员,否则 403。
     *
     * @param ownerId       资源所有者 ID
     * @param userId        当前用户 ID
     * @param canManageAll  是否有全局管理能力
     * @throws ApiException FORBIDDEN
     */
    public static void requireOwner(Long ownerId, Long userId, boolean canManageAll, String name) {
        if (canManageAll) return;
        if (ownerId == null || !ownerId.equals(userId)) {
            throw ApiException.forbidden("只能操作自己的" + name);
        }
    }

    /**
     * 要求状态满足预期,否则 409。
     *
     * @param current  当前状态
     * @param expected 期望状态
     * @param name     资源名称
     * @throws ApiException CONFLICT
     */
    public static void requireState(String current, String expected, String name) {
        if (!expected.equals(current)) {
            throw new ApiException(ErrorCode.CONFLICT, name + "当前状态不允许此操作");
        }
    }

    /**
     * 要求条件成立,否则 403(业务规则拒绝,非登录态问题)。
     *
     * @param condition   条件
     * @param rejectReason 拒绝原因(可直接展示)
     * @throws ApiException FORBIDDEN
     */
    public static void require(boolean condition, String rejectReason) {
        if (!condition) throw ApiException.forbidden(rejectReason);
    }

    /**
     * 要求当前用户具备指定能力码(比赛/活动管理端点专用,与 {@code ContestController} 原语义一致):
     * 拥有该能力,或拥有全局管理能力 {@code contest.manage.all}(超管) 时放行,否则 401/403。
     *
     * @param me         当前登录用户(可为 null → 401)
     * @param capability 所需能力码,如 {@code Capability.CONTEST_MANAGE_ALL}
     * @throws ApiException UNAUTHORIZED / FORBIDDEN
     */
    public static void requireCapability(AuthPrincipal me, String capability) {
        if (me == null) throw ApiException.unauthorized();
        if (!me.can(capability) && !me.can(Capability.CONTEST_MANAGE_ALL)) {
            throw ApiException.forbidden("缺少权限: " + capability);
        }
    }
}
