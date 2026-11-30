import { PageContainer, ProTable } from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import { Tag } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { LoadError } from '@/components/common';
import { type Audit, date } from '@/services/api';

const names: Record<string, string> = {
  mock_login: '进入演示',
  password_login: '员工登录',
  wechat_login: '微信登录',
  bootstrap_admin_created: '创建初始管理员',
  create_intake: '提交需求',
  upload_asset: '上传附件',
  extract_project_facts: 'AI 整理资料',
  approve_analysis: '确认分析',
  convert_project: '创建项目',
  generate_client_update: '生成汇报',
  update_client_report: '编辑或发布汇报',
  generate_marketing_copy: '生成营销草稿',
  edit_marketing_copy: '编辑营销草稿',
  update_task: '更新任务',
  draft_change_order: '发起变更',
  update_change: '更新变更',
  marketing_consent: '营销授权变更',
  delete_customer_data: '删除客户资料',
  staff_created: '创建员工账号',
  staff_password_changed: '修改员工密码',
  staff_deactivated: '停用员工账号',
  staff_activated: '启用员工账号',
};
export default function AuditPage() {
  const w = useModel('workspace');
  const [query, setQuery] = useState<{
    action?: string;
    entity_type?: string;
    created_range?: [string, string];
  }>({});
  return (
    <PageContainer
      title="操作记录"
      subTitle="记录资料处理、人工确认及授权操作，不保存资料正文。"
    >
      {w.error && <LoadError error={w.error} reload={w.refresh} />}
      <ProTable<Audit>
        rowKey="id"
        className="audit-table"
        headerTitle="最近 200 条操作"
        columns={[
          {
            title: '操作',
            dataIndex: 'action',
            valueEnum: Object.fromEntries(
              Object.entries(names).map(([k, v]) => [k, { text: v }]),
            ),
            render: (_, r) => <Tag>{names[r.action] || r.action}</Tag>,
          },
          { title: '对象类型', dataIndex: 'entity_type', responsive: ['md'] },
          {
            title: '操作人',
            dataIndex: 'actor_name',
            search: false,
            render: (_, r) => r.actor_name || '系统',
          },
          {
            title: '时间范围',
            dataIndex: 'created_range',
            valueType: 'dateRange',
            hideInTable: true,
          },
          {
            title: '对象编号',
            dataIndex: 'entity_id',
            search: false,
            ellipsis: true,
            responsive: ['lg'],
          },
          {
            title: '时间',
            dataIndex: 'created_at',
            search: false,
            render: (_, r) => date(r.created_at),
          },
        ]}
        dataSource={w.audits.filter(
          (a) =>
            (!query.action || a.action === query.action) &&
            (!query.entity_type || a.entity_type.includes(query.entity_type)) &&
            (!query.created_range?.[0] ||
              !query.created_range?.[1] ||
              (() => {
                const day = dayjs(
                  /Z$|[+-]\d\d:\d\d$/.test(a.created_at)
                    ? a.created_at
                    : a.created_at + 'Z',
                ).format('YYYY-MM-DD');
                return (
                  day >= dayjs(query.created_range[0]).format('YYYY-MM-DD') &&
                  day <= dayjs(query.created_range[1]).format('YYYY-MM-DD')
                );
              })()),
        )}
        onSubmit={setQuery}
        onReset={() => setQuery({})}
        search={{ defaultCollapsed: false }}
        options={{ reload: w.refresh }}
        loading={w.loading}
        pagination={{ defaultPageSize: 10 }}
      />
    </PageContainer>
  );
}
