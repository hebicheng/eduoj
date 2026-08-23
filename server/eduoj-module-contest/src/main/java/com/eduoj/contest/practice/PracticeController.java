package com.eduoj.contest.practice;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.contest.dto.ContestAnnouncementView;
import com.eduoj.contest.dto.ContestClarificationView;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 练习端点（docs/23 §5）。
 * 与比赛解耦：practice 能力码独立，列表/统计/进度/简单榜均按 origin='practice' 口径。
 */
@RestController
@RequestMapping("/api/practices")
@RequiredArgsConstructor
public class PracticeController {

    private final PracticeService practiceService;
    private final PracticeAnnouncementService practiceAnnouncementService;
    private final PracticeClarificationService practiceClarificationService;

    @GetMapping
    public ApiResponse<PracticeService.PracticePageResult> list(@AuthenticationPrincipal AuthPrincipal me,
                                                                @RequestParam(name = "owner", required = false) String owner,
                                                                @RequestParam(name = "scope", required = false) String scope,
                                                                @RequestParam(name = "status", required = false) String status,
                                                                @RequestParam(name = "participated", required = false) Boolean participated,
                                                                @RequestParam(name = "favorited", required = false) Boolean favorited,
                                                                @RequestParam(name = "keyword", required = false) String keyword,
                                                                @RequestParam(name = "difficulty", required = false) String difficulty,
                                                                @RequestParam(name = "pageNo", required = false) Integer pageNo,
                                                                @RequestParam(name = "pageSize", required = false) Integer pageSize) {
        return ApiResponse.ok(practiceService.list(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.PRACTICE_MANAGE_ALL),
                owner, scope, status, participated, favorited, keyword, difficulty, pageNo, pageSize));
    }

    @GetMapping("/{id}")
    public ApiResponse<PracticeView> get(@AuthenticationPrincipal AuthPrincipal me, @PathVariable("id") String id) {
        return ApiResponse.ok(practiceService.get(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.PRACTICE_MANAGE_ALL),
                id));
    }

    @PostMapping
    public ApiResponse<PracticeView> create(@AuthenticationPrincipal AuthPrincipal me,
                                            @RequestBody(required = false) Map<String, Object> payload) {
        requireCapability(me, Capability.PRACTICE_CREATE_OWN);
        return ApiResponse.ok(practiceService.create(me.userId(), payload == null ? new HashMap<>() : payload));
    }

    @PatchMapping("/{id}")
    public ApiResponse<PracticeView> update(@AuthenticationPrincipal AuthPrincipal me,
                                            @PathVariable("id") String id,
                                            @RequestBody Map<String, Object> patch) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        return ApiResponse.ok(practiceService.update(me.userId(),
                me.can(Capability.PRACTICE_MANAGE_ALL), id, patch));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Boolean> delete(@AuthenticationPrincipal AuthPrincipal me, @PathVariable("id") String id) {
        requireCapability(me, Capability.PRACTICE_DELETE_OWN);
        practiceService.delete(me.userId(), me.can(Capability.PRACTICE_MANAGE_ALL), id);
        return ApiResponse.ok(true);
    }

    @PostMapping("/{id}/enter")
    public ApiResponse<PracticeView> enter(@AuthenticationPrincipal AuthPrincipal me,
                                            @PathVariable("id") String id,
                                            @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.PRACTICE_ENTER);
        String password = body == null ? null : body.get("password") == null ? null : String.valueOf(body.get("password"));
        return ApiResponse.ok(practiceService.enter(me.userId(), me.can(Capability.PRACTICE_MANAGE_ALL), id, password));
    }

    @GetMapping("/{id}/problems")
    public ApiResponse<List<PracticeProblemItemView>> problems(@AuthenticationPrincipal AuthPrincipal me,
                                                               @PathVariable("id") String id) {
        return ApiResponse.ok(practiceService.listProblems(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.PRACTICE_MANAGE_ALL),
                id));
    }

    @GetMapping("/{id}/progress")
    public ApiResponse<PracticeProgressView> progress(@AuthenticationPrincipal AuthPrincipal me,
                                                      @PathVariable("id") String id) {
        return ApiResponse.ok(practiceService.progress(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.PRACTICE_MANAGE_ALL),
                id));
    }

    @GetMapping("/{id}/standings")
    public ApiResponse<PracticeStandingView> standings(@AuthenticationPrincipal AuthPrincipal me,
                                                       @PathVariable("id") String id) {
        return ApiResponse.ok(practiceService.standings(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.PRACTICE_MANAGE_ALL),
                id));
    }

    @GetMapping("/{id}/submissions")
    public ApiResponse<Map<String, Object>> submissions(@AuthenticationPrincipal AuthPrincipal me,
                                                        @PathVariable("id") String id,
                                                        @RequestParam(name = "pageNo", defaultValue = "1") int pageNo,
                                                        @RequestParam(name = "pageSize", defaultValue = "20") int pageSize,
                                                        @RequestParam(name = "verdict", required = false) String verdict,
                                                        @RequestParam(name = "problemId", required = false) Integer problemId,
                                                        @RequestParam(name = "scope", required = false) String scope) {
        return ApiResponse.ok(practiceService.listSubmissions(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.PRACTICE_MANAGE_ALL),
                id, pageNo, pageSize, verdict, problemId, scope));
    }

    @PostMapping("/{id}/problems/import-from-asset")
    public ApiResponse<PracticeView> importFromAsset(@AuthenticationPrincipal AuthPrincipal me,
                                                     @PathVariable("id") String id,
                                                     @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        return ApiResponse.ok(practiceService.importFromAsset(me.userId(),
                me.can(Capability.PRACTICE_MANAGE_ALL), id, body == null ? new HashMap<>() : body));
    }

    @DeleteMapping("/{id}/problems/{problemId}")
    public ApiResponse<PracticeView> removeProblem(@AuthenticationPrincipal AuthPrincipal me,
                                                   @PathVariable("id") String id,
                                                   @PathVariable("problemId") String problemIdRaw) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        Integer problemId = normalizeProblemId(problemIdRaw);
        return ApiResponse.ok(practiceService.removeProblem(me.userId(),
                me.can(Capability.PRACTICE_MANAGE_ALL), id, problemId));
    }

    // ── 场内直接出题（docs/23 §3.4/§7）：新建活动题 + 写 practice 题单引用 ──

    @PostMapping("/{id}/problems")
    public ApiResponse<PracticeView> createProblem(@AuthenticationPrincipal AuthPrincipal me,
                                                   @PathVariable("id") String id,
                                                   @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        return ApiResponse.ok(practiceService.createPracticeProblem(me.userId(),
                me.can(Capability.PRACTICE_MANAGE_ALL), id, body == null ? new HashMap<>() : body));
    }

    @PatchMapping("/{id}/problems/{problemId}")
    public ApiResponse<PracticeView> updateProblem(@AuthenticationPrincipal AuthPrincipal me,
                                                   @PathVariable("id") String id,
                                                   @PathVariable("problemId") String problemIdRaw,
                                                   @RequestBody Map<String, Object> patch) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        Integer problemId = normalizeProblemId(problemIdRaw);
        return ApiResponse.ok(practiceService.updatePracticeProblem(me.userId(),
                me.can(Capability.PRACTICE_MANAGE_ALL), id, problemId, patch));
    }

    // ── 公告（docs/23 §5：复用比赛公告模型，scope=contest + targetId=练习 id）──

    @GetMapping("/{id}/announcements")
    public ApiResponse<List<ContestAnnouncementView>> listAnnouncements(@AuthenticationPrincipal AuthPrincipal me,
                                                                        @PathVariable("id") String id) {
        return ApiResponse.ok(practiceAnnouncementService.list(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.PRACTICE_MANAGE_ALL),
                id));
    }

    @PostMapping("/{id}/announcements")
    public ApiResponse<ContestAnnouncementView> createAnnouncement(@AuthenticationPrincipal AuthPrincipal me,
                                                                   @PathVariable("id") String id,
                                                                   @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        return ApiResponse.ok(practiceAnnouncementService.create(
                me.userId(), me.can(Capability.PRACTICE_MANAGE_ALL), id, body == null ? Map.of() : body));
    }

    @PatchMapping("/{id}/announcements/{announcementId}")
    public ApiResponse<ContestAnnouncementView> updateAnnouncement(@AuthenticationPrincipal AuthPrincipal me,
                                                                   @PathVariable("id") String id,
                                                                   @PathVariable("announcementId") String announcementId,
                                                                   @RequestBody Map<String, Object> body) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        return ApiResponse.ok(practiceAnnouncementService.update(
                me.userId(), me.can(Capability.PRACTICE_MANAGE_ALL), id, announcementId, body == null ? Map.of() : body));
    }

    @DeleteMapping("/{id}/announcements/{announcementId}")
    public ApiResponse<Boolean> deleteAnnouncement(@AuthenticationPrincipal AuthPrincipal me,
                                                   @PathVariable("id") String id,
                                                   @PathVariable("announcementId") String announcementId) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        practiceAnnouncementService.delete(
                me.userId(), me.can(Capability.PRACTICE_MANAGE_ALL), id, announcementId);
        return ApiResponse.ok(true);
    }

    // ── 讨论/答疑（docs/23 §5：复用比赛答疑模型，interaction.clarificationEnabled 控制开关）──

    @GetMapping("/{id}/clarifications")
    public ApiResponse<List<ContestClarificationView>> listClarifications(@AuthenticationPrincipal AuthPrincipal me,
                                                                          @PathVariable("id") String id) {
        return ApiResponse.ok(practiceClarificationService.list(
                me == null ? null : me.userId(),
                me != null && me.can(Capability.PRACTICE_MANAGE_ALL),
                id));
    }

    @PostMapping("/{id}/clarifications")
    public ApiResponse<ContestClarificationView> createClarification(@AuthenticationPrincipal AuthPrincipal me,
                                                                     @PathVariable("id") String id,
                                                                     @RequestBody(required = false) Map<String, Object> body) {
        requireCapability(me, Capability.PRACTICE_ENTER);
        return ApiResponse.ok(practiceClarificationService.create(
                me.userId(), me.can(Capability.PRACTICE_MANAGE_ALL), id, body == null ? Map.of() : body));
    }

    @PostMapping("/{id}/clarifications/{clarificationId}/reply")
    public ApiResponse<ContestClarificationView> replyClarification(@AuthenticationPrincipal AuthPrincipal me,
                                                                    @PathVariable("id") String id,
                                                                    @PathVariable("clarificationId") String clarificationId,
                                                                    @RequestBody Map<String, Object> body) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        return ApiResponse.ok(practiceClarificationService.reply(
                me.userId(), me.can(Capability.PRACTICE_MANAGE_ALL), id, clarificationId, body == null ? Map.of() : body));
    }

    @PostMapping("/{id}/clarifications/{clarificationId}/close")
    public ApiResponse<Boolean> closeClarification(@AuthenticationPrincipal AuthPrincipal me,
                                                   @PathVariable("id") String id,
                                                   @PathVariable("clarificationId") String clarificationId) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        practiceClarificationService.close(
                me.userId(), me.can(Capability.PRACTICE_MANAGE_ALL), id, clarificationId);
        return ApiResponse.ok(true);
    }

    @PatchMapping("/{id}/clarifications/{clarificationId}")
    public ApiResponse<ContestClarificationView> updateClarificationModeration(@AuthenticationPrincipal AuthPrincipal me,
                                                                               @PathVariable("id") String id,
                                                                               @PathVariable("clarificationId") String clarificationId,
                                                                               @RequestBody Map<String, Object> body) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        return ApiResponse.ok(practiceClarificationService.updateModeration(
                me.userId(), me.can(Capability.PRACTICE_MANAGE_ALL), id, clarificationId, body == null ? Map.of() : body));
    }

    @DeleteMapping("/{id}/clarifications/{clarificationId}")
    public ApiResponse<Boolean> deleteClarification(@AuthenticationPrincipal AuthPrincipal me,
                                                    @PathVariable("id") String id,
                                                    @PathVariable("clarificationId") String clarificationId) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        practiceClarificationService.delete(
                me.userId(), me.can(Capability.PRACTICE_MANAGE_ALL), id, clarificationId);
        return ApiResponse.ok(true);
    }

    @PostMapping("/{id}/clarifications/{clarificationId}/promote")
    public ApiResponse<ContestClarificationView> promoteClarification(@AuthenticationPrincipal AuthPrincipal me,
                                                                      @PathVariable("id") String id,
                                                                      @PathVariable("clarificationId") String clarificationId) {
        requireCapability(me, Capability.PRACTICE_UPDATE_OWN);
        return ApiResponse.ok(practiceClarificationService.promoteToAnnouncement(
                me.userId(), me.can(Capability.PRACTICE_MANAGE_ALL), id, clarificationId));
    }

    /** practice 能力门禁：拥有 practice 能力，或具备全局管理能力 practice.manage.all（超管）时放行。 */
    private void requireCapability(AuthPrincipal me, String capability) {
        if (me == null) throw ApiException.unauthorized();
        if (!me.can(capability) && !me.can(Capability.PRACTICE_MANAGE_ALL)) {
            throw ApiException.forbidden("缺少权限: " + capability);
        }
    }

    private Integer normalizeProblemId(String raw) {
        if (raw == null) return null;
        String value = raw.trim().toUpperCase(java.util.Locale.ROOT);
        if (value.startsWith("P")) value = value.substring(1);
        try {
            return Integer.parseInt(value);
        } catch (NumberFormatException ex) {
            throw ApiException.notFound("题目不存在");
        }
    }
}
