import { HighlightOutlined } from '@ant-design/icons';
import { PageContainer, ProCard } from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import { Button, Input, Select, Tag } from 'antd';
import { useEffect, useState } from 'react';
import { Blank, LoadError } from '@/components/common';
import { DraftEditor } from '@/components/Editors';
import { label } from '@/services/api';
export default function Marketing() {
  const w = useModel('workspace');
  useEffect(() => {
    void w.ensureDrafts();
  }, [w.ensureDrafts]);
  const [selected, setSelected] = useState(''),
    [query, setQuery] = useState(''),
    [type, setType] = useState('');
  const filtered = w.drafts.filter(
    (d) =>
      (!type || d.draft_type === type) &&
      (d.title + ' ' + d.body).includes(query),
  );
  const current = filtered.find((d) => d.id === selected) || filtered[0];
  return (
    <PageContainer
      title="营销草稿"
    >
      {w.error && <LoadError error={w.error} reload={w.refresh} />}
      <div className="marketing-filters">
        <Input.Search
          aria-label="搜索营销草稿"
          placeholder="搜索标题或正文"
          enterButton="搜索"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Select
          virtual={false}
          aria-label="草稿类型"
          allowClear
          placeholder="全部内容类型"
          value={type || undefined}
          onChange={(v) => setType(v || '')}
          options={['moments', 'case_study', 'follow_up'].map((value) => ({
            value,
            label: label(value),
          }))}
        />
        <Tag>{filtered.length} 份草稿</Tag>
      </div>
      <div className="document-workspace">
        <ProCard variant="outlined" title="内容库" className="document-index">
          {filtered.length ? (
            filtered.map((d) => (
              <Button
                type="text"
                key={d.id}
                className={
                  'document-index-item' +
                  (current?.id === d.id ? ' active' : '')
                }
                aria-current={current?.id === d.id ? 'true' : undefined}
                onClick={() => setSelected(d.id)}
              >
                <HighlightOutlined aria-hidden="true" />
                <span className="document-index-copy">
                  <strong>{d.title}</strong>
                  <small>
                    {w.projects.find((p) => p.id === d.project_id)?.name ||
                      '装修项目'}{' '}
                    / {label(d.draft_type)}
                  </small>
                </span>
              </Button>
            ))
          ) : (
            <div className="document-index-empty">
              暂无符合条件的草稿
              <small>在项目中生成并授权后会出现在这里</small>
            </div>
          )}
        </ProCard>
        <ProCard variant="outlined" className="document-content">
          {current ? (
            <DraftEditor key={current.id} draft={current} onSaved={w.refresh} />
          ) : (
            <Blank text="在项目中确认资料并取得客户本人授权后，即可生成营销草稿。" />
          )}
        </ProCard>
      </div>
    </PageContainer>
  );
}
