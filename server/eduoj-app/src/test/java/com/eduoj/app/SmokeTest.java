package com.eduoj.app;

import com.eduoj.common.error.ApiException;
import com.eduoj.app.web.FeedbackController;
import com.eduoj.infra.storage.LocalImageStorage;
import org.springframework.mock.web.MockMultipartFile;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.Path;
import java.nio.file.Files;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.util.ProblemIds;
import com.eduoj.contest.practice.PracticeService;
import com.eduoj.contest.service.ContestService;
import com.eduoj.course.service.AssignmentService;
import com.eduoj.infra.storage.ImageStorage;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.amqp.rabbit.listener.RabbitListenerEndpointRegistry;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Only scripts/test_oj_reliability.sh supplies the disposable infrastructure. */
@EnabledIfEnvironmentVariable(named = "OJ_TEST_PG_PORT", matches = "[0-9]+")
@ActiveProfiles("smoke")
@SpringBootTest(properties = "spring.config.location=classpath:/oj-smoke.properties")
@AutoConfigureMockMvc
class SmokeTest {
    // @EnableScheduling registers jobs even when Boot scheduling is disabled.
    @MockitoBean TaskScheduler scheduler;
    @MockitoBean ImageStorage storage;
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired FeedbackController feedback;

    @Test
    void feedbackPrivacyAndUpload(@TempDir Path dir) throws Exception {
        mvc.perform(get("/api/feedback")).andExpect(status().isUnauthorized());
        var user = new AuthPrincipal(2L, List.of("user"), null);
        var other = new AuthPrincipal(3L, List.of("user"), null);
        var admin = new AuthPrincipal(1L, List.of("super"), null);
        var bytes = java.util.Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=");
        var image = new MockMultipartFile("images", "one.png", "image/png", bytes);
        var invalid = new MockMultipartFile("images", "bad.png", "image/png", new byte[50]);
        var storage = new LocalImageStorage(dir, "https://example.com/new/uploads");
        assertTrue(storage.upload(bytes, "image/png", "avatar").startsWith("https://example.com/new/uploads/avatar/"));
        assertThrows(ApiException.class, () -> storage.upload(bytes, "image/png", "../other"));
        assertThrows(ApiException.class, () -> feedback.create(user, " ", null));
        assertThrows(ApiException.class, () -> feedback.create(user, "test", java.util.Collections.nCopies(7, image)));
        assertThrows(ApiException.class, () -> feedback.create(user, "test", List.of(image, invalid)));
        assertTrue(feedback.list(user, false, 1).data().isEmpty());
        long id = feedback.create(user, "screen", List.of(image, image)).data();
        try {
            assertEquals(2, feedback.list(user, false, 1).data().getFirst().imageCount());
            assertTrue(feedback.list(other, false, 1).data().isEmpty());
            assertThrows(ApiException.class, () -> feedback.list(other, true, 1));
            assertThrows(ApiException.class, () -> feedback.image(other, id, 0));
            assertArrayEquals(bytes, feedback.image(user, id, 0).getBody().getContentAsByteArray());
            assertArrayEquals(bytes, feedback.image(admin, id, 1).getBody().getContentAsByteArray());
            var change = new FeedbackController.Update("resolved", "已处理");
            assertThrows(ApiException.class, () -> feedback.update(user, id, change));
            feedback.update(admin, id, change);
            assertEquals("已处理", feedback.list(user, false, 1).data().getFirst().reply());
        } finally {
            for (int i = 0; i < 2; i++) Files.delete(feedback.image(user, id, i).getBody().getFile().toPath());
            db.update("delete from feedback where id=?", id);
        }
    }
    @Autowired ContestService contests;
    @Autowired PracticeService practices;
    @Autowired AssignmentService assignments;
    @Autowired RabbitListenerEndpointRegistry listeners;

    @Test
    void queuesStayPaused() {
        assertEquals(2, listeners.getListenerContainers().size());
        listeners.getListenerContainers().forEach(container -> assertFalse(container.isRunning()));
    }

    @Test
    void publicBankLoadsThroughWebAndDatabase() throws Exception {
        mvc.perform(get("/api/problems"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data").isArray())
                .andExpect(jsonPath("$.page.pageNo").value(1));
        mvc.perform(get("/api/problems").param("owner", "mine"))
                .andExpect(status().isUnauthorized());
    }

    @ParameterizedTest
    @ValueSource(strings = {"contests", "practices", "submissions", "activities", "practice-collections"})
    void publicListsLoad(String path) throws Exception {
        mvc.perform(get("/api/" + path)).andExpect(status().isOk()).andExpect(jsonPath("$.data").exists());
    }

    @Test
    void anonymousCourseRequestsRequireBrowseScope() throws Exception {
        mvc.perform(get("/api/courses")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/courses").param("manageScope", "browse"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.items").isArray());
    }

    @ParameterizedTest
    @ValueSource(strings = {"contest", "practice", "homework", "exam"})
    void activityEditsCommitTogether(String kind) {
        long uid = db.queryForObject("SELECT min(id) FROM users", Long.class);
        var me = new AuthPrincipal(uid, List.of("teacher"), null);
        boolean course = kind.equals("homework") || kind.equals("exam");
        boolean practice = kind.equals("practice");
        String activity = "edit-" + kind;
        long assignment = kind.equals("exam") ? 9611L : 9612L;
        db.update("""
                INSERT INTO contests(id,title,creator_id,start_at,end_at,origin,format,lifecycle_status)
                VALUES (?,?,?,now(),now()+interval '1 hour',?,?,'draft')
                """, activity, kind, uid, course ? "course" : practice ? "practice" : null, practice ? "ACM" : "OI");
        if (course) {
            db.update("INSERT INTO courses(id,name,join_code,status,owner_id) VALUES (?,?,?,'published',?)",
                    assignment, kind, "q" + assignment, uid);
            db.update("INSERT INTO course_members(course_id,user_id,role) VALUES (?,?,'owner')", assignment, uid);
            db.update("INSERT INTO assignments(id,course_id,type,title,status,activity_id,created_by) VALUES (?,?,?,?,'draft',?,?)",
                    assignment, assignment, kind, kind, activity, uid);
        }
        java.util.function.Function<String, String> create = label -> {
            Map<String, Object> body = Map.of("title", "original", "type", "blank", "label", label,
                    "blankScore", 80, "blankConfig", Map.of("answer", "42"));
            if (course) return assignments.createProblem(me, assignment, body);
            if (practice) return practices.createPracticeProblem(uid, false, activity, body).getCreatedProblemId();
            return contests.createContestProblem(uid, false, activity, body).getCreatedProblemId();
        };
        String code = create.apply("A");
        create.apply("B");
        int id = ProblemIds.require(code);
        java.util.function.Consumer<Map<String, Object>> edit = patch -> {
            if (course) assignments.updateProblem(me, assignment, code, patch);
            else if (practice) practices.updatePracticeProblem(me, false, activity, id, patch);
            else contests.updateContestProblem(me, false, activity, id, patch);
        };
        String snapshot = """
                SELECT concat_ws('/',p.title,p.display_index,r.label,r.score) FROM problems p
                JOIN context_problems r ON r.problem_id=p.id WHERE p.id=? AND r.context_id=?
                """;
        Map<String, Object> content = Map.of("title", "changed", "blankScore", 60, "displayIndex", "ignored");
        assertThrows(ApiException.class, () -> edit.accept(Map.of("label", "B", "content", content)));
        assertEquals("original/A/A/80", db.queryForObject(snapshot, String.class, id, activity));
        // Force the reference write to fail after the problem and score have been updated.
        var tooLong = assertThrows(ApiException.class, () ->
                edit.accept(Map.of("label", "C", "aliasTitle", "x".repeat(256), "content", content)));
        assertTrue(tooLong.getMessage().contains("255"));
        assertEquals("original/A/A/80", db.queryForObject(snapshot, String.class, id, activity));
        edit.accept(Map.of("label", "c", "content", content));
        assertEquals("changed/C/C/60", db.queryForObject(snapshot, String.class, id, activity));
        db.update("UPDATE problems SET source_context_id='another-activity' WHERE id=?", id);
        assertThrows(ApiException.class, () -> edit.accept(Map.of("label", "D", "content", content)));
        db.update("UPDATE problems SET source_context_id=? WHERE id=?", activity, id);
        if (course) {
            Long other = db.queryForObject("SELECT max(id) FROM users WHERE id<>?", Long.class, uid);
            assertNotNull(other);
            db.update("UPDATE problems SET owner_id=? WHERE id=?", other, id);
            assertThrows(ApiException.class, () -> edit.accept(Map.of("label", "D", "content", content)));
            db.update("UPDATE problems SET owner_id=? WHERE id=?", uid, id);
            db.update("UPDATE assignments SET status='archived' WHERE id=?", assignment);
            assertThrows(ApiException.class, () -> edit.accept(Map.of("label", "D", "content", content)));
        }
        assertEquals("changed/C/C/60", db.queryForObject(snapshot, String.class, id, activity));
    }

    @Autowired org.apache.ibatis.session.SqlSession sqlSession;
    @Autowired com.eduoj.user.service.UserStatsService userStats;
    @Autowired com.eduoj.submission.service.SubmissionService submissions;
    @Autowired com.eduoj.app.web.RankingController rankings;
    @Autowired com.eduoj.activity.service.ActivityService activities;
    @Autowired com.eduoj.course.web.CourseController courses;
    @Autowired com.eduoj.contest.cache.PracticeProgressCache practiceCache;

    private long statsStudent() {
        return db.queryForObject("SELECT min(id) FROM users WHERE roles ->> 0 = 'USER'", Long.class);
    }

    private void statsProblems() {
        db.update("""
                INSERT INTO problems(id,title,visibility,status) VALUES
                (9711,'first','public','published'), (9712,'second','public','published')
                """);
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void coursePendingMatchesDashboardForDeadlinesRolesAndExamSessions() {
        long uid = statsStudent();
        long owner = db.queryForObject("SELECT min(id) FROM users WHERE id<>?", Long.class, uid);
        var teacher = new AuthPrincipal(owner, List.of("teacher"), null);
        var student = new AuthPrincipal(uid, List.of("user"), null);
        db.update("INSERT INTO courses(id,name,join_code,status,owner_id) VALUES (9701,'Python','stat01','published',?)", owner);
        db.update("INSERT INTO course_members(course_id,user_id,role) VALUES (9701,?,'owner')", owner);
        db.update("""
                INSERT INTO contests(id,title,creator_id,start_at,end_at,origin,format,exam_mode,lifecycle_status) VALUES
                ('stat-exam','exam',?,now()-interval '1 day',now(),'course','OI',true,'running'),
                ('stat-hw','homework',?,now()-interval '1 day',now(),'course','OI',false,'running')
                """, owner, owner);
        db.update("""
                INSERT INTO assignments(id,course_id,type,title,status,activity_id,created_by,ends_at,allow_late) VALUES
                (9702,9701,'exam','exam','published','stat-exam',?,now(),true),
                (9703,9701,'homework','work','graded','stat-hw',?,now(),true)
                """, owner, owner);
        var overview = assignments.courseStats(teacher, 9701L);
        assertEquals(0, overview.memberCount());
        assertEquals(0, overview.pendingCount());
        assertEquals(1, overview.gradedCount());
        assertEquals(2, overview.examCount() + overview.homeworkCount());
        assertTrue(assignments.myTodos(teacher).isEmpty());
        db.update("INSERT INTO course_members(course_id,user_id,role) VALUES (9701,?,'student')", uid);
        statsProblems();
        db.update("""
                INSERT INTO context_problems(id,context_type,context_id,problem_id,label,score,released) VALUES
                ('stat-ref-a','contest','stat-hw',9711,'A',100,true),
                ('stat-ref-b','contest','stat-hw',9712,'B',100,false)
                """);
        java.util.function.IntConsumer check = expected -> {
            // JDBC 模拟另一次请求的变更，清掉当前测试事务内的 MyBatis 一级缓存。
            sqlSession.clearCache();
            assertEquals(expected, courses.stats(student, 9701L).data().pendingCount());
            assertEquals(expected, courses.statsBatch(student, "9701").data().get("9701").pendingCount());
            assertEquals(expected, courses.myStats(student).data().pendingCount());
            assertEquals(expected, courses.myTodos(student).data().size());
        };
        check.accept(0);
        db.update("UPDATE assignments SET status='published' WHERE id=9703");
        check.accept(1);
        assertEquals(1, assignments.myTodos(student).getFirst().problemCount());
        assertEquals(1, assignments.get(student, 9703L).problemCount());
        assertEquals(2, assignments.get(teacher, 9703L).problemCount());
        assertTrue(assignments.myTodos(teacher).isEmpty());
        db.update("UPDATE assignments SET allow_late=false WHERE id=9703");
        check.accept(0);
        db.update("UPDATE assignments SET ends_at=now()+interval '1 day' WHERE course_id=9701");
        check.accept(2);
        db.update("INSERT INTO contest_exam_sessions(id,contest_id,user_id,status,entered_at,last_seen_at) VALUES ('st-session','stat-exam',?,'ended',now(),now())", uid);
        check.accept(1);
        db.update("UPDATE assignments SET hidden=true WHERE id=9703");
        check.accept(0);
        db.update("UPDATE assignments SET hidden=false WHERE id=9703");
        db.update("UPDATE courses SET status='archived' WHERE id=9701");
        check.accept(0);
        db.update("UPDATE courses SET hidden=true,status='published' WHERE id=9701");
        sqlSession.clearCache();
        assertTrue(assignments.myTodos(student).isEmpty());
        assertThrows(ApiException.class, () -> courses.stats(student, 9701L));
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void publicRankingUsesFirstAcAndDailyStatisticsUseShanghaiDates() {
        long uid = statsStudent();
        var student = new AuthPrincipal(uid, List.of("user"), null);
        statsProblems();
        db.execute("SET LOCAL TIME ZONE 'UTC'");
        var midnight = java.time.LocalDate.now(java.time.ZoneOffset.ofHours(8)).atStartOfDay()
                .atOffset(java.time.ZoneOffset.ofHours(8));
        db.update("""
                INSERT INTO submissions(id,user_id,problem_id,context_type,contest_run_kind,judge_status,verdict,submitted_at) VALUES
                ('stat-old',?,9711,'public',null,'finished','AC',?),
                ('stat-repeat',?,9711,'public',null,'finished','AC',?),
                ('stat-new',?,9712,'public',null,'finished','AC',?),
                ('stat-test',?,9711,'practice','admin_test','finished','AC',?),
                ('stat-exam',?,9711,'exam','official','finished','WA',?)
                """,uid,midnight.minusDays(40),uid,midnight,uid,midnight,uid,midnight,uid,midnight);
        var mine = userStats.getMyStats(uid);
        assertEquals(2, mine.getSolvedCount());
        assertEquals(3, mine.getMonthlySubmissions());
        assertEquals(4, mine.getTotalSubmissions());
        assertEquals(3, userStats.getMyActivityHeatmap(uid).getLast().count());
        assertEquals(3, submissions.submissionActivity(uid, 1).getFirst().count());
        assertEquals(3, submissions.summary(uid, false, Map.of("scope", "all")).getToday());
        assertEquals(1, submissions.summary(uid, false, Map.of("scope", "exam")).getTotal());
        assertEquals(0, submissions.summary(null, false, Map.of("scope", "exam", "userId", "" + uid)).getTotal());
        assertEquals(3, submissions.summary(null, false, Map.of("scope", "all", "userId", "" + uid)).getTotal());
        var weekly = rankings.ranking(student, "weekly", "solved", 1, 20).data();
        var movers = (List<?>) weekly.get("weeklyMovers");
        assertFalse(movers.isEmpty());
        assertTrue(movers.stream().allMatch(row -> (int) ((Map<?, ?>) row).get("delta") > 0));
        var position = (Map<?, ?>) weekly.get("myPosition");
        assertEquals(2, position.get("solved"));
        assertEquals(1, position.get("delta"));
        var rating = (Map<?, ?>) rankings.ranking(student, "total", "rating", 1, 20).data().get("myPosition");
        assertEquals(mine.getRank(), rating.get("rank"));
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void practiceCountsAndProgressFollowCurrentReleasedProblems() {
        long uid = statsStudent();
        long owner = db.queryForObject("SELECT min(id) FROM users WHERE id<>?", Long.class, uid);
        statsProblems();
        db.update("""
                INSERT INTO contests(id,title,creator_id,start_at,end_at,origin,lifecycle_status) VALUES
                ('stat-open','stat-practice',?,now()-interval '1 hour',now()+interval '1 day','practice','running'),
                ('stat-ended','stat-practice',?,now()-interval '1 hour',now(),'practice','running'),
                ('stat-future','stat-practice',?,now()+interval '1 day',now()+interval '2 days','practice','waiting')
                """,owner,owner,owner);
        db.update("""
                INSERT INTO context_problems(id,context_type,context_id,problem_id,label,released) VALUES
                ('stat-pr1','practice','stat-open',9711,'A',true),('stat-pr2','practice','stat-open',9712,'B',false)
                """);
        db.update("""
                INSERT INTO submissions(id,user_id,problem_id,context_type,context_id,contest_run_kind,contest_score_eligible,judge_status,verdict)
                VALUES ('stat-ac',?,9711,'practice','stat-open','official',true,'finished','AC')
                """,uid);
        db.update("""
                UPDATE contests SET competitive_config='{"showLeaderboard":true}' WHERE id='stat-open'
                """);
        db.update("""
                INSERT INTO submissions(id,user_id,problem_id,context_type,context_id,contest_run_kind,contest_score_eligible,judge_status,verdict)
                VALUES ('stat-running-ac',?,9712,'practice','stat-open','official',true,'running','AC')
                """,uid);
        var page = practices.list(uid,false,null,null,"open",false,false,"stat-practice",null,1,10);
        assertEquals(1, page.counts().get("waiting"));
        assertEquals(1, page.counts().get("ended"));
        assertEquals(2, page.counts().get("notopen"));
        assertEquals(1, page.items().getFirst().getTotal());
        assertEquals(1, page.items().getFirst().getSolved());
        var standing = practices.standings(uid,false,"stat-open");
        assertEquals(List.of("A"), standing.getLabels());
        assertEquals(1, standing.getMe().getSolved());
        assertTrue(standing.getMe().isMe());
        var shared = practiceCache.getStanding("stat-open");
        assertNotNull(shared);
        assertNull(shared.getMe());
        assertFalse(shared.getRows().getFirst().isMe());
        assertTrue(practices.standings(uid,false,"stat-open").getMe().isMe());
        assertEquals(2, practices.standings(owner,true,"stat-open").getLabels().size());
        practiceCache.evictStanding("stat-open");
        db.update("UPDATE context_problems SET released=NOT released WHERE context_id='stat-open'");
        sqlSession.clearCache();
        var changed = practices.list(uid,false,null,null,"open",false,false,"stat-practice",null,1,10);
        assertEquals(0, changed.items().getFirst().getSolved());
        assertEquals(0, practices.progress(uid,false,"stat-open").getSolved());
        assertEquals(1, practices.get(uid,false,"stat-open").getTotal());
        assertEquals(1, practices.list(null,false,null,null,"open",false,false,"stat-practice",null,1,10).items().getFirst().getTotal());
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void publicActivityCountsRespectVisibilityAndSortBeforePagination() {
        db.update("""
                INSERT INTO activities(id,title,visibility,status,start_at,end_at,form_schema) VALUES
                ('stat-1','stat-event','public','published',now()-interval '1 hour',now()+interval '1 hour','[]'),
                ('stat-2','stat-event','private','published',now()-interval '1 hour',now()+interval '1 hour','[]'),
                ('stat-3','stat-event','public','published',now()+interval '1 day',now()+interval '2 days','[]'),
                ('stat-4','other','public','published',now()-interval '1 hour',now(),'[]')
                """);
        var first = activities.listUser(null,"all","stat-event",false,1,1);
        assertEquals(2, first.total());
        assertEquals("stat-1", first.items().getFirst().getId());
        assertEquals(1, first.counts().get("open"));
        assertEquals(0, first.counts().get("ended"));
        assertEquals(0, activities.listUser(statsStudent(),"all",null,true,1,10).counts().get("all"));
    }

    @Autowired com.eduoj.app.web.FavoriteController favorites;
    @Autowired com.eduoj.system.mapper.SystemStatsMapper systemStats;

    @Test
    @org.springframework.transaction.annotation.Transactional
    void favoritesFilterBeforePaginationAndPreserveOrder() {
        long uid = statsStudent();
        var student = new AuthPrincipal(uid, List.of("user"), null);
        statsProblems();
        db.update("""
                INSERT INTO user_favorites(user_id,target_type,target_id,created_at)
                VALUES (?,'problem','9711',now()-interval '1 day'),(?,'problem','9712',now()),
                       (?,'problem','missing',now()+interval '1 day'),(?,'contest','missing',now())
                """,uid,uid,uid,uid);
        var counts = favorites.counts(student).data();
        assertEquals(2, counts.get("problem"));
        assertEquals(0, counts.get("contest"));
        var page = favorites.list(student, "problem", 1, 1).data();
        assertEquals(2, page.total());
        assertEquals(9712, ((com.eduoj.problem.dto.ProblemView) page.items().getFirst()).getIdInt());
        db.update("UPDATE problems SET status='retired' WHERE id=9712");
        sqlSession.clearCache();
        assertEquals(1, favorites.counts(student).data().get("problem"));
        assertEquals(1, favorites.list(student, "problem", 1, 10).data().total());
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void contestTimeWindowAndSystemQueueFollowActualStates() {
        long uid = statsStudent();
        statsProblems();
        long running = ((Number) contests.stats().get("running")).longValue();
        db.update("""
                INSERT INTO contests(id,title,creator_id,start_at,end_at,lifecycle_status)
                VALUES ('stat-running','stat',?,now()-interval '1 day',now()+interval '1 day','waiting')
                """,uid);
        long pending = systemStats.countPendingSubmissions();
        for (String state : List.of("queued","compiling","running","finished","failed")) {
            db.update("INSERT INTO submissions(id,problem_id,user_id,judge_status) VALUES (?,9711,?,?)",
                    "stat-"+state, uid, state);
        }
        sqlSession.clearCache();
        assertEquals(running + 1, contests.stats().get("running"));
        assertEquals(0, contests.list(uid,false,null,null,"all",true,null,null,1,20).counts().get("all"));
        assertEquals(pending + 3, systemStats.countPendingSubmissions());
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void courseRankingUsesOnlyPublishedVisibleOfficialExamScores() {
        long uid = statsStudent();
        long owner = db.queryForObject("SELECT min(id) FROM users WHERE id<>?", Long.class, uid);
        statsProblems();
        db.update("INSERT INTO courses(id,name,join_code,status,owner_id) VALUES (9708,'Python','stat08','published',?)",owner);
        db.update("INSERT INTO course_members(course_id,user_id,role) VALUES (9708,?,'student')",uid);
        db.update("""
                INSERT INTO contests(id,title,creator_id,start_at,end_at,origin,format,exam_mode,lifecycle_status)
                VALUES ('stat-grade','exam',?,now()-interval '1 day',now(),'course','OI',true,'ended')
                """,owner);
        db.update("""
                INSERT INTO assignments(id,course_id,type,title,status,activity_id,created_by,ends_at)
                VALUES (9709,9708,'exam','exam','graded','stat-grade',?,now())
                """,owner);
        db.update("""
                INSERT INTO context_problems(id,context_type,context_id,problem_id,label,score,weight,released) VALUES
                ('stat-weight','contest','stat-grade',9711,'A',80,50,true),
                ('stat-hidden','contest','stat-grade',9712,'B',100,100,false)
                """);
        db.update("""
                INSERT INTO contest_standing_rows(contest_id,user_id,virtual,total_score,cells_json) VALUES
                ('stat-grade',?,false,120,'{"A":{"state":"score","score":20,"fullScore":40},"B":{"state":"score","score":100,"fullScore":100}}'),
                ('stat-grade',?,true,40,'{"A":{"score":40}}')
                """,uid,uid);
        var stats = assignments.courseStats(new AuthPrincipal(uid, List.of("user"), null),9708L);
        assertEquals(50, stats.myScore());
        var board = assignments.standings(new AuthPrincipal(uid, List.of("user"), null), 9709L);
        assertEquals(20, board.getRows().getFirst().getTotalScore());
        assertFalse(board.getRows().getFirst().getCells().containsKey("B"));
        assertEquals(0, stats.mySolved());
        assertEquals(1, stats.problemCount());
        assertEquals(50, assignments.courseAbilityRanking().getFirst().score());
        var courseRanking = rankings.ranking(null, "course", "rating", 1, 10).data();
        assertTrue(((List<?>) courseRanking.get("weeklyMovers")).isEmpty());
        var rows = (List<?>) courseRanking.get("rows");
        assertEquals(1, rows.size());
        db.update("UPDATE assignments SET hidden=true WHERE id=9709");
        sqlSession.clearCache();
        assertTrue(assignments.courseAbilityRanking().isEmpty());
    }

    @Autowired com.eduoj.problem.service.ProblemService bank;
    @Autowired com.eduoj.user.service.UserService users;

    @Test
    @org.springframework.transaction.annotation.Transactional
    void problemSummaryAndPublicUserCountsDoNotDependOnPaging() {
        statsProblems();
        long uid = statsStudent();
        db.update("""
                INSERT INTO submissions(id,user_id,problem_id,context_type,judge_status,verdict)
                VALUES ('first-try',?,9711,'public','finished','AC'),('second-try',?,9712,'public','finished','AC'),
                       ('third-try',?,9711,'public','finished','AC'),('private-try',?,9712,'exam','finished','WA')
                """,uid,uid,uid,uid);
        var first = bank.list(uid,false, Map.of("pageNo","1","pageSize","1"));
        var second = bank.list(uid,false, Map.of("pageNo","2","pageSize","1"));
        assertEquals(1, first.items().size());
        assertNotEquals(first.items().getFirst().getIdInt(), second.items().getFirst().getIdInt());
        assertEquals(first.meta().get("summary"), second.meta().get("summary"));
        var summary = (Map<?, ?>) first.meta().get("summary");
        assertEquals(first.total(), ((Number) summary.get("total")).longValue());
        assertEquals(2, summary.get("solvedByMe"));
        assertEquals(2, users.publicProfile(uid).get("solved"));
        assertEquals(3, users.publicProfile(uid).get("submissions"));
    }

    @Test
    @org.springframework.transaction.annotation.Transactional
    void strongFreezeMasksAcceptedCountButKeepsAttemptsAndPreviewGroups() {
        long uid = statsStudent();
        statsProblems();
        db.update("""
                INSERT INTO contests(id,title,creator_id,start_at,end_at,frozen,competitive_config)
                VALUES ('stat-freeze','freeze',?,now()-interval '2 hours',now()+interval '1 hour',true,
                        '{"freeze":{"active":true,"hideOwnResult":true}}')
                """, uid);
        db.update("INSERT INTO contest_standing_meta(contest_id,frozen,freeze_at) VALUES ('stat-freeze',true,now()-interval '1 hour')");
        db.update("""
                INSERT INTO submissions(id,user_id,problem_id,context_type,context_id,contest_run_kind,judge_status,verdict,submitted_at)
                VALUES ('stat-before',?,9711,'contest','stat-freeze','official','finished','AC',now()-interval '70 minutes'),
                       ('stat-after',?,9712,'contest','stat-freeze','official','finished','AC',now())
                """,uid,uid);
        assertEquals(50.0, userStats.getMyStats(uid).getAcceptanceRate());
        var summary = submissions.summary(uid,false, Map.of("scope","contest"));
        assertEquals(2, summary.getTotal());
        assertEquals(1, summary.getAccepted());
        assertEquals("P9712", submissions.recommendedProblems(uid, 1).getFirst().id());
        var group = submissions.previewProblemRejudge(true,9711).getGroups().getFirst();
        assertEquals("contest",group.getContextType());
        assertEquals("stat-freeze",group.getContextId());
        db.update("UPDATE contests SET frozen=false,competitive_config='{}' WHERE id='stat-freeze'");
        sqlSession.clearCache();
        assertEquals(2, submissions.summary(uid,false, Map.of("scope","contest")).getAccepted());
        assertTrue(submissions.recommendedProblems(uid, 12).stream().noneMatch(p -> "P9712".equals(p.id())));
    }
}
