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
}
