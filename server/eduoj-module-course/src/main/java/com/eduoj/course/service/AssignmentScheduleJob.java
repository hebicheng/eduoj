package com.eduoj.course.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.eduoj.course.entity.AssignmentEntity;
import com.eduoj.course.entity.CourseMemberEntity;
import com.eduoj.course.mapper.AssignmentMapper;
import com.eduoj.course.mapper.CourseMemberMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * 作业/考试截止提醒（docs/20 P1）：
 * - 扫描 status=published 且 ends_at 进入提醒窗口（默认截止前 24h，可配 eduoj.assignment.remind-before-hours）的作业/考试
 * - 通知课程学生一次；remind_sent_at（V8）落时间戳去重，避免重复推送
 * - 已截止（ends_at <= now）不补发；提醒失败下轮重试（不落 remind_sent_at）
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AssignmentScheduleJob {

    private final AssignmentMapper assignmentMapper;
    private final CourseMemberMapper memberMapper;
    private final com.eduoj.infra.notification.service.NotificationService notificationService;

    @Value("${eduoj.assignment.remind-before-hours:24}")
    private long remindBeforeHours;

    @Scheduled(fixedDelayString = "${eduoj.assignment.schedule-ms:60000}")
    public void remindUpcomingDeadlines() {
        OffsetDateTime now = OffsetDateTime.now();
        OffsetDateTime deadline = now.plusHours(Math.max(1, remindBeforeHours));
        List<AssignmentEntity> rows;
        try {
            rows = assignmentMapper.selectList(Wrappers.lambdaQuery(AssignmentEntity.class)
                    .eq(AssignmentEntity::getStatus, "published")
                    .isNotNull(AssignmentEntity::getEndsAt)
                    .isNull(AssignmentEntity::getRemindSentAt)
                    .le(AssignmentEntity::getEndsAt, deadline)
                    .gt(AssignmentEntity::getEndsAt, now)
                    .last("limit 200"));
        } catch (Exception ex) {
            log.warn("assignment deadline remind scan failed: {}", ex.getMessage());
            return;
        }
        for (AssignmentEntity a : rows) {
            try {
                List<Long> studentIds = memberMapper.selectList(Wrappers.lambdaQuery(CourseMemberEntity.class)
                                .eq(CourseMemberEntity::getCourseId, a.getCourseId())
                                .eq(CourseMemberEntity::getRole, "student"))
                        .stream().map(CourseMemberEntity::getUserId).distinct().toList();
                String typeLabel = "exam".equals(a.getType()) ? "考试" : "作业";
                notificationService.notifyMany(studentIds, "activity",
                        typeLabel + "「" + a.getTitle() + "」即将截止",
                        "请在 " + a.getEndsAt() + " 前完成提交。",
                        "/course/" + a.getCourseId(), "assignment", String.valueOf(a.getId()), null);
                a.setRemindSentAt(now);
                assignmentMapper.updateById(a);
            } catch (Exception ex) {
                log.warn("assignment deadline remind failed id={}: {}", a.getId(), ex.getMessage());
            }
        }
    }
}
