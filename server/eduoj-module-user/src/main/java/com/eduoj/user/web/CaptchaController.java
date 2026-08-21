package com.eduoj.user.web;

import com.xingyuv.captcha.model.common.ResponseModel;
import com.xingyuv.captcha.model.vo.CaptchaVO;
import com.xingyuv.captcha.service.CaptchaService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 滑动验证码端点（AJ-Captcha / com.xingyuv:captcha-plus）。
 *
 * 注意：captcha-plus 这个 fork 只提供 CaptchaService 核心逻辑，并不自带 HTTP 控制器，
 * 故此处手写 /api/captcha/get、/api/captcha/check 两个端点对接前端 verify.js 的同源调用。
 * - get：拉取拼图（后端按 cache-type=local 落内存态，返回 originalImageBase64 / jigsawImageBase64 / token）
 * - check：校验滑动轨迹，成功返回 captchaVerification 串，供 /api/auth/login|register 二次校验
 *
 * 路径设计：挂在 /api/ 前缀下，与其余后端接口统一——生产 Nginx 已有 location /api/ 反代，
 * 无需为验证码单独配置代理规则；本地 vite 的 /api/captcha/** 代理到 8081 即可。
 * 前端 verify.js 请求路径 = baseUrl + "/captcha/get"，故 slideVerify 传 baseUrl: '/api'。
 *
 * 安全：已在 eduoj-app 的 SecurityConfig 白名单放行 /api/captcha/**，无需登录即可拉取。
 */
@RestController
@RequestMapping("/api/captcha")
public class CaptchaController {

    @Autowired
    private CaptchaService captchaService;

    @PostMapping("/get")
    public ResponseModel get(@RequestBody CaptchaVO captchaVO) {
        return captchaService.get(captchaVO);
    }

    @PostMapping("/check")
    public ResponseModel check(@RequestBody CaptchaVO captchaVO) {
        return captchaService.check(captchaVO);
    }
}
