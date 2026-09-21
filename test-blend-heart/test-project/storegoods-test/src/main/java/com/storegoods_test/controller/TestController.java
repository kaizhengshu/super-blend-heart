package com.storegoods_test.controller;

import com.storegoods_test.client.MallstockClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 链路测试：goods 调 stock 的测试接口，对外固定返回字符串 "bmad"。
 * 调用 storestock-test 测试端点用于验证跨系统连通性（返回值仅用于触发调用与日志）。
 */
@RestController
public class TestController {

    private final MallstockClient mallstockClient;

    public TestController(MallstockClient mallstockClient) {
        this.mallstockClient = mallstockClient;
    }

    @GetMapping("/api/test")
    public String test() {
        mallstockClient.getTestMessageBestEffort();
        return "bmad";
    }
}
