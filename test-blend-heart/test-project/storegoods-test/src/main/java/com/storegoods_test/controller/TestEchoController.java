package com.storegoods_test.controller;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class TestEchoController {

    @GetMapping("/echo")
    public Map<String, String> echo(@RequestParam(required = false) String msg) {
        String text = (msg == null || msg.isBlank()) ? "pong" : msg;
        return Map.of(
                "echo", text,
                "time", Instant.now().toString()
        );
    }
}
