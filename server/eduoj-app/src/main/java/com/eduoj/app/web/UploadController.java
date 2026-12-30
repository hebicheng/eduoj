package com.eduoj.app.web;

import com.eduoj.common.api.ApiResponse;
import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.eduoj.common.security.AuthPrincipal;
import com.eduoj.infra.storage.ImageStorage;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.Map;

/**
 * 通用图片上传：
 * POST /api/files/upload?biz=editor|course-cover|avatar —— 登录后可传，返回 { url }。
 * 富文本图片（editor）、课程封面（course-cover）、头像（avatar）共用，按 biz 分目录。
 */
@RestController
@RequestMapping("/api/files")
@RequiredArgsConstructor
public class UploadController {

    private final ImageStorage storageService;

    @PostMapping("/upload")
    public ApiResponse<Map<String, String>> upload(@AuthenticationPrincipal AuthPrincipal me,
                                                   @RequestParam("file") MultipartFile file,
                                                   @RequestParam(value = "biz", defaultValue = "editor") String biz) {
        if (me == null) throw ApiException.unauthorized();
        if ("site-assets".equals(biz) && !me.can(com.eduoj.common.security.Capability.SYSTEM_CONFIG_MANAGE)) {
            throw ApiException.forbidden();
        }
        if (file == null || file.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "请选择要上传的文件");
        }
        if (file.getSize() > 10 * 1024 * 1024) throw new ApiException(ErrorCode.VALIDATION_FAILED, "图片不能超过 10 MB");
        try {
            String url = storageService.upload(file.getBytes(), file.getContentType(), biz);
            return ApiResponse.ok(Map.of("url", url));
        } catch (IOException e) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "文件读取失败，请重试");
        }
    }
}
