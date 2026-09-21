# verification

## 会话技能隔离

```bat
node verification/scripts/test-session-skill-isolation.mjs
node verification/scripts/test-batch-connect-fixes.mjs
```

以下实测需要托管 OpenCode 可用，会创建诊断会话；第一个脚本只在实例空闲时刷新配置，第二个通过 `/bh-start-topic` 续跑已有题并检查技能目录：

```bat
node verification/scripts/live-session-skill-isolation.mjs
node verification/scripts/live-start-topic-skills.mjs
```

�о� L0 ��Դ�� [`../../test-blend-heart/`](../../test-blend-heart/)����Ŀ¼�� **blend-heart ���� / ����**��

```bash
cd blend-heart && node verification/scripts/run-l0.mjs
# �ȼۣ�
cd ../test-blend-heart && node run.mjs --layer L0
```

## ���ܣ��ĵ����� / CI �嵥��

```bash
node verification/scripts/test-resolve-load-result.mjs
node verification/scripts/test-resolve-mount.mjs
node verification/scripts/test-local-skills.mjs
node verification/scripts/test-disabled-packs.mjs
node verification/scripts/test-doc-index-merge.mjs
node verification/scripts/test-registry-index.mjs
node verification/scripts/test-context-threat.mjs
node verification/scripts/test-platform-effective.mjs
node verification/scripts/test-config-combo-matrix.mjs
node verification/scripts/test-continuation-should-nudge.mjs
node verification/scripts/assert-bh-dev-assist-dispatch.mjs
node verification/scripts/test-topic-contract.mjs
node verification/scripts/verify-opencode-plugins-flow.mjs
node tools/bh-doctor/index.mjs --json
```

## ��Ƭ / ר����裩

| �ű� | ��; |
|------|------|
| `test-bh-dev-runtime-slice{1,2}.mjs` | dev-runtime ��Ƭ��Ϊ |
| `test-continue-topic-branches.mjs` | ���ܷ�֧ |
| `test-bh-doctor-proximity.mjs` | AGENTS �ڽ�ע�� |
| `test-bh-compaction-preserve.mjs` | ѹ����ȫ runtime |
| `test-bh-compaction-pointer.mjs` | ѹ����ȫ���ý��������������� |
| `sim-full-flow-pack-caps.mjs` | Pack ����ȫ������ |

## �˵��˷��棨�ֶ� �� д���ﵽ design-docs��

| �ű� | ��; |
|------|------|
| `sim-opencode-10-febe-sdd.mjs` | �Ƽ� �� 10 topic FE/BE SDD |
| `sim-opencode-12-allpacks-stability.mjs` | �� Pack �ȶ��� |
| `sim-bh-dev-assist-cross-system-io.mjs` | ��ϵͳ I/O ��Լ |

`checks/core` �� `scenarios/` ��ɾ����Դ�� test-blend-heart����  
`checks/regression/` ����ռλ README��
