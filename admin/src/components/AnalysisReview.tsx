import {
  CheckOutlined,
  EditOutlined,
  PlusOutlined,
  RobotOutlined,
} from '@ant-design/icons';
import {
  ProCard,
  ProForm,
  ProFormList,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import { Alert, Button, Divider, Space, Tag, Tooltip, Typography } from 'antd';
import { useState } from 'react';
import { type Analysis, type Facts, post } from '@/services/api';
import { Status, useJob } from './common';

const empty: Facts = {
  summary: '',
  lead_profile: {},
  requirements: [],
  decisions: [],
  tasks: [],
  risks: [],
  questions: [],
  changes: [],
  confidence: 0,
  requires_human_review: true,
};
const lines = (v: string | string[] | undefined) =>
  Array.isArray(v)
    ? v
    : (v || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
export default function AnalysisReview({
  analysis,
  onSaved,
}: {
  analysis: Analysis;
  onSaved: () => void;
}) {
  const { initialState } = useModel('@@initialState');
  const { run, busy } = useJob();
  const [editing, setEditing] = useState(false);
  const facts = { ...empty, ...analysis.result_json };
  const { summary, requirements, decisions, tasks, risks, questions, changes } =
    facts;
  async function approve(result?: Facts) {
    const ok = await run(
      () =>
        post(
          '/analyses/' + analysis.id + '/approve',
          initialState?.token || '',
          result ? { result } : {},
        ),
      '资料已确认，关联项目的任务与变更草稿已保存。',
    );
    if (ok) {
      setEditing(false);
      onSaved();
    }
    return ok;
  }
  return (
    <ProCard
      className="analysis-review"
      variant="outlined"
      title={
        <Space>
          <RobotOutlined aria-hidden="true" />
          需求整理与人工核对
        </Space>
      }
      extra={<Status value={analysis.status} />}
    >
      <div className="analysis-provenance">
        <span className="overline">
          {`AI 辅助整理${analysis.meta_json?.model ? ' · ' + analysis.meta_json.model : ''} · 请对照原始资料`}
        </span>
        <div className="rf-analysis-meta">
          {typeof facts.confidence === 'number' && analysis.status !== 'needs_review' && (
            <span className="rf-meta-chip">
              置信度 {Math.round(facts.confidence * 100)}%
            </span>
          )}
          {typeof analysis.meta_json?.latency_ms === 'number' && analysis.meta_json.latency_ms > 0 && (
            <Tooltip
              title={
                analysis.meta_json.stage_timings_ms
                  ? Object.entries(analysis.meta_json.stage_timings_ms)
                      .map(([k, v]) => `${k.replace(/_ms$/, '')}: ${v}ms`)
                      .join(' · ')
                  : undefined
              }
            >
              <span className="rf-meta-chip">
                {(analysis.meta_json.latency_ms / 1000).toFixed(1)}s
              </span>
            </Tooltip>
          )}
          {typeof analysis.meta_json?.total_tokens === 'number' && analysis.meta_json.total_tokens > 0 && (
            <span className="rf-meta-chip">
              {analysis.meta_json.total_tokens} tok
            </span>
          )}
          {typeof analysis.meta_json?.estimated_cost === 'number' && analysis.meta_json.estimated_cost > 0 && (
            <span className="rf-meta-chip">
              约 {analysis.meta_json.estimated_cost.toFixed(4)}
            </span>
          )}
          {analysis.meta_json?.repaired && (
            <span className="rf-meta-chip is-warn">已自动修复</span>
          )}
          {analysis.meta_json?.streamed && (
            <span className="rf-meta-chip is-accent">SSE</span>
          )}
          {analysis.meta_json?.tool_calls && analysis.meta_json.tool_calls.length > 0 && (
            <span className="rf-meta-chip is-accent">
              工具调用 {analysis.meta_json.tool_calls.length} 次
            </span>
          )}
          {analysis.meta_json?.error_category && (
            <span className="rf-meta-chip is-danger">
              异常: {analysis.meta_json.error_category}
            </span>
          )}
          {analysis.meta_json?.trace_id && (
            <span className="rf-meta-chip is-mono">
              Trace: {analysis.meta_json.trace_id}
            </span>
          )}
          <span className="rf-meta-note">仅人工确认后生成正式行动</span>
        </div>
      </div>
      {analysis.error && (
        <Alert
          type="warning"
          showIcon
          title="需要人工补充"
          description={analysis.error}
        />
      )}
      {editing ? (
        <ProForm
          name={'analysis-' + analysis.id}
          initialValues={{
            ...facts,
            lead_profile_json: JSON.stringify(facts.lead_profile, null, 2),
            requirements: requirements.join('\n'),
            decisions: decisions.join('\n'),
            questions: questions.join('\n'),
          }}
          submitter={{
            searchConfig: { submitText: '确认并保存' },
            resetButtonProps: { style: { display: 'none' } },
            submitButtonProps: {
              loading: busy,
              icon: <CheckOutlined aria-hidden="true" />,
            },
            render: (_, dom) => (
              <div className="editor-actions">
                <Button onClick={() => setEditing(false)}>返回预览</Button>
                {dom}
              </div>
            ),
          }}
          onFinish={async (values) => {
            const { lead_profile_json, ...rest } = values;
            return approve({
              ...facts,
              ...rest,
              lead_profile: JSON.parse(lead_profile_json),
              requirements: lines(values.requirements),
              decisions: lines(values.decisions),
              questions: lines(values.questions),
              tasks: values.tasks || [],
              risks: values.risks || [],
              changes: values.changes || [],
              requires_human_review: true,
            });
          }}
        >
          <ProFormTextArea
            name="summary"
            label="摘要"
            rules={[{ required: true }]}
            fieldProps={{ rows: 3, maxLength: 3000 }}
          />
          <ProFormTextArea
            name="requirements"
            label="客户需求"
            extra="每行一项"
            fieldProps={{ rows: 3 }}
          />
          <ProFormTextArea
            name="decisions"
            label="已确认决定"
            extra="每行一项"
            fieldProps={{ rows: 2 }}
          />
          <ProFormTextArea
            name="questions"
            label="待确认问题"
            extra="每行一项"
            fieldProps={{ rows: 2 }}
          />
          <ProFormTextArea
            name="lead_profile_json"
            label="客户画像"
            fieldProps={{ rows: 3 }}
            rules={[
              {
                validator: (_: unknown, v: string) => {
                  try {
                    const p = JSON.parse(v);
                    if (
                      !p ||
                      Array.isArray(p) ||
                      typeof p !== 'object' ||
                      Object.values(p).some((x) => typeof x !== 'string')
                    )
                      throw Error();
                    return Promise.resolve();
                  } catch {
                    return Promise.reject(
                      new Error('请填写有效的字符串键值 JSON 对象'),
                    );
                  }
                },
              },
            ]}
          />
          <Divider titlePlacement="left">待办建议</Divider>
          <ProFormList
            name="tasks"
            creatorButtonProps={{
              creatorButtonText: '添加任务',
              icon: <PlusOutlined aria-hidden="true" />,
            }}
          >
            <ProFormText
              name="title"
              label="任务标题"
              rules={[{ required: true }]}
              fieldProps={{ maxLength: 240 }}
            />
            <ProForm.Group>
              <ProFormText name="owner_role" label="负责人" width="sm" />
              <ProFormText
                name="due_date"
                label="任务日期"
                width="sm"
                fieldProps={{ type: 'date' }}
              />
            </ProForm.Group>
          </ProFormList>
          <Divider titlePlacement="left">风险提示</Divider>
          <ProFormList
            name="risks"
            creatorButtonProps={{ creatorButtonText: '添加风险' }}
          >
            <ProFormTextArea
              name="description"
              label="风险描述"
              rules={[{ required: true }]}
            />
            <ProFormSelect
              name="severity"
              label="风险等级"
              initialValue="medium"
              options={[
                { label: '低', value: 'low' },
                { label: '中', value: 'medium' },
                { label: '高', value: 'high' },
              ]}
              rules={[{ required: true }]}
            />
          </ProFormList>
          <Divider titlePlacement="left">变更建议</Divider>
          <ProFormList
            name="changes"
            creatorButtonProps={{ creatorButtonText: '添加变更' }}
          >
            <ProFormText
              name="title"
              label="变更标题"
              rules={[{ required: true }]}
            />
            <ProFormTextArea name="description" label="变更描述" />
            <ProFormTextArea name="impact" label="费用与工期影响" />
          </ProFormList>
        </ProForm>
      ) : (
        <>
          <div className="analysis-summary">
            {summary || '请手动补充核对结果。'}
          </div>
          <div className="fact-group">
            <h3>
              客户需求 <small>{requirements.length}</small>
            </h3>
            {requirements.length ? (
              <ul>
                {requirements.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">暂无提取内容，请核对原始资料。</p>
            )}
          </div>
          {decisions.length > 0 && (
            <div className="fact-group">
              <h3>已确认决定</h3>
              <ul>
                {decisions.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="fact-group">
            <h3>下一步建议</h3>
            {tasks.map((t, i) => (
              <div className="proposed-task" key={t.title + i}>
                <span className="step-index">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div>
                  <strong>{t.title}</strong>
                  <small>
                    {t.owner_role || '待分配'} · {t.due_date || '日期待安排'}
                  </small>
                </div>
              </div>
            ))}
          </div>
          {risks.map((r, i) => (
            <Alert
              key={r.description + i}
              type="warning"
              showIcon
              title={r.description}
            />
          ))}
          {changes.length > 0 && (
            <div className="fact-group">
              <h3>变更建议</h3>
              {changes.map((c) => (
                <p key={c.title}>{c.title}</p>
              ))}
            </div>
          )}
          {questions.length > 0 && (
            <div className="questions-block">
              <h3>仍需确认</h3>
              {questions.map((q) => (
                <p key={q}>{q}</p>
              ))}
            </div>
          )}
          {analysis.status !== 'approved' && (
            <div className="editor-actions">
              <Button
                icon={<EditOutlined aria-hidden="true" />}
                onClick={() => setEditing(true)}
              >
                修改结果
              </Button>
              <Button
                type="primary"
                icon={<CheckOutlined aria-hidden="true" />}
                loading={busy}
                disabled={!summary || analysis.status === 'needs_review'}
                onClick={() => approve()}
              >
                确认并保存
              </Button>
            </div>
          )}
        </>
      )}
    </ProCard>
  );
}
