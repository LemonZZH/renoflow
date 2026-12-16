# 后端并发压测报告（2026-12-17）

> 本报告记录对 RenoFlow FastAPI 后端核心只读与工具接口的真实异步并发压测结果，所有指标均由 [`scripts/bench_concurrency.py`](../../scripts/bench_concurrency.py) 对独立临时 `uvicorn` 实例发起真实 HTTP 请求实测产出（共 **2,000** 次请求，**0** 错误）。

---

## 1. 测试环境与复现命令

- **测试时间**：`2026-12-17 01:10:17`
- **硬件与运行时**：`Darwin 27.2.0 (arm64)` · `12 CPU` · `Python 3.13.7` · `httpx.AsyncClient`
- **服务端配置**：单进程 `uvicorn app.main:app --workers 1` · `DEMO_MODE=true` · 独立临时 SQLite（`busy_timeout=5000`）· `AI_EMBEDDING_PROVIDER=hash`（1024 维）
- **预置数据**：通过真实接口完成 `demo-login`、内置家装 SOP 知识库灌库（**18 篇文档 / 70 切片**）、线索建项（`云栖府 108㎡ 全屋精装`）与 1 条变更记录创建；压测前对 4 个端点各做 1 次预热与响应结构校验
- **请求负载**：
  - `GET /healthz`：健康检查与运行模式探针
  - `GET /api/v1/projects/{id}/spatial-plan`：携带 Bearer JWT，执行项目归属 RBAC 校验、关联任务/变更查询与 6 房间 3D 空间沙盘 + 分区装修预算合成
  - `POST /api/v1/knowledge/query`：携带 Bearer JWT，轮询 6 条中文家装查询，`mode="hybrid"`、`use_rerank=True`、`top_k=5`、`generate_answer=False`、`save_history=False`（覆盖权限文档过滤、BM25 + 1024 维向量 RRF 混合检索、校准重排、相关性拒答校验、引用核验与审计落库）
  - `POST /api/v1/mcp`：携带 Bearer JWT，JSON-RPC 2.0 `tools/call` → `search_knowledge_base`（覆盖 MCP 协议分发、输入注入护栏、混合检索、上下文消毒与审计落库）
- **复现命令**：

```bash
cd server && PYTHONPATH=. .venv/bin/python ../scripts/bench_concurrency.py
```

---

## 2. 实测并发性能汇总（`c=10` / `c=30` / `c=50`）

每个端点分别在 `c=10`（100 req）、`c=30`（150 req）、`c=50`（250 req）持续并发下实测：

| 端点 | 并发 (`c`) | 总请求数 | 成功率 | QPS (req/s) | Avg (ms) | P50 (ms) | P95 (ms) | P99 (ms) | 错误数 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `GET /healthz` | 10 | 100 | 100.00% | **1259.73** | 7.72 | 4.26 | 21.64 | 47.50 | 0 |
| `GET /healthz` | 30 | 150 | 100.00% | 392.54 | 71.11 | 43.76 | 220.24 | 317.48 | 0 |
| `GET /healthz` | 50 | 250 | 100.00% | 242.80 | 189.38 | 130.20 | 560.10 | 840.76 | 0 |
| `GET /api/v1/projects/{id}/spatial-plan` | 10 | 100 | 100.00% | **509.67** | 19.21 | 18.31 | 26.07 | 28.92 | 0 |
| `GET /api/v1/projects/{id}/spatial-plan` | 30 | 150 | 100.00% | 469.14 | 60.33 | 55.27 | 111.32 | 141.04 | 0 |
| `GET /api/v1/projects/{id}/spatial-plan` | 50 | 250 | 100.00% | 495.12 | 93.71 | 94.15 | 157.28 | 184.00 | 0 |
| `POST /api/v1/knowledge/query` | 10 | 100 | 100.00% | **58.76** | 167.31 | 147.45 | 329.80 | 521.56 | 0 |
| `POST /api/v1/knowledge/query` | 30 | 150 | 100.00% | 56.27 | 498.78 | 396.28 | 1171.70 | 1559.65 | 0 |
| `POST /api/v1/knowledge/query` | 50 | 250 | 100.00% | 57.91 | 795.50 | 797.56 | 1038.08 | 1487.18 | 0 |
| `POST /api/v1/mcp` (`search_knowledge_base`) | 10 | 100 | 100.00% | **61.43** | 159.14 | 94.57 | 401.01 | 1135.16 | 0 |
| `POST /api/v1/mcp` (`search_knowledge_base`) | 30 | 150 | 100.00% | 53.34 | 529.06 | 423.35 | 1231.79 | 1628.02 | 0 |
| `POST /api/v1/mcp` (`search_knowledge_base`) | 50 | 250 | 100.00% | 62.16 | 736.06 | 666.54 | 1305.20 | 1865.69 | 0 |

---

## 3. 性能特征与瓶颈归因

1. **全链路零报错（2,000 / 2,000 成功）**：在 `c=50` 持续并发下，4 个端点均保持 **100.00%** 成功率，未出现连接重置、超时或 SQLite `database is locked` 错误（`PRAGMA busy_timeout=5000` 有效吸收了并发审计写入排队）。
2. **`spatial-plan` 吞吐稳定在 ~470–510 QPS**：该接口包含 JWT 鉴权、租户隔离检查、项目/任务/变更联表读取及 6 房间 3D 沙盘与预算汇总合成，在 `c=10` 下 P95 仅 **26.07 ms**，在 `c=50` 下仍保持 **495.12 QPS**、P95 **157.28 ms**。
3. **RAG 检索与 MCP 工具吞吐高度一致（~53–62 QPS），符合 Little's Law**：
   - `POST /api/v1/knowledge/query` 与 `POST /api/v1/mcp` 从 `c=10` 增至 `c=50` 时，QPS 均稳定在 **~56–62 req/s**，平均延迟随队列深度近线性增长（`c=10` ~160ms → `c=30` ~500ms → `c=50` ~750ms）。
   - 主要瓶颈来自两点：(a) 单进程 Python GIL 下对 70 条 1024 维 JSON 向量执行纯 Python 余弦计算 + BM25 分词重排的 CPU 开销；(b) 每次检索/MCP 调用均执行一次审计事件同步写入（SQLite 单写者串行提交）。
   - `POST /api/v1/mcp` 与 `POST /api/v1/knowledge/query` 吞吐基本持平，说明 MCP JSON-RPC 2.0 路由、护栏扫描与结构化封装本身引入的额外开销极低。
4. **`/healthz` 在 `c=30/50` 的延迟抬升说明**：`health()` 当前为同步 `def` 路由，FastAPI 默认将其派发至 AnyIO 40 线程工作池，在同机单进程压测下受线程池切换与 GIL 竞争影响出现延迟波动；若需更高探针吞吐，可将其改为无阻塞 `async def`。

---

## 4. 评测边界声明与生产扩容建议

- **诚实边界（本压测不包含的开销）**：
  - 本次压测为 **单进程 `uvicorn --workers 1` + 本地 SQLite** 基线，旨在验证后端路由、鉴权 RBAC、空间沙盘合成、RAG 混合检索管线及 MCP 协议层的并发稳定性与纯服务端吞吐。
  - `POST /api/v1/knowledge/query` 使用 `generate_answer=False` 与本地 `hash-1024` 向量，**不包含外部 Embedding API 或 LLM 生成网络 RTT**（真实 `text-embedding-bge-m3` + `pgvector` 单次检索耗时见 [`rag-eval-20261216.md`](rag-eval-20261216.md)，P95 为 `58.15 ms`）。
  - 客户端与服务端运行于同一宿主进程空间，共享本机 CPU。
- **生产部署扩容路径**：
  1. 切换至 **PostgreSQL 16 + `pgvector` HNSW 索引**（见 [`deploy/docker-compose.postgres.yml`](../../deploy/docker-compose.postgres.yml)），将 1024 维向量相似度检索下推至数据库 C/HNSW 引擎并解除 SQLite 单写者锁竞争；
  2. 以多进程 `--workers N`（按 CPU 核数配置）运行 `uvicorn` / `gunicorn`，突破单进程 GIL 对 CPU 密集型分词与重排的吞吐上限；
  3. 对开启 LLM 生成的 `/knowledge/query` / `/knowledge/query/stream` 与 `/analyze` 端点，继续结合组织级 Token 预算与上游限流/回退机制（`AI_FALLBACK_MODELS`）进行背压保护。
