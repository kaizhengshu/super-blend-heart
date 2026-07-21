# 测试夹具三系统 Implementation Plan

> **For agentic workers:** Execute task-by-task; checkboxes track progress.

**Goal:** Replace 8 fixture systems with mall-admin → mallgoods → mallstock (MySQL/MyBatis) and ship product CRUD UI end-to-end.

**Architecture:** Vue admin proxies to mallgoods REST; mallgoods owns product/brand/category and calls mallstock for inventory; both backends use MyBatis + MySQL.

**Tech Stack:** Vue 3 + Vite + TS · Java 17 · Spring Boot 3.2 · MyBatis · MySQL 8 · Maven Wrapper

**Spec:** `design-blend-heart/specs/2026-07-20-test-fixture-three-systems-design.md`

## Global Constraints

- System IDs: `mall-admin`, `mallgoods`, `mallstock` only
- Ports: admin 5173, mallgoods 8081, mallstock 8082, MySQL 3306
- No admin-api BFF; no Dubbo/Redis/MQ for MVP
- Each repo root has `AGENTS.md`

---

### Task 1: Delete old fixtures + slim infra

- Delete all `test-project/mall-*` except none kept
- Rewrite `infra/docker-compose.yml` to MySQL-only (2 DBs)
- Add `infra/sql/init.sql`

### Task 2: mallstock

- Spring Boot + MyBatis + stock table CRUD API

### Task 3: mallgoods

- Brand/category seed + product CRUD + RestClient to mallstock

### Task 4: mall-admin

- Vue product list/create/edit/delete

### Task 5: Maps + docs + verify

- Update project_map, systems-graph, test docs; run E2E
