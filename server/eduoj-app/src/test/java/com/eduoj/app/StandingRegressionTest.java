package com.eduoj.app;

import com.eduoj.common.error.ApiException;
import com.eduoj.contest.cache.ContestStandingCache;
import com.eduoj.contest.entity.*;
import com.eduoj.contest.mapper.*;
import com.eduoj.contest.service.ContestStandingService;
import com.eduoj.contest.service.ContestPermissionService;
import com.eduoj.contest.dto.StandingView;
import com.eduoj.contest.engine.StandingCsv;
import com.eduoj.submission.entity.SubmissionEntity;
import com.eduoj.submission.mapper.SubmissionMapper;
import com.eduoj.user.mapper.UserMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class StandingRegressionTest {
    private final OffsetDateTime start = OffsetDateTime.now().minusHours(2);
    private final List<SubmissionEntity> submissions = new ArrayList<>();
    private final ContestEntity contest = new ContestEntity();
    private final ContestStandingMetaEntity meta = new ContestStandingMetaEntity();
    private ContestStandingService service;

    @org.junit.jupiter.api.BeforeAll static void initMetadata() {
        new com.baomidou.mybatisplus.core.MybatisConfiguration().addMapper(SubmissionMapper.class);
    }

    @BeforeEach void setup() {
        var contests = mock(ContestMapper.class);
        var problems = mock(ContextProblemMapper.class);
        var metas = mock(ContestStandingMetaMapper.class);
        var mapper = mock(SubmissionMapper.class);
        contest.setId("ct");
        contest.setFormat("ACM");
        contest.setStartAt(start);
        contest.setEndAt(start.plusHours(1));
        contest.setCreatorId(1L);
        meta.setFrozen(true);
        meta.setFreezeAt(start.plusMinutes(30));
        when(contests.selectById("ct")).thenReturn(contest);
        when(metas.selectById("ct")).thenReturn(meta);
        when(mapper.selectList(any())).thenReturn(submissions);
        var a = new ContextProblemEntity();
        a.setProblemId(1);
        a.setLabel("A");
        var b = new ContextProblemEntity();
        b.setProblemId(2);
        b.setLabel("B");
        when(problems.selectList(any())).thenReturn(List.of(a, b));
        service = new ContestStandingService(contests, problems, mock(ContestRegistrationMapper.class),
                mock(ContestStandingRowMapper.class), metas, mapper, mock(UserMapper.class),
                mock(ContestStandingCache.class), null, null, null);
    }

    private void submit(long user, int problem, long ms, String verdict) {
        var s = new SubmissionEntity();
        s.setId("S" + submissions.size());
        s.setUserId(user);
        s.setProblemId(problem);
        s.setSubmittedAt(start.plusNanos(ms * 1_000_000));
        s.setContestRunKind("official");
        s.setContestScoreEligible(true);
        s.setVerdict(verdict);
        submissions.add(s);
    }

    @Test void csvUsesSnapshotOrderAndDistinguishesZeroFromUnjudgedCells() {
        var row = StandingView.StandingRowView.builder().rank(1).userId("7").username("student")
                .totalScore(0).cells(Map.of(
                        "B", Map.of("state", "score", "score", 0),
                        "C", Map.of("state", "pend", "score", 0),
                        "A", Map.of("state", "empty", "score", 0))).build();
        var view = StandingView.builder().format("OI").rows(List.of(row))
                .problemStats(List.of("B", "C", "A").stream()
                        .map(label -> StandingView.ProblemStatView.builder().label(label).build()).toList()).build();
        assertEquals(List.of("rank,userId,username,realName,className,virtual,totalScore,scoreTimeMs,B,C,A",
                "1,7,student,,,false,0,,0,PEND,"), StandingCsv.format(view).lines().toList());
        view.setFormat("ACM");
        row.setSolved(1);
        row.setPenalty(32);
        row.setCells(Map.of("B", Map.of("state", "ac", "time", 12, "wrong", 1),
                "C", Map.of("state", "pend"), "A", Map.of("state", "wa", "tries", 2)));
        assertEquals(List.of("rank,userId,username,realName,className,virtual,solved,penalty,B,C,A",
                "1,7,student,,,false,1,32,AC 12(+1),PEND,-2"), StandingCsv.format(view).lines().toList());
    }

    @Test void frozenExamKeepsManagersOnLiveBoard() {
        contest.setExamMode(true);
        contest.setFrozen(true);
        contest.setVisibility("public");
        var contests = mock(ContestMapper.class);
        when(contests.selectById("ct")).thenReturn(contest);
        var registrations = mock(ContestRegistrationMapper.class);
        when(registrations.selectOne(any())).thenReturn(new ContestRegistrationEntity());
        var cache = mock(ContestStandingCache.class);
        var live = StandingView.builder().rows(List.of()).build();
        when(cache.get("ct", false, true)).thenReturn(live);
        var board = new ContestStandingService(contests, null, registrations, null, null, null, null, cache,
                new ContestPermissionService(registrations, null), null, null);
        assertSame(live, board.getStandings(1L, false, "ct", false));
        assertSame(live, board.getStandings(3L, true, "ct", false));
        assertThrows(ApiException.class, () -> board.getStandings(2L, false, "ct", false));
        verify(cache, times(2)).get("ct", false, true);
        verifyNoMoreInteractions(cache);
    }

    @Test void firstAcIsIndependentOfRankAndRounding() {
        submit(2, 1, 1000, "WA");
        submit(2, 1, 61001, "AC");
        submit(10, 1, 61002, "AC");
        submit(10, 2, 1800002, "AC");
        submit(2, 2, 1800001, "AC");
        submit(4, 2, 3600000, "PENDING");
        var board = service.getRollboard(1L, false, "ct");
        assertEquals(2, board.getRows().size());
        assertEquals("10", board.getRows().getFirst().getUserId());
        assertEquals(true, ((Map<?, ?>) board.getRows().getLast().getCells().get("A")).get("first"));
        assertEquals(2, board.getReveals().size());
        var first = board.getReveals().stream().filter(g -> g.getFirstBlood()).toList();
        assertEquals(1, first.size());
        assertEquals("2", first.getFirst().getUserId());
        assertEquals(1800001L, first.getFirst().getSubmissions().getFirst().getSubmitTimeMs());
    }

    @Test void freezeBoundaryTieUsesNumericId() {
        submit(10, 2, 1800000, "AC");
        submit(2, 2, 1800000, "AC");
        var board = service.getRollboard(1L, false, "ct");
        assertEquals("2", board.getRows().getFirst().getUserId());
        assertEquals("2", board.getReveals().stream().filter(g -> g.getFirstBlood()).findFirst().orElseThrow().getUserId());
    }

    @Test void managerEndedFrozenAcmAndSettledRequired() {
        assertThrows(ApiException.class, () -> service.getRollboard(9L, false, "ct"));
        meta.setFrozen(false);
        assertThrows(ApiException.class, () -> service.getRollboard(1L, false, "ct"));
        meta.setFrozen(true);
        contest.setFormat("OI");
        assertThrows(ApiException.class, () -> service.getRollboard(1L, false, "ct"));
        contest.setFormat("ACM");
        contest.setEndAt(OffsetDateTime.now().plusHours(1));
        assertThrows(ApiException.class, () -> service.getRollboard(1L, false, "ct"));
        contest.setEndAt(start.plusHours(1));
        submit(2, 1, 1000, "PENDING");
        assertThrows(ApiException.class, () -> service.getRollboard(1L, false, "ct"));
    }
}
