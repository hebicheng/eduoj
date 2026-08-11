package com.eduoj.contest.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.common.security.SecurityChecks;
import com.eduoj.common.util.ProblemIds;
import com.eduoj.contest.dto.ContestAnnouncementView;
import com.eduoj.contest.dto.ContestBalloonConfigView;
import com.eduoj.contest.dto.ContestBalloonView;
import com.eduoj.contest.dto.ContestClarificationView;
import com.eduoj.contest.dto.ContestView;
import com.eduoj.contest.dto.ContestProblemListItemView;
import com.eduoj.contest.dto.RollboardView;
import com.eduoj.contest.dto.StandingView;
import com.eduoj.contest.service.ContestAnnouncementService;
import com.eduoj.contest.service.ContestBalloonService;
import com.eduoj.contest.service.ContestClarificationService;
import com.eduoj.contest.service.ContestService;
import com.eduoj.contest.service.ContestAuditService;
import com.eduoj.contest.service.ContestStandingService;
import com.eduoj.contest.service.ContestSubmissionService;
import com.eduoj.contest.service.ContestProblemListService;
import com.eduoj.contest.service.ContestExamService;
import com.eduoj.contest.service.CourseActivityGuard;
import com.eduoj.submission.dto.SubmissionView;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/contests")
@RequiredArgsConstructor
public class ContestController {

    private final ContestService contestService;
    private final ContestStandingService contestStandingService;
    private final ContestAnnouncementService contestAnnouncementService;
    private final ContestClarificationService contestClarificationService;
    private final ContestAuditService contestAuditService;
    private final ContestSubmissionService contestSubmissionService;
    private final ContestProblemListService contestProblemListService;
    private final ContestBalloonService contestBalloonService;
    private final ContestExamService contestExamService;
    private final CourseActivityGuard courseActivityGuard;

    @GetMapping
    public ApiResponse<ContestService.ContestPageResult> list(@AuthenticationPrincipal AuthPrincipal me,
                                                              @RequestParam(name = "owner", required = false) String owner,
                                                              @RequestParam(name = "scope", required = false) String scope,
                                                              @RequestParam(name = "status", required = false) String status,
                                                              @RequestParam(name = "participated", required = false) Boolean participated,
                                                              @RequestParam(name = "keyword", required = false) String keyword,
                                                              @RequestParam(name = "format", required = false) String format,
                                                              @RequestParam(name = "pageNo", required = false) Integer pageNo,
                                                              @RequestParam(name = "pageSize", required = false) Integer pageSize) {
        // 服务端分页返回 items/total（docs/19）：status 过滤 + participated（我参赛的）+ keyword 搜索 + format（赛制）过滤
        return ApiResponse.ok(contestService.list(me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                owner,
                scope,
                status,
                participated,
                keyword,
                format,
                pageNo,
                pageSize));
    }

    @GetMapping("/{id}")
    public ApiResponse<ContestView> get(@AuthenticationPrincipal AuthPrincipal me,
                                        @PathVariable("id") String id) {
        // T15: 课程活动(origin=course)非成员 404（题单对成员可见，不要求成绩发布）
        courseActivityGuard.guardCourseRead(me, id, false);
        return ApiResponse.ok(contestService.get(me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    @GetMapping("/{id}/manage")
    public ApiResponse<ContestView> getManage(@AuthenticationPrincipal AuthPrincipal me,
                                              @PathVariable("id") String id) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN);
        blockCourseActivity(id);
        return ApiResponse.ok(contestService.getManage(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    @PostMapping
    public ApiResponse<ContestView> create(@AuthenticationPrincipal AuthPrincipal me,
                                           @RequestBody(required = false) Map<String, Object> payload) {
        requireCapability(me, Capability.CONTEST_CREATE_OWN);
        return ApiResponse.ok(contestService.create(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                payload == null ? new HashMap<>() : payload));
    }

    @PatchMapping("/{id}")
    public ApiResponse<ContestView> update(@AuthenticationPrincipal AuthPrincipal me,
                                           @PathVariable("id") String id,
                                           @RequestBody Map<String, Object> patch) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN);
        blockCourseActivity(id); // P1-1
        return ApiResponse.ok(contestService.update(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                patch));
    }

    @PostMapping("/{id}/publish")
    public ApiResponse<ContestView> publish(@AuthenticationPrincipal AuthPrincipal me,
                                            @PathVariable("id") String id) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN);
        blockCourseActivity(id); // P1-1
        return ApiResponse.ok(contestService.publish(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    @PostMapping("/{id}/archive")
    public ApiResponse<ContestView> archive(@AuthenticationPrincipal AuthPrincipal me,
                                            @PathVariable("id") String id) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN);
        blockCourseActivity(id); // P1-1
        return ApiResponse.ok(contestService.archive(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    /** 置顶/取消置顶到列表 Hero（任意状态可置顶；课程活动不可） */
    @PostMapping("/{id}/pin")
    public ApiResponse<ContestView> pin(@AuthenticationPrincipal AuthPrincipal me,
                                        @PathVariable("id") String id,
                                        @RequestBody(required = false) Map<String, Object> payload) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN);
        blockCourseActivity(id); // P1-1
        boolean pinned = payload != null && Boolean.parseBoolean(String.valueOf(payload.get("pinned")));
        return ApiResponse.ok(contestService.pin(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id, pinned));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Boolean> delete(@AuthenticationPrincipal AuthPrincipal me,
                                       @PathVariable("id") String id) {
        requireCapability(me, Capability.CONTEST_DELETE_OWN);
        blockCourseActivity(id); // P1-1
        contestService.delete(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id);
        return ApiResponse.ok(true);
    }

    @PostMapping("/{id}/freeze")
    public ApiResponse<ContestView> freeze(@AuthenticationPrincipal AuthPrincipal me,
                                           @PathVariable("id") String id,
                                           @RequestBody(required = false) Map<String, Object> payload) {
        requireCapability(me, Capability.CONTEST_FREEZE_OWN);
        blockCourseActivity(id); // P1-1
        return ApiResponse.ok(contestService.freeze(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                true,
                optionalBoolean(payload, "hideOwnResult"),
                optionalString(payload, "freezeAt")));
    }

    @PostMapping("/{id}/unfreeze")
    public ApiResponse<ContestView> unfreeze(@AuthenticationPrincipal AuthPrincipal me,
                                             @PathVariable("id") String id) {
        requireCapability(me, Capability.CONTEST_FREEZE_OWN);
        blockCourseActivity(id); // P1-1
        return ApiResponse.ok(contestService.freeze(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                false));
    }

    private static Boolean optionalBoolean(Map<String, Object> payload, String key) {
        if (payload == null || !payload.containsKey(key) || payload.get(key) == null) return null;
        Object raw = payload.get(key);
        return raw instanceof Boolean value ? value : Boolean.parseBoolean(String.valueOf(raw));
    }

    private static String optionalString(Map<String, Object> payload, String key) {
        if (payload == null || !payload.containsKey(key) || payload.get(key) == null) return null;
        String value = String.valueOf(payload.get(key)).trim();
        return value.isEmpty() ? null : value;
    }

    private void denyExamCandidateResource(AuthPrincipal me, String contestId, String resourceName) {
        contestExamService.requireCandidateResourceAllowed(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                contestId,
                resourceName);
    }

    /** P1-1（docs/19）：课程活动管理写端点拦截（生命周期/封榜/终榜/题目管理只能走课程侧） */
    private void blockCourseActivity(String contestId) {
        courseActivityGuard.guardCourseManageBlocked(contestId);
    }

    // v2 移除 register/unregister 端点(免报名);仅保留 enter + virtual

    @PostMapping("/{id}/enter")
    public ApiResponse<ContestView> enter(@AuthenticationPrincipal AuthPrincipal me,
                                          @PathVariable("id") String id,
                                          @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.CONTEST_ENTER);
        // T15: 课程活动非成员禁止进入（成员即授权，无需 registration）
        courseActivityGuard.guardCourseRead(me, id, false);
        String password = body == null || body.get("password") == null ? null : String.valueOf(body.get("password"));
        return ApiResponse.ok(contestService.enter(me.userId(), me.can(Capability.CONTEST_MANAGE_ALL), id, password));
    }

    @PostMapping("/{id}/exam-sessions/enter")
    public ApiResponse<Map<String, Object>> enterExam(@AuthenticationPrincipal AuthPrincipal me,
                                                       @PathVariable("id") String id,
                                                       HttpServletRequest request,
                                                       @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.CONTEST_ENTER);
        return ApiResponse.ok(contestExamService.enter(me.userId(), me.can(Capability.CONTEST_MANAGE_ALL),
                id, body == null ? Map.of() : body, request));
    }

    @GetMapping("/{id}/exam-sessions/me")
    public ApiResponse<Map<String, Object>> currentExam(@AuthenticationPrincipal AuthPrincipal me,
                                                        @PathVariable("id") String id) {
        requireCapability(me, Capability.CONTEST_ENTER);
        return ApiResponse.ok(contestExamService.current(me.userId(), me.can(Capability.CONTEST_MANAGE_ALL), id));
    }

    @PostMapping("/{id}/exam-sessions/heartbeat")
    public ApiResponse<Map<String, Object>> heartbeatExam(@AuthenticationPrincipal AuthPrincipal me,
                                                           @PathVariable("id") String id,
                                                           HttpServletRequest request,
                                                           @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.CONTEST_ENTER);
        return ApiResponse.ok(contestExamService.heartbeat(me.userId(), me.can(Capability.CONTEST_MANAGE_ALL),
                id, body == null ? Map.of() : body, request));
    }

    @PostMapping("/{id}/exam-sessions/events")
    public ApiResponse<Map<String, Object>> examEvents(@AuthenticationPrincipal AuthPrincipal me,
                                                        @PathVariable("id") String id,
                                                        HttpServletRequest request,
                                                        @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.CONTEST_ENTER);
        return ApiResponse.ok(contestExamService.recordEvents(me.userId(), me.can(Capability.CONTEST_MANAGE_ALL),
                id, body == null ? Map.of() : body, request));
    }

    @PostMapping("/{id}/exam-sessions/hand-in")
    public ApiResponse<Map<String, Object>> handInExam(@AuthenticationPrincipal AuthPrincipal me,
                                                       @PathVariable("id") String id,
                                                       HttpServletRequest request,
                                                       @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.CONTEST_ENTER);
        return ApiResponse.ok(contestExamService.handIn(me.userId(), me.can(Capability.CONTEST_MANAGE_ALL),
                id, body == null ? Map.of() : body, request));
    }

    @GetMapping("/{id}/exam-proctor")
    public ApiResponse<Map<String, Object>> examProctor(@AuthenticationPrincipal AuthPrincipal me,
                                                        @PathVariable("id") String id) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN);
        return ApiResponse.ok(contestExamService.proctor(me.userId(), me.can(Capability.CONTEST_MANAGE_ALL), id));
    }

    @GetMapping("/{id}/exam-proctor/sessions/{userId}/events")
    public ApiResponse<List<Map<String, Object>>> examProctorEvents(@AuthenticationPrincipal AuthPrincipal me,
                                                                    @PathVariable("id") String id,
                                                                    @PathVariable("userId") Long userId) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN);
        return ApiResponse.ok(contestExamService.proctorEvents(me.userId(), me.can(Capability.CONTEST_MANAGE_ALL), id, userId));
    }

    @PostMapping("/{id}/virtual")
    public ApiResponse<ContestView> virtualRegister(@AuthenticationPrincipal AuthPrincipal me,
                                                    @PathVariable("id") String id,
                                                    @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.CONTEST_VIRTUAL_JOIN);
        String password = body == null || body.get("password") == null ? null : String.valueOf(body.get("password"));
        return ApiResponse.ok(contestService.register(me.userId(), me.can(Capability.CONTEST_MANAGE_ALL), id, true, password));
    }

    @GetMapping("/{id}/announcements")
    public ApiResponse<List<ContestAnnouncementView>> listAnnouncements(@AuthenticationPrincipal AuthPrincipal me,
                                                                        @PathVariable("id") String id) {
        // P0-2（docs/19）：课程活动公告——非课程成员 404（SecurityConfig 匿名放行该端点，必须补门禁）
        courseActivityGuard.guardCourseRead(me, id, false);
        // 公告为公开信息：考试模式同样可看（不拦考生）；POST 发布仍受管理权限约束
        return ApiResponse.ok(contestAnnouncementService.list(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    @GetMapping("/{id}/submissions")
    public ApiResponse<Map<String, Object>> listSubmissions(@AuthenticationPrincipal AuthPrincipal me,
                                                              @PathVariable("id") String id,
                                                              @RequestParam(name = "pageNo", defaultValue = "1") int pageNo,
                                                              @RequestParam(name = "pageSize", defaultValue = "20") int pageSize,
                                                              @RequestParam(name = "verdict", required = false) String verdict,
                                                              @RequestParam(name = "problemId", required = false) Integer problemId,
                                                              @RequestParam(name = "keyword", required = false) String keyword,
                                                              @RequestParam(name = "scope", defaultValue = "official") String scope) {
        // P0-2（docs/19）：课程活动提交记录——非成员 404；学生需成绩发布（graded）后才可读（未发布会泄露他人成绩）
        courseActivityGuard.guardCourseRead(me, id, true);
        denyExamCandidateResource(me, id, "比赛提交记录");
        return ApiResponse.ok(contestSubmissionService.list(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id, pageNo, pageSize, verdict, problemId, keyword, scope));
    }

    @PostMapping("/{id}/announcements")
    public ApiResponse<ContestAnnouncementView> createAnnouncement(@AuthenticationPrincipal AuthPrincipal me,
                                                                   @PathVariable("id") String id,
                                                                   @RequestBody Map<String, Object> body) {
        denyExamCandidateResource(me, id, "公告");
        return ApiResponse.ok(contestAnnouncementService.create(
                me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                body == null ? Map.of() : body));
    }

    @PatchMapping("/{id}/announcements/{announcementId}")
    public ApiResponse<ContestAnnouncementView> updateAnnouncement(@AuthenticationPrincipal AuthPrincipal me,
                                                                   @PathVariable("id") String id,
                                                                   @PathVariable("announcementId") String announcementId,
                                                                   @RequestBody Map<String, Object> body) {
        return ApiResponse.ok(contestAnnouncementService.update(
                me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                announcementId,
                body == null ? Map.of() : body));
    }

    @DeleteMapping("/{id}/announcements/{announcementId}")
    public ApiResponse<Boolean> deleteAnnouncement(@AuthenticationPrincipal AuthPrincipal me,
                                                   @PathVariable("id") String id,
                                                   @PathVariable("announcementId") String announcementId) {
        contestAnnouncementService.delete(
                me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                announcementId);
        return ApiResponse.ok(true);
    }

    @GetMapping("/{id}/clarifications")
    public ApiResponse<List<ContestClarificationView>> listClarifications(@AuthenticationPrincipal AuthPrincipal me,
                                                                          @PathVariable("id") String id) {
        // P0-2（docs/19）：课程活动答疑——非课程成员 404
        courseActivityGuard.guardCourseRead(me, id, false);
        denyExamCandidateResource(me, id, "答疑");
        return ApiResponse.ok(contestClarificationService.list(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    @PostMapping("/{id}/clarifications")
    public ApiResponse<ContestClarificationView> createClarification(@AuthenticationPrincipal AuthPrincipal me,
                                                                     @PathVariable("id") String id,
                                                                     @RequestBody Map<String, Object> body) {
        denyExamCandidateResource(me, id, "答疑");
        return ApiResponse.ok(contestClarificationService.create(
                me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                body == null ? Map.of() : body));
    }

    @PostMapping("/{id}/clarifications/{clarificationId}/reply")
    public ApiResponse<ContestClarificationView> replyClarification(@AuthenticationPrincipal AuthPrincipal me,
                                                                    @PathVariable("id") String id,
                                                                    @PathVariable("clarificationId") String clarificationId,
                                                                    @RequestBody Map<String, Object> body) {
        return ApiResponse.ok(contestClarificationService.reply(
                me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                clarificationId,
                body == null ? Map.of() : body));
    }

    @PostMapping("/{id}/clarifications/{clarificationId}/close")
    public ApiResponse<Boolean> closeClarification(@AuthenticationPrincipal AuthPrincipal me,
                                                   @PathVariable("id") String id,
                                                   @PathVariable("clarificationId") String clarificationId) {
        contestClarificationService.close(
                me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                clarificationId);
        return ApiResponse.ok(true);
    }

    @PatchMapping("/{id}/clarifications/{clarificationId}")
    public ApiResponse<ContestClarificationView> updateClarificationModeration(@AuthenticationPrincipal AuthPrincipal me,
                                                                                @PathVariable("id") String id,
                                                                                @PathVariable("clarificationId") String clarificationId,
                                                                                @RequestBody Map<String, Object> body) {
        return ApiResponse.ok(contestClarificationService.updateModeration(
                me.userId(), me.can(Capability.CONTEST_MANAGE_ALL), id, clarificationId, body == null ? Map.of() : body));
    }

    @DeleteMapping("/{id}/clarifications/{clarificationId}")
    public ApiResponse<Boolean> deleteClarification(@AuthenticationPrincipal AuthPrincipal me,
                                                     @PathVariable("id") String id,
                                                     @PathVariable("clarificationId") String clarificationId) {
        contestClarificationService.delete(me.userId(), me.can(Capability.CONTEST_MANAGE_ALL), id, clarificationId);
        return ApiResponse.ok(true);
    }

    @PostMapping("/{id}/clarifications/{clarificationId}/promote")
    public ApiResponse<ContestClarificationView> promoteClarification(@AuthenticationPrincipal AuthPrincipal me,
                                                                      @PathVariable("id") String id,
                                                                      @PathVariable("clarificationId") String clarificationId) {
        return ApiResponse.ok(contestClarificationService.promoteToAnnouncement(
                me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                clarificationId));
    }

    @GetMapping("/{id}/problems")
    public ApiResponse<List<ContestProblemListItemView>> listProblems(@AuthenticationPrincipal AuthPrincipal me,
                                                                            @PathVariable("id") String id) {
        // T15: 课程活动非成员 404（题单对成员可见，不要求成绩发布）
        courseActivityGuard.guardCourseRead(me, id, false);
        return ApiResponse.ok(contestProblemListService.list(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    private static void requireCapability(AuthPrincipal me, String capability) {
        // 公共实现见 SecurityChecks(与 ContestAdminController 同一口径)
        SecurityChecks.requireCapability(me, capability);
    }

    @PostMapping("/{id}/problems/import-from-asset")
    public ApiResponse<ContestView> importFromAsset(@AuthenticationPrincipal AuthPrincipal me,
                                                    @PathVariable("id") String id,
                                                    @RequestBody Map<String, Object> body) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN); // P1-6 纵深防御
        blockCourseActivity(id); // P1-1
        return ApiResponse.ok(contestService.importFromAsset(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                body));
    }

    @PostMapping("/{id}/problems")
    public ApiResponse<ContestView> createContestProblem(@AuthenticationPrincipal AuthPrincipal me,
                                                         @PathVariable("id") String id,
                                                         @RequestBody Map<String, Object> body) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN); // P1-6 纵深防御
        blockCourseActivity(id); // P1-1
        return ApiResponse.ok(contestService.createContestProblem(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                body));
    }

    @PatchMapping("/{id}/problems/{problemId}")
    public ApiResponse<ContestView> updateContestProblem(@AuthenticationPrincipal AuthPrincipal me,
                                                         @PathVariable("id") String id,
                                                         @PathVariable("problemId") String problemIdRaw,
                                                         @RequestBody Map<String, Object> patch) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN); // P1-6 纵深防御
        blockCourseActivity(id); // P1-1
        int problemId = ProblemIds.require(problemIdRaw);
        return ApiResponse.ok(contestService.updateContestProblem(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                problemId,
                patch));
    }

    @GetMapping("/{id}/standings")
    public ApiResponse<StandingView> standings(@AuthenticationPrincipal AuthPrincipal me,
                                               @PathVariable("id") String id,
                                               @RequestParam(name = "includeVirtual", defaultValue = "false") boolean includeVirtual) {
        // T15: 课程活动成绩单——非成员 404；学生需课程成绩发布（graded）后才可见；
        // 课程活动不参与比赛封榜语义（修正 L），可见性完全由课程壳层控制
        courseActivityGuard.guardCourseRead(me, id, true);
        return ApiResponse.ok(contestStandingService.getStandings(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                includeVirtual));
    }

    // v2 移除 standings/stream-token 和 standings/stream(SSE);榜单改为 30s 轮询 + Redis 缓存
    // admin 全局端点(calendar/stats/upcoming)已移至 ContestAdminController(/api/admin/contests/**),
    // 避免与类前缀 /api/contests 拼接成错位路由(docs/18 T1)。

    @GetMapping("/{id}/rollboard")
    public ApiResponse<RollboardView> rollboard(@AuthenticationPrincipal AuthPrincipal me,
                                                @PathVariable("id") String id) {
        return ApiResponse.ok(contestStandingService.getRollboard(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    // 发气球（ACM 管理工具）：权限在 Service 层 ensureManage（拥有者 + 超管），
    // 与 rollboard 同模式——不 requireCapability，普通创建者角色也能管理自己的比赛。
    @GetMapping("/{id}/balloons")
    public ApiResponse<List<ContestBalloonView>> balloons(@AuthenticationPrincipal AuthPrincipal me,
                                                          @PathVariable("id") String id) {
        return ApiResponse.ok(contestBalloonService.list(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    // 气球配置独立接口：读（能看内容即可）写（仅拥有者/超管），与榜单/题目接口解耦
    @GetMapping("/{id}/balloon-config")
    public ApiResponse<ContestBalloonConfigView> balloonConfig(@AuthenticationPrincipal AuthPrincipal me,
                                                               @PathVariable("id") String id) {
        return ApiResponse.ok(contestBalloonService.getConfig(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    @PatchMapping("/{id}/balloon-config")
    public ApiResponse<ContestBalloonConfigView> updateBalloonConfig(@AuthenticationPrincipal AuthPrincipal me,
                                                                     @PathVariable("id") String id,
                                                                     @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(contestBalloonService.updateConfig(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                body == null ? Map.of() : body));
    }

    @PostMapping("/{id}/balloons/{deliveryId}/confirm")
    public ApiResponse<Boolean> confirmBalloon(@AuthenticationPrincipal AuthPrincipal me,
                                               @PathVariable("id") String id,
                                               @PathVariable("deliveryId") Long deliveryId) {
        contestBalloonService.confirm(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                deliveryId);
        return ApiResponse.ok(true);
    }

    @PostMapping("/{id}/balloons/{deliveryId}/unconfirm")
    public ApiResponse<Boolean> unconfirmBalloon(@AuthenticationPrincipal AuthPrincipal me,
                                                 @PathVariable("id") String id,
                                                 @PathVariable("deliveryId") Long deliveryId) {
        contestBalloonService.unconfirm(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                deliveryId);
        return ApiResponse.ok(true);
    }

    @GetMapping("/{id}/export")
    public ResponseEntity<byte[]> export(@AuthenticationPrincipal AuthPrincipal me,
                                         @PathVariable("id") String id,
                                         @RequestParam(name = "includeVirtual", defaultValue = "false") boolean includeVirtual) {
        requireCapability(me, Capability.CONTEST_EXPORT_OWN);
        String csv = contestStandingService.exportCsv(
                me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                includeVirtual);
        byte[] body = ("\uFEFF" + csv).getBytes(StandardCharsets.UTF_8);
        contestAuditService.record(me == null ? null : me.userId(), id, "export", Map.of(
                "includeVirtual", includeVirtual
        ));
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"contest-" + id + "-standings.csv\"")
                .header(HttpHeaders.CONTENT_TYPE, "text/csv; charset=UTF-8")
                .body(body);
    }

    @GetMapping("/{id}/audits")
    public ApiResponse<List<Map<String, Object>>> audits(@AuthenticationPrincipal AuthPrincipal me,
                                                         @PathVariable("id") String id,
                                                         @RequestParam(name = "limit", defaultValue = "50") int limit) {
        contestService.requireManage(me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL), id);
        return ApiResponse.ok(contestAuditService.list(id, limit));
    }


    @GetMapping("/{id}/preflight")
    public ApiResponse<Map<String, Object>> preflight(@AuthenticationPrincipal AuthPrincipal me,
                                                      @PathVariable("id") String id) {
        return ApiResponse.ok(contestService.preflight(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    @PostMapping("/{id}/extend")
    public ApiResponse<ContestView> extend(@AuthenticationPrincipal AuthPrincipal me,
                                           @PathVariable("id") String id,
                                           @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN); // P1-6 纵深防御
        blockCourseActivity(id); // P1-1
        return ApiResponse.ok(contestService.extend(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                body == null ? Map.of() : body));
    }

    @PostMapping("/{id}/finalize")
    public ApiResponse<ContestView> finalizeContest(@AuthenticationPrincipal AuthPrincipal me,
                                                    @PathVariable("id") String id) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN); // P1-6 纵深防御
        blockCourseActivity(id); // P1-1
        return ApiResponse.ok(contestService.finalizeContest(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    @PostMapping("/{id}/copy")
    public ApiResponse<ContestView> copy(@AuthenticationPrincipal AuthPrincipal me,
                                         @PathVariable("id") String id) {
        requireCapability(me, Capability.CONTEST_CREATE_OWN); // P1-6 纵深防御
        blockCourseActivity(id); // P1-1
        return ApiResponse.ok(contestService.copyContest(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    @PostMapping("/{id}/standings/recompute")
    public ApiResponse<StandingView> recomputeStandings(@AuthenticationPrincipal AuthPrincipal me,
                                                        @PathVariable("id") String id) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN); // P1-6 纵深防御
        return ApiResponse.ok(contestStandingService.recomputeAll(
                me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id));
    }

    @DeleteMapping("/{id}/problems/{problemId}")
    public ApiResponse<ContestView> removeContestProblem(@AuthenticationPrincipal AuthPrincipal me,
                                                         @PathVariable("id") String id,
                                                         @PathVariable("problemId") String problemIdRaw) {
        requireCapability(me, Capability.CONTEST_UPDATE_OWN); // P1-6 纵深防御
        blockCourseActivity(id); // P1-1
        int problemId = ProblemIds.require(problemIdRaw);
        return ApiResponse.ok(contestService.removeContestProblem(me.userId(),
                me.can(Capability.CONTEST_MANAGE_ALL),
                id,
                problemId));
    }
}
