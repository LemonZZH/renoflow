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
  const uploaded = useRef<Record<string, Asset>>({});
  const formId = useId();
  const requestId = useRef(crypto.randomUUID());
  const [attempt, setAttempt] = useState<Record<string, unknown>>();
  const [form] = ProForm.useForm();
  return (
    <ModalForm
      name={'intake-' + formId}
      title={projectId ? '导入项目沟通' : '收集装修需求'}
      form={form}
      width={690}
      trigger={
        trigger || (
          <Button type="primary" icon={<PlusOutlined aria-hidden="true" />}>
            {customer ? '提交装修需求' : '登记需求'}
          </Button>
        )
      }
      modalProps={{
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
          const payload = attempt || {
            request_id: requestId.current,
            customer_name: values.customer_name || '项目客户',
            contact: values.contact || null,
            text: values.text || '',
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
          setFiles([]);
          uploaded.current = {};
          requestId.current = crypto.randomUUID();
          setAttempt(undefined);
        }
        return ok;
      }}
    >
      <p className="form-intro">
        主动提交文字、图片与文件，AI 辅助整理，工作人员核对后生效。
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
        <ProForm.Group>
          <ProFormText
            width="md"
            name="customer_name"
            label="客户称呼"
            rules={[{ required: true, message: '请填写客户称呼' }]}
            fieldProps={{ maxLength: 120, disabled: busy || !!attempt }}
          />
          <ProFormText
            width="md"
            name="contact"
            label="联系方式（选填）"
            fieldProps={{ maxLength: 160, disabled: busy || !!attempt }}
          />
        </ProForm.Group>
      )}
      <div className="rf-textarea-with-voice">
        <div className="rf-textarea-voice-bar">
          <span className="rf-textarea-voice-label">
            {projectId ? '补充项目沟通' : '装修需求 / 微信聊天文字'}
          </span>
          <VoiceInputButton
            token={token}
            disabled={busy || !!attempt}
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
            rows: 5,
            maxLength: 20000,
            showCount: true,
            disabled: busy || !!attempt,
            placeholder: '户型、预算、喜欢的风格，以及需要确认的材料和时间…',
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
        disabled={busy || !!attempt}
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
        disabled={busy || !!attempt}
      >
        我同意将主动提交的资料用于需求整理及装修服务，由后端及部署方配置的 AI
        服务处理。
      </ProFormCheckbox>
      {customer && !projectId && (
        <ProFormCheckbox name="marketing_consent" disabled={busy || !!attempt}>
          另行授权使用脱敏的已确认资料生成营销草稿（可选，可随时撤回）。
        </ProFormCheckbox>
      )}
    </ModalForm>
  );
}
