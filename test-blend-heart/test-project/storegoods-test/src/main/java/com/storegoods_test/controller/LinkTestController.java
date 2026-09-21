package com.storegoods_test.controller;

import com.storegoods_test.client.MallstockClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 链路测试接口（换风格版）：goods 调 stock 的连通性验证。
 * 复用 MallstockClient.getTestMessageBestEffort() 触发对 storestock-test 的调用，
 * 返回值仅用于触发调用与日志；对外固定返回 "goods-stock-link-ok"。
 * 与 TestController 的 /api/test 并存。
 */
@RestController
public class LinkTestController {

    private final MallstockClient mallstockClient;

    public LinkTestController(MallstockClient mallstockClient) {
        this.mallstockClient = mallstockClient;
    }

    @GetMapping("/api/link-test")
    public String linkTest() {
        mallstockClient.getTestMessageBestEffort();
        return "goods-stock-link-ok";
    }
}
