package com.eduoj.app.config;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.problem.service.TestcaseService;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * dev profile 种子数据(仅开发环境;生产走正式部署初始化)。
 * 幂等:各账号/题目缺失才创建。统一密码由 EDUOJ_SUPER_PASSWORD 覆盖,默认 admin123。
 */
@Slf4j
@Component
@Profile("dev")
@RequiredArgsConstructor
public class DevDataInitializer implements CommandLineRunner {

    private final UserMapper userMapper;
    private final ProblemMapper problemMapper;
    private final TestcaseService testcaseService;
    private final PasswordEncoder passwordEncoder;
    private final com.eduoj.problem.service.TagService tagService;

    @Value("${eduoj.dev.super-password:admin123}")
    private String password;

    @Override
    public void run(String... args) {
        seedUsers();
        // 2026-08-06: 数据库已合并为单基线并清空业务数据，仅保留 4 个出厂账号；
        // 种子题目/测试数据停用（seedProblems/ensureSeedTestcases），避免启动时重建演示数据。
        // seedProblems();
        // ensureSeedTestcases();
    }

    private void seedUsers() {
        // username, handle, realName, avatar, dept/class, role
        Object[][] users = {
                {"super", "super", "李系统", "李", "网络中心", "SUPER"},
                {"admin01", "admin", "张明远", "张", "教务处", "ADMIN"},
                {"teacher01", "teacher", "王建国", "王", "计算机学院", "TEACHER"},
                {"2023012045", "siyuan", "陈思远", "陈", "计算机2301", "USER"},
        };
        for (Object[] u : users) {
            String username = (String) u[0];
            String email = username + "@campus.edu.cn";
            String role = (String) u[5];
            String studentNo = "USER".equals(role) ? username : null;
            if (findSeedUser(username, email, studentNo) != null) {
                log.info("dev 账号已存在，跳过创建:{} ({})", username, role);
                continue;
            }
            UserEntity e = new UserEntity();
            e.setUsername(username);
            e.setHandle((String) u[1]);
            e.setRealName((String) u[2]);
            e.setAvatarText((String) u[3]);
            e.setEmail(email);
            if ("USER".equals(role)) {
                e.setClassName((String) u[4]);
                e.setStudentNo(studentNo);
            } else {
                e.setDepartment((String) u[4]);
            }
            e.setRoles(List.of(role));
            e.setExtraGrants(List.of());
            e.setStatus("active");
            e.setPasswordHash(passwordEncoder.encode(password));
            e.setRating(1500);
            e.setSolved(0);
            e.setSubmissions(0);
            e.setTwoFactorEnabled(false);
            userMapper.insert(e);
            log.info("dev 账号已创建:{} / {} ({})", username, password, role);
        }
    }

    private UserEntity findSeedUser(String username, String email, String studentNo) {
        LambdaQueryWrapper<UserEntity> query = new LambdaQueryWrapper<UserEntity>()
                .eq(UserEntity::getUsername, username)
                .or()
                .eq(UserEntity::getEmail, email);
        if (studentNo != null && !studentNo.isBlank()) {
            query.or().eq(UserEntity::getStudentNo, studentNo);
        }
        query.last("LIMIT 1");
        return userMapper.selectOne(query);
    }

    private void seedProblems() {
        if (problemMapper.exists(new LambdaQueryWrapper<>())) return;
        Long seedOwnerId = resolveSeedProblemOwnerId();
        // id(整数,不带 P), displayIndex(题号), title, type, diff, tags, source, statement, sampleIn, sampleOut
        // 注:id 列改为纯整数,与 problems.id INTEGER 列对齐;"P" 前缀仅前端显示时拼接
        Object[][] problems = {
                {1001, "", "两数之和", "program", "easy", List.of("哈希表", "数组"), "LeetCode 改编",
                        "给定一个整数数组 nums 和一个目标值 target，请你在数组中找出和为目标值的两个整数，并返回它们的下标。",
                        "4 9\n2 7 11 15", "0 1"},
                {1002, "", "两数相加", "program", "mid", List.of("链表", "模拟"), "LeetCode 改编",
                        "给定两个非空链表，表示两个非负整数。数字按逆序存储，请返回它们的和对应的链表。",
                        "2 4 3\n5 6 4", "7 0 8"},
                {1003, "", "无重复字符的最长子串", "program", "mid", List.of("哈希表", "双指针", "字符串"), "LeetCode 改编",
                        "给定一个字符串 s，请你找出其中不含有重复字符的最长子串的长度。",
                        "abcabcbb", "3"},
                {1011, "", "盛最多水的容器", "program", "mid", List.of("数组", "双指针", "贪心"), "LeetCode 改编",
                        "给定 n 个非负整数表示高度，选择两条线与 x 轴构成容器，求可容纳最多水的面积。",
                        "9\n1 8 6 2 5 4 8 3 7", "49"},
                {1020, "", "有效的括号", "blank", "easy", List.of("栈", "字符串"), "LeetCode 改编",
                        "给定一个只包括括号字符的字符串，判断字符串是否有效。",
                        "()[]{}", "true"},
                {1030, "", "Hello World 输出", "blank", "easy", List.of("入门", "输出"), "自编",
                        "请编写代码，在标准输出中打印 \"Hello World\"（不含引号）。本题为填空题，直接输入答案即可。",
                        "", "Hello World"},
                {1042, "", "接雨水", "program", "hard", List.of("数组", "双指针", "单调栈"), "LeetCode 改编",
                        "给定 n 个非负整数表示柱子高度，计算按此排列的柱子下雨之后能接多少雨水。",
                        "12\n0 1 0 2 1 0 1 3 2 1 2 1", "6"},
                {1053, "", "最大子数组和", "program", "easy", List.of("数组", "动态规划"), "LeetCode 改编",
                        "给定一个整数数组，找出一个具有最大和的连续子数组并返回其最大和。",
                        "9\n-2 1 -3 4 -1 2 1 -5 4", "6"},
                {1146, "", "LRU 缓存", "function", "mid", List.of("哈希表", "双向链表", "设计"), "LeetCode 改编",
                        "请设计并实现一个满足最近最少使用淘汰策略的数据结构。",
                        "LRUCache 2\nput 1 1\nput 2 2\nget 1", "1"},
        };
        int[][] stats = {{12400, 6485}, {8900, 3712}, {15100, 5874}, {6700, 3832}, {11000, 4796},
                {3200, 2100}, {3800, 2329}, {7500, 4193}, {5600, 2643}};
        // blank 题参考答案:key 为题目的 Integer id
        java.util.Map<Integer, String> blankAnswers = java.util.Map.of(1020, "true", 1030, "Hello World");
        for (int i = 0; i < problems.length; i++) {
            Object[] p = problems[i];
            ProblemEntity e = new ProblemEntity();
            e.setId((Integer) p[0]);
            e.setDisplayIndex((String) p[1]);
            e.setTitle((String) p[2]);
            e.setType((String) p[3]);
            e.setDifficulty((String) p[4]);
            e.setKind("asset");
            e.setAssetScope("public");
            e.setStatus("published");
            e.setReviewStatus("approved");
            e.setVisibility("public");
            e.setOwnerType("admin");
            e.setOwnerId(seedOwnerId);
            e.setCreatorId(seedOwnerId);
            @SuppressWarnings("unchecked")
            List<String> tags = (List<String>) p[5];
            e.setTagIds(tagService.seedTagIds(tags));
            e.setKnowledgeTag(tags.isEmpty() ? null : tags.get(0));
            e.setSource((String) p[6]);
            e.setPracticeMode("acm");
            e.setStatement((String) p[7]);
            e.setInputDescription("见题面描述。");
            e.setOutputDescription("见题面描述。");
            e.setSampleInput((String) p[8]);
            e.setSampleOutput((String) p[9]);
            e.setTimeLimitMs(1000);
            e.setMemoryLimitMb(256);
            e.setTestcaseVersion(1);
            e.setSubmissionCount(stats[i][0]);
            e.setAcceptedCount(stats[i][1]);
            e.setReferenceCount(0);
            // blank 题写入参考答案到 judgeConfig
            if (blankAnswers.containsKey(e.getId())) {
                e.setJudgeConfig(java.util.Map.of("blankConfig",
                        java.util.Map.of("answer", blankAnswers.get(e.getId()),
                                "caseSensitive", false, "trimWhitespace", true)));
            }
            problemMapper.insert(e);
        }
        log.info("dev 种子题目已创建:{} 道", problems.length);
    }

    private Long resolveSeedProblemOwnerId() {
        UserEntity admin = userMapper.selectOne(new LambdaQueryWrapper<UserEntity>()
                .eq(UserEntity::getUsername, "admin01")
                .last("limit 1"));
        if (admin != null) {
            return admin.getId();
        }
        UserEntity fallback = userMapper.selectOne(new LambdaQueryWrapper<UserEntity>()
                .eq(UserEntity::getUsername, "super")
                .last("limit 1"));
        return fallback == null ? null : fallback.getId();
    }

    private void ensureSeedTestcases() {
        List<ProblemEntity> seeded = problemMapper.selectList(new LambdaQueryWrapper<ProblemEntity>()
                .eq(ProblemEntity::getStatus, "published")
                .eq(ProblemEntity::getVisibility, "public")
                .isNull(ProblemEntity::getTestcaseId)
                .in(ProblemEntity::getType, List.of("program", "function")));
        for (ProblemEntity problem : seeded) {
            testcaseService.ensureSeedTestcaseForProblem(problem, null);
        }
        if (!seeded.isEmpty()) {
            log.info("dev 种子题目已补齐 testcase: {} 道", seeded.size());
        }
    }
}
