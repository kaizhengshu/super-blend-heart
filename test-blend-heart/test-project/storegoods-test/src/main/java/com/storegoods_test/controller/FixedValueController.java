package com.storegoods_test.controller;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 无状态测试接口：GET /api/test/88 固定返回裸数字 88。
 * 不依赖数据库与下游服务（对应设计文档 specs/2026-08-24-测试skill-design.md）。
 */
@RestController
public class FixedValueController {

    /** 固定返回值。 */
    private static final int FIXED_VALUE = 88;

    @GetMapping("/api/test/88")
    public int fixed88() {
        return FIXED_VALUE;
    }
}
