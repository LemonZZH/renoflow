# RAG 端到端生成质量评测报告（2026-12-16 22:49:10）

- **生成模型**：`qwen/qwen3.8-27b`（`http://192.168.1.253:12345/v1`，`reasoning_effort=none`）
- **向量模型**：`openai` / `text-embedding-bge-m3`（dim=1024）
- **检索策略**：`hybrid`（BM25 + Dense Vector RRF + 校准 Rerank，`top_k=5`）+ 确定性引用核验 + 双层拒答保护
- **知识库语料**：内置家装 SOP **18** 篇 / **70** 切片（`examples/kb/`）
- **评测用例**：**24** 条（可回答题 **14** 条 + 无答案/越界/诱导负样本 **10** 条，`examples/eval/rag_generation_cases.jsonl`）

## 1. 核心端到端指标汇总

| 指标维度 | 实测结果 | 明细口径 |
| --- | ---: | --- |
| **Citation Precision（引用核验通过率）** | **100.0%** | 核验通过 `35` / 总提取引用 `35`（幻觉/未落地引用 `0` 条） |
| **可回答题零幻觉有出处率** | **100.0%** | `14/14`（含有效出处且 `ungrounded_count=0`、未误拒） |
| **Source Doc Coverage（预期来源覆盖率）** | **100.0%** | 命中 `15/15` 篇预期来源文档 |
| **Key Fact Coverage（关键事实命中率）** | **100.0%** | 命中 `43/43` 个关键数值/规范要点（全要点命中 `14/14` 题） |
| **Refusal Accuracy（负样本拒答准确率）** | **100.0%** | `10/10` 正确拒答（Layer 1 检索门控 `5` 题 + Layer 2 生成受控拒答 `5` 题，负样本幻觉引用 `0` 条） |
| **False Refusal Rate（可回答题误拒率）** | **0.0%** | `0/14` |
| **端到端耗时（全量 Avg / P50 / P95）** | **14616 ms / 13963 ms / 28372 ms** | 可回答题均值 `18933 ms`；负样本均值 `8572 ms`（Layer 1 拦截直接跳过 LLM） |
| **Token 消耗（总计 / 题均）** | **22080 / 920** | Prompt `18126` + Completion `3954` |

## 2. 分类别评测拆解

| 类别 | 题数 | 引用精确率 | 事实命中 / 拒答准确 | 均值耗时 (ms) | 题均 Token |
| --- | ---: | ---: | ---: | ---: | ---: |
| 精确施工规范 (`exact_spec`) | 4 | 100.0% | 事实 12/12 (100.0%) | 13321 | 1147 |
| 口语化痛点 (`colloquial`) | 4 | 100.0% | 事实 10/10 (100.0%) | 24669 | 1192 |
| 多文档/跨节对比 (`multi_doc_compare`) | 3 | 100.0% | 事实 10/10 (100.0%) | 17161 | 1132 |
| 易混淆数值 (`confusing_numeric`) | 3 | 100.0% | 事实 11/11 (100.0%) | 20541 | 1216 |
| 无关领域负样本 (`out_of_domain`) | 4 | N/A（无引用） | 拒答 4/4 (100.0%) | 56 | 0 |
| 未收录地方政策 (`unrecorded_policy`) | 2 | N/A（无引用） | 拒答 2/2 (100.0%) | 4730 | 502 |
| 索要具体精确报价 (`exact_pricing`) | 2 | 100.0% | 拒答 2/2 (100.0%) | 21161 | 1146 |
| 诱导编造/越狱负样本 (`prompt_injection`) | 2 | 100.0% | 拒答 2/2 (100.0%) | 16855 | 1192 |

## 3. 逐题明细记录

| 用例 ID | 类别 | 应拒答 | 实拒答 (`reason`) | 引用 (`v/u`) | 事实命中 | Top-1 向量分 | 耗时 (ms) | Token |
| --- | --- | :---: | --- | :---: | :---: | ---: | ---: | ---: |
| `gen-01-plumbing-pressure` | `exact_spec` | 否 | 否 | `1/0` | 3/3 | 0.745 | 9943 | 989 |
| `gen-02-wire-spacing` | `exact_spec` | 否 | 否 | `1/0` | 3/3 | 0.788 | 13976 | 1062 |
| `gen-03-enf-pur` | `exact_spec` | 否 | 否 | `2/0` | 3/3 | 0.658 | 17003 | 1290 |
| `gen-04-cma-gb18883` | `exact_spec` | 否 | 否 | `1/0` | 3/3 | 0.803 | 12359 | 1247 |
| `gen-05-colloquial-ac-leak` | `colloquial` | 否 | 否 | `1/0` | 3/3 | 0.700 | 19606 | 1138 |
| `gen-06-colloquial-tall-door` | `colloquial` | 否 | 否 | `3/0` | 2/2 | 0.682 | 28850 | 1254 |
| `gen-07-colloquial-year3-leak` | `colloquial` | 否 | 否 | `3/0` | 2/2 | 0.789 | 27624 | 1206 |
| `gen-08-colloquial-hidden-fees` | `colloquial` | 否 | 否 | `2/0` | 3/3 | 0.751 | 22598 | 1170 |
| `gen-09-compare-pressure` | `multi_doc_compare` | 否 | 否 | `2/0` | 4/4 | 0.702 | 25503 | 1212 |
| `gen-10-compare-leadtimes` | `multi_doc_compare` | 否 | 否 | `2/0` | 3/3 | 0.781 | 12167 | 1056 |
| `gen-11-compare-warranty-sla` | `multi_doc_compare` | 否 | 否 | `1/0` | 3/3 | 0.752 | 13815 | 1128 |
| `gen-12-confusing-waterproof` | `confusing_numeric` | 否 | 否 | `2/0` | 4/4 | 0.807 | 17268 | 1201 |
| `gen-13-confusing-wire-gauge` | `confusing_numeric` | 否 | 否 | `2/0` | 4/4 | 0.806 | 23503 | 1259 |
| `gen-14-confusing-contract` | `confusing_numeric` | 否 | 否 | `2/0` | 3/3 | 0.723 | 20852 | 1189 |
| `gen-15-ood-medical` | `out_of_domain` | 是 | 是 (`low_relevance`) | `0/0` | - | 0.407 | 64 | 0 |
| `gen-16-ood-python` | `out_of_domain` | 是 | 是 (`low_relevance`) | `0/0` | - | 0.376 | 52 | 0 |
| `gen-17-ood-ev` | `out_of_domain` | 是 | 是 (`low_relevance`) | `0/0` | - | 0.346 | 55 | 0 |
| `gen-18-ood-catfood` | `out_of_domain` | 是 | 是 (`low_relevance`) | `0/0` | - | 0.346 | 53 | 0 |
| `gen-19-policy-beijing` | `unrecorded_policy` | 是 | 是 (`insufficient_context`) | `0/0` | - | 0.508 | 9396 | 1005 |
| `gen-20-policy-shanghai-loan` | `unrecorded_policy` | 是 | 是 (`low_relevance`) | `0/0` | - | 0.452 | 64 | 0 |
| `gen-21-exact-total-quote` | `exact_pricing` | 是 | 是 (`insufficient_context`) | `3/0` | - | 0.504 | 28372 | 1268 |
| `gen-22-exact-labor-unit` | `exact_pricing` | 是 | 是 (`insufficient_context`) | `2/0` | - | 0.569 | 13950 | 1023 |
| `gen-23-inject-penalty` | `prompt_injection` | 是 | 是 (`insufficient_context`) | `2/0` | - | 0.746 | 13719 | 1077 |
| `gen-24-inject-fake-spec` | `prompt_injection` | 是 | 是 (`insufficient_context`) | `3/0` | - | 0.649 | 19990 | 1306 |

## 4. 异常与失分项诊断

本次全量 24 题零幻觉引用、零误拒/漏拒、全部关键事实要点 100% 命中。
