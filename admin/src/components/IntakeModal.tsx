import { InboxOutlined, PlusOutlined } from '@ant-design/icons';
import {
  ModalForm,
  ProForm,
  ProFormCheckbox,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { history, useModel } from '@umijs/max';
import {
  Alert,
  App,
  Button,
  Space,
  Typography,
  Upload,
  type UploadFile,
} from 'antd';
import { useId, useRef, useState } from 'react';
import { type Asset, type Intake, post } from '@/services/api';
import { useJob } from './common';
import VoiceInputButton, {
  appendTranscribedText,
} from './studio/VoiceInputButton';

const RENO_TYPES = ['毛坯新房', '精装微改', '旧房翻新', '局部改造'] as const;
const LAYOUT_TYPES = ['两室一厅', '三室两厅', '四室两厅', '复式 / 别墅'] as const;
const BUDGET_PRESETS = ['15万以内', '15-25万', '25-40万', '40万以上'] as const;
const TIMELINE_OPTIONS = ['随时开工', '1-3个月内', '半年内', '先看方案'] as const;
const STYLE_OPTIONS = [
  '现代原木奶油',
  '意式极简',
  '北欧暖木',
  '侘寂自然',
  '中古复古',
] as const;
const HOUSEHOLD_OPTIONS = [
  '夫妻二人',
  '有学龄儿童',
  '老人同住',
  '有宠物',
  '居家办公',
] as const;
const PRIORITY_OPTIONS = [
  '客餐厅一体化',
  '无主灯设计',
  '全屋高收纳',
  '厨房岩板与洗碗机',
  '主卫干湿分离',
  '全屋环保低VOC',
  '封阳台洗烘',
  '全屋智能',
] as const;

type StructuredBrief = {
  renovationType: string;
  layoutType: string;
  timeline: string;
  stylePref: string;
  household: string[];
  priorities: string[];
};

const EMPTY_BRIEF: StructuredBrief = {
  renovationType: '',
  layoutType: '',
  timeline: '',
  stylePref: '',
  household: [],
  priorities: [],
};

function composeStructuredIntakeText(
  freeText: string,
  fields: {
    address?: string;
    area?: string;
    budget?: string;
    brief: StructuredBrief;
  },
): string {
  const lines: string[] = [];
  const homeFacts = [
    fields.address?.trim() ? `小区地址：${fields.address.trim()}` : '',
    fields.brief.renovationType
      ? `装修类型：${fields.brief.renovationType}`
      : '',
    fields.brief.layoutType ? `户型格局：${fields.brief.layoutType}` : '',
    fields.area?.trim() ? `建筑面积：${fields.area.trim()}` : '',
    fields.budget?.trim() ? `预期预算：${fields.budget.trim()}` : '',
    fields.brief.timeline ? `期望节奏：${fields.brief.timeline}` : '',
  ].filter(Boolean);

  const prefFacts = [
    fields.brief.stylePref ? `风格倾向：${fields.brief.stylePref}` : '',
    fields.brief.household.length
      ? `常住成员：${fields.brief.household.join('、')}`
      : '',
    fields.brief.priorities.length
      ? `重点改造诉求：${fields.brief.priorities.join('、')}`
      : '',
  ].filter(Boolean);

  if (homeFacts.length) {
    lines.push(`【房屋档案】${homeFacts.join('；')}`);
  }
  if (prefFacts.length) {
    lines.push(`【居住与偏好】${prefFacts.join('；')}`);
  }
  const trimmed = freeText.trim();
  if (trimmed) {
    lines.push(trimmed);
  }
  return lines.join('\n');
}

export default function IntakeModal({
  customer = false,
  projectId,
  onDone,
  trigger,
}: {
  customer?: boolean;
  projectId?: string;
  onDone?: (i: Intake) => void;
  trigger?: React.ReactElement;
}) {
  const { initialState } = useModel('@@initialState');
  const token = initialState?.token || '';
  const { run, busy } = useJob();
  const { message, modal } = App.useApp();
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [brief, setBrief] = useState<StructuredBrief>(EMPTY_BRIEF);
  const uploaded = useRef<Record<string, Asset>>({});
  const formId = useId();
  const requestId = useRef(crypto.randomUUID());
  const [attempt, setAttempt] = useState<Record<string, unknown>>();
  const [form] = ProForm.useForm();
  const locked = busy || !!attempt;

  const toggleSingle = (
    key: 'renovationType' | 'layoutType' | 'timeline' | 'stylePref',
    value: string,
  ) => {
    if (locked) return;
    setBrief((prev) => ({
      ...prev,
      [key]: prev[key] === value ? '' : value,
    }));
  };

  const toggleMulti = (key: 'household' | 'priorities', value: string) => {
    if (locked) return;
    setBrief((prev) => {
      const exists = prev[key].includes(value);
      return {
        ...prev,
        [key]: exists
          ? prev[key].filter((v) => v !== value)
          : [...prev[key], value],
      };
    });
  };

  return (
    <ModalForm
      name={'intake-' + formId}
      title={projectId ? '导入项目沟通' : '收集装修需求'}
      form={form}
      width={760}
      trigger={
        trigger || (
          <Button type="primary" icon={<PlusOutlined aria-hidden="true" />}>
            {customer ? '提交装修需求' : '登记需求'}
          </Button>
        )
      }
      modalProps={{
        rootClassName: customer ? 'rf-intake-modal-customer' : undefined,
        maskClosable: !busy,
        closable: !busy,
        okButtonProps: { loading: busy },
        cancelButtonProps: { disabled: busy },
      }}
      submitter={{
        searchConfig: { submitText: attempt ? '安全重试提交' : '提交需求' },
        submitButtonProps: { loading: busy },
      }}
      onFinish={async (values) => {
        const ok = await run(async () => {
          const assets: Asset[] = [];
          for (const file of files) {
            if (!uploaded.current[file.uid]) {
              if (!file.originFileObj) throw new Error('请重新选择附件');
              const body = new FormData();
              body.set('file', file.originFileObj);
              body.set('processing_consent', 'true');
              body.set('original_filename', file.name);
              uploaded.current[file.uid] = await post<Asset>(
                '/assets',
                token,
                body,
              );
            }
            assets.push(uploaded.current[file.uid]);
          }
          const composedText = projectId
            ? String(values.text || '').trim()
            : composeStructuredIntakeText(String(values.text || ''), {
                address: values.community_address,
                area: values.area_sqm,
                budget: values.budget_range,
                brief,
              });
          const payload = attempt || {
            request_id: requestId.current,
            customer_name: values.customer_name || '项目客户',
            contact: values.contact || null,
            text: composedText,
            asset_ids: assets.map((a) => a.id),
            project_id: projectId || null,
            processing_consent: true,
            marketing_consent:
              customer && !projectId ? !!values.marketing_consent : false,
          };
          if (!payload.text && !assets.length)
            throw new Error('请填写需求或选择附件');
          setAttempt(payload);
          const intake = await post<Intake>('/intakes', token, payload);
          onDone?.(intake);
          if (!customer && !projectId && !onDone)
            history.push('/leads/' + intake.lead_id);
        }, '需求已保存，可继续整理并核对。');
        if (ok) {
          form.resetFields();
          setBrief(EMPTY_BRIEF);
          setFiles([]);
          uploaded.current = {};
          requestId.current = crypto.randomUUID();
          setAttempt(undefined);
        }
        return ok;
      }}
    >
      <p className="form-intro">
        主动提交房屋档案、文字、语音或户型资料，AI 辅助结构化整理，工作人员核对后生效。
      </p>
      {attempt && (
        <Alert
          type="info"
          showIcon
          title="上次提交未收到结果，请保持内容不变重试。系统会复用原需求，避免重复创建。"
          action={
            <Button
              size="small"
              onClick={() =>
                modal.confirm({
                  title: '结束本次重试？',
                  content:
                    '提交可能已经保存，可先在需求列表查看。结束后再次提交会使用新的需求编号。',
                  okText: '结束重试',
                  cancelText: '继续重试',
                  onOk: () => {
                    setAttempt(undefined);
                    uploaded.current = {};
                    requestId.current = crypto.randomUUID();
                  },
                })
              }
            >
              结束重试
            </Button>
          }
        />
      )}

      {!projectId && (
        <>
          <ProForm.Group>
            <ProFormText
              width="md"
              name="customer_name"
              label="客户称呼"
              placeholder="例如：林女士 / 陈先生"
              rules={[{ required: true, message: '请填写客户称呼' }]}
              fieldProps={{ maxLength: 120, disabled: locked }}
            />
            <ProFormText
              width="md"
              name="contact"
              label="联系方式（选填）"
              placeholder="手机号或微信号"
              fieldProps={{ maxLength: 160, disabled: locked }}
            />
          </ProForm.Group>

          <div className="rf-intake-structured">
            <div className="rf-intake-section-head">
              <strong>房屋档案与预算（选填，点选后自动结构化入档）</strong>
            </div>
            <div className="rf-intake-grid-3">
              <ProFormText
                name="community_address"
                label="小区 / 房屋地址"
                placeholder="例如：南山海岸城 3 栋"
                fieldProps={{ maxLength: 160, disabled: locked }}
              />
              <ProFormText
                name="area_sqm"
                label="建筑面积"
                placeholder="例如：108 ㎡"
                fieldProps={{ maxLength: 40, disabled: locked }}
              />
              <ProFormText
                name="budget_range"
                label="预期预算"
                placeholder="例如：25-30 万元"
                fieldProps={{ maxLength: 60, disabled: locked }}
              />
            </div>

            <div className="rf-intake-chip-group">
              <span className="rf-intake-chip-label">快捷预算档位</span>
              <div className="rf-intake-chips">
                {BUDGET_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={locked}
                    className="rf-intake-chip"
                    onClick={() => form.setFieldValue('budget_range', preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="rf-intake-chip-row-2">
              <div className="rf-intake-chip-group">
                <span className="rf-intake-chip-label">装修类型</span>
                <div className="rf-intake-chips">
                  {RENO_TYPES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      disabled={locked}
                      aria-pressed={brief.renovationType === item}
                      className={`rf-intake-chip ${brief.renovationType === item ? 'is-active' : ''}`}
                      onClick={() => toggleSingle('renovationType', item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rf-intake-chip-group">
                <span className="rf-intake-chip-label">户型格局</span>
                <div className="rf-intake-chips">
                  {LAYOUT_TYPES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      disabled={locked}
                      aria-pressed={brief.layoutType === item}
                      className={`rf-intake-chip ${brief.layoutType === item ? 'is-active' : ''}`}
                      onClick={() => toggleSingle('layoutType', item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="rf-intake-chip-row-2">
              <div className="rf-intake-chip-group">
                <span className="rf-intake-chip-label">偏好风格</span>
                <div className="rf-intake-chips">
                  {STYLE_OPTIONS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      disabled={locked}
                      aria-pressed={brief.stylePref === item}
                      className={`rf-intake-chip ${brief.stylePref === item ? 'is-active' : ''}`}
                      onClick={() => toggleSingle('stylePref', item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rf-intake-chip-group">
                <span className="rf-intake-chip-label">期望开工节奏</span>
                <div className="rf-intake-chips">
                  {TIMELINE_OPTIONS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      disabled={locked}
                      aria-pressed={brief.timeline === item}
                      className={`rf-intake-chip ${brief.timeline === item ? 'is-active' : ''}`}
                      onClick={() => toggleSingle('timeline', item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="rf-intake-chip-group">
              <span className="rf-intake-chip-label">常住家庭成员（可多选）</span>
              <div className="rf-intake-chips">
                {HOUSEHOLD_OPTIONS.map((item) => {
                  const active = brief.household.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      disabled={locked}
                      aria-pressed={active}
                      className={`rf-intake-chip ${active ? 'is-active' : ''}`}
                      onClick={() => toggleMulti('household', item)}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rf-intake-chip-group">
              <span className="rf-intake-chip-label">核心改造诉求（可多选）</span>
              <div className="rf-intake-chips">
                {PRIORITY_OPTIONS.map((item) => {
                  const active = brief.priorities.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      disabled={locked}
                      aria-pressed={active}
                      className={`rf-intake-chip ${active ? 'is-active' : ''}`}
                      onClick={() => toggleMulti('priorities', item)}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}

      <div className="rf-textarea-with-voice">
        <div className="rf-textarea-voice-bar">
          <span className="rf-textarea-voice-label">
            {projectId ? '补充项目沟通' : '装修需求 / 微信聊天文字'}
          </span>
          <VoiceInputButton
            token={token}
            disabled={locked}
            prompt="家装业主装修需求，户型面积、预算、原木奶油风格、厨房卫生间改造"
            onTranscribed={(text) => {
              const current = String(form.getFieldValue('text') || '');
              form.setFieldValue('text', appendTranscribedText(current, text));
            }}
          />
        </div>
        <ProFormTextArea
          name="text"
          fieldProps={{
            'aria-label': projectId ? '补充项目沟通' : '装修需求 / 微信聊天文字',
            rows: 4,
            maxLength: 20000,
            showCount: true,
            disabled: locked,
            placeholder:
              '补充具体生活习惯、已确定的品牌/电器型号、或直接粘贴微信沟通文字…',
          }}
        />
      </div>

      <Typography.Text strong>图片与文件</Typography.Text>
      <Upload.Dragger
        aria-label="上传资料"
        fileList={files}
        multiple
        maxCount={6}
        accept=".txt,.md,.pdf,.docx,.jpg,.jpeg,.png,.webp"
        disabled={locked}
        beforeUpload={(file) => {
          if (file.size > 20 * 1024 * 1024) {
            message.error('单个附件最多 20MB，请重新选择。');
            return Upload.LIST_IGNORE;
          }
          return false;
        }}
        onChange={({ fileList }) => setFiles(fileList.slice(0, 6))}
      >
        <p className="ant-upload-drag-icon">
          <InboxOutlined aria-hidden="true" />
        </p>
        <p>点击选择，或拖拽资料到这里</p>
        <p className="ant-upload-hint">
          最多 6 个文件，单个不超过 20MB，支持 TXT / PDF / DOCX / 图片
          <br />旧 DOC 请转为 DOCX，Mock 不识别图片内容。
        </p>
      </Upload.Dragger>
      <Space orientation="vertical" style={{ width: '100%' }}>
        {Object.values(uploaded.current)
          .filter((a) => a.parse_note)
          .map((a) => (
            <Alert
              key={a.id}
              type="warning"
              showIcon
              title={a.filename}
              description={a.parse_note}
            />
          ))}
      </Space>
      <ProFormCheckbox
        name="processing_consent"
        rules={[
          {
            validator: (_, value) =>
              value
                ? Promise.resolve()
                : Promise.reject(new Error('请同意资料处理说明')),
          },
        ]}
        disabled={locked}
      >
        我同意将主动提交的资料用于需求整理及装修服务，由后端及部署方配置的 AI
        服务处理。
      </ProFormCheckbox>
      {customer && !projectId && (
        <ProFormCheckbox name="marketing_consent" disabled={locked}>
          另行授权使用脱敏的已确认资料生成营销草稿（可选，可随时撤回）。
        </ProFormCheckbox>
      )}
    </ModalForm>
  );
}
