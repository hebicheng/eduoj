package com.eduoj.course.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.contest.engine.ActivityEngineFacade;
import com.eduoj.course.dto.AssignmentView;
import com.eduoj.course.service.AssignmentService;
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
 * 作业/考试接口（docs/16）：成员公开、外部不可见；教师管理；
 * 活动载体复用比赛引擎（ActivityEngineFacade）。
 */
@RestController
@RequiredArgsConstructor
public class AssignmentController {

    private final AssignmentService assignmentService;

    // ── 基础 ──

    @GetMapping("/api/courses/{courseId}/assignments")
    public ApiResponse<List<AssignmentView>> list(@AuthenticationPrincipal AuthPrincipal me,
                                                  @PathVariable("courseId") Long courseId) {
        return ApiResponse.ok(assignmentService.list(me, courseId));
    }

    @GetMapping("/api/assignments/{id}")
    public ApiResponse<AssignmentView> get(@AuthenticationPrincipal AuthPrincipal me,
                                           @PathVariable("id") Long id) {
        return ApiResponse.ok(assignmentService.get(me, id));
    }

    @PostMapping("/api/courses/{courseId}/assignments")
    public ApiResponse<AssignmentView> create(@AuthenticationPrincipal AuthPrincipal me,
                                              @PathVariable("courseId") Long courseId,
                                              @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(assignmentService.create(me, courseId, payload));
    }

    @PatchMapping("/api/assignments/{id}")
    public ApiResponse<AssignmentView> update(@AuthenticationPrincipal AuthPrincipal me,
                                              @PathVariable("id") Long id,
                                              @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(assignmentService.update(me, id, payload));
    }

    @PostMapping("/api/assignments/{id}/publish")
    public ApiResponse<AssignmentView> publish(@AuthenticationPrincipal AuthPrincipal me,
                                               @PathVariable("id") Long id) {
        return ApiResponse.ok(assignmentService.publish(me, id));
    }

    @PostMapping("/api/assignments/{id}/close")
    public ApiResponse<AssignmentView> close(@AuthenticationPrincipal AuthPrincipal me,
                                             @PathVariable("id") Long id) {
        return ApiResponse.ok(assignmentService.close(me, id));
    }

    @PostMapping("/api/assignments/{id}/archive")
    public ApiResponse<AssignmentView> archive(@AuthenticationPrincipal AuthPrincipal me,
                                               @PathVariable("id") Long id) {
        return ApiResponse.ok(assignmentService.archive(me, id));
    }

    // ── 题目管理 ──

    @GetMapping("/api/assignments/{id}/problems")
    public ApiResponse<List<ActivityEngineFacade.ActivityProblemView>> problems(@AuthenticationPrincipal AuthPrincipal me,
                                                                                @PathVariable("id") Long id) {
        return ApiResponse.ok(assignmentService.problems(me, id));
    }

    @PostMapping("/api/assignments/{id}/problems/asset")
    public ApiResponse<AssignmentView> addProblemFromAsset(@AuthenticationPrincipal AuthPrincipal me,
                                                           @PathVariable("id") Long id,
                                                           @RequestBody Map<String, Object> payload) {
        int assetId = payload.get("assetProblemId") == null ? 0 : Integer.parseInt(String.valueOf(payload.get("assetProblemId")));
        String label = payload.get("label") == null ? null : String.valueOf(payload.get("label"));
        return ApiResponse.ok(assignmentService.addProblemFromAsset(me, id, assetId, label));
    }

    @PostMapping("/api/assignments/{id}/problems")
    public ApiResponse<String> createProblem(@AuthenticationPrincipal AuthPrincipal me,
                                             @PathVariable("id") Long id,
                                             @RequestBody Map<String, Object> payload) {
        return ApiResponse.ok(assignmentService.createProblem(me, id, payload));
    }

    @DeleteMapping("/api/assignments/{id}/problems/{problemId}")
    public ApiResponse<AssignmentView> removeProblem(@AuthenticationPrincipal AuthPrincipal me,
                                                     @PathVariable("id") Long id,
                                                     @PathVariable("problemId") String problemId) {
        return ApiResponse.ok(assignmentService.removeProblem(me, id, problemId));
    }

    // ── 统计/导出 ──

    @GetMapping("/api/assignments/{id}/statistics")
    public ApiResponse<Object> statistics(@AuthenticationPrincipal AuthPrincipal me,
                                          @PathVariable("id") Long id) {
        return ApiResponse.ok(assignmentService.statistics(me, id));
    }

    @GetMapping("/api/assignments/{id}/export")
    public ApiResponse<String> exportCsv(@AuthenticationPrincipal AuthPrincipal me,
                                         @PathVariable("id") Long id) {
        return ApiResponse.ok(assignmentService.exportCsv(me, id));
    }

    // ── 考试会话 ──

    @PostMapping("/api/assignments/{id}/exam/enter")
    public ApiResponse<Map<String, Object>> examEnter(@AuthenticationPrincipal AuthPrincipal me,
                                                      @PathVariable("id") Long id,
                                                      @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(assignmentService.examEnter(me, id));
    }

    @PostMapping("/api/assignments/{id}/exam/heartbeat")
    public ApiResponse<Map<String, Object>> examHeartbeat(@AuthenticationPrincipal AuthPrincipal me,
                                                          @PathVariable("id") Long id,
                                                          @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(assignmentService.examHeartbeat(me, id, body));
    }

    @PostMapping("/api/assignments/{id}/exam/hand-in")
    public ApiResponse<Map<String, Object>> examHandIn(@AuthenticationPrincipal AuthPrincipal me,
                                                       @PathVariable("id") Long id,
                                                       @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(assignmentService.examHandIn(me, id, body));
    }

    @PostMapping("/api/assignments/{id}/exam/events")
    public ApiResponse<Map<String, Object>> examEvents(@AuthenticationPrincipal AuthPrincipal me,
                                                       @PathVariable("id") Long id,
                                                       @RequestBody Map<String, Object> body) {
        Object raw = body == null ? null : body.get("events");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> events = raw instanceof List<?> list ? (List<Map<String, Object>>) list : List.of();
        return ApiResponse.ok(assignmentService.examEvents(me, id, events));
    }

    @GetMapping("/api/assignments/{id}/exam/proctor")
    public ApiResponse<Map<String, Object>> examProctor(@AuthenticationPrincipal AuthPrincipal me,
                                                        @PathVariable("id") Long id) {
        return ApiResponse.ok(assignmentService.examProctor(me, id));
    }
}
