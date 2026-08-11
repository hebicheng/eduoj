package com.eduoj.infra.audit;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.infra.audit.entity.AuditLogEntity;
import com.eduoj.infra.audit.mapper.AuditLogMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

/**
 * 全站通用审计日志服务（06 §3 系统管理）。
 * 写入点：系统配置变更、危险操作、邮件测试等；供超管「审计日志 / 配置历史」查看。
 * 项目未启用 MyBatis-Plus 分页插件，手动 LIMIT/OFFSET（与榜单/收藏一致）。
 */
@Service
@RequiredArgsConstructor
public class AuditService {

    /** 动作常量 */
    public static final String ACTION_CONFIG_UPDATE = "system.config.update";
    public static final String ACTION_QUEUE_CLEAR = "system.queue.clear";
    public static final String ACTION_RATING_RESET = "system.rating.reset";
    public static final String ACTION_MAIL_TEST = "system.mail.test";
    public static final String ACTION_MAIL_CONFIG_SAVE = "system.mail.save";
    public static final String ACTION_JUDGE_TEST = "system.judge.test";

    private final AuditLogMapper auditLogMapper;

    public void log(Long actorId, String actorRole, String action,
                    String objectType, String objectId, Map<String, Object> detail, String ipHash) {
        AuditLogEntity e = new AuditLogEntity();
        e.setActorId(actorId);
        e.setActorRole(actorRole);
        e.setAction(action);
        e.setObjectType(objectType);
        e.setObjectId(objectId);
        e.setDetail(detail);
        e.setIpHash(ipHash);
        e.setCreatedAt(OffsetDateTime.now());
        try {
            auditLogMapper.insert(e);
        } catch (Exception ex) {
            // 审计失败不影响主流程（日志兜底）
            org.slf4j.LoggerFactory.getLogger(AuditService.class)
                    .warn("audit log insert failed action={}: {}", action, ex.getMessage());
        }
    }

    public record AuditPage(List<AuditLogEntity> list, long total) {}

    /** 分页查询；action / objectType 可空（不过滤）。COUNT 与 LIST 分开构建 wrapper（PG 不允许 COUNT 带 ORDER BY） */
    public AuditPage page(String action, String objectType, int pageNo, int pageSize) {
        LambdaQueryWrapper<AuditLogEntity> filter = new LambdaQueryWrapper<AuditLogEntity>()
                .eq(action != null && !action.isBlank(), AuditLogEntity::getAction, action)
                .eq(objectType != null && !objectType.isBlank(), AuditLogEntity::getObjectType, objectType);
        long total = auditLogMapper.selectCount(filter);
        int offset = Math.max(0, (pageNo - 1) * pageSize);
        LambdaQueryWrapper<AuditLogEntity> listWrapper = new LambdaQueryWrapper<AuditLogEntity>()
                .eq(action != null && !action.isBlank(), AuditLogEntity::getAction, action)
                .eq(objectType != null && !objectType.isBlank(), AuditLogEntity::getObjectType, objectType)
                .orderByDesc(AuditLogEntity::getCreatedAt)
                .last("LIMIT " + pageSize + " OFFSET " + offset);
        List<AuditLogEntity> list = auditLogMapper.selectList(listWrapper);
        return new AuditPage(list, total);
    }

    /** 最近 N 条（首页展示） */
    public List<AuditLogEntity> recent(int limit) {
        return auditLogMapper.selectList(new LambdaQueryWrapper<AuditLogEntity>()
                .orderByDesc(AuditLogEntity::getCreatedAt)
                .last("LIMIT " + limit));
    }
}
