package com.eduoj.infra.storage;

public interface ImageStorage {
    String upload(byte[] data, String contentType, String biz);
}
