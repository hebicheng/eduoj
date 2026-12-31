package com.eduoj.activity.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.activity.dto.ActivityListItemView;
import com.eduoj.activity.dto.ActivityRegistrationView;
import com.eduoj.activity.dto.ActivityView;
import com.eduoj.activity.entity.ActivityEntity;
import com.eduoj.activity.entity.ActivityRegistrationEntity;
import com.eduoj.activity.entity.ActivityRegistrationMemberEntity;
import com.eduoj.activity.mapper.ActivityMapper;
import com.eduoj.activity.mapper.ActivityRegistrationMapper;
import com.eduoj.activity.mapper.ActivityRegistrationMemberMapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.infra.notification.service.NotificationService;
import com.eduoj.user.entity.UserEntity;
import com.eduoj.user.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Slf4j
public class ActivityService {

    private static final Set<String> STATUSES = Set.of("draft", "published", "closed");
    private static final Set<String> VISIBILITIES = Set.of("public", "password", "private");
    private static final Set<String> MODES = Set.of("individual", "team");
    private static final Set<String> REG_STATUSES = Set.of("pending", "approved", "rejected", "cancelled");

    private final ActivityMapper activityMapper;
    private final ActivityRegistrationMapper registrationMapper;
    private final ActivityRegistrationMemberMapper memberMapper;
    private final NotificationService notificationService;
    private final UserMapper userMapper;

    /** 管理端分页结果 */
    public record ActivityPageResult(List<ActivityListItemView> items, long total, int pageNo, int pageSize,
                                     Map<String, Long> counts) {
    }

    /** 报名记录分页结果 */
    public record RegistrationPageResult(List<ActivityRegistrationView> items, long total, int pageNo, int pageSize,
                                         Map<String, Long> counts) {
    }

    // ───────── 管理端 ─────────

    public ActivityPageResult listAdmin(Long userId, boolean canManageAll, String status, String keyword, Integer pageNo, Integer pageSize) {
        LambdaQueryWrapper<ActivityEntity> q = new LambdaQueryWrapper<>();
        // 归属隔离：管理员仅见自己创建的活动；super（canManageAll）见全站
        if (!canManageAll) {
            q.eq(ActivityEntity::getCreatedBy, userId);
        }
        if (status != null && STATUSES.contains(status)) {
            q.eq(ActivityEntity::getStatus, status);
        }
        if (keyword != null && !keyword.isBlank()) {
            q.like(ActivityEntity::getTitle, keyword.trim());
        }
        long total = activityMapper.selectCount(q);
        int page = pageNo == null || pageNo < 1 ? 1 : pageNo;
        int size = pageSize == null || pageSize < 1 ? 20 : Math.min(pageSize, 200);
        q.orderByDesc(ActivityEntity::getUpdatedAt);
        q.last("LIMIT " + size + " OFFSET " + Math.max(0, (page - 1) * size));
        List<ActivityEntity> entities = activityMapper.selectList(q);
        // tab 计数与列表同口径：非全站管理员同样按归属过滤，避免计数泄露他人活动量
        LambdaQueryWrapper<ActivityEntity> base = canManageAll
                ? new LambdaQueryWrapper<>()
                : new LambdaQueryWrapper<ActivityEntity>().eq(ActivityEntity::getCreatedBy, userId);
        Map<String, Long> counts = new HashMap<>();
        counts.put("all", activityMapper.selectCount(base.clone()));
        counts.put("draft", activityMapper.selectCount(base.clone().eq(ActivityEntity::getStatus, "draft")));
        counts.put("published", activityMapper.selectCount(base.clone().eq(ActivityEntity::getStatus, "published")));
        counts.put("closed", activityMapper.selectCount(base.clone().eq(ActivityEntity::getStatus, "closed")));
        // 批量填充创建者姓名（realName/handle/username 兜底），供管理端归属展示
        Map<Long, String> creatorNames = loadCreatorNames(entities);
        List<ActivityListItemView> items = entities.stream()
                .map(e -> ActivityListItemView.from(e, countRegistrations(e.getId()), null,
                        e.getCreatedBy() == null ? null : creatorNames.get(e.getCreatedBy())))
                .toList();
        return new ActivityPageResult(items, total, page, size, counts);
    }

    public ActivityView getAdmin(Long userId, boolean canManageAll, String id) {
        ActivityEntity e = requireActivity(id);
        requireManage(userId, canManageAll, e);
        return ActivityView.from(e, countRegistrations(id), null, null, true);
    }

    @Transactional
    public ActivityView create(Long userId, Map<String, Object> payload) {
        if (userId == null) throw ApiException.unauthorized();
        ActivityEntity e = new ActivityEntity();
        e.setId(newId());
        e.setCreatedBy(userId);
        e.setStatus("draft");
        applyEditableFields(e, payload, true);
        validateWindow(e);
        activityMapper.insert(e);
        return ActivityView.from(e, 0, null, null, true);
    }

    @Transactional
    public ActivityView update(Long userId, boolean canManageAll, String id, Map<String, Object> payload) {
        ActivityEntity e = requireActivity(id);
        requireManage(userId, canManageAll, e);
        applyEditableFields(e, payload, false);
        validateWindow(e);
        activityMapper.updateById(e);
        return ActivityView.from(e, countRegistrations(id), null, null, true);
    }

    @Transactional
    public void delete(Long userId, boolean canManageAll, String id) {
        ActivityEntity e = requireActivity(id);
        requireManage(userId, canManageAll, e);
        activityMapper.deleteById(id);
    }

    @Transactional
    public ActivityView publish(Long userId, boolean canManageAll, String id) {
        ActivityEntity e = requireActivity(id);
        requireManage(userId, canManageAll, e);
        e.setStatus("published");
        activityMapper.updateById(e);
        return ActivityView.from(e, countRegistrations(id), null, null, true);
    }

    @Transactional
    public ActivityView close(Long userId, boolean canManageAll, String id) {
        ActivityEntity e = requireActivity(id);
        requireManage(userId, canManageAll, e);
        e.setStatus("closed");
        activityMapper.updateById(e);
        return ActivityView.from(e, countRegistrations(id), null, null, true);
    }

    public RegistrationPageResult listRegistrations(Long userId, boolean canManageAll, String activityId, String status, String keyword, Integer pageNo, Integer pageSize) {
        requireManage(userId, canManageAll, requireActivity(activityId));
        LambdaQueryWrapper<ActivityRegistrationEntity> q = new LambdaQueryWrapper<>();
        q.eq(ActivityRegistrationEntity::getActivityId, activityId);
        if (status != null && REG_STATUSES.contains(status)) {
            q.eq(ActivityRegistrationEntity::getStatus, status);
        }
        if (keyword != null && !keyword.isBlank()) {
            q.and(w -> w.like(ActivityRegistrationEntity::getTeamName, keyword.trim())
                    .or().like(ActivityRegistrationEntity::getFormData, keyword.trim()));
        }
        long total = registrationMapper.selectCount(q);
        int page = pageNo == null || pageNo < 1 ? 1 : pageNo;
        int size = pageSize == null || pageSize < 1 ? 20 : Math.min(pageSize, 200);
        q.orderByDesc(ActivityRegistrationEntity::getCreatedAt);
        q.last("LIMIT " + size + " OFFSET " + Math.max(0, (page - 1) * size));
        List<ActivityRegistrationEntity> regs = registrationMapper.selectList(q);
        List<ActivityRegistrationView> views = regs.stream().map(r -> buildRegistrationView(r)).toList();
        // tab 计数与列表同口径（按活动归属），不含 keyword，使搜索时计数保持稳定
        LambdaQueryWrapper<ActivityRegistrationEntity> base = new LambdaQueryWrapper<ActivityRegistrationEntity>().eq(ActivityRegistrationEntity::getActivityId, activityId);
        Map<String, Long> counts = new HashMap<>();
        counts.put("all", registrationMapper.selectCount(base.clone()));
        counts.put("pending", registrationMapper.selectCount(base.clone().eq(ActivityRegistrationEntity::getStatus, "pending")));
        counts.put("approved", registrationMapper.selectCount(base.clone().eq(ActivityRegistrationEntity::getStatus, "approved")));
        counts.put("rejected", registrationMapper.selectCount(base.clone().eq(ActivityRegistrationEntity::getStatus, "rejected")));
        counts.put("cancelled", registrationMapper.selectCount(base.clone().eq(ActivityRegistrationEntity::getStatus, "cancelled")));
        return new RegistrationPageResult(views, total, page, size, counts);
    }

    @Transactional
    public ActivityRegistrationView review(Long userId, boolean canManageAll, String regId, String status) {
        if (!REG_STATUSES.contains(status) || "pending".equals(status)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "非法的审核状态");
        }
        ActivityRegistrationEntity r = registrationMapper.selectById(regId);
        if (r == null) throw ApiException.notFound("报名记录不存在");
        // 审核归属校验：管理员只能审核自己创建的活动下的报名
        ActivityEntity act = activityMapper.selectById(r.getActivityId());
        if (act == null) throw ApiException.notFound("活动不存在");
        requireManage(userId, canManageAll, act);
        r.setStatus(status);
        r.setReviewedBy(userId);
        r.setReviewedAt(OffsetDateTime.now());
        registrationMapper.updateById(r);
        // 报名审核结果通知报名人（best-effort，不阻断审核主流程）
        try {
            String actTitle = act.getTitle() != null ? act.getTitle() : "";
            boolean pass = "approved".equals(status);
            String title = "《" + actTitle + "》报名" + (pass ? "已通过" : "未通过");
            String body = pass
                    ? "你的活动报名已通过审核，请关注活动时间准时参加。"
                    : "你的活动报名未通过审核，可联系主办方了解原因。";
            notificationService.notify(r.getUserId(), "activity", title, body,
                    "/activities/" + r.getActivityId(), "activity", r.getActivityId(), userId);
        } catch (Exception ex) {
            log.warn("activity review notify failed regId={} userId={}: {}", regId, r.getUserId(), ex.getMessage());
        }
        return buildRegistrationView(r);
    }

    // ───────── 用户端 ─────────

    /** 工作台横幅:已发布 + 开启横幅 + 在报名时间窗内,按权重排序 */
    public List<ActivityListItemView> listBanners() {
        OffsetDateTime now = OffsetDateTime.now();
        LambdaQueryWrapper<ActivityEntity> q = new LambdaQueryWrapper<>();
        q.eq(ActivityEntity::getStatus, "published")
                .eq(ActivityEntity::getBannerEnabled, true)
                .and(w -> w.isNull(ActivityEntity::getStartAt).or().le(ActivityEntity::getStartAt, now))
                .and(w -> w.isNull(ActivityEntity::getEndAt).or().gt(ActivityEntity::getEndAt, now))
                .in(ActivityEntity::getVisibility, "public", "password");
        q.orderByDesc(ActivityEntity::getBannerWeight).orderByDesc(ActivityEntity::getStartAt);
        return activityMapper.selectList(q).stream()
                .map(e -> ActivityListItemView.from(e, countRegistrations(e.getId()), ActivityListItemView.derivePhase(e, now)))
                .toList();
    }

    public ActivityPageResult listUser(Long userId, String phase, String keyword, boolean mine, Integer pageNo, Integer pageSize) {
        OffsetDateTime now = OffsetDateTime.now();
        LambdaQueryWrapper<ActivityEntity> q = new LambdaQueryWrapper<>();
        q.eq(ActivityEntity::getStatus, "published");
        // 匿名用户仅可见公开/口令活动,私有活动不外泄
        if (userId == null) {
            q.in(ActivityEntity::getVisibility, "public", "password");
        }
        if (keyword != null && !keyword.isBlank()) {
            q.like(ActivityEntity::getTitle, keyword.trim());
        }
        if (mine && userId == null) throw ApiException.unauthorized();
        if (mine) {
            List<String> ids = registrationMapper.selectList(
                            new LambdaQueryWrapper<ActivityRegistrationEntity>()
                                    .eq(ActivityRegistrationEntity::getUserId, userId)
                                    .ne(ActivityRegistrationEntity::getStatus, "cancelled")
                                    .select(ActivityRegistrationEntity::getActivityId))
                    .stream().map(ActivityRegistrationEntity::getActivityId).toList();
            if (ids.isEmpty()) {
                return new ActivityPageResult(List.of(), 0, pageNo == null ? 1 : pageNo, pageSize == null ? 20 : pageSize,
                        Map.of("open", 0L, "upcoming", 0L, "ended", 0L, "all", 0L));
            }
            q.in(ActivityEntity::getId, ids);
        }
        Map<String, Long> counts = phaseCounts(q.clone(), now);
        if (phase != null) applyPhaseCondition(q, phase, now);
        long total = activityMapper.selectCount(q);
        int page = pageNo == null || pageNo < 1 ? 1 : pageNo;
        int size = pageSize == null || pageSize < 1 ? 10 : Math.min(pageSize, 200);
        // 在分页前排序。时间来自服务端的 OffsetDateTime，分页参数均为有界整数。
        String at = "TIMESTAMPTZ '" + now + "'";
        q.last("ORDER BY CASE WHEN start_at > " + at + " THEN 1 WHEN end_at <= " + at
                + " THEN 2 ELSE 0 END, start_at DESC, created_at DESC, id LIMIT "
                + size + " OFFSET " + ((long) (page - 1) * size));
        List<ActivityEntity> entities = activityMapper.selectList(q);
        List<ActivityListItemView> items = new ArrayList<>(entities.stream()
                .map(e -> ActivityListItemView.from(e, countRegistrations(e.getId()), ActivityListItemView.derivePhase(e, now)))
                .toList());
        return new ActivityPageResult(items, total, page, size, counts);
    }

    public ActivityView getActivity(String id, Long userId) {
        ActivityEntity e = requireActivity(id);
        if (!"published".equals(e.getStatus())) {
            throw new ApiException(ErrorCode.FORBIDDEN, "活动未发布");
        }
        // 私有活动对匿名用户不可见(复用详情页 ResourceNotFound)
        if (userId == null && "private".equals(e.getVisibility())) {
            throw new ApiException(ErrorCode.NOT_FOUND, "活动不存在");
        }
        String myStatus = null;
        if (userId != null) {
            ActivityRegistrationEntity r = registrationMapper.selectOne(
                    new LambdaQueryWrapper<ActivityRegistrationEntity>()
                            .eq(ActivityRegistrationEntity::getActivityId, id)
                            .eq(ActivityRegistrationEntity::getUserId, userId));
            if (r != null && !"cancelled".equals(r.getStatus())) myStatus = r.getStatus();
        }
        return ActivityView.from(e, countRegistrations(id), ActivityListItemView.derivePhase(e, OffsetDateTime.now()), myStatus, false);
    }

    @Transactional
    public ActivityRegistrationView register(Long userId, String id, Map<String, Object> payload) {
        if (userId == null) throw ApiException.unauthorized();
        ActivityEntity e = activityMapper.selectOne(new LambdaQueryWrapper<ActivityEntity>()
                .eq(ActivityEntity::getId, id).last("FOR UPDATE"));
        if (e == null) throw ApiException.notFound("活动不存在");
        if (!"published".equals(e.getStatus())) throw new ApiException(ErrorCode.CONFLICT, "活动未发布,无法报名");
        // 口令可见性:服务端校验口令(不放前端),口令错误拦截报名
        if ("password".equals(e.getVisibility())) {
            Object pw = payload == null ? null : payload.get("password");
            if (pw == null || e.getPassword() == null || !String.valueOf(pw).equals(e.getPassword())) {
                throw new ApiException(ErrorCode.FORBIDDEN, "口令错误");
            }
        }
        OffsetDateTime now = OffsetDateTime.now();
        if (e.getStartAt() != null && now.isBefore(e.getStartAt())) throw new ApiException(ErrorCode.CONFLICT, "报名尚未开始");
        if (e.getEndAt() != null && !now.isBefore(e.getEndAt())) throw new ApiException(ErrorCode.CONFLICT, "报名已结束");
        // 一人一活动限一条(取消态允许重新报名:复用同一行以满足 activity_id+user_id 唯一约束)
        ActivityRegistrationEntity existing = registrationMapper.selectOne(
                new LambdaQueryWrapper<ActivityRegistrationEntity>()
                        .eq(ActivityRegistrationEntity::getActivityId, id)
                        .eq(ActivityRegistrationEntity::getUserId, userId));
        if (existing != null && !"cancelled".equals(existing.getStatus())) {
            throw new ApiException(ErrorCode.CONFLICT, "你已报名该活动");
        }
        // 名额(取消态不计入)
        if (e.getCapacity() != null) {
            long used = registrationMapper.selectCount(new LambdaQueryWrapper<ActivityRegistrationEntity>()
                    .eq(ActivityRegistrationEntity::getActivityId, id)
                    .ne(ActivityRegistrationEntity::getStatus, "cancelled"));
            if (used >= e.getCapacity()) throw new ApiException(ErrorCode.CONFLICT, "名额已满");
        }
        boolean team = "team".equals(e.getRegistrationMode());
        // 报名表单数据:剥离活动访问口令,避免口令随报名记录明文落库被管理端看到
        Map<String, Object> formData = payload == null ? new HashMap<>() : new HashMap<>(payload);
        formData.remove("password");
        // 剥离仅用于组装报名记录的结构字段,这些不应作为"报名人个人字段"落库
        formData.remove("teamFormData");
        formData.remove("members");
        formData.remove("teamName");
        // 队伍信息答案(组队模式整队填一次;个人模式忽略)
        Map<String, Object> teamFormData = (team && payload != null && payload.get("teamFormData") instanceof Map)
                ? new HashMap<>((Map<String, Object>) payload.get("teamFormData"))
                : new HashMap<>();
        String newStatus = Boolean.TRUE.equals(e.getRequireApproval()) ? "pending" : "approved";
        String teamName = null;
        int memberCount = 1;
        List<ActivityRegistrationMemberEntity> memberEntities = new ArrayList<>();
        if (team) {
            Object tn = payload == null ? null : payload.get("teamName");
            teamName = tn == null ? null : String.valueOf(tn);
            List<?> members = payload == null ? null : (List<?>) payload.get("members");
            if (members == null) members = List.of();
            int min = e.getTeamMin() == null ? 1 : e.getTeamMin();
            int max = e.getTeamMax() == null ? Integer.MAX_VALUE : e.getTeamMax();
            if (members.size() < min || members.size() > max) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "队伍人数需在 " + min + "~" + max + " 之间");
            }
            memberCount = members.size();
            for (int i = 0; i < members.size(); i++) {
                Object o = members.get(i);
                if (!(o instanceof Map)) continue;
                Map<?, ?> m = (Map<?, ?>) o;
                ActivityRegistrationMemberEntity mem = new ActivityRegistrationMemberEntity();
                mem.setId(newId());
                mem.setIdx(i);
                mem.setName(str(m.get("name"), "队员" + (i + 1)));
                mem.setStudentNo(str(m.get("studentNo"), null));
                mem.setPhone(str(m.get("phone"), null));
                mem.setSchool(str(m.get("school"), null));
                mem.setEmail(str(m.get("email"), null));
                mem.setExtra(extraMap(m));
                memberEntities.add(mem);
            }
        }
        ActivityRegistrationEntity reg;
        if (existing != null) {
            // 复用被取消的报名行(保留唯一约束 + 历史轨迹)
            reg = existing;
            reg.setStatus(newStatus);
            reg.setFormData(formData);
            reg.setTeamFormData(teamFormData);
            reg.setTeamName(teamName);
            reg.setMemberCount(memberCount);
            registrationMapper.updateById(reg);
            memberMapper.delete(new LambdaQueryWrapper<ActivityRegistrationMemberEntity>()
                    .eq(ActivityRegistrationMemberEntity::getRegistrationId, reg.getId()));
        } else {
            reg = new ActivityRegistrationEntity();
            reg.setId(newId());
            reg.setActivityId(id);
            reg.setUserId(userId);
            reg.setFormData(formData);
            reg.setTeamFormData(teamFormData);
            reg.setStatus(newStatus);
            reg.setTeamName(teamName);
            reg.setMemberCount(memberCount);
            registrationMapper.insert(reg);
        }
        for (ActivityRegistrationMemberEntity m : memberEntities) m.setRegistrationId(reg.getId());
        mememberBatch(memberEntities);
        return buildRegistrationView(reg);
    }

    @Transactional
    public boolean cancelRegistration(Long userId, String id) {
        if (userId == null) throw ApiException.unauthorized();
        ActivityRegistrationEntity r = registrationMapper.selectOne(
                new LambdaQueryWrapper<ActivityRegistrationEntity>()
                        .eq(ActivityRegistrationEntity::getActivityId, id)
                        .eq(ActivityRegistrationEntity::getUserId, userId));
        if (r == null) return false;
        r.setStatus("cancelled");
        registrationMapper.updateById(r);
        return true;
    }

    // ───────── 内部辅助 ─────────

    private ActivityEntity requireActivity(String id) {
        ActivityEntity e = activityMapper.selectById(id);
        if (e == null) throw ApiException.notFound("活动不存在");
        return e;
    }

    /** 管理端归属校验：全站管理（super）放行；否则仅活动创建者本人可管理（admin own 域） */
    private void requireManage(Long userId, boolean canManageAll, ActivityEntity e) {
        if (userId == null) throw ApiException.unauthorized();
        if (canManageAll) return;
        if (e.getCreatedBy() == null || !e.getCreatedBy().equals(userId)) {
            throw ApiException.forbidden("只能管理自己创建的活动");
        }
    }

    /** 批量加载创建者显示名（单次 IN 查避免 N+1）；realName → handle → username → 用户ID 兜底 */
    private Map<Long, String> loadCreatorNames(List<ActivityEntity> entities) {
        if (entities.isEmpty()) return Map.of();
        List<Long> ids = entities.stream().map(ActivityEntity::getCreatedBy)
                .filter(Objects::nonNull).distinct().toList();
        if (ids.isEmpty()) return Map.of();
        Map<Long, UserEntity> users = userMapper.selectBatchIds(ids).stream()
                .collect(java.util.stream.Collectors.toMap(UserEntity::getId, u -> u, (a, b) -> a));
        Map<Long, String> names = new HashMap<>();
        for (Long id : ids) {
            UserEntity u = users.get(id);
            if (u == null) continue;
            String name = u.getRealName();
            if (name == null || name.isBlank()) name = u.getHandle();
            if (name == null || name.isBlank()) name = u.getUsername();
            names.put(id, name == null || name.isBlank() ? "用户" + id : name);
        }
        return names;
    }

    private int countRegistrations(String activityId) {
        return Math.toIntExact(registrationMapper.selectCount(new LambdaQueryWrapper<ActivityRegistrationEntity>()
                .eq(ActivityRegistrationEntity::getActivityId, activityId)
                .ne(ActivityRegistrationEntity::getStatus, "cancelled")));
    }

    private ActivityRegistrationView buildRegistrationView(ActivityRegistrationEntity r) {
        List<ActivityRegistrationMemberEntity> members = memberMapper.selectList(
                new LambdaQueryWrapper<ActivityRegistrationMemberEntity>()
                        .eq(ActivityRegistrationMemberEntity::getRegistrationId, r.getId())
                        .orderByAsc(ActivityRegistrationMemberEntity::getIdx));
        return ActivityRegistrationView.from(r, members);
    }

    private Map<String, Long> phaseCounts(LambdaQueryWrapper<ActivityEntity> base, OffsetDateTime now) {
        Map<String, Long> counts = new HashMap<>();
        List<ActivityEntity> published = activityMapper.selectList(
                base.select(ActivityEntity::getStatus, ActivityEntity::getStartAt, ActivityEntity::getEndAt));
        long open = 0, upcoming = 0, ended = 0;
        for (ActivityEntity e : published) {
            String p = ActivityListItemView.derivePhase(e, now);
            if ("open".equals(p)) open++;
            else if ("upcoming".equals(p)) upcoming++;
            else ended++;
        }
        counts.put("open", open);
        counts.put("upcoming", upcoming);
        counts.put("ended", ended);
        counts.put("all", (long) published.size());
        return counts;
    }

    private void applyPhaseCondition(LambdaQueryWrapper<ActivityEntity> q, String phase, OffsetDateTime now) {
        switch (phase) {
            case "open" -> q.and(w -> w.isNull(ActivityEntity::getStartAt).or().le(ActivityEntity::getStartAt, now))
                    .and(w -> w.isNull(ActivityEntity::getEndAt).or().gt(ActivityEntity::getEndAt, now));
            case "upcoming" -> q.gt(ActivityEntity::getStartAt, now);
            case "ended" -> q.le(ActivityEntity::getEndAt, now);
            default -> { }
        }
    }

    private void applyEditableFields(ActivityEntity e, Map<String, Object> payload, boolean isCreate) {
        if (payload == null) return;
        setStr(payload, "title", v -> e.setTitle(v), isCreate);
        setStr(payload, "slug", v -> e.setSlug(v), false);
        setStr(payload, "tagline", v -> e.setTagline(v), false);
        setStr(payload, "description", v -> e.setDescription(v), false);
        setStr(payload, "coverKey", v -> e.setCoverKey(v), false);
        setStr(payload, "posterKey", v -> e.setPosterKey(v), false);
        setStr(payload, "category", v -> e.setCategory(v), false);
        setStr(payload, "location", v -> e.setLocation(v), false);
        setStr(payload, "organizer", v -> e.setOrganizer(v), false);
        if (payload.containsKey("visibility")) {
            String v = String.valueOf(payload.get("visibility"));
            if (!VISIBILITIES.contains(v)) throw new ApiException(ErrorCode.VALIDATION_FAILED, "非法可见性: " + v);
            e.setVisibility(v);
        }
        if (payload.containsKey("registrationMode")) {
            String v = String.valueOf(payload.get("registrationMode"));
            if (!MODES.contains(v)) throw new ApiException(ErrorCode.VALIDATION_FAILED, "非法报名形式: " + v);
            e.setRegistrationMode(v);
        }
        if (payload.containsKey("password")) {
            Object v = payload.get("password");
            e.setPassword(v == null ? null : String.valueOf(v));
        }
        setInt(payload, "teamMin", e::setTeamMin);
        setInt(payload, "teamMax", e::setTeamMax);
        setInt(payload, "capacity", e::setCapacity);
        setInt(payload, "bannerWeight", e::setBannerWeight);
        setBool(payload, "requireApproval", e::setRequireApproval);
        setBool(payload, "bannerEnabled", e::setBannerEnabled);
        if (payload.containsKey("formSchema")) {
            Object fs = payload.get("formSchema");
            if (fs instanceof List) {
                @SuppressWarnings("unchecked")
                List<Map<String, Object>> list = (List<Map<String, Object>>) fs;
                e.setFormSchema(list);
            } else {
                // 缺失/非数组/null 一律写空数组,避免落回列默认值 {} 导致读取反序列化失败
                e.setFormSchema(new ArrayList<>());
            }
        }
        if (payload.containsKey("teamFormSchema")) {
            Object fs = payload.get("teamFormSchema");
            if (fs instanceof List) {
                @SuppressWarnings("unchecked")
                List<Map<String, Object>> list = (List<Map<String, Object>>) fs;
                e.setTeamFormSchema(list);
            } else {
                e.setTeamFormSchema(new ArrayList<>());
            }
        }
        if (payload.containsKey("startAt")) e.setStartAt(parseTime(payload.get("startAt")));
        if (payload.containsKey("endAt")) e.setEndAt(parseTime(payload.get("endAt")));
        if (payload.containsKey("eventStartAt")) e.setEventStartAt(parseTime(payload.get("eventStartAt")));
        if (payload.containsKey("eventEndAt")) e.setEventEndAt(parseTime(payload.get("eventEndAt")));
    }

    private void validateWindow(ActivityEntity e) {
        if (e.getStartAt() == null || e.getEndAt() == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "报名开始/结束时间必填");
        }
        if (e.getStartAt().isAfter(e.getEndAt())) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "报名开始时间不能晚于结束时间");
        }
    }

    private void setStr(Map<String, Object> p, String key, java.util.function.Consumer<String> setter, boolean required) {
        if (!p.containsKey(key)) return;
        Object v = p.get(key);
        if (v == null) {
            if (required) throw new ApiException(ErrorCode.VALIDATION_FAILED, key + " 必填");
            setter.accept(null);
            return;
        }
        String s = String.valueOf(v).trim();
        if (required && s.isEmpty()) throw new ApiException(ErrorCode.VALIDATION_FAILED, key + " 必填");
        setter.accept(s);
    }

    private void setInt(Map<String, Object> p, String key, java.util.function.Consumer<Integer> setter) {
        if (!p.containsKey(key) || p.get(key) == null) return;
        try {
            setter.accept(Integer.parseInt(String.valueOf(p.get(key))));
        } catch (NumberFormatException ex) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, key + " 必须为整数");
        }
    }

    private void setBool(Map<String, Object> p, String key, java.util.function.Consumer<Boolean> setter) {
        if (!p.containsKey(key) || p.get(key) == null) return;
        Object v = p.get(key);
        setter.accept(Boolean.TRUE.equals(v) || "true".equalsIgnoreCase(String.valueOf(v)));
    }

    private OffsetDateTime parseTime(Object v) {
        if (v == null) return null;
        if (v instanceof OffsetDateTime o) return o;
        try {
            return OffsetDateTime.parse(String.valueOf(v));
        } catch (RuntimeException ex) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "时间格式错误(需 ISO-8601): " + v);
        }
    }

    private String str(Object v, String fallback) {
        return v == null ? fallback : String.valueOf(v);
    }

    private Map<String, Object> extraMap(Map<?, ?> m) {
        Map<String, Object> extra = new HashMap<>();
        for (Map.Entry<?, ?> en : m.entrySet()) {
            if (en.getKey() == null) continue;
            String k = String.valueOf(en.getKey());
            if (Set.of("name", "studentNo", "phone", "school", "email").contains(k)) continue;
            if (en.getValue() != null) extra.put(k, en.getValue());
        }
        return extra;
    }

    private String newId() {
        return UUID.randomUUID().toString().replace("-", "");
    }

    // 批量插入辅助:MyBatis-Plus 无 saveBatch 时逐条插入
    private List<ActivityRegistrationMemberEntity> mememberBatch(List<ActivityRegistrationMemberEntity> list) {
        for (ActivityRegistrationMemberEntity m : list) memberMapper.insert(m);
        return list;
    }
}
