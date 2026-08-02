package com.eduoj.common.security;

/**
 * 上下文权限解析器(接口总约定 §14.2)。
 *
 * <p>所有"在某个上下文中操作题目"的接口,必须经本解析器校验,不允许各接口自行实现一套。
 * 解析器按 contextType 分发到各模块的具体实现:
 * <ul>
 *   <li>{@code public} → problem 模块的 PublicContextResolver</li>
 *   <li>{@code contest} → contest 模块的 ContestContextResolver</li>
 *   <li>{@code homework} → course 模块的 HomeworkContextResolver</li>
 *   <li>{@code exam} → course 模块的 ExamContextResolver</li>
 *   <li>{@code course} → course 模块的 CourseContextResolver</li>
 * </ul>
 *
 * <p>校验链(严格顺序):<ol>
 *   <li>题目存在性 → 404</li>
 *   <li>contextType 合法性 → 400</li>
 *   <li>上下文存在性 → 404</li>
 *   <li>题目属于该上下文 → 404</li>
 *   <li>用户上下文权限 → 403</li>
 *   <li>时间窗 → 403</li>
 *   <li>提交次数限制 → 423</li>
 * </ol>
 *
 * <p>阶段 0 占位原则:未实现的 contextType 返回 {@link ContextPolicy#notImplemented(String)}(501),
 * 绝不静默当作 public 放行。
 */
public interface SubmissionContextResolver {

    /**
     * 解析上下文权限。
     *
     * @param userId      当前用户 ID(未登录为 null)
     * @param problemId   题目 ID
     * @param contextType 场景类型(public/course/homework/contest/exam)
     * @param contextId   场景 ID(public 为 null)
     * @return 上下文权限策略(永远不返回 null)
     */
    ContextPolicy resolve(Long userId, Integer problemId, String contextType, String contextId);
}
