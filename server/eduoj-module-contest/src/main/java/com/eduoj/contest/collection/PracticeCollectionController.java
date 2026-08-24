package com.eduoj.contest.collection;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 练习合集端点（docs/24）：合集是练习的引用容器，管理端创建/选练习/排序，用户端看卡片与详情。
 * 权限复用练习能力码（practice.*），超管经 practice.manage.all 兜底。
 */
@RestController
@RequestMapping("/api/practice-collections")
@RequiredArgsConstructor
public class PracticeCollectionController {

    private final PracticeCollectionService collectionService;

    @GetMapping
    public ApiResponse<PracticeCollectionService.PageResult> list(@AuthenticationPrincipal AuthPrincipal me,
                                                                  @RequestParam(name = "owner", required = false) String owner,
                                                                  @RequestParam(name = "scope", required = false) String scope,
                                                                  @RequestParam(name = "keyword", required = false) String keyword,
                                                                  @RequestParam(name = "pageNo", required = false) Integer pageNo,
                                                                  @RequestParam(name = "pageSize", required = false) Integer pageSize) {
        return ApiResponse.ok(collectionService.list(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.PRACTICE_MANAGE_ALL),
                owner, scope, keyword, pageNo, pageSize));
    }

    @GetMapping("/{id}")
    public ApiResponse<PracticeCollectionView> get(@AuthenticationPrincipal AuthPrincipal me,
                                                   @PathVariable("id") String id) {
        return ApiResponse.ok(collectionService.get(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.PRACTICE_MANAGE_ALL),
                id));
    }

    @PostMapping
    public ApiResponse<PracticeCollectionView> create(@AuthenticationPrincipal AuthPrincipal me,
                                                      @RequestBody(required = false) Map<String, Object> payload) {
        requireCapability(me, Capability.PRACTICE_CREATE_OWN);
        return ApiResponse.ok(collectionService.create(me.userId(), payload == null ? new HashMap<>() : payload));
    }

    @PatchMapping("/{id}")
    public ApiResponse<PracticeCollectionView> update(@AuthenticationPrincipal AuthPrincipal me,
                                                      @PathVariable("id") String id,
                                                      @RequestBody Map<String, Object> patch) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        return ApiResponse.ok(collectionService.update(me.userId(),
                me.can(Capability.PRACTICE_MANAGE_ALL), id, patch == null ? new HashMap<>() : patch));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Boolean> delete(@AuthenticationPrincipal AuthPrincipal me,
                                       @PathVariable("id") String id) {
        requireCapability(me, Capability.PRACTICE_DELETE_OWN);
        collectionService.delete(me.userId(), me.can(Capability.PRACTICE_MANAGE_ALL), id);
        return ApiResponse.ok(true);
    }

    @PostMapping("/{id}/practices")
    public ApiResponse<PracticeCollectionView> addPractices(@AuthenticationPrincipal AuthPrincipal me,
                                                            @PathVariable("id") String id,
                                                            @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        return ApiResponse.ok(collectionService.addPractices(me.userId(),
                me.can(Capability.PRACTICE_MANAGE_ALL), id, practiceIds(body)));
    }

    @DeleteMapping("/{id}/practices/{practiceId}")
    public ApiResponse<PracticeCollectionView> removePractice(@AuthenticationPrincipal AuthPrincipal me,
                                                              @PathVariable("id") String id,
                                                              @PathVariable("practiceId") String practiceId) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        return ApiResponse.ok(collectionService.removePractice(me.userId(),
                me.can(Capability.PRACTICE_MANAGE_ALL), id, practiceId));
    }

    @PutMapping("/{id}/practices/order")
    public ApiResponse<PracticeCollectionView> reorder(@AuthenticationPrincipal AuthPrincipal me,
                                                       @PathVariable("id") String id,
                                                       @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        return ApiResponse.ok(collectionService.reorder(me.userId(),
                me.can(Capability.PRACTICE_MANAGE_ALL), id, practiceIds(body)));
    }

    @GetMapping("/{id}/progress")
    public ApiResponse<Map<String, Object>> progress(@AuthenticationPrincipal AuthPrincipal me,
                                                     @PathVariable("id") String id) {
        return ApiResponse.ok(collectionService.progress(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.PRACTICE_MANAGE_ALL),
                id));
    }

    private List<String> practiceIds(Map<String, Object> body) {
        if (body == null) return List.of();
        Object raw = body.get("practiceIds");
        if (!(raw instanceof List<?> list)) return List.of();
        return list.stream().map(String::valueOf).toList();
    }

    /** practice 能力门禁：拥有对应能力，或具备 practice.manage.all（超管）时放行。 */
    private void requireCapability(AuthPrincipal me, String capability) {
        if (me == null) throw ApiException.unauthorized();
        if (!me.can(capability) && !me.can(Capability.PRACTICE_MANAGE_ALL)) {
            throw ApiException.forbidden("缺少权限: " + capability);
        }
    }
}
