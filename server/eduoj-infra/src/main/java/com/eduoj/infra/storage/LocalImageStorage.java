package com.eduoj.infra.storage;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.nio.file.Path;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.UUID;

@Service
@ConditionalOnProperty(name = "storage.provider", havingValue = "local")
public class LocalImageStorage implements ImageStorage {
    private final Path root;
    private final String baseUrl;

    public LocalImageStorage(@Value("${storage.uploads-dir}") Path root,
                             @Value("${storage.uploads-url}") String baseUrl) {
        this.root = root;
        this.baseUrl = baseUrl.replaceAll("/+$", "");
    }

    @Override
    public String upload(byte[] data, String contentType, String biz) {
        String ext = ImageFiles.validate(data, contentType, biz);
        String key = biz + "/" + YearMonth.now().format(DateTimeFormatter.ofPattern("yyyyMM"))
                + "/" + UUID.randomUUID() + "." + ext;
        ImageFiles.save(root.resolve(key), data, true);
        return baseUrl + "/" + key;
    }
}
