package com.eduoj.app.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.common.security.Capability;
import com.eduoj.infra.storage.ImageFiles;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

@Slf4j
@RestController
@RequestMapping("/api/feedback")
public class FeedbackController {
    private final JdbcTemplate db;
    private final Path root;

    public FeedbackController(JdbcTemplate db, @Value("${storage.feedback-dir:./data/feedback}") Path root) {
        this.db = db;
        this.root = root;
    }

    public record Entry(long id, String username, String description, String status, String reply,
                        OffsetDateTime createdAt, int imageCount) {}
    public record Update(String status, String reply) {}
    private record Photo(String filename, String contentType) {}

    private static ApiException invalid(String message) {
        return new ApiException(ErrorCode.VALIDATION_FAILED, message);
    }

    private static boolean manager(AuthPrincipal me) {
        return me.can(Capability.SYSTEM_CONFIG_MANAGE);
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    public ApiResponse<Long> create(@AuthenticationPrincipal AuthPrincipal me,
            @RequestParam(defaultValue = "") String description,
            @RequestParam(required = false) List<MultipartFile> images) {
        description = description.strip();
        if (description.isEmpty() || description.length() > 2000) throw invalid("请填写 1 至 2000 字的问题描述");
        if (images == null) images = List.of();
        if (images.size() > 6) throw invalid("最多上传 6 张图片");
        for (MultipartFile image : images) {
            if (image.isEmpty() || image.getSize() > 5 * 1024 * 1024) throw invalid("图片不能为空，单张不超过 5 MB");
        }
        db.queryForObject("select id from users where id=? for update", Long.class, me.userId());
        if (db.queryForObject("select count(*) from feedback where user_id=? and created_at>now()-interval '1 hour'",
                Integer.class, me.userId()) >= 10) {
            throw new ApiException(ErrorCode.RATE_LIMITED, "每小时最多提交 10 次反馈，请稍后再试");
        }
        long id = db.queryForObject("insert into feedback(user_id,description) values (?,?) returning id",
                Long.class, me.userId(), description);
        List<Path> saved = new ArrayList<>();
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCompletion(int status) {
                if (status != STATUS_ROLLED_BACK) return;
                for (Path file : saved) {
                    try { Files.deleteIfExists(file); }
                    catch (IOException e) { log.warn("Could not remove rolled-back feedback attachment", e); }
                }
            }
        });
        for (int i = 0; i < images.size(); i++) {
            MultipartFile image = images.get(i);
            byte[] data;
            try { data = image.getBytes(); }
            catch (IOException e) { throw invalid("图片读取失败，请重新选择"); }
            String filename = UUID.randomUUID() + "." + ImageFiles.raster(data, image.getContentType());
            Path path = root.resolve(filename);
            ImageFiles.save(path, data, false);
            saved.add(path);
            db.update("insert into feedback_images(feedback_id,position,filename,content_type) values (?,?,?,?)",
                    id, i, filename, image.getContentType());
        }
        return ApiResponse.ok(id);
    }

    @GetMapping
    public ApiResponse<List<Entry>> list(@AuthenticationPrincipal AuthPrincipal me,
            @RequestParam(defaultValue = "false") boolean all, @RequestParam(defaultValue = "1") int page) {
        if (all && !manager(me)) throw ApiException.forbidden();
        if (page < 1) throw invalid("页码无效");
        int size = 10;
        long total = db.queryForObject("select count(*) from feedback where ? or user_id=?", Long.class, all, me.userId());
        var entries = db.query("""
                select f.id,u.username,f.description,f.status,f.reply,f.created_at,
                    (select count(*) from feedback_images i where i.feedback_id=f.id) as images
                from feedback f join users u on u.id=f.user_id
                where ? or f.user_id=? order by f.id desc limit ? offset ?
                """, (rs, n) -> new Entry(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4),
                    rs.getString(5), rs.getObject(6, OffsetDateTime.class), rs.getInt(7)),
                all, me.userId(), size, (page - 1L) * size);
        return ApiResponse.page(entries, new ApiResponse.PageInfo(page, size, total));
    }

    @GetMapping("/{id}/images/{index}")
    public ResponseEntity<FileSystemResource> image(@AuthenticationPrincipal AuthPrincipal me,
            @PathVariable long id, @PathVariable int index) {
        Photo photo = db.query("""
                select i.filename,i.content_type from feedback_images i join feedback f on f.id=i.feedback_id
                where i.feedback_id=? and i.position=? and (f.user_id=? or ?)
                """, (rs, n) -> new Photo(rs.getString(1), rs.getString(2)), id, index, me.userId(), manager(me))
                .stream().findFirst().orElseThrow(() -> ApiException.notFound("图片不存在"));
        var file = new FileSystemResource(root.resolve(photo.filename()));
        if (!file.isReadable()) throw ApiException.notFound("图片不存在");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType(photo.contentType())).body(file);
    }

    @PatchMapping("/{id}")
    public ApiResponse<Boolean> update(@AuthenticationPrincipal AuthPrincipal me, @PathVariable long id,
                                       @RequestBody Update change) {
        if (!manager(me)) throw ApiException.forbidden();
        if (change.status() == null || !Set.of("open", "processing", "resolved").contains(change.status())) {
            throw invalid("处理状态无效");
        }
        String reply = change.reply() == null ? "" : change.reply().strip();
        if (reply.length() > 2000) throw invalid("回复请控制在 2000 字以内");
        if (db.update("update feedback set status=?,reply=?,handled_by=?,updated_at=now() where id=?",
                change.status(), reply, me.userId(), id) == 0) throw ApiException.notFound("反馈不存在");
        return ApiResponse.okTrue();
    }
}
