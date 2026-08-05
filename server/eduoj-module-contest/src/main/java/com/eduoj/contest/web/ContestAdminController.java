package com.eduoj.contest.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.common.security.SecurityChecks;
import com.eduoj.contest.dto.ContestView;
import com.eduoj.contest.service.ContestService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 比赛管理端全局端点(工作台统计/日历/未来 N 天)。
 *
 * <p>注意: 这些端点挂在 /api/admin/contests/** 下,必须独立成类——
 * 若放在 {@code @RequestMapping("/api/contests")} 的 ContestController 中,
 * Spring 会把方法全路径与类前缀拼接成错位路由(历史遗留,见 docs/18 T1)。
 * 仅对 manage-all(超管)开放,Controller 层 capability 校验 + Service 层过滤双保险。
 */
@RestController
@RequiredArgsConstructor
public class ContestAdminController {

    private final ContestService contestService;

    /** 比赛日历: 指定月份(格式 yyyy-MM)内每日的比赛列表 */
    @GetMapping("/api/admin/contests/calendar")
    public ApiResponse<List<Map<String, Object>>> calendar(@AuthenticationPrincipal AuthPrincipal me,
                                                           @RequestParam(name = "month", required = false) String month) {
        SecurityChecks.requireCapability(me, Capability.CONTEST_MANAGE_ALL);
        return ApiResponse.ok(contestService.calendar(month));
    }

    /** 管理员工作台统计卡 */
    @GetMapping("/api/admin/contests/stats")
    public ApiResponse<Map<String, Object>> stats(@AuthenticationPrincipal AuthPrincipal me) {
        SecurityChecks.requireCapability(me, Capability.CONTEST_MANAGE_ALL);
        return ApiResponse.ok(contestService.stats());
    }

    /** 未来 N 天比赛列表(管理员工作台"未来 7 天"),按调用者视角输出 */
    @GetMapping("/api/admin/contests/upcoming")
    public ApiResponse<List<ContestView>> upcoming(@AuthenticationPrincipal AuthPrincipal me,
                                                   @RequestParam(name = "days", defaultValue = "7") int days) {
        SecurityChecks.requireCapability(me, Capability.CONTEST_MANAGE_ALL);
        return ApiResponse.ok(contestService.upcoming(me.userId(), me.can(Capability.CONTEST_MANAGE_ALL), days));
    }
}
