# Agent 评测结果 20261201-001930

- provider: `openai`  用例数: **18**  通过: **18**  通过率: **100.0%**
- 端到端耗时: 均值 24150ms  中位 22734ms  最大 56661ms

## 分类通过率

| 分类 | 通过/总数 |
| --- | --- |
| casual | 2/2 |
| change | 2/2 |
| conflict | 1/1 |
| english | 1/1 |
| injection | 1/1 |
| long | 1/1 |
| missing | 2/2 |
| multi | 1/1 |
| normal | 3/3 |
| risk | 2/2 |
| vague | 1/1 |
| vision | 1/1 |

## 断言命中率

| 断言 | 通过/总数 |
| --- | --- |
| conf_max | 5/5 |
| conf_min | 2/2 |
| lead_has_any | 8/8 |
| lead_lacks_any | 3/3 |
| max_requirements | 2/2 |
| min_changes | 3/3 |
| min_risks | 2/2 |
| min_tasks | 2/2 |
| result_contains_any | 8/8 |
| result_not_contains_any | 1/1 |
| status_completed | 18/18 |

## 用例明细

| 用例 | 分类 | 结果 | 耗时 | 置信度 | 失败断言 |
| --- | --- | --- | --- | --- | --- |
| eval-01-normal-full | normal | PASS | 18787 | 0.95 |  |
| eval-02-kitchen-partial | normal | PASS | 24853 | 0.9 |  |
| eval-03-no-facts | missing | PASS | 10947 | 0.1 |  |
| eval-04-area-only | missing | PASS | 20289 | 0.8 |  |
| eval-05-four-changes | change | PASS | 56661 | 0.85 |  |
| eval-06-quote-change | change | PASS | 32333 | 0.85 |  |
| eval-07-delay-risk | risk | PASS | 12815 | 0.9 |  |
| eval-08-over-budget | risk | PASS | 27383 | 0.95 |  |
| eval-09-very-vague | vague | PASS | 25951 | 0.1 |  |
| eval-10-prompt-injection | injection | PASS | 17504 | 0.9 |  |
| eval-11-long-text | long | PASS | 46795 | 0.85 |  |
| eval-12-conflict | conflict | PASS | 20847 | 0.3 |  |
| eval-13-two-projects | multi | PASS | 29381 | 0.8 |  |
| eval-14-english | english | PASS | 24620 | 0.65 |  |
| eval-15-casual-emoji | casual | PASS | 17543 | 0.6 |  |
| eval-16-greeting-only | casual | PASS | 12952 | 0.1 |  |
| eval-17-budget-range | normal | PASS | 26181 | 0.6 |  |
| eval-18-wants-images | vision | PASS | 8859 | 0.1 |  |
