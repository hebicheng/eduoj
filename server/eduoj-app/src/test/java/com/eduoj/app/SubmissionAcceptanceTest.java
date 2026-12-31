package com.eduoj.app;

import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.app.search.SearchService;
import com.eduoj.contest.mapper.ContestMapper;
import com.eduoj.contest.mapper.ContestRegistrationMapper;
import com.eduoj.contest.mapper.ContestExamSessionMapper;
import com.eduoj.contest.mapper.ContestExamEventMapper;
import com.eduoj.contest.service.ContestPermissionService;
import com.eduoj.contest.mapper.ContestStandingMetaMapper;
import com.eduoj.contest.mapper.ContestStandingRowMapper;
import com.eduoj.contest.mapper.ContextProblemMapper;
import com.eduoj.contest.cache.ContestStandingCache;
import com.eduoj.contest.service.ContestStandingService;
import com.eduoj.contest.service.ContestProblemSolveContextHandler;
import com.eduoj.contest.service.ContestExamService;
import com.eduoj.contest.service.CourseActivityGuard;
import com.eduoj.contest.engine.CourseActivityAccess;
import com.eduoj.course.service.CourseActivityAccessImpl;
import com.eduoj.course.service.CourseProblemSolveContextHandler;
import com.eduoj.problem.mapper.UserProblemStateMapper;
import com.eduoj.contest.mapper.PracticeCollectionMapper;
import com.eduoj.infra.notification.mapper.AnnouncementMapper;
import com.eduoj.problem.mapper.TagMapper;
import com.eduoj.user.mapper.UserMapper;
import com.eduoj.user.mapper.UserStatsMapper;
import com.eduoj.contest.engine.ActivityEngineFacade;
import com.eduoj.contest.engine.ActivityEngineFacadeImpl;
import com.eduoj.contest.dto.ContestView;
import com.eduoj.contest.dto.StandingView;
import com.eduoj.contest.service.ContestService;
import com.eduoj.course.mapper.AssignmentMapper;
import com.eduoj.course.mapper.CourseMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
import com.eduoj.course.service.AssignmentService;
import com.eduoj.course.service.AssignmentScheduleJob;
import com.eduoj.infra.notification.mapper.NotificationMapper;
import com.eduoj.infra.notification.service.NotificationService;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.security.ContextPolicy;
import com.eduoj.common.security.ProblemSolveContextResult;
import com.eduoj.judge.config.JudgeProperties;
import com.eduoj.judge.service.JudgerClient;
import com.eduoj.problem.mapper.TestcaseMapper;
import com.eduoj.problem.service.TestcaseService;
import com.eduoj.problem.service.DraftService;
import com.eduoj.problem.service.ProblemService;
import com.eduoj.problem.web.ProblemController;
import com.eduoj.submission.mapper.TestcaseResultMapper;
import com.eduoj.submission.worker.JudgeWorker;
import com.eduoj.submission.sse.SseEmitterRegistry;
import com.eduoj.infra.system.SystemConfigService;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.problem.service.ProblemSolveContextResolver;
import com.eduoj.submission.config.AmqpConfig;
import com.eduoj.submission.dto.AckView;
import com.eduoj.submission.dto.SubmissionView;
import com.eduoj.submission.entity.JudgeTaskEntity;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.mapper.JudgeTaskMapper;
import com.eduoj.submission.mapper.SubmissionMapper;
import com.eduoj.submission.mq.JudgeMessage;
import com.eduoj.submission.mq.JudgeDispatcher;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import com.eduoj.submission.service.*;
import com.eduoj.submission.worker.JudgeTaskScanner;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.amqp.rabbit.connection.CachingConnectionFactory;
import org.springframework.amqp.rabbit.core.RabbitAdmin;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.amqp.support.converter.Jackson2JsonMessageConverter;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.OffsetDateTime;
import java.util.*;
import java.util.concurrent.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Run with scripts/test_oj_reliability.sh against newly created loopback containers. */
@EnabledIfEnvironmentVariable(named = "OJ_TEST_PG_PORT", matches = "[0-9]+")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class SubmissionAcceptanceTest {
    private JdbcTemplate db;
    private SqlSessionTemplate session;
    private SearchService search;
    private UserStatsMapper stats;
    private TransactionTemplate tx;
    private JudgeTaskMapper tasks;
    private SubmissionMapper submissions;
    private AssignmentService assignments;
    private final ActivityEngineFacade engine = mock(ActivityEngineFacade.class);
    private final NotificationService notices = mock(NotificationService.class);
    private SubmissionService service;
    private ProblemEntity problem;
    private ProblemMapper problems;
    private ProblemService authoring;
    private TestcaseService packages;
    private Long user;
    private final JudgeProperties config = new JudgeProperties();
    private final JudgeDispatcher paused = mock(JudgeDispatcher.class);
    private final JudgerClient syncJudge = mock(JudgerClient.class);
    private final RabbitTemplate unavailable = mock(RabbitTemplate.class);

    @BeforeAll void setup() throws Exception {
        var source = new DriverManagerDataSource("jdbc:postgresql://127.0.0.1:" + System.getenv("OJ_TEST_PG_PORT")
                + "/oj_test?stringtype=unspecified", "postgres", System.getenv("POSTGRES_PASSWORD"));
        Flyway.configure().dataSource(source).locations("classpath:db/v1").load().migrate();
        db = new JdbcTemplate(source);
        user = db.queryForObject("SELECT min(id) FROM users", Long.class);
        assertNotNull(user);
        db.update("INSERT INTO problems(id,title) VALUES (9999, 'fixture')");
        tx = new TransactionTemplate(new DataSourceTransactionManager(source));
        var factory = new MybatisSqlSessionFactoryBean();
        var configuration = new MybatisConfiguration();
        configuration.addMapper(ProblemMapper.class);
        configuration.addMapper(ContestMapper.class);
        configuration.addMapper(ContestRegistrationMapper.class);
        configuration.addMapper(ContestExamSessionMapper.class);
        configuration.addMapper(ContestExamEventMapper.class);
        configuration.addMapper(ContextProblemMapper.class);
        configuration.addMapper(ContestStandingMetaMapper.class);
        configuration.addMapper(ContestStandingRowMapper.class);
        configuration.addMapper(UserProblemStateMapper.class);
        configuration.addMapper(PracticeCollectionMapper.class);
        configuration.addMapper(AnnouncementMapper.class);
        configuration.addMapper(TagMapper.class);
        configuration.addMapper(UserMapper.class);
        configuration.addMapper(UserStatsMapper.class);
        configuration.addMapper(TestcaseMapper.class);
        configuration.addMapper(TestcaseResultMapper.class);
        configuration.addMapper(SubmissionMapper.class);
        configuration.addMapper(AssignmentMapper.class);
        configuration.addMapper(NotificationMapper.class);
        configuration.addMapper(CourseMapper.class);
        configuration.addMapper(CourseMemberMapper.class);
        configuration.addMapper(JudgeTaskMapper.class);
        factory.setConfiguration(configuration);
        factory.setDataSource(source);
        session = new SqlSessionTemplate(Objects.requireNonNull(factory.getObject()));
        var bank = session.getMapper(ProblemMapper.class);
        stats = session.getMapper(UserStatsMapper.class);
        search = new SearchService(bank, session.getMapper(ContestMapper.class), session.getMapper(CourseMapper.class),
                session.getMapper(UserMapper.class), stats, session.getMapper(AnnouncementMapper.class), session.getMapper(TagMapper.class),
                session.getMapper(PracticeCollectionMapper.class), mock(com.eduoj.contest.collection.PracticeCollectionService.class));
        var cases = session.getMapper(TestcaseMapper.class);
        var scores = new com.eduoj.problem.service.ContestProblemScoreSyncService(bank, cases, db);
        packages = new TestcaseService(cases, bank, syncJudge, new com.fasterxml.jackson.databind.ObjectMapper(), scores);
        authoring = new ProblemService(bank, packages, syncJudge, null, null, null,
                mock(com.eduoj.user.mapper.UserMapper.class), scores, mock(com.eduoj.problem.service.TagService.class),
                mock(com.eduoj.infra.notification.service.NotificationService.class), null, db);
        tasks = session.getMapper(JudgeTaskMapper.class);
        submissions = session.getMapper(SubmissionMapper.class);
        assignments = new AssignmentService(session.getMapper(AssignmentMapper.class), session.getMapper(CourseMapper.class),
                session.getMapper(CourseMemberMapper.class), mock(com.eduoj.user.mapper.UserMapper.class), engine, notices);
        var resolver = mock(ProblemSolveContextResolver.class);
        when(resolver.resolveForSolve(anyLong(), anyInt(), anyString(), nullable(String.class)))
                .thenReturn(ProblemSolveContextResult.builder().policy(ContextPolicy.builder()
                        .canSubmit(true).maxSubmissions(1).build()).build());
        problems = mock(ProblemMapper.class);
        problem = new ProblemEntity();
        problem.setId(9999);
        problem.setTestcaseVersion(1);
        problem.setTestcaseId("local");
        when(problems.selectById(9999)).thenReturn(problem);
        var tickets = mock(StreamTicketService.class);
        when(tickets.issue(anyLong(), anyString(), anyString())).thenThrow(new IllegalStateException());
        doThrow(new IllegalStateException()).when(unavailable).convertAndSend(anyString(), anyString(),
                any(JudgeMessage.class), any(org.springframework.amqp.core.MessagePostProcessor.class), any(CorrelationData.class));
        service = submissionService(resolver, tickets);
    }

    private SubmissionService submissionService(ProblemSolveContextResolver resolver, StreamTicketService tickets) {
        return new SubmissionService(new SubmissionAdmission(db, tx), tx, submissions, problems, null, tasks,
                paused, syncJudge, mock(TestcaseService.class), mock(TestcaseMapper.class), unavailable, tickets, config, resolver, e -> {}, null,
                mock(SubmitRateLimiter.class), mock(ResultHiddenPolicy.class));
    }

    @BeforeEach void resetFixture() {
        db.update("DELETE FROM judge_tasks WHERE submission_id IN (SELECT id FROM submissions WHERE problem_id=9999)");
        db.update("DELETE FROM submissions WHERE problem_id=9999");
        db.update("UPDATE problems SET submission_count=0, accepted_count=0 WHERE id=9999");
        problem.setJudgeConfig(null);
        problem.setType("program");
    }

    private Object submit(String key) {
        return service.submit(user, "127.0.0.1", Map.of("problemId", 9999, "language", "java", "code", "fixture",
                "contextType", "homework", "contextId", "7", "requestId", key));
    }

    @Test void searchFollowsPublicProblemAndAnnouncementScope() {
        tx.executeWithoutResult(st -> {
            st.setRollbackOnly();
            db.update("""
                    INSERT INTO problems(id,title,kind,status,asset_scope,visibility,creator_id) VALUES
                    (9831,'scopeFixturePublic','asset','published','public','private',?),
                    (9832,'scopeFixtureLegacy','asset','published',NULL,'public',?),
                    (9833,'scopeFixturePrivate','asset','published','private','public',?),
                    (9834,'scopeFixtureCopy','context','published',NULL,'public',?)
                    """, user, user, user, user);
            db.update("INSERT INTO courses(id,name,join_code,status,owner_id) VALUES (9831,'fixture','oj-9831','published',?)", user);
            db.update("INSERT INTO course_members(course_id,user_id) VALUES (9831,?)", user);
            db.update("""
                    INSERT INTO announcements(scope,target_id,title,hidden) VALUES
                    ('course','9831','scopeFixtureCourse',false),('contest','9831','scopeFixtureContest',false),
                    ('course','9831','scopeFixtureHidden',true),('system',NULL,'scopeFixtureGlobal',false)
                    """);
            for (Long viewer : Arrays.asList(null, user)) {
                var result = search.search(viewer, viewer != null, "scopeFixture", 20);
                assertEquals(Set.of("scopeFixturePublic", "scopeFixtureLegacy"), titles(result.get("problems")));
                assertEquals(viewer == null ? Set.of("scopeFixtureGlobal") : Set.of("scopeFixtureGlobal", "scopeFixtureCourse"),
                        titles(result.get("announcements")));
            }
        });
    }

    private Set<String> titles(Object rows) {
        Set<String> names = new HashSet<>();
        for (Object row : (List<?>) rows) names.add((String) ((Map<?, ?>) row).get("title"));
        return names;
    }

    @Test void profileExcludesAdminTestsAndDistinguishesCourseFromContest() {
        int before = stats.countFormalSubmissions(user);
        int ac = stats.countAcceptedFormalSubmissions(user);
        int joined = stats.countJoinedContests(user);
        tx.executeWithoutResult(st -> {
            st.setRollbackOnly();
            db.update("""
                    INSERT INTO contests(id,title,creator_id,start_at,end_at,origin) VALUES
                    ('ct-9831','official',?,now(),now()+interval '1 hour',NULL),
                    ('ct-9832','course',?,now(),now()+interval '1 hour','course'),
                    ('ct-9833','test',?,now(),now()+interval '1 hour',NULL)
                    """, user, user, user);
            db.update("""
                    INSERT INTO submissions(id,problem_id,user_id,context_type,context_id,contest_run_kind,judge_status,verdict) VALUES
                    ('S9831',9999,?,'contest','ct-9831','official','finished','AC'),
                    ('S9832',9999,?,'contest','ct-9832',NULL,'finished','AC'),
                    ('S9833',9999,?,'contest','ct-9833','admin_test','finished','AC')
                    """, user, user, user);
            assertEquals(before + 2, stats.countFormalSubmissions(user));
            assertEquals(ac + 2, stats.countAcceptedFormalSubmissions(user));
            assertEquals(joined + 1, stats.countJoinedContests(user));
            assertDoesNotThrow(() -> stats.selectTopicMastery(user));
            assertDoesNotThrow(() -> stats.selectPublicTopicMastery(user));
        });
    }

    @Test void blankAuthoringAndReviewLifecycle() {
        var hints = List.of(Map.of("title", "提示", "body", "试试取模"));
        int id = tx.execute(status -> authoring.create(user, List.of("teacher"), false,
                Map.of("type", "blank", "hints", hints)).getIdInt());
        assertEquals("试试取模", db.queryForObject("SELECT hints->0->>'body' FROM problems WHERE id=?", String.class, id));
        assertThrows(ApiException.class, () -> tx.execute(st -> authoring.publish(user, false, id)));
        tx.execute(st -> authoring.update(user, false, id, Map.of("blankConfig", Map.of("answer", "42"))));
        tx.execute(st -> authoring.publish(user, false, id));
        assertThrows(ApiException.class, () -> tx.execute(st -> authoring.update(user, false, id,
                Map.of("blankConfig", Map.of("answer", "  ")))));
        tx.execute(st -> authoring.submitReview(user, false, id));
        tx.execute(st -> authoring.retire(user, false, id));
        assertThrows(ApiException.class, () -> tx.execute(st -> authoring.review(true, id, true)));
        assertEquals("retired", db.queryForObject("SELECT status FROM problems WHERE id=?", String.class, id));
        tx.execute(st -> authoring.publish(user, false, id));
        tx.execute(st -> authoring.submitReview(user, false, id));
        tx.execute(st -> authoring.review(true, id, true));
        assertThrows(ApiException.class, () -> tx.execute(st -> authoring.review(true, id, false)));
    }

    @Test void packageReplacementIsAtomicAndDraftDeletionReleasesForeignKey() {
        db.update("INSERT INTO problem_testcase(id,uploaded_by,case_count) VALUES ('tc-a',?,1),('tc-b',?,1)", user, user);
        int id = tx.execute(st -> authoring.create(user, List.of("teacher"), false,
                Map.of("type", "function", "testcaseId", "tc-a", "displayIndex", "A")).getIdInt());
        String ownerSql = "SELECT bound_problem_id FROM problem_testcase WHERE id=?";
        assertThrows(ApiException.class, () -> tx.execute(st -> authoring.update(user, false, id, Map.of("testcaseId", "absent"))));
        assertEquals(id, db.queryForObject(ownerSql, Integer.class, "tc-a"));
        assertThrows(ApiException.class, () -> tx.execute(st -> packages.delete(user, false, "tc-a")));
        tx.execute(st -> authoring.update(user, false, id, Map.of("testcaseId", "tc-b")));
        assertNull(db.queryForObject(ownerSql, Integer.class, "tc-a"));
        assertEquals(id, db.queryForObject(ownerSql, Integer.class, "tc-b"));
        tx.execute(st -> authoring.update(user, false, id, Map.of("testcaseId", "", "displayIndex", "")));
        assertTrue(db.queryForObject("SELECT testcase_id IS NULL AND display_index IS NULL FROM problems WHERE id=?", Boolean.class, id));
        tx.execute(st -> authoring.update(user, false, id, Map.of("testcaseId", "tc-a")));
        tx.execute(st -> authoring.delete(user, false, id));
        assertNull(db.queryForObject(ownerSql, Integer.class, "tc-a"));
    }

    @Test void versionsFollowJudgeChangesOnly() {
        db.update("""
                INSERT INTO problem_testcase(id,uploaded_by,case_count,mate_json)
                VALUES ('tc-ver',?,1,'{"testcases":[{"index":1,"score":100}]}')
                """, user);
        int id = tx.execute(st -> authoring.create(user, List.of("teacher"), false,
                Map.of("type", "program", "testcaseId", "tc-ver", "timeLimitMs", 1000)).getIdInt());
        String sql = "SELECT testcase_version FROM problems WHERE id=?";
        tx.execute(st -> authoring.update(user, false, id, Map.of("statement", "new", "timeLimitMs", 1000)));
        assertEquals(1, db.queryForObject(sql, Integer.class, id));
        var entries = List.of(Map.of("index", 1, "score", 30));
        tx.execute(st -> authoring.update(user, false, id, Map.of("testcaseEntries", entries, "timeLimitMs", 2000)));
        assertEquals(2, db.queryForObject(sql, Integer.class, id));
        tx.execute(st -> packages.updateConfig(user, false, "tc-ver", Map.of("entries", entries)));
        assertEquals(2, db.queryForObject(sql, Integer.class, id));
        tx.execute(st -> packages.updateConfig(user, false, "tc-ver", Map.of("entries", List.of(Map.of("index", 1, "score", 50)))));
        assertEquals(3, db.queryForObject(sql, Integer.class, id));
    }

    @Test void simultaneousEntryCountsPeopleOnceAndHandInIsFinal() throws Exception {
        var contestants = db.queryForList("SELECT id FROM users ORDER BY id LIMIT 3", Long.class);
        var contests = session.getMapper(ContestMapper.class);
        var refs = session.getMapper(ContextProblemMapper.class);
        var registrations = session.getMapper(ContestRegistrationMapper.class);
        var permissions = new ContestPermissionService(registrations, null);
        var exams = new ContestExamService(contests, permissions, session.getMapper(ContestExamSessionMapper.class),
                null, session.getMapper(ContestExamEventMapper.class), refs, null, session.getMapper(UserMapper.class));
        var competition = new ContestService(contests, refs, registrations, null, session.getMapper(ProblemMapper.class),
                null, null, null, session.getMapper(UserMapper.class), db, null, null, permissions, null, null,
                mock(com.eduoj.favorite.service.FavoriteService.class));
        String id = "ct-parallel-entry";
        db.update("""
                INSERT INTO contests(id,title,creator_id,start_at,end_at,format,exam_mode,lifecycle_status)
                VALUES (?, 'exam', ?, now()-interval '1 hour', now()+interval '1 hour', 'OI', true, 'published')
                """, id, contestants.get(2));
        try (var pool = Executors.newFixedThreadPool(4)) {
            var stale = contests.selectById(id);
            var start = new CyclicBarrier(4);
            var joins = new ArrayList<Future<ContestView>>();
            for (int i = 0; i < 4; i++) {
                long uid = contestants.get(i % 2);
                joins.add(pool.submit(() -> {
                    start.await(5, TimeUnit.SECONDS);
                    return tx.execute(st -> competition.enter(uid, false, id, null));
                }));
            }
            for (var join : joins) assertTrue(join.get(10, TimeUnit.SECONDS).getParticipants() >= 1);
            stale.setTitle("edited");
            contests.updateById(stale);
            assertEquals(2, contests.selectById(id).getParticipants());
            assertEquals(2, db.queryForObject("SELECT count(*) FROM contest_registrations WHERE contest_id=?", Integer.class, id));

            var entries = new ArrayList<Future<Map<String, Object>>>();
            for (int i = 0; i < 4; i++) {
                entries.add(pool.submit(() -> {
                    start.await(5, TimeUnit.SECONDS);
                    return tx.execute(st -> exams.enter(user, false, id, Map.of(), null));
                }));
            }
            var sessionIds = new HashSet<Object>();
            int firstEntries = 0;
            for (var entry : entries) {
                var result = entry.get(10, TimeUnit.SECONDS);
                sessionIds.add(result.get("sessionId"));
                if (Boolean.FALSE.equals(result.get("reentered"))) firstEntries++;
            }
            assertEquals(1, firstEntries);
            assertEquals(1, sessionIds.size());
            var batch = Map.<String, Object>of("events", List.of(Map.of("eventId", "event1", "type", "page_hidden")));
            tx.executeWithoutResult(st -> {
                assertNotNull(exams.requireActiveSession(user, false, stale));
                assertEquals(1, exams.recordEvents(user, false, id, batch, null).get("accepted"));
                assertEquals(0, exams.recordEvents(user, false, id, batch, null).get("accepted"));
                assertEquals("ended", exams.handIn(user, false, id, Map.of(), null).get("status"));
                assertEquals("ended", exams.handIn(user, false, id, Map.of(), null).get("status"));
            });
            assertThrows(ApiException.class, () -> tx.execute(st -> exams.enter(user, false, id, Map.of(), null)));
            assertThrows(ApiException.class, () -> tx.execute(st -> exams.requireActiveSession(user, false, stale)));
            String events = "SELECT count(*) FROM contest_exam_events WHERE contest_id=? AND event_type=?";
            assertEquals(1, db.queryForObject(events, Integer.class, id, "entered"));
            assertEquals(3, db.queryForObject(events, Integer.class, id, "reentered"));
            assertEquals(1, db.queryForObject(events, Integer.class, id, "handed_in"));
        } finally {
            db.update("DELETE FROM contests WHERE id=?", id);
        }
    }

    private void courseFixture() {
        db.update("INSERT INTO users(id,username,real_name,password_hash) VALUES (9820,'courseFixture','fixture','disabled')");
        db.update("INSERT INTO courses(id,name,join_code,status,owner_id) VALUES (9821,'fixture','oj-9821','published',9820)");
        db.update("INSERT INTO course_members(course_id,user_id) VALUES (9821,?)", user);
        db.update("""
                INSERT INTO contests(id,title,creator_id,start_at,end_at,origin,format,lifecycle_status) VALUES
                ('ct-9821','fixture',9820,now()-interval '2 hours',now()-interval '1 hour','course','OI','published')
                """);
        db.update("""
                INSERT INTO assignments(id,course_id,type,title,status,activity_id,created_by,ends_at,max_submissions)
                VALUES (9822,9821,'homework','work','published','ct-9821',9820,now()-interval '1 hour',2)
                """);
        db.update("""
                INSERT INTO context_problems(id,context_type,context_id,problem_id,label,score,weight,released)
                VALUES ('ref-9821','contest','ct-9821',9999,'A',80,50,true)
                """);
        db.update("""
                INSERT INTO submissions(id,problem_id,user_id,context_type,context_id,contest_run_kind,contest_score_eligible,judge_status,verdict,score,submitted_at) VALUES
                ('S9821',9999,?,'contest','ct-9821','official',true,'finished','AC',80,now()),
                ('S9822',9999,?,'homework','9822','official',true,'finished','WA',20,now()-interval '80 minutes'),
                ('S9823',9999,?,'homework','9822','admin_test',false,'finished','AC',100,now()),
                ('S9824',9999,?,'exam','9822','official',true,'finished','AC',100,now())
                """, user,user,user,user);
    }

    private ProblemSolveContextResolver courseResolver() {
        var tasks = session.getMapper(AssignmentMapper.class);
        var courses = session.getMapper(CourseMapper.class);
        var members = session.getMapper(CourseMemberMapper.class);
        var contests = session.getMapper(ContestMapper.class);
        var direct = new CourseProblemSolveContextHandler(tasks, courses, members, session.getMapper(ContextProblemMapper.class),
                contests, session.getMapper(ContestStandingMetaMapper.class), mock(ContestExamService.class), session.getMapper(ProblemMapper.class));
        var access = new CourseActivityAccessImpl(tasks, members, courses, direct);
        var provider = new org.springframework.beans.factory.support.StaticListableBeanFactory(Map.of("course", access))
                .getBeanProvider(CourseActivityAccess.class);
        var legacy = new ContestProblemSolveContextHandler(contests, null, null, null, null,
                new CourseActivityGuard(contests, provider), provider);
        return new ProblemSolveContextResolver(session.getMapper(ProblemMapper.class), List.of(direct, legacy));
    }

    @Test void actualCourseSubmissionsShareLastSlotAndPersistLateFlag() {
        for (boolean legacyFirst : List.of(true, false)) {
            tx.executeWithoutResult(st -> {
                st.setRollbackOnly();
                courseFixture();
                db.update("DELETE FROM submissions WHERE id='S9821'");
                var workflow = submissionService(courseResolver(), mock(StreamTicketService.class));
                var legacy = Map.<String, Object>of("problemId", 9999, "code", "fixture", "requestId", "old-route",
                        "contextType", "contest", "contextId", "ct-9821");
                var direct = Map.<String, Object>of("problemId", 9999, "code", "fixture", "requestId", "new-route",
                        "contextType", "homework", "contextId", "9822");
                var first = legacyFirst ? legacy : direct;
                var second = legacyFirst ? direct : legacy;
                var ack = (AckView) workflow.submit(user, "127.0.0.1", first);
                var saved = submissions.selectById(ack.targetId());
                assertEquals(first.get("contextType"), saved.getContextType());
                assertEquals(first.get("contextId"), saved.getContextId());
                assertTrue(saved.getLate());
                assertTrue(saved.getContestScoreEligible());
                assertEquals("official", saved.getContestRunKind());
                assertNotNull(tasks.selectById(ack.targetId()));
                var rejected = assertThrows(ApiException.class, () -> workflow.submit(user, "127.0.0.1", second));
                assertTrue(rejected.getMessage().contains("已达提交次数上限"));
                assertEquals(2, submissions.countForQuota(user, 9999, "homework", "9822"));
                assertEquals(2, submissions.countForQuota(user, 9999, "contest", "ct-9821"));
            });
        }
    }

    @Test void courseEntrancesSharePolicyAndQuota() {
        tx.executeWithoutResult(st -> {
            st.setRollbackOnly();
            courseFixture();
            var resolver = courseResolver();
            var result = resolver.resolveForSolve(user, 9999, "contest", "ct-9821");
            assertEquals(resolver.resolveForSolve(user, 9999, "homework", "9822").getPolicy(), result.getPolicy());
            assertTrue(result.getPolicy().isCanSubmit());
            assertTrue(result.getPolicy().getHomeworkDeadline().isBefore(OffsetDateTime.now()));
            assertEquals(2, result.getPolicy().getMaxSubmissions());
            assertEquals("ct-9821", result.getContext().getContextId());
            assertEquals(40, result.getContext().getScore());
            assertEquals(2, submissions.countForQuota(user, 9999, "contest", "ct-9821"));
            assertEquals(2, submissions.countForQuota(user, 9999, "homework", "9822"));
            assertEquals(2, session.getMapper(UserProblemStateMapper.class).countSubmissionsInContext(user,9999,"homework","9822"));
            assertThrows(ApiException.class, () -> resolver.resolveForSolve(user, 9998, "contest", "ct-9821"));
            assertThrows(ApiException.class, () -> resolver.resolveForSolve(9823L, 9999, "contest", "ct-9821"));
        });
    }

    @Test void deadlineRemindersAreAtomicAndFollowRescheduling() throws Exception {
        var mapper = session.getMapper(AssignmentMapper.class);
        var members = session.getMapper(CourseMemberMapper.class);
        var notificationService = new NotificationService(session.getMapper(NotificationMapper.class));
        var job = new AssignmentScheduleJob(tx, mapper, members, notificationService);
        String count = "SELECT count(*) FROM notifications WHERE biz_type='assignment' AND biz_id='9832'";
        String marker = "SELECT remind_sent_at FROM assignments WHERE id=9832";
        db.update("INSERT INTO courses(id,name,join_code,status,owner_id) VALUES (9831,'reminder','oj-9831','archived',?)", user);
        try {
            db.update("INSERT INTO course_members(course_id,user_id,role) VALUES (9831,?,'student')", user);
            db.update("""
                    INSERT INTO assignments(id,course_id,type,title,status,activity_id,created_by,ends_at)
                    VALUES (9832,9831,'homework','work','published','ct-9831',?,now()+interval '25 minutes')
                    """, user);
            job.remindUpcomingDeadlines();
            db.update("UPDATE courses SET status='published' WHERE id=9831");
            db.update("UPDATE assignments SET hidden=true WHERE id=9832");
            job.remindUpcomingDeadlines();
            assertEquals(0, db.queryForObject(count, Integer.class));
            db.update("UPDATE assignments SET hidden=false WHERE id=9832");
            var failOnce = spy(notificationService);
            doAnswer(call -> {
                call.callRealMethod();
                throw new IllegalStateException("after insert");
            }).when(failOnce).notifyMany(anyList(), anyString(), anyString(), anyString(), anyString(), anyString(), eq("9832"), isNull());
            new AssignmentScheduleJob(tx, mapper, members, failOnce).remindUpcomingDeadlines();
            verify(failOnce).notifyMany(eq(List.of(user)), anyString(), anyString(), anyString(), anyString(), anyString(), eq("9832"), isNull());
            assertNull(db.queryForObject(marker, OffsetDateTime.class));
            assertEquals(0, db.queryForObject(count, Integer.class));
            try (var pool = Executors.newFixedThreadPool(2)) {
                var first = pool.submit(job::remindUpcomingDeadlines);
                var second = pool.submit(job::remindUpcomingDeadlines);
                first.get(5, TimeUnit.SECONDS);
                second.get(5, TimeUnit.SECONDS);
            }
            job.remindUpcomingDeadlines();
            assertEquals(1, db.queryForObject(count, Integer.class));
            assertNotNull(db.queryForObject(marker, OffsetDateTime.class));
            var teacher = mock(AuthPrincipal.class);
            when(teacher.userId()).thenReturn(user);
            when(teacher.can(anyString())).thenReturn(true);
            var end = mapper.selectById(9832L).getEndsAt();
            tx.execute(st -> assignments.update(teacher, 9832L, Map.of("endsAt", end.toInstant().toString())));
            job.remindUpcomingDeadlines();
            assertEquals(1, db.queryForObject(count, Integer.class));
            tx.execute(st -> assignments.update(teacher, 9832L, Map.of("endsAt", end.plusMinutes(10).toString())));
            assertNull(db.queryForObject(marker, OffsetDateTime.class));
            job.remindUpcomingDeadlines();
            assertEquals(2, db.queryForObject(count, Integer.class));
        } finally {
            db.update("DELETE FROM notifications WHERE biz_type='assignment' AND biz_id='9832'");
            db.update("DELETE FROM assignments WHERE id=9832");
            db.update("DELETE FROM course_members WHERE course_id=9831");
            db.update("DELETE FROM courses WHERE id=9831");
        }
    }

    @Test void courseScoresAndCsvIncludeAbsentStudentsWithoutChangingTheLeaderboard() {
        tx.executeWithoutResult(st -> {
            st.setRollbackOnly();
            courseFixture();
            db.update("INSERT INTO users(id,username,real_name,class_name,password_hash) VALUES (9823,'absent','李,明','一班','disabled')");
            db.update("INSERT INTO course_members(course_id,user_id,role) VALUES (9821,9820,'owner'),(9821,9823,'student')");
            var teacher = mock(AuthPrincipal.class);
            when(teacher.userId()).thenReturn(9820L);
            var student = mock(AuthPrincipal.class);
            when(student.userId()).thenReturn(user);
            var board = mock(ContestStandingService.class);
            var facade = new ActivityEngineFacadeImpl(mock(ContestService.class), null, board);
            var course = new AssignmentService(session.getMapper(AssignmentMapper.class), session.getMapper(CourseMapper.class),
                    session.getMapper(CourseMemberMapper.class), session.getMapper(UserMapper.class), facade, notices);
            assertThrows(ApiException.class, () -> course.exportCsv(student, 9822L));
            verifyNoInteractions(board);

            var row = StandingView.StandingRowView.builder().rank(1).userId(user.toString()).username("present")
                    .totalScore(40).scoreTimeMs(1200L).cells(Map.of("A", Map.of("state", "score", "score", 40))).build();
            var original = StandingView.builder().format("OI").rows(List.of(row))
                    .problemStats(List.of(StandingView.ProblemStatView.builder().label("A").build())).build();
            when(board.getStandings(9820L, true, "ct-9821", false)).thenReturn(original);
            var scores = course.statistics(teacher, 9822L);
            assertEquals(2, scores.getRows().size());
            var absent = scores.getRows().getLast();
            assertEquals("9823", absent.getUserId());
            assertNull(absent.getRank());
            assertEquals(0, absent.getTotalScore());
            assertTrue(absent.getCells().isEmpty());
            assertEquals(List.of(
                    "rank,userId,username,realName,className,virtual,totalScore,scoreTimeMs,A",
                    "1," + user + ",present,,,false,40,1200,40",
                    ",9823,absent,\"李,明\",一班,false,0,,"), course.exportCsv(teacher, 9822L).lines().toList());
            assertEquals(List.of(row), original.getRows());
            var stats = course.courseStats(teacher, 9821L);
            assertEquals(2, stats.memberCount());
            assertEquals(20, stats.classAvgScore());
            when(board.getStandings(9820L, true, "ct-9821", false))
                    .thenReturn(StandingView.builder().format("OI").rows(List.of()).problemStats(List.of()).build())
                    .thenThrow(new IllegalStateException("unavailable"));
            assertEquals(0, course.courseStats(teacher, 9821L).classAvgScore());
            assertNull(course.courseStats(teacher, 9821L).classAvgScore());
        });
    }

    @Test void courseWeightsApplyToExamPercentages() {
        tx.executeWithoutResult(st -> {
            st.setRollbackOnly();
            courseFixture();
            db.update("UPDATE assignments SET type='exam',status='graded' WHERE id=9822");
            db.update("UPDATE contests SET exam_mode=true WHERE id='ct-9821'");
            var student = mock(AuthPrincipal.class);
            when(student.userId()).thenReturn(user);
            var contests = mock(ContestService.class);
            var board = mock(ContestStandingService.class);
            var facade = new ActivityEngineFacadeImpl(contests, null, board);
            var courseService = new AssignmentService(session.getMapper(AssignmentMapper.class), session.getMapper(CourseMapper.class),
                    session.getMapper(CourseMemberMapper.class), session.getMapper(UserMapper.class), facade, notices);
            when(contests.listProblems(user, true, "ct-9821")).thenReturn(List.of(ContestView.ContestProblemRefView.builder()
                    .problemId("P9999").score(80).weight(50).released(true).build()));
            var row = StandingView.StandingRowView.builder().userId(user.toString()).totalScore(40).build();
            when(board.getStandings(user, true, "ct-9821", false)).thenReturn(StandingView.builder().rows(List.of(row)).build());
            assertEquals(40, courseService.problems(student, 9822L).getFirst().score());
            assertEquals(100, courseService.courseStats(student, 9821L).myScore());
        });
    }

    @Test void courseWindowCanBeClearedButExamsRequireBothBoundsAtPublication() {
        tx.executeWithoutResult(st -> {
            st.setRollbackOnly();
            courseFixture();
            var teacher = mock(AuthPrincipal.class);
            when(teacher.userId()).thenReturn(9820L);
            when(teacher.can(anyString())).thenReturn(true);
            var api = mock(ActivityEngineFacade.class);
            var manager = new AssignmentService(session.getMapper(AssignmentMapper.class), session.getMapper(CourseMapper.class),
                    session.getMapper(CourseMemberMapper.class), session.getMapper(UserMapper.class), api, notices);
            var clear = new HashMap<String, Object>();
            clear.put("startsAt", null);
            clear.put("endsAt", null);
            manager.update(teacher, 9822L, clear);
            assertTrue(db.queryForObject("SELECT starts_at IS NULL AND ends_at IS NULL FROM assignments WHERE id=9822", Boolean.class));
            verify(api).updateActivityWindow(eq(9820L), eq("ct-9821"), argThat(t -> !t.isAfter(OffsetDateTime.now())),
                    argThat(t -> t.isAfter(OffsetDateTime.now())));
            when(api.createActivity(eq(9820L), any())).thenReturn("ct-exam-fixture");
            var start = OffsetDateTime.now().plusDays(3).withNano(0);
            var exam = manager.create(teacher, 9821L, Map.of("type", "exam", "title", "exam", "startsAt", start.toString()));
            long id = Long.parseLong(exam.id());
            assertThrows(ApiException.class, () -> manager.publish(teacher, id));
            verify(api, never()).publish(anyLong(), anyString());
            manager.update(teacher, id, Map.of("endsAt", start.plusHours(2).toString()));
            manager.publish(teacher, id);
            verify(api).publish(9820L, "ct-exam-fixture");
            assertThrows(ApiException.class, () -> manager.update(teacher, id, clear));
            assertThrows(ApiException.class, () -> manager.grade(teacher, id));
            verify(api, never()).prepareGrades(anyLong(), anyString());
        });
    }

    @Test void courseStandingRebuildReadsOwnWritesAndUnfreezeClearsCutoff() {
        var cache = mock(ContestStandingCache.class);
        var board = new ContestStandingService(session.getMapper(ContestMapper.class), session.getMapper(ContextProblemMapper.class),
                session.getMapper(ContestRegistrationMapper.class), session.getMapper(ContestStandingRowMapper.class),
                session.getMapper(ContestStandingMetaMapper.class), submissions, session.getMapper(UserMapper.class), cache, null, null, db);
        tx.executeWithoutResult(st -> {
            st.setRollbackOnly();
            courseFixture();
            // 旧作业未设置开始时间，引擎却带有明天开始的默认值。
            db.update("UPDATE contests SET start_at=now()+interval '1 day',end_at=now()+interval '2 days' WHERE id='ct-9821'");
            board.prepareCourseGrades("ct-9821");
            var view = board.recomputeAll(9820L, false, "ct-9821");
            assertEquals(1, view.getRows().size());
            assertEquals(40, view.getRows().getFirst().getTotalScore());
            var cell = (Map<?,?>) view.getRows().getFirst().getCells().get("A");
            assertEquals(40, cell.get("fullScore"));
            board.markFrozen("ct-9821", true, OffsetDateTime.now().minusMinutes(90));
            String cutoff = "SELECT freeze_at FROM contest_standing_meta WHERE contest_id='ct-9821'";
            assertNotNull(db.queryForObject(cutoff, OffsetDateTime.class));
            board.markFrozen("ct-9821", false);
            assertNull(db.queryForObject(cutoff, OffsetDateTime.class));
        });
        verifyNoInteractions(cache);
    }

    @Test void canonicalContextForReplayAndQuota() {
        var body = new java.util.HashMap<String, Object>(Map.of("problemId", 9999, "code", "fixture",
                "contextType", " Homework ", "contextId", " 007 ", "requestId", "homework"));
        String id = ((AckView) service.submit(user, "127.0.0.1", body)).targetId();
        assertEquals("homework", submissions.selectById(id).getContextType());
        assertEquals("7", submissions.selectById(id).getContextId());
        body.put("contextType", "homework");
        body.put("contextId", 7);
        assertEquals(id, ((AckView) service.submit(user, "127.0.0.1", body)).targetId());
        body.put("requestId", "next");
        assertThrows(ApiException.class, () -> service.submit(user, "127.0.0.1", body));
        body.put("contextType", "public");
        String other = ((AckView) service.submit(user, "127.0.0.1", body)).targetId();
        assertNull(submissions.selectById(other).getContextId());
    }

    @Test void publishingGradesRequiresSettlementAndUnfreeze() {
        var teacher = mock(AuthPrincipal.class);
        when(teacher.userId()).thenReturn(user);
        when(teacher.can(anyString())).thenReturn(true);
        db.update("INSERT INTO courses(id,name,join_code,status,owner_id) VALUES (9911,'fixture','oj-9911','published',?)", user);
        db.update("""
                INSERT INTO assignments(id,course_id,type,title,status,activity_id,created_by,ends_at,max_submissions)
                VALUES (9912,9911,'exam','exam','draft','ct-9912',?,now()-interval '1 minute',3)
                """, user);
        String status = "SELECT status FROM assignments WHERE id=9912";
        assertThrows(ApiException.class, () -> tx.execute(st -> assignments.grade(teacher, 9912L)));
        db.update("UPDATE assignments SET status='published' WHERE id=9912");
        tx.execute(st -> assignments.update(teacher, 9912L, Collections.singletonMap("maxSubmissions", null)));
        assertNull(db.queryForObject("SELECT max_submissions FROM assignments WHERE id=9912", Integer.class));
        doThrow(ApiException.conflict("pending")).doNothing().when(engine).prepareGrades(user, "ct-9912");
        assertThrows(ApiException.class, () -> tx.execute(st -> assignments.grade(teacher, 9912L)));
        when(engine.competitiveConfig(user, "ct-9912")).thenReturn(Map.of("freeze", Map.of("active", true)));
        doThrow(ApiException.conflict("unfreeze")).doNothing().when(engine).unfreeze(user, "ct-9912");
        assertThrows(ApiException.class, () -> tx.execute(st -> assignments.grade(teacher, 9912L)));
        assertEquals("published", db.queryForObject(status, String.class));
        verifyNoInteractions(notices);
        tx.execute(st -> assignments.grade(teacher, 9912L));
        assertEquals("graded", db.queryForObject(status, String.class));
        when(engine.competitiveConfig(user, "ct-9912")).thenReturn(Map.of());
        tx.execute(st -> assignments.grade(teacher, 9912L));
        assertThrows(ApiException.class, () -> tx.execute(st -> assignments.close(teacher, 9912L)));
        verify(notices, times(1)).notifyMany(anyList(), anyString(), anyString(), isNull(), anyString(), anyString(), eq("9912"), eq(user));

        for (String type : List.of("contest", "homework", "exam")) {
            service.submit(user, "127.0.0.1", Map.of("problemId", 9999, "code", "fixture", "contextType", type, "contextId", "9912"));
        }
        var rows = submissions.selectList(new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<SubmissionEntity>()
                .and(q -> SubmissionMapper.matchActivity(q, List.of("ct-9912", "9912"))));
        assertEquals(List.of("exam"), rows.stream().map(SubmissionEntity::getContextType).toList());
    }

    @Test void freezeMaskIncludesCutoffAndMalformedTime() {
        var now = OffsetDateTime.now();
        var policy = ContextPolicy.builder().freezeHiddenAt(now.toString()).build();
        assertTrue(policy.isResultHiddenFor(now.toString()));
        assertTrue(policy.isResultHiddenFor(null));
        assertTrue(policy.isResultHiddenFor("bad"));
        assertFalse(policy.isResultHiddenFor(now.minusNanos(1).toString()));
        assertFalse(ContextPolicy.builder().canManageContext(true).freezeHiddenAt(now.toString()).build()
                .isResultHiddenFor(now.toString()));
    }

    @Test void draftChecksAccountAndSolveContextBeforeWrite() {
        var drafts = mock(DraftService.class);
        var resolver = mock(ProblemSolveContextResolver.class);
        var problems = new ProblemService(null, null, null, null, resolver, drafts, null, null, null, null, null, db);
        var controller = new ProblemController(problems);
        var me = new AuthPrincipal(user, List.of(), null);
        assertThrows(ApiException.class, () -> controller.saveDraft(me, "9999",
                Map.of("expectedUserId", String.valueOf(user+1), "code", "other")));
        verifyNoInteractions(resolver, drafts);
        when(resolver.resolveForSolve(user, 9999, "exam", "42")).thenThrow(ApiException.forbidden("denied"));
        assertThrows(ApiException.class, () -> problems.saveDraft(user, 9999, "exam", "42", "java", "fixture"));
        verifyNoInteractions(drafts);
        controller.saveDraft(me, "9999", Map.of("expectedUserId", String.valueOf(user), "code", "ok"));
        verify(drafts).saveDraft(user, 9999, "public", null, "cpp17", "ok");
    }

    @Test void rollsBackWhenTaskInsertFails() {
        db.execute("ALTER TABLE judge_tasks ADD CONSTRAINT force_failure CHECK (false) NOT VALID");
        try {
            assertThrows(org.springframework.dao.DataAccessException.class, () -> submit("rollback"));
            assertEquals(0, db.queryForObject("SELECT count(*) FROM submissions WHERE problem_id=9999", Integer.class));
        } finally {
            db.execute("ALTER TABLE judge_tasks DROP CONSTRAINT force_failure");
        }
    }

    @Test void lastSlotAndReplay() throws Exception {
        var start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(20)) {
            var results = new ArrayList<Future<String>>();
            for (int n = 0; n < 20; n++) {
                String key = "attempt-" + n;
                results.add(pool.submit(() -> {
                    start.await();
                    try { return ((AckView) submit(key)).targetId(); }
                    catch (ApiException forbidden) { return null; }
                }));
            }
            start.countDown();
            List<String> accepted = new ArrayList<>();
            for (var result : results) accepted.add(result.get(20, TimeUnit.SECONDS));
            accepted.removeIf(Objects::isNull);
            assertEquals(1, accepted.size());
            String id = accepted.getFirst();
            String key = db.queryForObject("SELECT request_id FROM submissions WHERE id=?", String.class, id);
            var replay = (AckView) submit(key);
            assertEquals(id, replay.targetId());
            assertNull(replay.streamToken());
            assertNotNull(tasks.selectById(id));
            assertThrows(ApiException.class, () -> service.submit(user, "127.0.0.1", Map.of("problemId",9999, "requestId",key, "code","changed")));
        }
    }

    @Test void staleRejudgeIsReclaimed() {
        problem.setType("function");
        String id = ((AckView) submit("function")).targetId();
        var originalTime = submissions.selectById(id).getSubmittedAt();
        db.update("INSERT INTO testcase_results(submission_id, testcase_index, verdict) VALUES (?,1,'WA')", id);
        db.update("UPDATE submissions SET verdict='WA', time_ms=20, compile_output='old', judged_at=now() WHERE id=?", id);
        service.rejudgeSubmission(user, true, id);
        var task = tasks.selectById(id);
        assertTrue(task.getGeneration() > 0);
        assertEquals(0, db.queryForObject("SELECT count(*) FROM testcase_results WHERE submission_id=?", Integer.class, id));
        assertNull(submissions.selectById(id).getTimeMs());
        assertNull(submissions.selectById(id).getCompileOutput());
        assertEquals(originalTime, submissions.selectById(id).getSubmittedAt());
        db.update("UPDATE judge_tasks SET lease_id='expired', started_at=now()-interval '1 hour' WHERE id=?", id);
        new JudgeTaskScanner(tasks, submissions, paused, config).scan();
        assertNull(tasks.selectById(id).getStartedAt());
        assertNull(tasks.lockLease(id, task.getGeneration(), "expired"));
        assertEquals(task.getGeneration(), tasks.selectById(id).getGeneration());
    }

    @Test void blankReplay() {
        problem.setType("blank");
        problem.setJudgeConfig(Map.of("blankConfig", Map.of("answer", "42")));
        Map<String,Object> body = Map.of("requestId", "blank", "problemId", 9999, "answer", "42");
        var first = (SubmissionView) service.submit(user, "127.0.0.1", body);
        var replay = (SubmissionView) service.submit(user, "127.0.0.1", body);
        assertEquals("AC", replay.verdict());
        assertEquals(first.id(), replay.id());
        assertNull(tasks.selectById(first.id()));
    }

    @Test void dispatchRecoversFromOutageAndUnroutableReturn() {
        String id = ((AckView) submit("dispatch")).targetId();
        var task = tasks.selectById(id);
        var offline = new JudgeDispatcher(tasks, unavailable);
        offline.deliver(task);
        assertTrue(db.queryForObject("SELECT dispatch_failures=1 AND next_dispatch_at>now() FROM judge_tasks WHERE id=?", Boolean.class, id));
        var connection = new CachingConnectionFactory("127.0.0.1", Integer.parseInt(System.getenv("OJ_TEST_MQ_PORT")));
        connection.setUsername("oj_test");
        connection.setPassword(System.getenv("RABBITMQ_DEFAULT_PASS"));
        connection.setPublisherConfirmType(CachingConnectionFactory.ConfirmType.CORRELATED);
        connection.setPublisherReturns(true);
        var amqp = new AmqpConfig();
        var rabbit = amqp.rabbitTemplate(connection, amqp.jackson2JsonMessageConverter());
        var dispatcher = new JudgeDispatcher(tasks, rabbit);
        try {
            var admin = new RabbitAdmin(connection);
            admin.declareExchange(amqp.judgeExchange());
            admin.declareQueue(amqp.submitQueue());
            var binding = amqp.submitBinding(amqp.submitQueue(), amqp.judgeExchange());
            admin.removeBinding(binding);
            db.update("UPDATE judge_tasks SET next_dispatch_at=now() WHERE id=?", id);
            dispatcher.deliver(task);
            assertTrue(db.queryForObject("SELECT dispatch_failures=2 AND confirmed_at IS NULL FROM judge_tasks WHERE id=?", Boolean.class, id));
            admin.declareBinding(binding);
            db.update("UPDATE judge_tasks SET next_dispatch_at=now() WHERE id=?", id);
            dispatcher.dispatchDue();
            var received = rabbit.receive(AmqpConfig.SUBMIT_QUEUE, 5000);
            assertNotNull(received);
            assertEquals(id, ((JudgeMessage) rabbit.getMessageConverter().fromMessage(received)).submissionId());
            org.awaitility.Awaitility.await().atMost(5, TimeUnit.SECONDS).until(() -> db.queryForObject(
                    "SELECT dispatch_failures=0 AND confirmed_at IS NOT NULL FROM judge_tasks WHERE id=?", Boolean.class, id));
            dispatcher.deliver(task);
            assertNull(rabbit.receive(AmqpConfig.SUBMIT_QUEUE, 200));
        } finally { dispatcher.stop(); connection.destroy(); }
    }

    @Test void expiredDispatchCannotConfirmNewGeneration() {
        String id = ((AckView) submit("late-confirm")).targetId();
        assertEquals(1, tasks.claimDispatch(id, 0, "first"));
        assertEquals(0, tasks.claimDispatch(id, 0, "second"));
        service.rejudgeSubmission(user, true, id);
        assertEquals(0, tasks.confirmDispatch(id, "first"));
        assertNull(tasks.deferDispatch(id, "first"));
        assertEquals(1, tasks.claimDispatch(id, tasks.selectById(id).getGeneration(), "new"));
    }

    @Test void syncJudgeSettlesOnceAfterReplay() throws Exception {
        config.setAsync(false);
        try {
            when(syncJudge.judgeSync(anyString(), anyString(), anyString(), anyString(), anyInt(), anyInt(), anyInt(),
                    anyBoolean(), nullable(String.class), nullable(String.class), nullable(String.class)))
                    .thenReturn(new JudgerClient.JudgeResult("AC", 1, 2, "", false, "", List.of()));
            var first = (SubmissionView) submit("sync");
            assertEquals("AC", first.verdict());
            assertEquals(first.id(), ((SubmissionView) submit("sync")).id());
            assertTrue(db.queryForObject("SELECT accepted_count=1 AND submission_count=1 FROM problems WHERE id=9999", Boolean.class));
        } finally { config.setAsync(true); }
    }

    @Test void prioritiesAtBroker() {
        var connection = new CachingConnectionFactory("127.0.0.1", Integer.parseInt(System.getenv("OJ_TEST_MQ_PORT")));
        connection.setUsername("oj_test");
        connection.setPassword(System.getenv("RABBITMQ_DEFAULT_PASS"));
        try {
            var admin = new RabbitAdmin(connection);
            var amqp = new AmqpConfig();
            admin.declareExchange(amqp.judgeExchange());
            admin.declareQueue(amqp.submitQueue());
            admin.declareBinding(amqp.submitBinding(amqp.submitQueue(), amqp.judgeExchange()));
            var rabbit = new RabbitTemplate(connection);
            rabbit.setMessageConverter(new Jackson2JsonMessageConverter());
            for (int priority : List.of(3, 2, 1, 0)) {
                var task = new JudgeTaskEntity();
                task.setPriority(priority);
                task.setSubmissionId("S" + priority);
                task.setEnqueuedAt(OffsetDateTime.now());
                JudgeMessage.submit(task).publish(rabbit, new CorrelationData());
            }
            for (int priority : List.of(4, 3, 2, 1)) {
                var message = rabbit.receive(AmqpConfig.SUBMIT_QUEUE, 2000);
                assertNotNull(message);
                assertEquals(priority, message.getMessageProperties().getPriority());
            }
        } finally { connection.destroy(); }
    }

    @Test void streamTicketOwnershipAndSingleUse() {
        var factory = new LettuceConnectionFactory("127.0.0.1", Integer.parseInt(System.getenv("OJ_TEST_REDIS_PORT")));
        factory.afterPropertiesSet();
        try {
            var tickets = new StreamTicketService(new StringRedisTemplate(factory), config);
            tickets.rememberRun(user, "Rtest");
            assertTrue(tickets.ownsRun(user, "Rtest"));
            assertFalse(tickets.ownsRun(user + 1, "Rtest"));
            assertFalse(tickets.ownsRun(user, "S123"));
            var ticket = tickets.issue(user, "Rtest", "run");
            assertTrue(tickets.consume(ticket).orElseThrow().isRun());
            assertTrue(tickets.consume(ticket).isEmpty());
        } finally { factory.destroy(); }
    }

    @Test void changedPackageWithSameVersionCannotRun() {
        String id = ((AckView) submit("drift")).targetId();
        var task = tasks.selectById(id);
        assertEquals("local", task.getTestcaseId());
        var judge = mock(JudgerClient.class);
        var worker = new JudgeWorker(tx, tasks, submissions, problems, mock(TestcaseMapper.class),
                mock(TestcaseService.class), mock(TestcaseResultMapper.class), judge, mock(SseEmitterRegistry.class),
                config, mock(SystemConfigService.class), mock(ResultHiddenPolicy.class), event -> {});
        problem.setTestcaseId("replacement");
        try {
            worker.onSubmit(JudgeMessage.submit(task));
            verifyNoInteractions(judge);
            assertEquals("SE", submissions.selectById(id).getVerdict());
            assertNull(tasks.selectById(id));
        } finally { problem.setTestcaseId("local"); }
    }

    @Test void oldCallbacksCannotSettleANewGeneration() throws Exception {
        var judge = mock(JudgerClient.class);
        var events = new ArrayList<Object>();
        var callbacks = new ArrayList<JudgerClient.JudgeEventListener>();
        var worker = new JudgeWorker(tx, tasks, submissions, problems, mock(TestcaseMapper.class),
                mock(TestcaseService.class), mock(TestcaseResultMapper.class), judge, mock(SseEmitterRegistry.class),
                config, mock(SystemConfigService.class), mock(ResultHiddenPolicy.class), events::add);
        doAnswer(invocation -> {
            callbacks.add(invocation.getArgument(11));
            return null;
        }).when(judge).judge(anyString(), anyString(), anyString(), anyString(), anyInt(), anyInt(), anyInt(),
                anyBoolean(), nullable(String.class), nullable(String.class), nullable(String.class), any());
        String id = ((AckView) submit("first")).targetId();
        var original = JudgeMessage.submit(tasks.selectById(id));
        worker.onSubmit(original);
        worker.onSubmit(original);
        assertEquals(1, callbacks.size());
        service.rejudgeSubmission(user, true, id);
        worker.onSubmit(original);
        assertEquals(1, callbacks.size());
        worker.onSubmit(JudgeMessage.submit(tasks.selectById(id)));
        assertEquals(2, callbacks.size());
        callbacks.getFirst().onStatus("running", 0, 1);
        callbacks.getFirst().onFinal("WA", 1, 2, "", false, "", List.of());
        assertEquals("queued", submissions.selectById(id).getJudgeStatus());
        assertTrue(events.isEmpty());
        callbacks.getLast().onFinal("AC", 1, 2, "", false, "", List.of());
        callbacks.getLast().onFinal("WA", 1, 2, "", false, "", List.of());
        assertEquals("AC", submissions.selectById(id).getVerdict());
        assertEquals(1, events.size());
        assertEquals(1, db.queryForObject("SELECT submission_count FROM problems WHERE id=9999", Integer.class));
        assertEquals(1, db.queryForObject("SELECT accepted_count FROM problems WHERE id=9999", Integer.class));
        assertNull(tasks.selectById(id));
    }

    @Test void uniqueSequenceAcrossSessions() throws Exception {
        try (var pool = Executors.newFixedThreadPool(4)) {
            Set<Long> ids = new HashSet<>();
            List<Future<List<Long>>> results = new ArrayList<>();
            for (int n = 0; n < 4; n++) {
                results.add(pool.submit(() -> db.queryForList(
                        "SELECT nextval('judge_target_seq') FROM generate_series(1,25000)", Long.class)));
            }
            for (var result : results) ids.addAll(result.get(15, TimeUnit.SECONDS));
            assertEquals(100000, ids.size());
        }
    }

    @Test void concurrentCountsMatchRecalculation() throws Exception {
        try (var pool = Executors.newFixedThreadPool(10)) {
            var results = new ArrayList<Future<?>>();
            for (int i = 0; i < 100; i++) {
                final int n = i;
                results.add(pool.submit(() -> tx.executeWithoutResult(status -> {
                    db.update("INSERT INTO submissions(id,problem_id,user_id,verdict) VALUES (?,9999,?,?)",
                            "S-test-" + n, user, n % 2 == 0 ? "AC" : "WA");
                    submissions.incrementStats(9999, n % 2 == 0 ? 1 : 0);
                })));
            }
            for (var result : results) result.get(30, TimeUnit.SECONDS);
        }
        db.update("INSERT INTO submissions(id,problem_id,user_id,verdict,contest_run_kind) VALUES ('Stest',9999,?,'AC','admin_test')",user);
        db.update("INSERT INTO submissions(id,problem_id,user_id) VALUES ('Squeued',9999,?)",user);
        String sql = "SELECT submission_count,accepted_count FROM problems WHERE id=9999";
        var before = db.queryForMap(sql);
        assertEquals(100, before.get("submission_count"));
        assertEquals(50, before.get("accepted_count"));
        tx.executeWithoutResult(status -> submissions.recalculateStats(9999));
        assertEquals(before,db.queryForMap(sql));
    }
}
