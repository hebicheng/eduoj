package com.eduoj.contest.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.contest.dto.ContestSubmissionListItemView;
import com.eduoj.contest.engine.CourseActivityAccess;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContestStandingMetaEntity;
import com.eduoj.contest.entity.ContextProblemEntity;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.contest.mapper.ContestStandingMetaMapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.submission.dto.SubmissionView;
import com.eduoj.submission.service.SubmissionService;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ContestSubmissionService {

    private final ContestMapper contestMapper;
    private final ContextProblemMapper contextProblemMapper;
    private final ContestStandingMetaMapper standingMetaMapper;
    private final ContestPermissionService contestPermissionService;
    private final SubmissionService submissionService;
    private final ObjectProvider<CourseActivityAccess> courseActivityAccessProvider;
    private final UserMapper userMapper;

    public Map<String, Object> list(Long userId, boolean canManageAll, String contestId, int pageNo, int pageSize,
                                    String verdict, Integer problemId, String keyword, String scope) {
        ContestEntity contest = contestMapper.selectById(contestId);
        if (contest == null) throw com.eduoj.common.error.ApiException.notFound("比赛不存在");
        ContestAccessDecision decision = contestPermissionService.decide(userId, canManageAll, contest);
        contestPermissionService.requireContentRead(decision);
        String runKind = scope == null || scope.isBlank() ? "official" : scope;
        if (!"official".equals(runKind) && !"admin_test".equals(runKind) && !"virtual".equals(runKind)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "不支持的比赛提交范围");
        }
        if ("admin_test".equals(runKind) && !decision.manager()) {
            throw com.eduoj.common.error.ApiException.forbidden("仅比赛管理员可查看验题提交");
        }
        // 虚拟提交仅本人可见（虚拟赛是个人化刷题，他人虚拟成绩无展示意义）；
        // 虚拟参赛只能赛后发起，virtual scope 仅比赛结束后可用
        Long onlyMine = null;
        if ("virtual".equals(runKind)) {
            if (userId == null) throw com.eduoj.common.error.ApiException.unauthorized();
            if (!"ended".equals(decision.phase())) {
                throw com.eduoj.common.error.ApiException.forbidden("仅比赛结束后可查看虚拟提交");
            }
            onlyMine = userId;
        }
        if (!decision.manager() && "waiting".equals(decision.phase())) {
            return Map.of("items", List.of(), "total", 0L, "pageNo", Math.max(1, pageNo), "pageSize", Math.max(1, Math.min(100, pageSize)));
        }
        OffsetDateTime submittedBefore = null;
        // 封榜过滤仅对正式提交生效：隐藏他人封榜后提交（本人可见由查询层处理）；
        // 虚拟提交在赛后发起，天然在 freezeAt 之后，不受封榜限制
        if (!decision.manager() && "official".equals(runKind) && ContestAccess.freezeActive(contest)) {
            ContestStandingMetaEntity meta = standingMetaMapper.selectById(contestId);
            if (meta == null || meta.getFreezeAt() == null) {
                throw ApiException.conflict("封榜状态缺少持久化 freeze_at");
            }
            submittedBefore = meta.getFreezeAt();
        }
        Map<String, Object> page;
        if ("course".equals(contest.getOrigin())) {
            // 课程作业/考试提交以 contextType=homework/exam + contextId=assignmentId 落库（docs/20 修复），
            // 与活动（contest+activityId）不同 id——按 [activityId, assignmentId] 归集查询
            List<String> contextIds = new ArrayList<>(List.of(contestId));
            CourseActivityAccess access = courseActivityAccessProvider.getIfAvailable();
            if (access != null) {
                Long assignmentId = access.resolveAssignmentId(contestId);
                if (assignmentId != null) contextIds.add(String.valueOf(assignmentId));
            }
            page = submissionService.listActivityReadable(userId, contextIds, pageNo, pageSize,
                    verdict, problemId, keyword, runKind, submittedBefore, onlyMine);
        } else {
            page = submissionService.listContestReadable(userId, contestId, pageNo, pageSize,
                    verdict, problemId, keyword, runKind, submittedBefore, onlyMine);
        }
        @SuppressWarnings("unchecked")
        List<SubmissionView> submissions = (List<SubmissionView>) page.get("items");
        List<Long> userIds = submissions.stream().map(SubmissionView::userId).filter(Objects::nonNull)
                .map(Long::valueOf).distinct().toList();
        Map<Long, UserEntity> users = userIds.isEmpty() ? Map.of() : userMapper.selectBatchIds(userIds).stream()
                .collect(Collectors.toMap(UserEntity::getId, Function.identity()));
        Map<Integer, String> labels = contextProblemMapper.selectList(Wrappers.lambdaQuery(ContextProblemEntity.class)
                        .eq(ContextProblemEntity::getContextType, "contest")
                        .eq(ContextProblemEntity::getContextId, contestId))
                .stream().filter(item -> item.getProblemId() != null)
                .collect(Collectors.toMap(ContextProblemEntity::getProblemId, ContextProblemEntity::getLabel, (left, right) -> left));
        List<ContestSubmissionListItemView> items = submissions.stream()
                .map(item -> toView(item, users.get(parseUserId(item.userId())), labels.get(parseProblemId(item.problemId()))))
                .toList();
        return Map.of("items", items, "total", page.get("total"), "pageNo", page.get("pageNo"), "pageSize", page.get("pageSize"));
    }

    private ContestSubmissionListItemView toView(SubmissionView item, UserEntity user, String label) {
        String userName = user == null ? item.userId()
                : firstNonBlank(user.getRealName(), user.getHandle(), user.getUsername(), item.userId());
        return new ContestSubmissionListItemView(
                item.id(), item.userId(), userName, user == null ? null : user.getAvatarText(),
                user == null ? null : user.getAvatarUrl(),
                item.problemId(), label, item.problemTitle(), item.problemDifficulty(), item.language(), item.verdict(),
                item.score(), item.timeMs(), item.memoryKb(), item.submittedAt(), item.judgeStatus(), item.judgedAt());
    }

    private Long parseUserId(String raw) {
        try { return raw == null ? null : Long.valueOf(raw); } catch (NumberFormatException ignored) { return null; }
    }

    private Integer parseProblemId(String raw) {
        try { return raw == null ? null : Integer.valueOf(raw); } catch (NumberFormatException ignored) { return null; }
    }

    private String firstNonBlank(String... values) {
        for (String value : values) if (value != null && !value.isBlank()) return value;
        return null;
    }
}
