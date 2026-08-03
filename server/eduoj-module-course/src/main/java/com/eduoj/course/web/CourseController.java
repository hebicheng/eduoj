package com.eduoj.course.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.course.dto.CourseView;
import com.eduoj.course.service.CourseService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 课程教学容器接口（docs/04 v2.0）：
 * 我的课程 / 详情 / 创建 / 更新 / 发布 / 归档 / 加课码加入 / 成员管理。
 */
@RestController
@RequiredArgsConstructor
public class CourseController {

    private final CourseService courseService;

    @GetMapping("/api/courses")
    public ApiResponse<List<CourseView>> list(@AuthenticationPrincipal AuthPrincipal me,
                                              @RequestParam(required = false, name = "manageScope") String manageScope) {
        return ApiResponse.ok(courseService.list(me, manageScope));
    }

    @GetMapping("/api/courses/{id}")
    public ApiResponse<CourseView> get(@AuthenticationPrincipal AuthPrincipal me,
                                       @PathVariable("id") Long id) {
        return ApiResponse.ok(courseService.get(me, id));
    }

    @PostMapping("/api/courses")
    public ApiResponse<CourseView> create(@AuthenticationPrincipal AuthPrincipal me,
                                          @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(courseService.create(me,
                payload.get("name") == null ? null : String.valueOf(payload.get("name")),
                payload.get("description") == null ? null : String.valueOf(payload.get("description")),
                payload.get("visibility") == null ? null : String.valueOf(payload.get("visibility"))));
    }

    @PatchMapping("/api/courses/{id}")
    public ApiResponse<CourseView> update(@AuthenticationPrincipal AuthPrincipal me,
                                          @PathVariable("id") Long id,
                                          @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(courseService.update(me, id, payload));
    }

    @PostMapping("/api/courses/{id}/publish")
    public ApiResponse<CourseView> publish(@AuthenticationPrincipal AuthPrincipal me,
                                           @PathVariable("id") Long id) {
        return ApiResponse.ok(courseService.publish(me, id));
    }

    @PostMapping("/api/courses/{id}/archive")
    public ApiResponse<CourseView> archive(@AuthenticationPrincipal AuthPrincipal me,
                                           @PathVariable("id") Long id) {
        return ApiResponse.ok(courseService.archive(me, id));
    }

    /** 按课程加入：public 直加（body 可空），private 需带加课码 */
    @PostMapping("/api/courses/{id}/join")
    public ApiResponse<CourseView> joinById(@AuthenticationPrincipal AuthPrincipal me,
                                            @PathVariable("id") Long id,
                                            @RequestBody(required = false) Map<String, Object> payload) {
        String code = payload == null ? null : (payload.get("code") == null ? null : String.valueOf(payload.get("code")));
        return ApiResponse.ok(courseService.joinById(me, id, code));
    }

    @PostMapping("/api/courses/join")
    public ApiResponse<CourseView> join(@AuthenticationPrincipal AuthPrincipal me,
                                        @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(courseService.join(me,
                payload.get("code") == null ? null : String.valueOf(payload.get("code"))));
    }

    @GetMapping("/api/courses/{id}/members")
    public ApiResponse<List<Map<String, Object>>> members(@AuthenticationPrincipal AuthPrincipal me,
                                                          @PathVariable("id") Long id) {
        return ApiResponse.ok(courseService.members(me, id));
    }

    @DeleteMapping("/api/courses/{id}/members/{userId}")
    public ApiResponse<Boolean> removeMember(@AuthenticationPrincipal AuthPrincipal me,
                                             @PathVariable("id") Long id,
                                             @PathVariable("userId") Long userId) {
        courseService.removeMember(me, id, userId);
        return ApiResponse.ok(true);
    }
}
