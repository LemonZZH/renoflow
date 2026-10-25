import {
  CopyOutlined,
  EditOutlined,
  EyeOutlined,
  SaveOutlined,
  SendOutlined,
} from '@ant-design/icons';
import {
  ProForm,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import {
  Alert,
  App,
  Button,
  Form,
  Segmented,
  Space,
  Tag,
  Typography,
} from 'antd';
import { useState } from 'react';
import { type Draft, patch, type Update } from '@/services/api';
import { Status, useJob } from './common';
export function DraftEditor({
  draft,
  onSaved,
}: {
  draft: Draft;
  onSaved: () => void;
}) {
  const { initialState } = useModel('@@initialState');
  const { message } = App.useApp();
  const { run, busy } = useJob();
  const [mode, setMode] = useState('edit');
  const [saved, setSaved] = useState({ title: draft.title, body: draft.body });
  const [values, setValues] = useState(saved);
  const [form] = Form.useForm();
  const dirty = values.title !== saved.title || values.body !== saved.body;
  return (
    <div className="document-editor" data-testid="draft-editor">
      <div className="document-toolbar">
        <Space>
          <Tag>可编辑草稿</Tag>
          <span className="muted">{values.body.length} 字</span>
        </Space>
        <Segmented
          value={mode}
          onChange={(v) => setMode(String(v))}
          options={[
            {
              value: 'edit',
              label: '编辑',
              icon: <EditOutlined aria-hidden="true" />,
            },
            {
              value: 'preview',
              label: '预览',
              icon: <EyeOutlined aria-hidden="true" />,
            },
          ]}
        />
      </div>
      <Alert
        type="info"
        showIcon
        title="仅使用客户授权的已确认事实，发布前请核查敏感信息与事实。"
      />
      <div hidden={mode !== 'edit'}>
        <ProForm
          name={'draft-' + draft.id}
          form={form}
          initialValues={saved}
          submitter={false}
          onValuesChange={(_, all) => setValues(all)}
          onFinish={async (v) =>
            run(async () => {
              const d = await patch<Draft>(
                '/marketing-drafts/' + draft.id,
                initialState?.token || '',
                v,
              );
              setSaved({ title: d.title, body: d.body });
              setValues({ title: d.title, body: d.body });
              form.setFieldsValue(d);
              onSaved();
            }, '文案已保存')
          }
        >
          <ProFormText
            name="title"
            label="文案标题"
            rules={[{ required: true, message: '请填写文案标题' }]}
            fieldProps={{ maxLength: 240 }}
          />
          <ProFormTextArea
            name="body"
            label="文案正文"
            rules={[{ required: true, message: '请填写文案正文' }]}
            fieldProps={{
              autoSize: { minRows: 12, maxRows: 24 },
              maxLength: 10000,
              showCount: true,
            }}
          />
        </ProForm>
      </div>
      <article hidden={mode !== 'preview'} className="document-paper">
        <span className="overline">RENOVATION STORIES</span>
        <h2>{values.title}</h2>
        <p>{values.body}</p>
        <div className="draft-tags">
          {draft.tags_json.map((t) => '#' + t).join(' ')}
        </div>
      </article>
      <div className="document-actions">
        <span className="muted">
          {dirty
            ? '有未保存的修改，保存后可复制。'
            : '草稿已保存，可人工复制发布。'}
        </span>
        <Space>
          <Button
            icon={<SaveOutlined aria-hidden="true" />}
            loading={busy}
            onClick={() => form.submit()}
          >
            保存草稿
          </Button>
          <Button
            type="primary"
            icon={<CopyOutlined aria-hidden="true" />}
            disabled={dirty || busy}
            onClick={() =>
              run(async () => {
                await navigator.clipboard.writeText(
                  saved.title + '\n\n' + saved.body,
                );
                message.success('已复制，请核对后发布');
              })
            }
          >
            复制草稿
          </Button>
        </Space>
      </div>
    </div>
  );
}
export function ReportEditor({
  report,
  onSaved,
  customer = false,
}: {
  report: Update;
  onSaved: () => void;
  customer?: boolean;
}) {
  const { initialState } = useModel('@@initialState');
  const { run, busy } = useJob();
  const [body, setBody] = useState(report.body),
    [mode, setMode] = useState('edit');
  const [form] = Form.useForm();
  if (customer)
    return (
      <article className="client-report">
        <Status value={report.status} />
        <p>{report.body}</p>
      </article>
    );
  async function save(status: string) {
    await run(
      async () => {
        const v = await form.validateFields();
        await patch('/client-updates/' + report.id, initialState?.token || '', {
          body: v.body,
          status,
        });
        onSaved();
      },
      status === 'published' ? '汇报已发布到客户项目。' : '汇报草稿已保存。',
    );
  }
  return (
    <div className="document-editor report-editor">
      <div className="document-toolbar">
        <Space>
          <Status value={report.status} />
          <Typography.Text type="secondary">{body.length} 字</Typography.Text>
        </Space>
        <Segmented
          value={mode}
          onChange={(v) => setMode(String(v))}
          options={[
            { value: 'edit', label: '编辑' },
            { value: 'preview', label: '客户预览' },
          ]}
        />
      </div>
      <Alert
        type="warning"
        showIcon
        title="依据已确认事实和任务状态整理，请核对后再发布给客户。"
      />
      <div hidden={mode !== 'edit'}>
        <ProForm
          name={'report-' + report.id}
          form={form}
          initialValues={{ body: report.body }}
          submitter={false}
          onValuesChange={(_, all) => setBody(all.body)}
        >
          <ProFormTextArea
            name="body"
            label="进度汇报内容"
            rules={[{ required: true }]}
            fieldProps={{
              autoSize: { minRows: 14, maxRows: 28 },
              maxLength: 10000,
              showCount: true,
            }}
          />
        </ProForm>
      </div>
      <article hidden={mode !== 'preview'} className="document-paper">
        <span className="overline">PROJECT UPDATE</span>
        <h2>装修项目进度汇报</h2>
        <p>{body}</p>
      </article>
      <div className="document-actions">
        <span className="muted">
          {report.status === 'published'
            ? '客户已可查看此汇报。'
            : '当前草稿仅企业成员可见。'}
        </span>
        <Space wrap>
          <Button
            loading={busy}
            icon={<SaveOutlined aria-hidden="true" />}
            onClick={() => save(report.status)}
          >
            保存{report.status === 'draft' ? '草稿' : '修改'}
          </Button>
          <Button
            type="primary"
            loading={busy}
            icon={<SendOutlined aria-hidden="true" />}
            onClick={() => save('published')}
          >
            确认并发布给客户
          </Button>
        </Space>
      </div>
    </div>
  );
}
