package com.storegoods_test.controller;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 无状态测试接口：GET /api/test/999 固定返回裸数字 999。
 * 不依赖数据库与下游服务。
 */
@RestController
public class NineNineNineController {

    /** 固定返回值。 */
    private static final int FIXED_VALUE = 999;

    @GetMapping("/api/test/999")
    public int fixed999() {
        return FIXED_VALUE;
    }
}
