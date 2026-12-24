import {
  BookOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  EyeOutlined,
  FileTextOutlined,
  InboxOutlined,
  MessageOutlined,
  PlusOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import {
  ModalForm,
  ProCard,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import {
  App,
  Button,
  Descriptions,
  Drawer,
  Select,
  Space,
  Tag,
  Tooltip,
  Upload,
  type UploadFile,
} from 'antd';
import { useState } from 'react';
import { Blank, Loading } from '@/components/common';
import {
  createKnowledgeDoc,
  date,
  deleteKnowledgeDoc,
  type KnowledgeDoc,
  label,
  seedKnowledge,
  uploadKnowledgeDoc,
} from '@/services/api';

export const VISIBILITY_OPTIONS = [
  { label: '组织共享（企业与客户均可见）', value: 'org_shared' },
  { label: '项目范围（仅关联项目可见）', value: 'project_scoped' },
  { label: '仅企业内部（客户不可检索）', value: 'staff_internal' },
];

type ProjectOption = { label: string; value: string };

type JobRunner = (
  fn: () => Promise<unknown>,
  okMessage?: string,
) => Promise<boolean>;

export interface DocManagerActionsProps {
  token: string;
  busy: boolean;
  run: JobRunner;
  projectOptions: ProjectOption[];
  onReload: () => void;
}

export function DocManagerActions({
  token,
  busy,
  run,
  projectOptions,
  onReload,
}: DocManagerActionsProps) {
  const { message } = App.useApp();
  const [uploadFiles, setUploadFiles] = useState<UploadFile[]>([]);

  return (
    <Space wrap size={8}>
      <Button
        key="seed"
        icon={<DatabaseOutlined aria-hidden="true" />}
        loading={busy}
        onClick={() =>
          run(async () => {
            const seeded = await seedKnowledge(token);
            onReload();
            message.success(`内置家装知识库已就绪（共 ${seeded.length} 篇）`);
          })
        }
      >
        导入内置家装知识库
      </Button>
      <ModalForm
        key="upload"
        title="上传文件到知识库"
        width={560}
        trigger={
          <Button icon={<UploadOutlined aria-hidden="true" />}>
            上传文件入库
          </Button>
        }
        onOpenChange={(open) => {
          if (!open) setUploadFiles([]);
        }}
        onFinish={async (values) => {
          const file = uploadFiles[0]?.originFileObj;
          if (!file) {
            message.warning('请先选择要上传的 TXT、MD、PDF 或 DOCX 文件');
            return false;
          }
          return run(async () => {
            const form = new FormData();
            form.set('file', file);
            if (values.title) form.set('title', values.title);
            form.set('visibility', values.visibility || 'org_shared');
            if (values.project_id) form.set('project_id', values.project_id);
            await uploadKnowledgeDoc(token, form);
            setUploadFiles([]);
            onReload();
          }, '文档已切片并写入知识库索引。');
        }}
      >
        <Upload.Dragger
          maxCount={1}
          accept=".txt,.md,.pdf,.docx"
          fileList={uploadFiles}
          beforeUpload={() => false}
          onChange={({ fileList }) => setUploadFiles(fileList.slice(-1))}
          style={{ marginBottom: 16 }}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined aria-hidden="true" />
          </p>
          <p className="ant-upload-text">点击或拖拽上传知识库文件</p>
          <p className="ant-upload-hint">
            支持 TXT、MD、PDF（自动保留页码）、DOCX（自动拆分正文与表格）
          </p>
        </Upload.Dragger>
        <ProFormText
          name="title"
          label="文档标题（选填）"
          placeholder="留空默认使用文件名"
          fieldProps={{ maxLength: 240 }}
        />
        <ProFormSelect
          name="visibility"
          label="可见与权限范围"
          initialValue="org_shared"
          options={VISIBILITY_OPTIONS}
          fieldProps={{ virtual: false }}
          rules={[{ required: true }]}
        />
        <ProFormSelect
          name="project_id"
          label="关联项目（仅项目范围文档选填）"
          options={projectOptions}
          placeholder="留空表示不限定具体项目"
          fieldProps={{ virtual: false, allowClear: true }}
        />
      </ModalForm>
      <ModalForm
        key="paste"
        title="粘贴 Markdown / 文本入库"
        width={620}
        trigger={
          <Button type="primary" icon={<PlusOutlined aria-hidden="true" />}>
            新建文档
          </Button>
        }
        onFinish={async (values) =>
          run(async () => {
            await createKnowledgeDoc(token, {
              title: values.title,
              content: values.content,
              visibility: values.visibility || 'org_shared',
              project_id: values.project_id || null,
            });
            onReload();
          }, '知识库文档已切片入库。')
        }
      >
        <ProFormText
          name="title"
          label="文档标题"
          placeholder="例如：深圳旧房水电改造验收标准"
          rules={[{ required: true, message: '请填写文档标题' }]}
          fieldProps={{ maxLength: 240 }}
        />
        <ProFormSelect
          name="visibility"
          label="可见与权限范围"
          initialValue="org_shared"
          options={VISIBILITY_OPTIONS}
          fieldProps={{ virtual: false }}
          rules={[{ required: true }]}
        />
        <ProFormSelect
          name="project_id"
          label="关联项目（选填）"
          options={projectOptions}
          placeholder="留空表示不限定具体项目"
          fieldProps={{ virtual: false, allowClear: true }}
        />
        <ProFormTextArea
          name="content"
          label="文档正文（支持 Markdown 标题分节）"
          placeholder="# 章节标题&#10;输入工艺规范、报价口径或项目补充说明..."
          rules={[{ required: true, message: '请填写文档内容' }]}
          fieldProps={{ rows: 8, maxLength: 60000 }}
        />
      </ModalForm>
    </Space>
  );
}

export interface DocManagerDrawerProps {
  token: string;
  docs: KnowledgeDoc[];
  loadingDocs: boolean;
  sending: boolean;
  busy: boolean;
  run: JobRunner;
  projectOptions: ProjectOption[];
  onReload: () => void;
  onAskDocument: (question: string) => void;
}

export default function DocManagerDrawer({
  token,
  docs,
  loadingDocs,
  sending,
  busy,
  run,
  projectOptions,
  onReload,
  onAskDocument,
}: DocManagerDrawerProps) {
  const { modal } = App.useApp();
  const [visFilter, setVisFilter] = useState<string>('all');
  const [previewDoc, setPreviewDoc] = useState<KnowledgeDoc | null>(null);

  const filteredDocs = docs.filter(
    (d) => visFilter === 'all' || d.visibility === visFilter,
  );

  const projectNameById = new Map(
    projectOptions.map((item) => [item.value, item.label]),
  );

  const confirmDeleteDoc = (doc: KnowledgeDoc) => {
    modal.confirm({
      title: `删除知识库文档「${doc.title}」？`,
      content: '将同时删除该文档生成的全部向量与文本切片，无法恢复。',
      okText: '确认删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () =>
        run(async () => {
          await deleteKnowledgeDoc(token, doc.id);
          if (previewDoc?.id === doc.id) setPreviewDoc(null);
          onReload();
        }, '文档已删除。'),
    });
  };

  return (
    <div className="rag-side-column">
      <ProCard
        variant="outlined"
        title={
          <Space>
            <BookOutlined aria-hidden="true" />
            已索引文档库
          </Space>
        }
        extra={<Tag>{filteredDocs.length} 篇</Tag>}
      >
        <div style={{ marginBottom: 12 }}>
          <Select
            virtual={false}
            aria-label="按可见范围筛选文档"
            style={{ width: '100%' }}
            value={visFilter}
            onChange={setVisFilter}
            options={[
              { label: '全部可见文档', value: 'all' },
              { label: '组织共享', value: 'org_shared' },
              { label: '项目范围', value: 'project_scoped' },
              { label: '仅企业内部', value: 'staff_internal' },
              { label: '客户私有附件', value: 'customer_private' },
            ]}
          />
        </div>

        {loadingDocs ? (
          <Loading />
        ) : filteredDocs.length ? (
          <div className="rag-doc-list rag-doc-list-scroll">
            {filteredDocs.map((doc) => (
              <div className="rag-doc-row" key={doc.id}>
                <FileTextOutlined
                  aria-hidden="true"
                  className="rag-doc-icon"
                />
                <div className="rag-doc-meta">
                  <strong>{doc.title}</strong>
                  <div className="rag-doc-subline">
                    <span>{label(doc.source_type)}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        doc.visibility === 'staff_internal'
                          ? 'is-internal'
                          : ''
                      }
                    >
                      {label(doc.visibility)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{doc.chunk_count} 切片</span>
                    <span aria-hidden="true">·</span>
                    <span>{date(doc.created_at)}</span>
                  </div>
                </div>
                <div className="rag-doc-actions">
                  <Tooltip title="查看文档索引详情">
                    <Button
                      type="text"
                      size="small"
                      aria-label={`预览 ${doc.title}`}
                      icon={<EyeOutlined aria-hidden="true" />}
                      onClick={() => setPreviewDoc(doc)}
                    />
                  </Tooltip>
                  <Tooltip title="针对此文档提问">
                    <Button
                      type="text"
                      size="small"
                      aria-label={`询问 ${doc.title}`}
                      icon={<MessageOutlined aria-hidden="true" />}
                      disabled={sending}
                      onClick={() =>
                        onAskDocument(
                          `请结合原文总结《${doc.title}》的核心规范与关键注意事项。`,
                        )
                      }
                    />
                  </Tooltip>
                  {doc.source_type === 'kb' && (
                    <Button
                      type="text"
                      danger
                      size="small"
                      aria-label={`删除 ${doc.title}`}
                      icon={<DeleteOutlined aria-hidden="true" />}
                      loading={busy}
                      onClick={() => confirmDeleteDoc(doc)}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Blank
            text="暂无已索引文档"
            action={
              <Button
                type="primary"
                loading={busy}
                onClick={() =>
                  run(async () => {
                    await seedKnowledge(token);
                    onReload();
                  }, '已导入内置家装知识库。')
                }
              >
                一键导入内置知识库
              </Button>
            }
          />
        )}
      </ProCard>

      <Drawer
        title={previewDoc?.title || '文档索引详情'}
        open={!!previewDoc}
        onClose={() => setPreviewDoc(null)}
        width={420}
        extra={
          previewDoc && (
            <Space size={6}>
              <Button
                type="primary"
                size="small"
                icon={<MessageOutlined aria-hidden="true" />}
                disabled={sending}
                onClick={() => {
                  const targetTitle = previewDoc.title;
                  setPreviewDoc(null);
                  onAskDocument(
                    `请结合原文总结《${targetTitle}》的核心规范与关键注意事项。`,
                  );
                }}
              >
                提问此文档
              </Button>
              {previewDoc.source_type === 'kb' && (
                <Button
                  danger
                  size="small"
                  icon={<DeleteOutlined aria-hidden="true" />}
                  loading={busy}
                  onClick={() => confirmDeleteDoc(previewDoc)}
                >
                  删除
                </Button>
              )}
            </Space>
          )
        }
      >
        {previewDoc && (
          <Descriptions column={1} bordered size="small">
            <Descriptions.Item label="文档标题">
              {previewDoc.title}
            </Descriptions.Item>
            <Descriptions.Item label="来源类型">
              <Tag>{label(previewDoc.source_type)}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="权限范围">
              <Tag
                color={
                  previewDoc.visibility === 'staff_internal'
                    ? 'red'
                    : previewDoc.visibility === 'org_shared'
                      ? 'green'
                      : 'default'
                }
              >
                {label(previewDoc.visibility)}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="已生成切片">
              {previewDoc.chunk_count} 个检索切片
            </Descriptions.Item>
            <Descriptions.Item label="关联项目">
              {previewDoc.project_id
                ? projectNameById.get(previewDoc.project_id) ||
                  previewDoc.project_id
                : '组织通用（未限定单项目）'}
            </Descriptions.Item>
            <Descriptions.Item label="入库时间">
              {date(previewDoc.created_at)}
            </Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>
    </div>
  );
}
