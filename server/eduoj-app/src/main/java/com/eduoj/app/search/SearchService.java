package com.eduoj.app.search;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.contest.collection.PracticeCollectionEntity;
import com.eduoj.contest.collection.PracticeCollectionService;
import com.eduoj.contest.mapper.PracticeCollectionMapper;
import com.eduoj.contest.entity.ContestEntity;
import com.eduoj.contest.entity.ContestRegistrationEntity;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.ContestRegistrationMapper;
import com.eduoj.course.entity.CourseEntity;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.CourseMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
import com.eduoj.infra.notification.entity.AnnouncementEntity;
import com.eduoj.infra.notification.mapper.AnnouncementMapper;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.entity.TagEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.problem.mapper.TagMapper;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 全局搜索（docs/20 P1）：题目/比赛/课程/用户/公告/标签 分组实时联想。
 * 单次请求返回全部分组（每组 limit 条）；查询带可见性/权限过滤。
 */
@Service
@RequiredArgsConstructor
public class SearchService {

    private final ProblemMapper problemMapper;
    private final ContestMapper contestMapper;
    private final CourseMapper courseMapper;
    private final CourseMemberMapper courseMemberMapper;
    private final UserMapper userMapper;
    private final AnnouncementMapper announcementMapper;
    private final TagMapper tagMapper;
    private final ContestRegistrationMapper registrationMapper;
    private final PracticeCollectionMapper collectionMapper;
    private final PracticeCollectionService collectionService;

    public Map<String, Object> search(Long userId, boolean canManageAll, String q, int limit) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("problems", searchProblems(userId, canManageAll, q, limit));
        result.put("contests", searchContests(userId, canManageAll, q, limit));
        result.put("practices", searchPractices(userId, canManageAll, q, limit));
        result.put("collections", searchCollections(userId, canManageAll, q, limit));
        result.put("courses", searchCourses(userId, canManageAll, q, limit));
        result.put("users", searchUsers(q, limit));
        result.put("announcements", searchAnnouncements(userId, q, limit));
        result.put("tags", searchTags(q, limit));
        return result;
    }

    // ── 题目：published；公开可见 或 我创建/拥有（超管全量） ──

    private List<Map<String, Object>> searchProblems(Long userId, boolean canManageAll, String q, int limit) {
        LambdaQueryWrapper<ProblemEntity> w = new LambdaQueryWrapper<ProblemEntity>()
                .eq(ProblemEntity::getStatus, "published")
                .apply("title ILIKE {0}", "%" + q + "%");
        if (!canManageAll) {
            w.and(x -> x.eq(ProblemEntity::getVisibility, "public")
                    .or().eq(ProblemEntity::getCreatorId, userId)
                    .or().eq(ProblemEntity::getOwnerId, userId));
        }
        w.last("limit " + limit);
        List<Map<String, Object>> rows = new ArrayList<>();
        for (ProblemEntity p : problemMapper.selectList(w)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", p.getId());
            m.put("title", p.getTitle());
            m.put("difficulty", p.getDifficulty());
            rows.add(m);
        }
        return rows;
    }

    // ── 比赛：真比赛（非课程活动）非归档；可见性过滤（超管全量） ──

    private List<Map<String, Object>> searchContests(Long userId, boolean canManageAll, String q, int limit) {
        LambdaQueryWrapper<ContestEntity> w = new LambdaQueryWrapper<ContestEntity>()
                .isNull(ContestEntity::getOrigin)
                .ne(ContestEntity::getLifecycleStatus, "archived")
                .apply("title ILIKE {0}", "%" + q + "%");
        if (!canManageAll) {
            w.and(x -> x.ne(ContestEntity::getVisibility, "private")
                    .or().eq(ContestEntity::getCreatorId, userId));
        }
        w.last("limit " + limit);
        List<Map<String, Object>> rows = new ArrayList<>();
        for (ContestEntity c : contestMapper.selectList(w)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", c.getId());
            m.put("title", c.getTitle());
            m.put("format", c.getFormat());
            m.put("startAt", c.getStartAt() == null ? null : c.getStartAt().toString());
            m.put("endAt", c.getEndAt() == null ? null : c.getEndAt().toString());
            rows.add(m);
        }
        return rows;
    }

    // ── 练习场（docs/23 §5）：origin='practice' 非归档；可见性过滤（超管全量） ──

    private List<Map<String, Object>> searchPractices(Long userId, boolean canManageAll, String q, int limit) {
        LambdaQueryWrapper<ContestEntity> w = new LambdaQueryWrapper<ContestEntity>()
                .eq(ContestEntity::getOrigin, "practice")
                .ne(ContestEntity::getLifecycleStatus, "archived")
                .apply("title ILIKE {0}", "%" + q + "%");
        if (!canManageAll) {
            w.and(x -> x.ne(ContestEntity::getVisibility, "private")
                    .or().eq(ContestEntity::getCreatorId, userId));
        }
        w.last("limit " + limit);
        List<Map<String, Object>> rows = new ArrayList<>();
        for (ContestEntity c : contestMapper.selectList(w)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", c.getId());
            m.put("title", c.getTitle());
            rows.add(m);
        }
        return rows;
    }

    // ── 练习合集（docs/24）：public + published；name/brief 匹配；统计按当前用户可见练习聚合 ──

    private List<Map<String, Object>> searchCollections(Long userId, boolean canManageAll, String q, int limit) {
        LambdaQueryWrapper<PracticeCollectionEntity> w = new LambdaQueryWrapper<PracticeCollectionEntity>()
                .eq(PracticeCollectionEntity::getVisibility, "public")
                .eq(PracticeCollectionEntity::getStatus, "published")
                .and(x -> x.apply("name ILIKE {0}", "%" + q + "%")
                        .or().apply("brief ILIKE {0}", "%" + q + "%"))
                .last("limit " + limit);
        List<Map<String, Object>> rows = new ArrayList<>();
        for (PracticeCollectionEntity c : collectionMapper.selectList(w)) {
            Map<String, Object> m = collectionService.searchSummary(userId, canManageAll, String.valueOf(c.getId()));
            rows.add(m);
        }
        return rows;
    }

    // ── 课程：与课程浏览页同一语义（已发布 + 非隐藏），不限是否已参与 ──

    private List<Map<String, Object>> searchCourses(Long userId, boolean canManageAll, String q, int limit) {
        LambdaQueryWrapper<CourseEntity> w = new LambdaQueryWrapper<CourseEntity>()
                .eq(CourseEntity::getStatus, "published")
                .eq(CourseEntity::getHidden, false)
                .apply("name ILIKE {0}", "%" + q + "%")
                .last("limit " + limit);
        List<Map<String, Object>> rows = new ArrayList<>();
        for (CourseEntity c : courseMapper.selectList(w)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", c.getId());
            m.put("name", c.getName());
            m.put("ownerId", c.getOwnerId());
            rows.add(m);
        }
        return rows;
    }

    // ── 用户：active，昵称/用户名匹配 ──

    private List<Map<String, Object>> searchUsers(String q, int limit) {
        LambdaQueryWrapper<UserEntity> w = new LambdaQueryWrapper<UserEntity>()
                .eq(UserEntity::getStatus, "active")
                .and(x -> x.apply("real_name ILIKE {0}", "%" + q + "%")
                        .or().apply("username ILIKE {0}", "%" + q + "%"))
                .last("limit " + limit);
        List<Map<String, Object>> rows = new ArrayList<>();
        for (UserEntity u : userMapper.selectList(w)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", u.getId());
            m.put("realName", u.getRealName());
            m.put("username", u.getUsername());
            m.put("avatarText", u.getAvatarText());
            m.put("className", u.getClassName() != null ? u.getClassName() : u.getDepartment());
            m.put("role", (u.getRoles() == null || u.getRoles().isEmpty() ? "user" : u.getRoles().get(0)).toLowerCase());
            m.put("rating", u.getRating());
            m.put("solved", u.getSolved());
            rows.add(m);
        }
        return rows;
    }

    // ── 公告：系统公告 + 我加入课程的 + 我参加比赛的；hidden 不可见 ──

    private List<Map<String, Object>> searchAnnouncements(Long userId, String q, int limit) {
        List<String> myTargets = new ArrayList<>();
        if (userId != null) {
            myTargets.addAll(courseMemberMapper.selectList(new LambdaQueryWrapper<CourseMemberEntity>()
                            .eq(CourseMemberEntity::getUserId, userId))
                    .stream().map(CourseMemberEntity::getCourseId).map(String::valueOf).distinct().toList());
            myTargets.addAll(registrationMapper.selectList(new LambdaQueryWrapper<ContestRegistrationEntity>()
                            .eq(ContestRegistrationEntity::getUserId, userId))
                    .stream().map(ContestRegistrationEntity::getContestId).distinct().toList());
        }
        List<String> targets = myTargets;
        LambdaQueryWrapper<AnnouncementEntity> w = new LambdaQueryWrapper<AnnouncementEntity>()
                .eq(AnnouncementEntity::getHidden, false)
                .apply("title ILIKE {0}", "%" + q + "%")
                .and(x -> x.eq(AnnouncementEntity::getScope, "system")
                        .or(a -> a.in(AnnouncementEntity::getTargetId, targets.isEmpty() ? List.of("__none__") : targets)))
                .last("limit " + limit);
        List<Map<String, Object>> rows = new ArrayList<>();
        for (AnnouncementEntity e : announcementMapper.selectList(w)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", e.getId());
            m.put("scope", e.getScope());
            m.put("targetId", e.getTargetId());
            m.put("title", e.getTitle());
            m.put("createdAt", e.getCreatedAt() == null ? null : e.getCreatedAt().toString());
            rows.add(m);
        }
        return rows;
    }

    // ── 标签：approved ──

    private List<Map<String, Object>> searchTags(String q, int limit) {
        LambdaQueryWrapper<TagEntity> w = new LambdaQueryWrapper<TagEntity>()
                .eq(TagEntity::getStatus, "approved")
                .apply("name ILIKE {0}", "%" + q + "%")
                .last("limit " + limit);
        List<Map<String, Object>> rows = new ArrayList<>();
        for (TagEntity t : tagMapper.selectList(w)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", t.getId());
            m.put("name", t.getName());
            rows.add(m);
        }
        return rows;
    }
}
