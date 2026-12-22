import { ExperimentOutlined } from '@ant-design/icons';
import {
  PageContainer,
  type ProColumns,
  ProTable,
} from '@ant-design/pro-components';
import { history, Link, useModel } from '@umijs/max';
import { Avatar, Button } from 'antd';
import { useState } from 'react';
import { LoadError, Status, useJob } from '@/components/common';
import IntakeModal from '@/components/IntakeModal';
import {
  analyzeIntakeStream,
  date,
  type Intake,
  type Lead,
  post,
  sample,
} from '@/services/api';
export default function Leads() {
  const { initialState } = useModel('@@initialState');
  const w = useModel('workspace');
  const { run, busy } = useJob();
  const [query, setQuery] = useState<Record<string, string>>({});
  const filtered = w.leads.filter(
    (l) =>
      (!query.customer_name ||
        (l.customer_name + ' ' + l.contact).includes(query.customer_name)) &&
      (!query.status || l.status === query.status) &&
      (!query.source || l.source === query.source),
  );
  const columns: ProColumns<Lead>[] = [
    {
      title: '客户 / 联系方式',
      dataIndex: 'customer_name',
      fieldProps: { placeholder: '搜索客户或联系方式' },
      render: (_, l) => {
        const initial = Array.from((l.customer_name || '客').trim())[0] || '客';
        return (
          <Link to={'/leads/' + l.id} className="person-cell">
            <Avatar shape="square">{initial}</Avatar>
            <span>
              <strong title={l.customer_name}>{l.customer_name}</strong>
              <small title={l.contact || ''}>
                {l.contact || '未填写联系方式'}
              </small>
            </span>
          </Link>
        );
      },
    },
    {
      title: '需求画像',
      search: false,
      render: (_, l) => {
        const summary =
          Object.values(l.profile_json).filter(Boolean).join(' / ') ||
          '等待 AI 整理与人工核对';
        return (
          <span className="lead-profile-cell" title={summary}>
            {summary}
          </span>
        );
      },
    },
    {
      title: '状态',
      dataIndex: 'status',
      valueEnum: {
        new: { text: '新线索' },
        qualified: { text: '已核对' },
        converted: { text: '已转项目' },
      },
      render: (_, l) => <Status value={l.status} />,
    },
    {
      title: '来源',
      dataIndex: 'source',
      valueEnum: {
        mini_program: { text: '客户提交' },
        staff_intake: { text: '公司代录' },
      },
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      search: false,
      sorter: (a, b) => a.created_at.localeCompare(b.created_at),
      render: (_, l) => date(l.created_at),
    },
    {
      title: '操作',
      valueType: 'option',
      render: (_, l) => (
        <Link to={'/leads/' + l.id}>
          查看需求
        </Link>
      ),
    },
  ];
  return (
    <PageContainer
      title="客户线索"
      extra={[<IntakeModal key="intake" />]}
    >
      {w.error && <LoadError error={w.error} reload={w.refresh} />}
      <div className="list-summary-strip">
        <span>
          <b>{w.leads.length}</b> 全部线索
        </span>
        <span>
          <i className="status-dot warning" />
          <b>{w.leads.filter((l) => l.status === 'new').length}</b> 待核对
        </span>
        <span>
          <i className="status-dot" />
          <b>{w.leads.filter((l) => l.status === 'converted').length}</b>{' '}
          已转项目
        </span>
      </div>
      <ProTable<Lead>
        rowKey="id"
        columns={columns}
        dataSource={filtered}
        loading={w.loading}
        headerTitle="线索工作台"
        search={{ labelWidth: 'auto', defaultCollapsed: false }}
        onSubmit={(values) => setQuery(values)}
        onReset={() => setQuery({})}
        options={{ reload: w.refresh, density: true, setting: true }}
        pagination={{ defaultPageSize: 8, showSizeChanger: true }}
        scroll={{ x: 900 }}
        toolBarRender={() => [
          <Button
            key="seed"
            icon={<ExperimentOutlined aria-hidden="true" />}
            loading={busy}
            onClick={() =>
              run(async () => {
                const token = initialState?.token || '';
                const intake = await post<Intake>('/intakes', token, {
                  customer_name: '林女士（示例）',
                  text: sample,
                  processing_consent: true,
                  marketing_consent: false,
                });
                await analyzeIntakeStream(intake.id, token);
                history.push('/leads/' + intake.lead_id);
              }, '已导入示例线索并完成 AI 分析')
            }
          >
            导入示例线索
          </Button>,
        ]}
      />
    </PageContainer>
  );
}
