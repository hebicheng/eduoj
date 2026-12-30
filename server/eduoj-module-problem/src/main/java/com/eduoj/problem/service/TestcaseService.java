package com.eduoj.problem.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.judge.service.JudgerClient;
import com.eduoj.problem.dto.TestcaseView;
import com.eduoj.problem.entity.ProblemEntity;
import com.eduoj.problem.entity.TestcaseEntity;
import com.eduoj.problem.mapper.ProblemMapper;
import com.eduoj.problem.mapper.TestcaseMapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * 测试数据（testcase 包）服务（01 §4.3，V4）。
 * <p>
 * 两步走：
 *   1. POST /api/testcases → upload：解 ZIP，找 *.in/*.out 对，生成 mate.json，
 *      调 JudgerClient 转发到 oj-judger，DB 登记一行 problem_testcase，返回 id。
 *   2. PATCH /api/problems/{id} 携带 testcaseId → bind：把 problem.testcase_id 指过来，
 *      同步 problem_testcase.bound_problem_id，旧的解绑。
 * <p>
 * 说明：真实 in/out 文件由 oj-judger 存，本表只留登记信息 + mate.json 备份。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TestcaseService {

    private final TestcaseMapper testcaseMapper;
    private final ProblemMapper problemMapper;
    private final JudgerClient judgerClient;
    private final ObjectMapper objectMapper;
    private final ContestProblemScoreSyncService contestProblemScoreSyncService;

    private static final DateTimeFormatter DF = DateTimeFormatter.ofPattern("yyyyMMdd");
    /** 测试数据文件持久目录 */
    private static final Path TESTCASE_DATA_DIR =
            Path.of(System.getProperty("user.home"), ".eduoj", "testcase");
    /** 单个 ZIP 上限（宽松点，让 oj-judger 那边的 256MB 兜底） */
    private static final long MAX_ZIP_BYTES = 128L * 1024 * 1024;
    /** 单文件上限（防 zip bomb） */
    private static final long MAX_ENTRY_BYTES = 32L * 1024 * 1024;

    /** 上传测试数据：解 ZIP → 生成 mate.json → 转发 oj-judger → 登记 DB。返回视图。 */
    public TestcaseView upload(Long userId, MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "请上传测试数据 ZIP 包");
        }
        String name = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase();
        if (!name.endsWith(".zip")) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "仅支持 .zip 格式的测试数据包");
        }
        if (file.getSize() > MAX_ZIP_BYTES) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "ZIP 大小超过 128MB");
        }

        byte[] zipBytes;
        try {
            zipBytes = file.getBytes();
        } catch (IOException e) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "读取上传文件失败");
        }

        Extracted ext = extractInOutPairs(zipBytes);
        if (ext.pairs.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED,
                    "ZIP 中未找到成对的 .in / .out 文件（同名字前缀，如 1.in / 1.out）");
        }

        String id = nextId();
        Map<String, Object> mate = buildMate(ext.pairs);

        // 原始文件留磁盘副本（同步判题机时回读用）
        saveFilesToDisk(id, ext.files);

        // P0：先不入判题机，等首次提交时懒加载同步
        boolean synced = syncToJudgerIfPossible(id, mate, ext.files);

        TestcaseEntity e = new TestcaseEntity();
        e.setId(id);
        e.setUploadedBy(userId);
        e.setCaseCount(ext.pairs.size());
        e.setTotalBytes(ext.totalBytes);
        e.setMateJson(mate);
        e.setBoundProblemId(null);
        e.setSyncedAt(synced ? OffsetDateTime.now() : null);
        e.setUploadedAt(OffsetDateTime.now());
        testcaseMapper.insert(e);

        log.info("testcase uploaded id={} cases={} bytes={} by={}",
                id, ext.pairs.size(), ext.totalBytes, userId);
        return TestcaseView.from(e);
    }

    /**
     * 仅供 dev 种子题使用：当公开程序题没有 testcaseId 时，用样例生成最小 testcase 包并绑定。
     * 正式题目仍应走“上传 ZIP → 绑定 testcaseId”的标准流程。
     */
    public String ensureSeedTestcaseForProblem(ProblemEntity problem, Long userId) {
        if (problem == null || problem.getId() == null) return null;
        if ("blank".equals(problem.getType())) return problem.getTestcaseId();
        if (problem.getTestcaseId() != null && !problem.getTestcaseId().isBlank()) return problem.getTestcaseId();

        List<SampleCaseData> cases = collectSampleCases(problem);
        if (cases.isEmpty()) return null;

        String id = "TC-SEED-P" + problem.getId();
        Map<String, byte[]> files = new LinkedHashMap<>();
        List<Pair> pairs = new ArrayList<>();
        long totalBytes = 0;
        for (int i = 0; i < cases.size(); i++) {
            int index = i + 1;
            String inName = index + ".in";
            String outName = index + ".out";
            byte[] inBytes = cases.get(i).input().getBytes(StandardCharsets.UTF_8);
            byte[] outBytes = cases.get(i).output().getBytes(StandardCharsets.UTF_8);
            files.put(inName, inBytes);
            files.put(outName, outBytes);
            totalBytes += inBytes.length + outBytes.length;
            pairs.add(new Pair(index, inName, outName, "sample-" + index));
        }

        Map<String, Object> mate = buildMate(pairs);
        saveFilesToDisk(id, files);
        boolean synced = syncToJudgerIfPossible(id, mate, files);

        TestcaseEntity entity = testcaseMapper.selectById(id);
        if (entity == null) {
            entity = new TestcaseEntity();
            entity.setId(id);
            entity.setUploadedBy(userId);
            entity.setUploadedAt(OffsetDateTime.now());
            testcaseMapper.insert(entity);
        }
        entity.setCaseCount(pairs.size());
        entity.setTotalBytes(totalBytes);
        entity.setMateJson(mate);
        entity.setBoundProblemId(problem.getId());
        entity.setSyncedAt(synced ? OffsetDateTime.now() : null);
        testcaseMapper.updateById(entity);

        problem.setTestcaseId(id);
        problemMapper.updateById(problem);
        log.info("seed testcase ensured tcId={} problemId={} cases={}", id, problem.getId(), pairs.size());
        return id;
    }

    /**
     * 确保测试数据已同步到判题机（仅首次上传时调用）。
     * 后续配置修改（isSample/score）只改 DB，由 SubmissionService 返回结果时从 DB 取 mate_json 补充。
     */
    public String ensureSynced(String id) {
        TestcaseEntity e = testcaseMapper.selectById(id);
        if (e == null) throw ApiException.notFound("测试数据不存在");
        if (e.getSyncedAt() != null) return id;

        syncFromDisk(e);
        return id;
    }

    /**
     * 判题前强制重传测试数据。用于 oj-judger 404 时修复“DB 认为已同步，
     * 但远端测试数据被清理/换节点后不存在”的漂移。
     */
    public String resync(String id) {
        TestcaseEntity e = testcaseMapper.selectById(id);
        if (e == null) throw ApiException.notFound("测试数据不存在");
        syncFromDisk(e);
        return id;
    }

    // 从磁盘回读文件，上传到 oj-judger。失败不抛出，调用方后续判题会得到明确错误。
    private void syncFromDisk(TestcaseEntity e) {
        String id = e.getId();
        Path dir = TESTCASE_DATA_DIR.resolve(id);
        if (!Files.isDirectory(dir)) {
            log.warn("testcase {} files missing from disk, cannot sync", id);
            return;
        }
        Map<String, byte[]> files = new LinkedHashMap<>();
        try (var stream = Files.list(dir)) {
            for (var f : stream.toList()) {
                if (Files.isRegularFile(f) && !f.getFileName().toString().equals("mate.json")) {
                    files.put(f.getFileName().toString(), Files.readAllBytes(f));
                }
            }
        } catch (IOException ioe) {
            log.error("read disk files failed for {}: {}", id, ioe.getMessage());
            return;
        }
        if (files.isEmpty()) return;

        try {
            byte[] mateJson = objectMapper.writeValueAsBytes(e.getMateJson());
            judgerClient.uploadTestcase(id, mateJson, files);
            // 上传期间题目可能换包或修改分值，只确认相同版本的元数据。
            testcaseMapper.update(null, new LambdaUpdateWrapper<TestcaseEntity>()
                    .eq(TestcaseEntity::getId, id)
                    .apply("mate_json = CAST({0} AS jsonb)", new String(mateJson, java.nio.charset.StandardCharsets.UTF_8))
                    .set(TestcaseEntity::getSyncedAt, OffsetDateTime.now()));
            log.info("testcase {} synced to judger ({} files)", id, files.size());
        } catch (Exception ex) {
            log.warn("sync to judger failed for {}: {} (will retry next submit)", id, ex.getMessage());
        }
    }

    /** 上传时尝试同步判题机；成功返回 true，失败不抛异常（异步/手动重试） */
    private boolean syncToJudgerIfPossible(String id, Map<String, Object> mate,
                                            Map<String, byte[]> files) {
        try {
            byte[] mateJson = objectMapper.writeValueAsBytes(mate);
            judgerClient.uploadTestcase(id, mateJson, files);
            log.info("testcase {} synced to judger at upload time", id);
            return true;
        } catch (Exception ex) {
            log.warn("testcase {} not synced to judger (will retry on first submit): {}",
                    id, ex.getMessage());
            return false;
        }
    }

    /** 查看测试数据元数据（含条目列表）。 */
    public TestcaseView get(String id) {
        TestcaseEntity e = testcaseMapper.selectById(id);
        if (e == null) throw ApiException.notFound("测试数据不存在");
        return TestcaseView.from(e);
    }

    @Transactional
    public TestcaseView updateConfig(Long userId, boolean canManageAll, String id, Map<String, Object> config) {
        // 和题目编辑保持先锁题目、再锁测试包的顺序。副本可能是唯一引用且没有 bound_problem_id。
        var refs = problemMapper.selectList(new LambdaQueryWrapper<ProblemEntity>()
                .eq(ProblemEntity::getTestcaseId, id).orderByAsc(ProblemEntity::getId).last("FOR UPDATE"));
        EntryEdit edit = editEntries(userId, canManageAll, id, config);
        if (edit.changed()) {
            for (ProblemEntity ref : refs) {
                problemMapper.update(null, new LambdaUpdateWrapper<ProblemEntity>()
                        .eq(ProblemEntity::getId, ref.getId()).setSql("testcase_version = testcase_version + 1"));
                contestProblemScoreSyncService.syncByProblemId(ref.getId());
            }
        }
        return edit.view();
    }

    record EntryEdit(TestcaseView view, boolean changed) {}

    @SuppressWarnings("unchecked")
    EntryEdit editEntries(Long userId, boolean canManageAll, String id, Map<String, Object> config) {
        TestcaseEntity e = lockTestcase(id);
        if (e == null) throw ApiException.notFound("测试数据不存在");
        // 上传者可改；题目管理（超管/管理员）同样可改（与 delete 权限模型一致，供编辑他人题目题面时联动保存）
        if (!canManageAll && (e.getUploadedBy() == null || !e.getUploadedBy().equals(userId))) {
            throw ApiException.forbidden("只能修改自己上传的测试数据");
        }

        Map<String, Object> mate = e.getMateJson();
        if (mate == null) mate = new LinkedHashMap<>();

        // checker 不再写入 mate.json — 它是 problem 级运行时参数，由后端透传判题机

        if (problemMapper.selectCount(new LambdaQueryWrapper<ProblemEntity>()
                .eq(ProblemEntity::getTestcaseId, id)) > 1) {
            throw ApiException.conflict("测试数据被多个题目共用，请重新上传后单独调整分值或样例");
        }
        var before = objectMapper.valueToTree(mate);
        // 更新 testcases 条目配置（isSample ↔ hidden, score）
        if (config.get("entries") instanceof List<?> entries) {
            List<Map<String, Object>> tcs = (List<Map<String, Object>>) mate.get("testcases");
            if (tcs == null && !entries.isEmpty()) throw ApiException.conflict("测试点不存在，请重新加载");
            if (tcs != null) {
                for (Object ent : entries) {
                    if (!(ent instanceof Map<?, ?> em) || !(em.get("index") instanceof Integer idx)
                            || (em.containsKey("isSample") && !(em.get("isSample") instanceof Boolean))
                            || (em.containsKey("score") && (!(em.get("score") instanceof Integer score) || score < 0))) {
                        throw new ApiException(ErrorCode.VALIDATION_FAILED, "测试点编号或分值无效");
                    }
                    boolean matched = false;
                    for (Map<String, Object> tc : tcs) {
                        if (tc.get("index") instanceof Number n && n.intValue() == idx) {
                            matched = true;
                            if (em.containsKey("isSample")) {
                                tc.put("hidden", !Boolean.TRUE.equals(em.get("isSample")));
                            }
                            if (em.containsKey("score")) {
                                tc.put("score", ((Number) em.get("score")).intValue());
                            }
                            break;
                        }
                    }
                    if (!matched) throw ApiException.conflict("测试点不存在，请重新加载");
                }
            }
        }

        if (before.equals(objectMapper.valueToTree(mate))) return new EntryEdit(TestcaseView.from(e), false);
        e.setSyncedAt(null);
        e.setMateJson(mate);
        e.setCaseCount(((List<?>) mate.getOrDefault("testcases", List.of())).size());
        // updateById 跳过 null 字段——config 变更时我们手动把 synced_at 置 null
        testcaseMapper.updateById(e);
        // 再单独清 synced_at（updateById 不写 null）
        testcaseMapper.update(null,
                new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<TestcaseEntity>()
                        .eq(TestcaseEntity::getId, id)
                        .set(TestcaseEntity::getSyncedAt, null));
        return new EntryEdit(TestcaseView.from(e), true);
    }

    /** 删除测试数据：oj-judger + DB。若已绑定，也把 problem.testcase_id 清 null。 */
    @Transactional
    public boolean delete(Long userId, boolean canManageAll, String id) {
        TestcaseEntity e = lockTestcase(id);
        if (e == null) return false;
        if (!canManageAll && (e.getUploadedBy() == null || !e.getUploadedBy().equals(userId))) {
            throw ApiException.forbidden("只能删除自己上传的测试数据");
        }
        if (problemMapper.selectCount(new LambdaQueryWrapper<ProblemEntity>()
                .eq(ProblemEntity::getTestcaseId, id)) > 0) {
            throw ApiException.conflict("测试数据仍被题目引用，请先更换或解绑");
        }
        try {
            judgerClient.deleteTestcase(id);
        } catch (Exception ex) {
            log.warn("delete from oj-judger failed tcId={}: {}", id, ex.getMessage());
        }
        testcaseMapper.deleteById(id);
        return true;
    }

    /** 下载测试样例包（全部 .in/.out + mate.json）。权限：上传者本人 / 绑定题目 owner / 全域。 */
    public DownloadZip downloadZip(Long userId, boolean canManageAll, String id) {
        TestcaseEntity e = testcaseMapper.selectById(id);
        if (e == null) throw ApiException.notFound("测试数据不存在");
        boolean uploader = e.getUploadedBy() != null && e.getUploadedBy().equals(userId);
        boolean ownerOfBound = false;
        if (!canManageAll && !uploader && e.getBoundProblemId() != null) {
            ProblemEntity bound = problemMapper.selectById(e.getBoundProblemId());
            ownerOfBound = bound != null && bound.getOwnerId() != null && bound.getOwnerId().equals(userId);
        }
        if (!canManageAll && !uploader && !ownerOfBound) {
            throw ApiException.forbidden("无权下载该测试数据");
        }
        Path dir = TESTCASE_DATA_DIR.resolve(id);
        if (!Files.isDirectory(dir)) {
            throw ApiException.notFound("样例文件缺失，请重新上传");
        }
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            try (java.util.zip.ZipOutputStream zos = new java.util.zip.ZipOutputStream(bos)) {
                try (var walk = Files.list(dir)) {
                    for (Path f : walk.sorted().toList()) {
                        if (Files.isDirectory(f)) continue;
                        zos.putNextEntry(new ZipEntry(f.getFileName().toString()));
                        zos.write(Files.readAllBytes(f));
                        zos.closeEntry();
                    }
                }
                Map<String, Object> mate = new LinkedHashMap<>();
                if (e.getMateJson() != null) mate.putAll(e.getMateJson());
                mate.put("testcaseId", id);
                mate.put("exportedAt", OffsetDateTime.now().toString());
                zos.putNextEntry(new ZipEntry("mate.json"));
                zos.write(objectMapper.writeValueAsBytes(mate));
                zos.closeEntry();
            }
            return new DownloadZip(id + ".zip", bos.toByteArray());
        } catch (IOException e2) {
            throw new ApiException(ErrorCode.INTERNAL_ERROR, "打包测试样例失败: " + e2.getMessage());
        }
    }

    /**
     * 未使用的样例列表：以 problems.testcase_id 引用关系为唯一标准——
     * 不被任何题目引用的样例即为未使用（含从未绑定、原题目已删除、复制题共享等一切情况）。
     * 不依赖 testcases.bound_problem_id（复制题共享样例时该字段只记一个题目，会误判）。
     */
    public List<TestcaseEntity> listUnused() {
        return testcaseMapper.selectList(
                new LambdaQueryWrapper<TestcaseEntity>()
                        .notInSql(TestcaseEntity::getId,
                                "SELECT testcase_id FROM problems WHERE testcase_id IS NOT NULL AND testcase_id <> ''")
                        .orderByDesc(TestcaseEntity::getUploadedAt));
    }

    /** 批量清理未使用样例：逐个重查（未绑定或孤儿）再删，防误删刚被绑定的包。 */
    @Transactional
    public Map<String, Object> cleanup(Long userId, boolean canManageAll, List<String> ids) {
        if (!canManageAll) throw ApiException.forbidden("仅超管可清理测试样例");
        int deleted = 0;
        List<String> skipped = new ArrayList<>();
        for (String id : ids) {
            TestcaseEntity e = lockTestcase(id);
            if (e == null) continue;
            Long refs = problemMapper.selectCount(new LambdaQueryWrapper<ProblemEntity>()
                    .eq(ProblemEntity::getTestcaseId, id));
            if (refs != null && refs > 0) {
                skipped.add(id); // 刚被题目引用（竞态），跳过
                continue;
            }
            if (delete(userId, true, id)) deleted++;
        }
        return Map.of("deleted", deleted, "skipped", skipped);
    }

    /** 题目删除时解绑其测试数据（bound_problem_id 置 null），避免产生指向已删题目的孤儿。 */
    public void unbindProblem(String testcaseId, Integer problemId) {
        if (testcaseId == null || testcaseId.isBlank()) return;
        testcaseMapper.update(null, new LambdaUpdateWrapper<TestcaseEntity>()
                .eq(TestcaseEntity::getId, testcaseId).eq(TestcaseEntity::getBoundProblemId, problemId)
                .set(TestcaseEntity::getBoundProblemId, null));
    }

    private TestcaseEntity lockTestcase(String id) {
        return testcaseMapper.selectOne(new LambdaQueryWrapper<TestcaseEntity>()
                .eq(TestcaseEntity::getId, id).last("FOR UPDATE"));
    }

    public record DownloadZip(String fileName, byte[] bytes) {}

    /**
     * 把 testcase 绑到 problem 上：
     *   - newTcId 为 null：解绑（把老的 bound_problem_id 清）
     *   - newTcId 非 null：校验存在 + 未被别的题占用；解绑老的 → 绑定新的
     * ProblemService.update() 调用；调用方负责改 problem.testcase_id 字段。
     */
    @Transactional
    public void bind(Integer problemId, String newTcId, Long userId) {
        ProblemEntity problem = problemMapper.selectById(problemId);
        if (problem == null) throw ApiException.notFound("题目不存在");
        String oldTcId = problem.getTestcaseId();
        if (Objects.equals(oldTcId, newTcId)) return; // no-op

        unbindProblem(oldTcId, problemId);
        if (newTcId == null) return;
        TestcaseEntity nu = lockTestcase(newTcId);
        if (nu == null) throw ApiException.notFound("测试数据不存在");
        if (problemMapper.selectCount(new LambdaQueryWrapper<ProblemEntity>()
                .eq(ProblemEntity::getTestcaseId, newTcId).ne(ProblemEntity::getId, problemId)) > 0) {
            throw ApiException.conflict("测试数据仍被其他题目引用，请重新上传一份");
        }
        if (nu.getBoundProblemId() != null && !nu.getBoundProblemId().equals(problemId)) {
            throw new ApiException(ErrorCode.CONFLICT,
                    "该测试数据已绑定题目 " + nu.getBoundProblemId() + "，请重新上传一份");
        }
        nu.setBoundProblemId(problemId);
        testcaseMapper.updateById(nu);
    }

    // ── 内部：ZIP 解析 ──

    /** 从 ZIP 里挑出 *.in / *.out 成对文件；只按文件名（basename）匹配，忽略目录。 */
    private Extracted extractInOutPairs(byte[] zipBytes) {
        // 自然序：数字段按数值比（1 < 2 < 10 < 27），否则 TreeMap 字典序会把 10~27 排到 2 前面，
        // 导致重编号后判题机报的 case 号与原始文件名错位
        Map<String, byte[]> ins = new TreeMap<>(TestcaseService::compareNatural);
        Map<String, byte[]> outs = new TreeMap<>(TestcaseService::compareNatural);
        long total = 0;
        List<String> skipped = new ArrayList<>();

        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                if (entry.isDirectory()) continue;
                String fullName = entry.getName();
                String base = basename(fullName);
                // 跳过 macOS 资源分叉和隐藏文件（.DS_Store, ._xxx 等）
                if (base.isEmpty() || base.startsWith("._") || base.startsWith(".DS_Store")) continue;
                // 跳过 __MACOSX 目录下的任何文件
                if (fullName.contains("__MACOSX")) continue;
                String lower = base.toLowerCase();
                boolean isIn = lower.endsWith(".in") || lower.endsWith(".input");
                boolean isOut = lower.endsWith(".out") || lower.endsWith(".output");
                if (!isIn && !isOut) {
                    skipped.add(fullName);
                    continue;
                }
                byte[] data = readEntry(zis);
                if (data.length > MAX_ENTRY_BYTES) {
                    throw new ApiException(ErrorCode.VALIDATION_FAILED,
                            "文件 " + base + " 超过 32MB 上限");
                }
                total += data.length;
                // 按最后一个 . 拆分，得到无扩展名的 key（1.in→1, 1.out→1）
                int dot = base.lastIndexOf('.');
                String key = dot > 0 ? base.substring(0, dot) : base;
                if (isIn) ins.put(key, data);
                else outs.put(key, data);
            }
        } catch (IOException ioe) {
            log.error("ZIP extract error", ioe);
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "ZIP 解压失败：" + ioe.getMessage());
        }

        log.info("ZIP scan: .in keys={} .out keys={} skipped={}",
                ins.keySet(), outs.keySet(), skipped);

        // 找配对
        List<Pair> pairs = new ArrayList<>();
        Map<String, byte[]> files = new LinkedHashMap<>();
        int idx = 0;
        List<String> orphans = new ArrayList<>();
        for (Map.Entry<String, byte[]> e : ins.entrySet()) {
            String key = e.getKey();
            byte[] outData = outs.get(key);
            if (outData == null) {
                orphans.add(key + ".in");
                continue;
            }
            idx++;
            String inName = idx + ".in";
            String outName = idx + ".out";
            files.put(inName, e.getValue());
            files.put(outName, outData);
            pairs.add(new Pair(idx, inName, outName, key));
        }
        // 检查只剩 .out 没有 .in 的孤立文件
        for (String key : outs.keySet()) {
            if (!ins.containsKey(key)) orphans.add(key + ".out");
        }

        if (pairs.isEmpty()) {
            String detail = "ins=" + ins.keySet() + " outs=" + outs.keySet();
            if (!orphans.isEmpty()) detail += " orphans=" + orphans;
            if (!skipped.isEmpty()) detail += " skipped=" + skipped;
            throw new ApiException(ErrorCode.VALIDATION_FAILED,
                    "ZIP 中未找到成对的 .in / .out 文件。" + detail);
        }
        return new Extracted(pairs, files, total);
    }

    private byte[] readEntry(ZipInputStream zis) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] tmp = new byte[8192];
        int n;
        while ((n = zis.read(tmp)) > 0) buf.write(tmp, 0, n);
        return buf.toByteArray();
    }

    private String basename(String path) {
        int slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
        return slash < 0 ? path : path.substring(slash + 1);
    }

    /**
     * 自然序比较：按数字/非数字段切分，数字段比数值（不足位补零等价），非数字段按字典序。
     * 数值相同时再比原文（"01" 与 "1" 都保留、顺序稳定），保证比较器全序、TreeMap key 不合并。
     */
    static int compareNatural(String a, String b) {
        int i = 0, j = 0;
        while (i < a.length() && j < b.length()) {
            char ca = a.charAt(i), cb = b.charAt(j);
            if (Character.isDigit(ca) && Character.isDigit(cb)) {
                int si = i, sj = j;
                while (i < a.length() && Character.isDigit(a.charAt(i))) i++;
                while (j < b.length() && Character.isDigit(b.charAt(j))) j++;
                int cmp = compareNumeric(a.substring(si, i), b.substring(sj, j));
                if (cmp != 0) return cmp;
            } else if (ca != cb) {
                return ca - cb;
            } else {
                i++;
                j++;
            }
        }
        return Integer.compare(a.length() - i, b.length() - j);
    }

    /** 等值数值比较：去掉前导零后先比长度再比内容；全零视为相等时回退原文字典序 */
    private static int compareNumeric(String a, String b) {
        int za = 0, zb = 0;
        while (za < a.length() - 1 && a.charAt(za) == '0') za++;
        while (zb < b.length() - 1 && b.charAt(zb) == '0') zb++;
        String sa = a.substring(za), sb = b.substring(zb);
        int cmp = Integer.compare(sa.length(), sb.length());
        if (cmp != 0) return cmp;
        cmp = sa.compareTo(sb);
        if (cmp != 0) return cmp;
        return a.compareTo(b); // 数值相等（如 "01" vs "1"）：原文兜底，保持 key 互异
    }

    /**
     * 新上传的 testcase 默认单点分值：总分 100 等分，余数均分给前几个 case。
     * 教师可后续通过 TestcaseService.updateConfig(entries=[{index, score}]) 自定义单点分值。
     */
    private Map<String, Object> buildMate(List<Pair> pairs) {
        List<Map<String, Object>> tcs = new ArrayList<>();
        int n = pairs.size();
        int base = n > 0 ? 100 / n : 100;
        int remainder = n > 0 ? 100 - base * n : 0; // 前 remainder 个点多 1 分
        int order = 0;
        for (Pair p : pairs) {
            Map<String, Object> tc = new LinkedHashMap<>();
            tc.put("index", p.index);
            tc.put("inputFile", p.inName);
            tc.put("outputFile", p.outName);
            tc.put("hidden", p.index != 1);
            tc.put("score", base + (order < remainder ? 1 : 0));
            tcs.add(tc);
            order++;
        }
        Map<String, Object> mate = new LinkedHashMap<>();
        mate.put("version", 1);
        // 标记为自然序，供存量迁移脚本识别：无此标记的 N>=10 包是旧字典序产物，需要重排
        mate.put("order", "natural");
        mate.put("testcases", tcs);
        // checker 节点移除 — mate.json 只保留 testcase 清单，checker 由接口传入
        return mate;
    }

    /** 把原始文件写到 tmp/eduoj-testcase/{tcId}/ 下，供 config 修改时回读 */
    private void saveFilesToDisk(String id, Map<String, byte[]> files) {
        try {
            Path dir = TESTCASE_DATA_DIR.resolve(id);
            Files.createDirectories(dir);
            for (var entry : files.entrySet()) {
                Files.write(dir.resolve(entry.getKey()), entry.getValue());
            }
        } catch (IOException e) {
            log.warn("Failed to save testcase files to disk for {}: {}", id, e.getMessage());
        }
    }

    private String nextId() {
        String prefix = "TC-" + OffsetDateTime.now().format(DF) + "-";
        String rand = Long.toString(System.nanoTime() % 0x1000000L, 36);
        while (rand.length() < 6) rand = "0" + rand;
        return prefix + rand;
    }

    private List<SampleCaseData> collectSampleCases(ProblemEntity problem) {
        List<SampleCaseData> cases = new ArrayList<>();
        if (problem.getSamples() != null) {
            for (Map<String, Object> sample : problem.getSamples()) {
                String input = sample.get("input") == null ? "" : String.valueOf(sample.get("input"));
                String output = sample.get("output") == null ? "" : String.valueOf(sample.get("output"));
                if (!input.isBlank() || !output.isBlank()) {
                    cases.add(new SampleCaseData(input, output));
                }
            }
        }
        if (!cases.isEmpty()) return cases;

        String input = problem.getSampleInput() == null ? "" : problem.getSampleInput();
        String output = problem.getSampleOutput() == null ? "" : problem.getSampleOutput();
        if (!input.isBlank() || !output.isBlank()) {
            cases.add(new SampleCaseData(input, output));
        }
        return cases;
    }

    // ── 内部记录 ──

    private record SampleCaseData(String input, String output) {}
    private record Pair(int index, String inName, String outName, String originalKey) {}

    private record Extracted(List<Pair> pairs, Map<String, byte[]> files, long totalBytes) {}
}
