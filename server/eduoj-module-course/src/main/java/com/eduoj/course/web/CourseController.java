package com.eduoj.course.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.course.dto.CourseAnnouncementView;
import com.eduoj.course.dto.CourseCoverView;
import com.eduoj.course.dto.CourseStatsView;
import com.eduoj.course.dto.CourseView;
import com.eduoj.course.service.AssignmentService;
import com.eduoj.course.service.CourseAnnouncementService;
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
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.Arrays;
import java.util.LinkedHashMap;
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
    private final AssignmentService assignmentService;
    private final CourseAnnouncementService courseAnnouncementService;

    @GetMapping("/api/courses")
    public ApiResponse<CourseService.CoursePageResult> list(@AuthenticationPrincipal AuthPrincipal me,
                                                            @RequestParam(required = false, name = "manageScope") String manageScope,
                                                            @RequestParam(required = false, name = "status") String status,
                                                            @RequestParam(required = false, name = "keyword") String keyword,
                                                            @RequestParam(required = false, name = "pageNo") Integer pageNo,
                                                            @RequestParam(required = false, name = "pageSize") Integer pageSize) {
        // 服务端分页 + 搜索（docs/19）：返回 items/total/counts
        return ApiResponse.ok(courseService.list(me, manageScope, status, keyword, pageNo, pageSize));
    }

    /** 搜索候选（docs/19：实时下拉建议，Top 8） */
    @GetMapping("/api/courses/suggest")
    public ApiResponse<List<CourseService.CourseSuggestion>> suggest(@AuthenticationPrincipal AuthPrincipal me,
                                                                     @RequestParam(required = false, name = "manageScope") String manageScope,
                                                                     @RequestParam(required = false, name = "keyword") String keyword) {
        return ApiResponse.ok(courseService.suggest(me, manageScope, keyword));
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
                payload.get("brief") == null ? null : String.valueOf(payload.get("brief")),
                payload.get("description") == null ? null : String.valueOf(payload.get("description")),
                payload.get("visibility") == null ? null : String.valueOf(payload.get("visibility")),
                payload.get("coverUrl") == null ? null : String.valueOf(payload.get("coverUrl"))));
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

    @PostMapping("/api/courses/join/preview")
    public ApiResponse<CourseView> previewJoin(@AuthenticationPrincipal AuthPrincipal me,
                                               @RequestBody(required = false) Map<String, Object> payload) {
        String code = payload == null || payload.get("code") == null ? null : String.valueOf(payload.get("code"));
        return ApiResponse.ok(courseService.previewJoin(me, code));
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

    /** 课程统计（成员/超管）：作业考试计数、题数、我的得分、班级平均分 */
    @GetMapping("/api/courses/{id}/stats")
    public ApiResponse<CourseStatsView> stats(@AuthenticationPrincipal AuthPrincipal me,
                                              @PathVariable("id") Long id) {
        return ApiResponse.ok(assignmentService.courseStats(me, id));
    }

    /** 批量课程统计（我的课程列表用，避免逐课 N+1）；ids 逗号分隔，返回 {courseId: stats} */
    @GetMapping("/api/courses/stats/batch")
    public ApiResponse<Map<String, CourseStatsView>> statsBatch(@AuthenticationPrincipal AuthPrincipal me,
                                                                @RequestParam("ids") String ids) {
        List<Long> idList = Arrays.stream(ids.split(","))
                .map(String::trim).filter(s -> !s.isEmpty()).map(Long::parseLong).toList();
        Map<String, CourseStatsView> map = new LinkedHashMap<>();
        for (Long id : idList) {
            map.put(String.valueOf(id), assignmentService.courseStats(me, id));
        }
        return ApiResponse.ok(map);
    }

    /** 我的课程聚合统计（学生端「我的课程」主页 KPI）：全部成员课程的跨课程聚合 */
    @GetMapping("/api/courses/stats/my")
    public ApiResponse<AssignmentService.MyCourseStatsView> myStats(@AuthenticationPrincipal AuthPrincipal me) {
        return ApiResponse.ok(assignmentService.myCourseStats(me));
    }

    /** 我的待办作业/考试（工作台待办卡片），按截止时间排序 */
    @GetMapping("/api/courses/my-todos")
    public ApiResponse<List<AssignmentService.TodoView>> myTodos(@AuthenticationPrincipal AuthPrincipal me) {
        return ApiResponse.ok(assignmentService.myTodos(me));
    }

    // ── 课程公告（docs/16：成员公开、外部不可见） ──

    @GetMapping("/api/courses/{id}/announcements")
    public ApiResponse<List<CourseAnnouncementView>> listAnnouncements(@AuthenticationPrincipal AuthPrincipal me,
                                                                       @PathVariable("id") Long id) {
        return ApiResponse.ok(courseAnnouncementService.list(me, id));
    }

    @PostMapping("/api/courses/{id}/announcements")
    public ApiResponse<CourseAnnouncementView> createAnnouncement(@AuthenticationPrincipal AuthPrincipal me,
                                                                  @PathVariable("id") Long id,
                                                                  @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(courseAnnouncementService.create(me, id, body == null ? Map.of() : body));
    }

    @PatchMapping("/api/courses/{id}/announcements/{announcementId}")
    public ApiResponse<CourseAnnouncementView> updateAnnouncement(@AuthenticationPrincipal AuthPrincipal me,
                                                                  @PathVariable("id") Long id,
                                                                  @PathVariable("announcementId") String announcementId,
                                                                  @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(courseAnnouncementService.update(me, id, announcementId, body == null ? Map.of() : body));
    }

    @DeleteMapping("/api/courses/{id}/announcements/{announcementId}")
    public ApiResponse<Boolean> deleteAnnouncement(@AuthenticationPrincipal AuthPrincipal me,
                                                   @PathVariable("id") Long id,
                                                   @PathVariable("announcementId") String announcementId) {
        courseAnnouncementService.delete(me, id, announcementId);
        return ApiResponse.ok(true);
    }

    // ── 课程封面池（全站共享） ──

    /** 封面池列表（按上传时间倒序） */
    @GetMapping("/api/courses/covers")
    public ApiResponse<List<CourseCoverView>> listCovers() {
        return ApiResponse.ok(courseService.listCovers());
    }

    /** 上传封面并入池（multipart；COS course-cover 目录 ≤5MB） */
    @PostMapping("/api/courses/covers")
    public ApiResponse<CourseCoverView> addCover(@AuthenticationPrincipal AuthPrincipal me,
                                                 @RequestParam("file") MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "请选择要上传的封面");
        }
        try {
            return ApiResponse.ok(courseService.addCover(me, file.getBytes(), file.getContentType()));
        } catch (IOException e) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "封面读取失败，请重试");
        }
    }
}
