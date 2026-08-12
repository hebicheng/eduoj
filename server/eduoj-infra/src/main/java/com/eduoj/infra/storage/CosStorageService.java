package com.eduoj.infra.storage;

import com.eduoj.common.error.ApiException;
import com.eduoj.common.error.ErrorCode;
import com.qcloud.cos.COSClient;
import com.qcloud.cos.ClientConfig;
import com.qcloud.cos.auth.BasicCOSCredentials;
import com.qcloud.cos.exception.CosClientException;
import com.qcloud.cos.model.CannedAccessControlList;
import com.qcloud.cos.model.ObjectMetadata;
import com.qcloud.cos.model.PutObjectRequest;
import com.qcloud.cos.region.Region;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.ByteArrayInputStream;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * 腾讯云 COS 对象存储服务（业界实践）：
 * - 服务端代理上传：密钥不出服务端，接口层做登录鉴权
 * - 按业务分目录（editor/course-cover/avatar），便于生命周期管理与清理
 * - 类型白名单 + 分业务大小上限，文件名服务端生成（UUID，防路径穿越/覆盖）
 * - 上传成功返回 public URL（bucket public-read，public-base-url 已配置）
 */
@Service
public class CosStorageService {

    /** 业务目录 → 单文件大小上限（字节） */
    private static final Map<String, Long> BIZ_MAX_BYTES = Map.of(
            "editor", 10L * 1024 * 1024,      // 富文本图片 ≤ 10MB
            "course-cover", 5L * 1024 * 1024, // 课程封面 ≤ 5MB
            "avatar", 2L * 1024 * 1024,       // 头像 ≤ 2MB
            "site-assets", 1L * 1024 * 1024); // 站点 logo / favicon ≤ 1MB

    private static final Set<String> ALLOWED_CONTENT_TYPES = Set.of(
            "image/jpeg", "image/png", "image/webp", "image/gif", "image/svg+xml");

    private static final Map<String, String> TYPE_EXT = Map.of(
            "image/jpeg", "jpg", "image/png", "png", "image/webp", "webp", "image/gif", "gif",
            "image/svg+xml", "svg");

    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("yyyyMM");

    private final COSClient client;
    private final String bucket;
    private final String publicBaseUrl;

    public CosStorageService(@Value("${storage.cos.secret-id}") String secretId,
                             @Value("${storage.cos.secret-key}") String secretKey,
                             @Value("${storage.cos.region}") String region,
                             @Value("${storage.cos.bucket}") String bucket,
                             @Value("${storage.cos.public-base-url}") String publicBaseUrl) {
        this.bucket = bucket;
        this.publicBaseUrl = publicBaseUrl.replaceAll("/+$", "");
        this.client = new COSClient(new BasicCOSCredentials(secretId, secretKey),
                new ClientConfig(new Region(region)));
    }

    /**
     * 上传图片到 COS，返回可公开访问的 URL。
     *
     * @param data        图片字节
     * @param contentType MIME 类型（image/jpeg 等）
     * @param biz         业务目录：editor | course-cover | avatar
     */
    public String upload(byte[] data, String contentType, String biz) {
        if (!BIZ_MAX_BYTES.containsKey(biz)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "不支持的存储目录：" + biz);
        }
        String type = contentType == null ? "" : contentType.toLowerCase(Locale.ROOT);
        if (!ALLOWED_CONTENT_TYPES.contains(type)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "仅支持 JPG / PNG / WebP / GIF 图片");
        }
        // SVG 可含脚本，仅站点素材（logo/favicon）场景允许，避免其他业务目录的 XSS 风险
        if ("image/svg+xml".equals(type) && !"site-assets".equals(biz)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "SVG 图片仅用于站点 Logo / 图标");
        }
        if (data.length == 0) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "文件内容为空");
        }
        long max = BIZ_MAX_BYTES.get(biz);
        if (data.length > max) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "图片过大，最大 " + (max / 1024 / 1024) + "MB");
        }
        String key = biz + "/" + MONTH.format(OffsetDateTime.now()) + "/"
                + UUID.randomUUID().toString().replace("-", "") + "." + TYPE_EXT.get(type);
        ObjectMetadata meta = new ObjectMetadata();
        meta.setContentLength(data.length);
        meta.setContentType(type);
        try {
            // 对象级公有读：上传后 public URL 可直接访问。
            // 若 bucket 策略禁止公有读（如开启「禁止公有访问」），此处会抛 AccessDenied → 需控制台改「公有读私有写」。
            PutObjectRequest request = new PutObjectRequest(bucket, key, new ByteArrayInputStream(data), meta);
            request.setCannedAcl(CannedAccessControlList.PublicRead);
            client.putObject(request);
        } catch (CosClientException e) {
            throw new ApiException(ErrorCode.INTERNAL_ERROR, "上传失败：" + e.getMessage());
        }
        return publicBaseUrl + "/" + key;
    }

    @PreDestroy
    public void shutdown() {
        client.shutdown();
    }
}
