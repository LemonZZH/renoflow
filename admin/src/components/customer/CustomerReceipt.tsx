import { RobotOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { ProCard } from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import { Alert, Button } from 'antd';
import { LoadError, Loading, Status, useJob, useRecord } from '@/components/common';
import {
  type Analysis,
  analyzeIntakeStream,
  type Asset,
  type Intake,
  type Lead,
  patch,
} from '@/services/api';

export default function CustomerReceipt({ id }: { id: string }) {
  const { initialState } = useModel('@@initialState');
  const token = initialState?.token || '';
  const {
    data: d,
    error,
    reload,
  } = useRecord<{
    intake: Intake;
    lead: Lead;
    analyses: Analysis[];
    assets: Asset[];
  }>('/intakes/' + id);
  const { run, busy } = useJob();
  if (!d)
    return error ? <LoadError error={error} reload={reload} /> : <Loading />;
  return (
    <div className="receipt-detail">
      <Alert
        type="info"
        showIcon
        title="需求已保存"
        description="AI 梳理结果会由专属设计师核对后转化为正式方案，保障每项细节准确落地。"
      />
      {d.analyses.map((a) => (
        <ProCard variant="outlined" key={a.id}>
          <Status value={a.status} />
          <h3>需求整理结果</h3>
          <p>
            {a.result_json.summary || a.error || '可重试整理或等待人工补录。'}
          </p>
          {a.error && <Alert type="warning" title={a.error} />}
          <h4>待确认问题</h4>
          {a.result_json.questions?.map((q) => (
            <p key={q}>• {q}</p>
          ))}
        </ProCard>
      ))}
      <Button
        icon={<RobotOutlined aria-hidden="true" />}
        loading={busy}
        onClick={() =>
          run(async () => {
            await analyzeIntakeStream(id, token);
            reload();
          })
        }
      >
        AI 整理 / 重试
      </Button>
      {d.assets.map((a) => (
        <Alert
          key={a.id}
          type="warning"
          title={a.filename}
          description={a.parse_note || '文字解析完成，仍需核对原文。'}
        />
      ))}
      <ProCard variant="outlined" title="独立营销授权">
        <p>
          {d.lead.marketing_consent
            ? '您已授权使用脱敏的已确认资料作为家装案例参考，可随时撤回。撤回后将清除现有草稿。'
            : '尚未开启案例授权，您的装修服务不受任何影响。'}
        </p>
        <Button
          icon={<SafetyCertificateOutlined aria-hidden="true" />}
          loading={busy ? { delay: 150 } : false}
          onClick={() =>
            run(async () => {
              await patch('/leads/' + d.lead.id + '/consent', token, {
                marketing_consent: !d.lead.marketing_consent,
              });
              reload();
            }, '营销授权已更新。')
          }
        >
          {d.lead.marketing_consent ? '撤回营销授权' : '授权营销草稿'}
        </Button>
      </ProCard>
    </div>
  );
}
