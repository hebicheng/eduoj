package com.eduoj.infra.storage;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import lombok.extern.slf4j.Slf4j;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HexFormat;
import java.util.Map;

@Slf4j
public final class ImageFiles {
    private ImageFiles() {}

    private static final Map<String, Integer> LIMITS = Map.of(
            "editor", 10, "course-cover", 5, "avatar", 2, "site-assets", 1);

    public static String validate(byte[] data, String type, String biz) {
        Integer limit = LIMITS.get(biz);
        if (limit == null) throw invalid("不支持的存储目录");
        if (data.length == 0 || data.length > limit * 1024 * 1024) throw invalid("图片须在 1 字节至 " + limit + " MB 之间");
        if ("site-assets".equals(biz) && "image/svg+xml".equals(type)
                && new String(data, StandardCharsets.UTF_8).stripLeading().matches("(?s)(<[?]xml.*?[?]>[ ]*)?<svg[ >].*")) return "svg";
        return raster(data, type);
    }

    public static String raster(byte[] data, String type) {
        if (data.length < 12) throw invalid("图片内容不完整");
        String header = HexFormat.of().formatHex(data, 0, 12);
        if ("image/png".equals(type) && header.startsWith("89504e470d0a1a0a")) return "png";
        if ("image/jpeg".equals(type) && header.startsWith("ffd8ff")) return "jpg";
        if ("image/gif".equals(type) && (header.startsWith("474946383761") || header.startsWith("474946383961"))) return "gif";
        if ("image/webp".equals(type) && header.startsWith("52494646") && header.endsWith("57454250")) return "webp";
        throw invalid("请上传格式正确的 JPG、PNG、WebP 或 GIF 图片");
    }

    public static void save(Path file, byte[] bytes, boolean publicRead) {
        try {
            Files.createDirectories(file.getParent());
            Path temp = Files.createTempFile(file.getParent(), ".upload-", ".tmp");
            try {
                Files.write(temp, bytes);
                if (publicRead && !temp.toFile().setReadable(true, false)) throw new IOException("chmod failed");
                Files.move(temp, file, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
            } finally {
                Files.deleteIfExists(temp);
            }
        } catch (IOException e) {
            log.error("Image write failed", e);
            throw new ApiException(ErrorCode.INTERNAL_ERROR, "图片保存失败，请稍后重试");
        }
    }

    private static ApiException invalid(String message) {
        return new ApiException(ErrorCode.VALIDATION_FAILED, message);
    }
}
