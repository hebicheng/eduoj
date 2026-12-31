package com.eduoj.app.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.contest.service.ContestService;
import com.eduoj.contest.practice.PracticeService;
import com.eduoj.contest.collection.PracticeCollectionService;
import com.eduoj.course.service.CourseService;
import com.eduoj.favorite.dto.FavoritePageResult;
import com.eduoj.favorite.entity.FavoriteEntity;
import com.eduoj.favorite.service.FavoriteService;
import com.eduoj.problem.service.ProblemService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Set;

/** 收藏接口：题目/课程/比赛统一收藏（登录即可，幂等） */
@RestController
@RequiredArgsConstructor
public class FavoriteController {

    private static final Set<String> TYPES = Set.of("problem", "course", "contest", "practice", "practice_collection");

    private final FavoriteService favoriteService;
    private final ProblemService problemService;
    private final ContestService contestService;
    private final CourseService courseService;
    private final PracticeService practiceService;
    private final PracticeCollectionService collectionService;

    /** 收藏（幂等：重复收藏无副作用） */
    @PutMapping("/api/favorites/{type}/{id}")
    public ApiResponse<Boolean> favorite(@AuthenticationPrincipal AuthPrincipal me,
                                         @PathVariable("type") String type,
                                         @PathVariable("id") String id) {
        validateType(type);
        favoriteService.favorite(me.userId(), type, id);
        return ApiResponse.ok(true);
    }

    /** 取消收藏（幂等） */
    @DeleteMapping("/api/favorites/{type}/{id}")
    public ApiResponse<Boolean> unfavorite(@AuthenticationPrincipal AuthPrincipal me,
                                           @PathVariable("type") String type,
                                           @PathVariable("id") String id) {
        validateType(type);
        favoriteService.unfavorite(me.userId(), type, id);
        return ApiResponse.ok(true);
    }

    /** 我的收藏计数（三种类型一次返回，供 tab 角标，避免前端三次探测请求） */
    @GetMapping("/api/favorites/counts")
    public ApiResponse<java.util.Map<String, Long>> counts(@AuthenticationPrincipal AuthPrincipal me) {
        return ApiResponse.ok(java.util.Map.of(
                "problem", favoriteService.countByType(me, "problem"),
                "course", favoriteService.countByType(me, "course"),
                "contest", favoriteService.countByType(me, "contest"),
                "practice", favoriteService.countByType(me, "practice"),
                "practice_collection", favoriteService.countByType(me, "practice_collection")));
    }

    /** 我的收藏分页（type 必填；items 为目标对象视图，按收藏时间倒序） */
    @GetMapping("/api/favorites")
    public ApiResponse<FavoritePageResult> list(@AuthenticationPrincipal AuthPrincipal me,
                                                @RequestParam("type") String type,
                                                @RequestParam(defaultValue = "1") int pageNo,
                                                @RequestParam(defaultValue = "10") int pageSize) {
        validateType(type);
        pageNo = Math.max(1, pageNo);
        pageSize = Math.max(1, Math.min(pageSize, 50));
        FavoriteService.FavoritePage page = favoriteService.listPage(me, type, pageNo, pageSize);
        List<String> ids = page.items().stream().map(FavoriteEntity::getTargetId).toList();
        List<?> items;
        switch (type) {
            case "problem" -> items = problemService.listByIds(me.userId(), me.can(com.eduoj.common.security.Capability.PROBLEM_MANAGE_ALL),
                    ids.stream().map(Integer::parseInt).toList());
            case "contest" -> items = contestService.listByIds(me.userId(), me.can(com.eduoj.common.security.Capability.CONTEST_MANAGE_ALL), ids);
            case "course" -> items = courseService.listByIds(me, ids.stream().map(Long::parseLong).toList());
            case "practice" -> items = practiceService.listByIds(me.userId(),
                    me.can(com.eduoj.common.security.Capability.PRACTICE_MANAGE_ALL), ids);
            case "practice_collection" -> items = collectionService.listByIds(me.userId(),
                    me.can(com.eduoj.common.security.Capability.PRACTICE_MANAGE_ALL), ids);
            default -> items = List.of();
        }
        // 各模块批量 IN 查询不保证顺序。
        var order = new java.util.HashMap<String, Integer>();
        for (int i = 0; i < ids.size(); i++) order.put(ids.get(i), i);
        items = items.stream().sorted(java.util.Comparator.comparingInt(item -> order.getOrDefault(
                switch (item) {
                    case com.eduoj.problem.dto.ProblemView p -> String.valueOf(p.getIdInt());
                    case com.eduoj.course.dto.CourseView c -> c.id();
                    case com.eduoj.contest.dto.ContestView c -> c.getId();
                    case com.eduoj.contest.practice.PracticeListItemView p -> p.getId();
                    case com.eduoj.contest.collection.PracticeCollectionListItemView c -> c.getId();
                    default -> "";
                }, ids.size()))).toList();
        return ApiResponse.ok(new FavoritePageResult(items, page.total(), pageNo, pageSize));
    }

    private static void validateType(String type) {
        if (!TYPES.contains(type)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "不支持的收藏类型: " + type);
        }
    }
}
