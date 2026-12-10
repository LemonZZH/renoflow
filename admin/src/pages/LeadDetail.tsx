import {
  ArrowRightOutlined,
  DownloadOutlined,
  FileTextOutlined,
  RobotOutlined,
} from '@ant-design/icons';
import { PageContainer, ProCard } from '@ant-design/pro-components';
import { history, useModel, useParams } from '@umijs/max';
import { Alert, Button, Space, Tag, Typography } from 'antd';
import { useState } from 'react';
import AnalysisReview from '@/components/AnalysisReview';
import {
  Blank,
  downloadAsset,
  LoadError,
  Loading,
  Status,
  useJob,
  useRecord,
} from '@/components/common';
import {
  analyzeIntakeStream,
  type LeadDetail as Data,
  date,
  type Project,
  post,
  type StreamProgress,
} from '@/services/api';
export default function LeadDetail() {
  const { id } = useParams();
  const { initialState } = useModel('@@initialState');
  const token = initialState?.token || '';
  const { data: d, error, reload } = useRecord<Data>('/leads/' + id);
  const { run, busy } = useJob();
  const [streamHint, setStreamHint] = useState<string>('');
  const formatStage = (p: StreamProgress) =>
    p.stage === 'tool_call'
      ? `正在调用业务工具 ${p.lastTool || ''}…`
      : p.stage === 'generating'
        ? `流式生成中（已接收 ${p.chars} 字）…`
        : p.stage === 'repairing'
          ? '结构校验未通过，自动修复中…'
          : p.stage === 'validating'
            ? '结构校验与置信度校准中…'
            : '正在连接模型…';
  if (!d)
    return error ? <LoadError error={error} reload={reload} /> : <Loading />;
  return (
    <PageContainer
      title={d.lead.customer_name}
      subTitle="客户需求 / 原始资料与 AI 建议对照核对"
      header={{ onBack: () => history.push('/leads') }}
      extra={[
        <Status value={d.lead.status} key="status" />,
        <Button
          key="convert"
          type="primary"
          icon={<ArrowRightOutlined aria-hidden="true" />}
          loading={busy}
          onClick={() =>
            run(async () => {
              const p = d.project_id
                ? { id: d.project_id }
                : await post<Project>(
                    '/leads/' + id + '/convert-project',
                    token,
                    { name: d.lead.customer_name + '的装修项目' },
                  );
              history.push('/projects/' + p.id + '/overview');
            })
          }
        >
          {d.project_id ? '查看装修项目' : '转为装修项目'}
        </Button>,
      ]}
    >
      <div className="lead-contact-strip">
        <span>
          <b>联系方式</b>
          {d.lead.contact || '暂未填写'}
        </span>
        <span>
          <b>需求来源</b>
          {d.lead.source === 'staff_intake' ? '公司代录' : '客户主动提交'}
        </span>
        <span>
          <b>创建时间</b>
          {date(d.lead.created_at)}
        </span>
        <span>
          <b>营销授权</b>
          {d.lead.marketing_consent ? '客户已授权' : '尚未授权'}
        </span>
      </div>
      {error && <LoadError error={error} reload={reload} />}
      <div className="review-workspace">
        <div className="source-column">
          <ProCard
            title={
              <Space>
                <FileTextOutlined aria-hidden="true" />
                原始需求与附件
              </Space>
            }
            variant="outlined"
            extra={<Tag>原文</Tag>}
          >
            {d.intakes.map((i, index) => (
              <article className="source-intake" key={i.id}>
                <div className="source-label">
                  <span>资料 {String(index + 1).padStart(2, '0')}</span>
                  <time>{date(i.created_at)}</time>
                </div>
                <Typography.Paragraph className="source-text">
                  {i.text || '附件资料'}
                </Typography.Paragraph>
                {d.assets
                  .filter((a) => i.asset_ids.includes(a.id))
                  .map((a) => (
                    <div className="asset-row" key={a.id}>
                      <FileTextOutlined aria-hidden="true" />
                      <div>
                        <strong>{a.filename}</strong>
                        {a.parse_note && <small>{a.parse_note}</small>}
                      </div>
                      <Button
                        type="text"
                        aria-label={'下载' + a.filename}
                        icon={<DownloadOutlined aria-hidden="true" />}
                        onClick={() =>
                          run(() => downloadAsset(a.id, a.filename, token))
                        }
                      />
                    </div>
                  ))}
                <Space wrap>
                  <Button
                    icon={<RobotOutlined aria-hidden="true" />}
                    loading={busy}
                    onClick={() =>
                      run(async () => {
                        setStreamHint('正在连接模型…');
                        try {
                          await analyzeIntakeStream(i.id, token, (p) =>
                            setStreamHint(formatStage(p)),
                          );
                          reload();
                        } finally {
                          setStreamHint('');
                        }
                      }, '资料已整理，等待人工核对。')
                    }
                  >
                    AI 整理 / 重试
                  </Button>
                  {streamHint && (
                    <Typography.Text type="secondary">
                      {streamHint}
                    </Typography.Text>
                  )}
                </Space>
              </article>
            ))}
          </ProCard>
          <Alert
            className="consent-alert"
            showIcon
            type="info"
            title="客户自主授权"
            description={
              d.lead.marketing_consent
                ? '客户已授权脱敏的已确认资料生成营销草稿，可随时撤回。'
                : '客户尚未授权营销用途，装修服务不受影响。企业不能代替客户授权。'
            }
          />
        </div>
        <div className="review-column">
          {d.analyses.map((a) => (
            <AnalysisReview key={a.id} analysis={a} onSaved={reload} />
          ))}
          {!d.analyses.length && (
            <ProCard variant="outlined">
              <Blank text="还没有整理结果，先对原始资料进行 AI 整理。" />
            </ProCard>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
