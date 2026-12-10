import {
  BookOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  FileTextOutlined,
  InboxOutlined,
  PlusOutlined,
  SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import {
  ModalForm,
  PageContainer,
  ProCard,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import {
  Alert,
  App,
  Button,
  Divider,
  Input,
  Segmented,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
  Upload,
  type UploadFile,
} from 'antd';
import { useEffect, useState } from 'react';
import { Blank, LoadError, Loading, useJob } from '@/components/common';
import {
  createKnowledgeDoc,
  date,
  deleteKnowledgeDoc,
  health,
  type Health,
  type KnowledgeDoc,
  type KnowledgeQueryResponse,
  label,
  listKnowledgeDocs,
  queryKnowledge,
  seedKnowledge,
  uploadKnowledgeDoc,
} from '@/services/api';

const SAMPLE_QUERIES = [
  '卫生间防水闭水试验要做多少小时，淋浴区刷多高？',
  '厨房台面从石英石换成岩板有什么风险和加工周期？',
  '木饰面按展开面积改按投影面积计价要走什么流程？',
  '定制柜和成品木门交期多久，深圳回南天对油漆有什么影响？',
];

const VISIBILITY_OPTIONS = [
  { label: '组织共享（企业与客户均可见）', value: 'org_shared' },
  { label: '项目范围（仅关联项目可见）', value: 'project_scoped' },
  { label: '仅企业内部（客户不可检索）', value: 'staff_internal' },
];

export default function Knowledge() {
  const { initialState } = useModel('@@initialState');
  const workspace = useModel('workspace');
  const token = initialState?.token || '';
  const { message, modal } = App.useApp();
  const { run, busy } = useJob();

  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [healthState, setHealthState] = useState<Health | undefined>();
  const [version, setVersion] = useState(0);

  const [visFilter, setVisFilter] = useState<string>('all');
  const [queryText, setQueryText] = useState<string>(SAMPLE_QUERIES[0]);
  const [mode, setMode] = useState<'hybrid' | 'bm25' | 'vector'>('hybrid');
  const [useRerank, setUseRerank] = useState<boolean>(true);
  const [generateAnswer, setGenerateAnswer] = useState<boolean>(true);
  const [projectScope, setProjectScope] = useState<string | undefined>(undefined);
  const [topK, setTopK] = useState<number>(4);
  const [searching, setSearching] = useState<boolean>(false);
  const [result, setResult] = useState<KnowledgeQueryResponse | null>(null);
  const [uploadFiles, setUploadFiles] = useState<UploadFile[]>([]);

  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    health().then(setHealthState).catch(() => setHealthState(undefined));
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    setLoadingDocs(true);
    setLoadError('');
    listKnowledgeDocs(token)
      .then((rows) => {
        if (active) setDocs(rows);
      })
      .catch((e: Error) => {
        if (active) setLoadError(e.message);
      })
      .finally(() => {
        if (active) setLoadingDocs(false);
      });
    return () => {
      active = false;
    };
  }, [token, version]);

  async function executeQuery(customQuery?: string) {
    const q = (customQuery ?? queryText).trim();
    if (!q) {
      message.warning('请输入检索问题或关键词');
      return;
    }
    if (customQuery !== undefined) setQueryText(customQuery);
    setSearching(true);
    try {
      const res = await queryKnowledge(token, {
        query: q,
        top_k: topK,
        mode,
        use_rerank: useRerank,
        generate_answer: generateAnswer,
        project_id: projectScope || null,
      });
      setResult(res);
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSearching(false);
    }
  }

  const filteredDocs = docs.filter(
    (d) => visFilter === 'all' || d.visibility === visFilter,
  );
  const totalChunks = docs.reduce((acc, d) => acc + d.chunk_count, 0);
  const projectOptions = workspace.projects.map((p) => ({
    label: p.name,
    value: p.id,
  }));

  return (
    <PageContainer
      title="知识库与 RAG 检索"
      subTitle="文档解析切片（保留来源与页码）→ Embedding → BM25 + 向量 RRF 混合检索 → Rerank → 原文引用回答"
      extra={[
        <Button
          key="seed"
          icon={<DatabaseOutlined aria-hidden="true" />}
          loading={busy}
          onClick={() =>
            run(async () => {
              const seeded = await seedKnowledge(token);
              reload();
              message.success(`内置家装知识库已就绪（共 ${seeded.length} 篇）`);
            })
          }
        >
          导入内置家装知识库
        </Button>,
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
              reload();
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
        </ModalForm>,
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
              reload();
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
        </ModalForm>,
      ]}
    >
      {loadError && <LoadError error={loadError} reload={reload} />}

      <div className="rag-status-strip">
        <Space wrap size={8}>
          <Tag icon={<DatabaseOutlined aria-hidden="true" />}>
            检索引擎：{healthState?.db_backend || 'sqlite'}
          </Tag>
          <Tag>
            Embedding：{healthState?.embedding_provider || 'hash'}
          </Tag>
          <Tag>
            对话模型：{healthState?.model || healthState?.provider || 'mock'}
          </Tag>
          <Tag color="geekblue">
            已索引 {docs.length} 篇文档 · {totalChunks} 个切片
          </Tag>
        </Space>
      </div>

      <div className="rag-workspace">
        <div className="rag-main-column">
          <ProCard
            variant="outlined"
            title={
              <Space>
                <SearchOutlined aria-hidden="true" />
                RAG 混合检索与带出处问答
              </Space>
            }
          >
            <div className="rag-samples">
              <Typography.Text type="secondary">快捷演示问句：</Typography.Text>
              <Space wrap size={6}>
                {SAMPLE_QUERIES.map((q) => (
                  <Button
                    key={q}
                    size="small"
                    type={queryText === q ? 'primary' : 'default'}
                    ghost={queryText === q}
                    onClick={() => executeQuery(q)}
                  >
                    {q.slice(0, 18)}…
                  </Button>
                ))}
              </Space>
            </div>

            <div className="rag-search-bar">
              <Input.Search
                aria-label="知识库检索问题"
                size="large"
                placeholder="输入家装工艺、材料报价、工期或项目附件相关问题…"
                enterButton="检索并回答"
                loading={searching}
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                onSearch={(val) => executeQuery(val)}
              />
            </div>

            <div className="rag-controls">
              <Segmented
                aria-label="检索模式"
                value={mode}
                onChange={(v) => setMode(v as 'hybrid' | 'bm25' | 'vector')}
                options={[
                  { label: '混合 RRF', value: 'hybrid' },
                  { label: 'BM25 词法', value: 'bm25' },
                  { label: '向量语义', value: 'vector' },
                ]}
              />
              <Space size={6}>
                <Switch
                  aria-label="启用 Rerank 重排"
                  checked={useRerank}
                  onChange={setUseRerank}
                  size="small"
                />
                <span>Rerank 重排</span>
              </Space>
              <Space size={6}>
                <Switch
                  aria-label="生成带引用回答"
                  checked={generateAnswer}
                  onChange={setGenerateAnswer}
                  size="small"
                />
                <span>生成带引用回答</span>
              </Space>
              <Select
                virtual={false}
                aria-label="Top K"
                size="small"
                style={{ width: 96 }}
                value={topK}
                onChange={setTopK}
                options={[3, 4, 5, 8].map((k) => ({
                  label: `Top ${k}`,
                  value: k,
                }))}
              />
              {projectOptions.length > 0 && (
                <Select
                  virtual={false}
                  aria-label="按项目范围筛选"
                  size="small"
                  allowClear
                  placeholder="全部可见项目"
                  style={{ minWidth: 150 }}
                  value={projectScope}
                  onChange={(v) => setProjectScope(v)}
                  options={projectOptions}
                />
              )}
            </div>

            {!docs.length && !loadingDocs && (
              <Alert
                type="info"
                showIcon
                style={{ marginTop: 16 }}
                title="知识库当前为空"
                description="可点击右上角「导入内置家装知识库」一键加载 3 篇家装施工/报价/工期规范，或上传自己的 MD/PDF/DOCX 文件立即演示。"
              />
            )}

            {result && (
              <div className="rag-result-section">
                <div className="rag-result-meta">
                  <Space wrap size={6}>
                    <Tag color="blue">模式：{result.mode}</Tag>
                    <Tag color={result.reranked ? 'orange' : undefined}>
                      {result.reranked ? 'Rerank 已开启' : '未重排'}
                    </Tag>
                    <Tag>后端：{result.backend}</Tag>
                    <Tag>Embedding：{result.embedding_model}</Tag>
                    <Tag>{result.latency_ms} ms</Tag>
                    <Tag color="green">{label(result.answer_mode)}</Tag>
                  </Space>
                </div>

                <div className="rag-answer-box">
                  <h4>带原文出处回答</h4>
                  <Typography.Paragraph className="rag-answer-text">
                    {result.answer}
                  </Typography.Paragraph>
                  {result.citations.length > 0 && (
                    <div className="rag-citation-list">
                      <Typography.Text type="secondary">
                        引用出处：
                      </Typography.Text>
                      <Space wrap size={6}>
                        {result.citations.map((c) => (
                          <Tag key={c.citation} color="volcano">
                            {c.citation}
                            {c.section ? ` · ${c.section}` : ''}
                          </Tag>
                        ))}
                      </Space>
                    </div>
                  )}
                </div>

                <Divider titlePlacement="left">
                  命中切片与分项得分（{result.hits.length} 条）
                </Divider>

                {result.hits.length ? (
                  <div className="rag-hits-list">
                    {result.hits.map((hit, idx) => (
                      <article className="rag-hit-card" key={hit.chunk_id}>
                        <div className="rag-hit-head">
                          <Space wrap size={6}>
                            <Tag color="processing">#{idx + 1}</Tag>
                            <strong>{hit.citation}</strong>
                            {hit.section && <Tag>{hit.section}</Tag>}
                            <Tag
                              color={
                                hit.visibility === 'staff_internal'
                                  ? 'red'
                                  : hit.visibility === 'customer_private'
                                    ? 'purple'
                                    : 'default'
                              }
                            >
                              {label(hit.visibility)}
                            </Tag>
                          </Space>
                          <Space wrap size={4} className="rag-score-pills">
                            <Tag>Rerank {hit.rerank_score.toFixed(3)}</Tag>
                            <Tag>RRF {hit.rrf_score.toFixed(4)}</Tag>
                            <Tag>BM25 {hit.bm25_score.toFixed(2)}</Tag>
                            <Tag>Vec {hit.vector_score.toFixed(3)}</Tag>
                          </Space>
                        </div>
                        <p className="rag-hit-content">{hit.content}</p>
                      </article>
                    ))}
                  </div>
                ) : (
                  <Blank text="当前权限范围内未命中相关切片，请尝试导入知识库或调整关键词。" />
                )}
              </div>
            )}
          </ProCard>
        </div>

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
              <div className="rag-doc-list">
                {filteredDocs.map((doc) => (
                  <div className="rag-doc-row" key={doc.id}>
                    <FileTextOutlined aria-hidden="true" className="rag-doc-icon" />
                    <div className="rag-doc-meta">
                      <strong>{doc.title}</strong>
                      <Space wrap size={4} style={{ marginTop: 4 }}>
                        <Tag>{label(doc.source_type)}</Tag>
                        <Tag
                          color={
                            doc.visibility === 'staff_internal'
                              ? 'red'
                              : doc.visibility === 'org_shared'
                                ? 'green'
                                : 'default'
                          }
                        >
                          {label(doc.visibility)}
                        </Tag>
                        <Tag>{doc.chunk_count} 切片</Tag>
                      </Space>
                      <small>{date(doc.created_at)}</small>
                    </div>
                    {doc.source_type === 'kb' && (
                      <Button
                        type="text"
                        danger
                        size="small"
                        aria-label={`删除 ${doc.title}`}
                        icon={<DeleteOutlined aria-hidden="true" />}
                        loading={busy}
                        onClick={() =>
                          modal.confirm({
                            title: `删除知识库文档「${doc.title}」？`,
                            content: '将同时删除该文档生成的全部向量与文本切片，无法恢复。',
                            okText: '确认删除',
                            cancelText: '取消',
                            okButtonProps: { danger: true },
                            onOk: () =>
                              run(async () => {
                                await deleteKnowledgeDoc(token, doc.id);
                                reload();
                              }, '文档已删除。'),
                          })
                        }
                      />
                    )}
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
                        reload();
                      }, '已导入内置家装知识库。')
                    }
                  >
                    一键导入内置知识库
                  </Button>
                }
              />
            )}
          </ProCard>
        </div>
      </div>
    </PageContainer>
  );
}
