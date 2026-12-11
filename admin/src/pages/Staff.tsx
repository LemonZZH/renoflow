import {
  CheckCircleOutlined,
  EyeOutlined,
  LockOutlined,
  PlusOutlined,
  StopOutlined,
} from '@ant-design/icons';
import {
  PageContainer,
  ProForm,
  ProFormSelect,
  ProFormText,
  ProTable,
  type ProColumns,
} from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import { App, Button, Modal, Popconfirm, Space, Tag } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { Blank } from '@/components/common';
import UserProfileDrawer from '@/components/UserProfileDrawer';
import {
  ApiError,
  changeStaffPassword,
  createStaff,
  date,
  label,
  listStaff,
  setStaffStatus,
  type Staff,
} from '@/services/api';

const ROLE_COLORS: Record<string, string> = {
  company_admin: 'gold',
  project_manager: 'blue',
  designer: 'purple',
  staff: 'cyan',
};

function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : '请求未完成，请稍后重试。';
}

export default function StaffPage() {
  const { initialState } = useModel('@@initialState');
  const token = initialState?.token || '';
  const currentUserId = initialState?.currentUser?.id;
  const { message } = App.useApp();
  const [rows, setRows] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [passwordStaff, setPasswordStaff] = useState<Staff>();
  const [inspectUserId, setInspectUserId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const result = await listStaff(token);
      setRows(Array.isArray(result) ? result : []);
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setLoading(false);
    }
  }, [message, token]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const activeCount = rows.filter((row) => row.is_active).length;
  const columns: ProColumns<Staff>[] = [
    {
      title: '模拟名 / 实名',
      dataIndex: 'name',
      render: (_, row) => (
        <button
          type="button"
          className="staff-name-trigger"
          onClick={() => setInspectUserId(row.id)}
        >
          <strong>{row.name}</strong>
          <small>
            {row.real_name || '未登记实名'}
            {row.job_title ? ` · ${row.job_title}` : ''}
          </small>
        </button>
      ),
    },
    {
      title: '角色',
      dataIndex: 'role',
      render: (_, row) => (
        <Tag color={ROLE_COLORS[row.role] || 'default'}>{label(row.role)}</Tag>
      ),
    },
    {
      title: '联系方式',
      dataIndex: 'phone',
      responsive: ['md'],
      render: (_, row) => (
        <div className="staff-contact-cell">
          <span>{row.phone || '-'}</span>
          {row.email && <small>{row.email}</small>}
        </div>
      ),
    },
    {
      title: '登录账号',
      dataIndex: 'login_name',
      responsive: ['lg'],
      render: (_, row) => row.login_name || '沙箱账号',
    },
    {
      title: '状态',
      dataIndex: 'is_active',
      render: (_, row) =>
        row.is_active ? (
          <Tag color="success" icon={<CheckCircleOutlined aria-hidden="true" />}>
            启用
          </Tag>
        ) : (
          <Tag color="default" icon={<StopOutlined aria-hidden="true" />}>
            已停用
          </Tag>
        ),
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      responsive: ['xl'],
      render: (_, row) => date(row.created_at),
    },
    {
      title: '操作',
      valueType: 'option',
      render: (_, row) => {
        const self = row.id === currentUserId;
        return (
          <Space size={4} wrap>
            <Button
              type="link"
              size="small"
              icon={<EyeOutlined aria-hidden="true" />}
              onClick={() => setInspectUserId(row.id)}
            >
              档案
            </Button>
            <Button
              type="link"
              size="small"
              icon={<LockOutlined aria-hidden="true" />}
              onClick={() => setPasswordStaff(row)}
            >
              改密码
            </Button>
            <Popconfirm
              title={row.is_active ? '停用这个账号？' : '重新启用这个账号？'}
              okText={row.is_active ? '停用' : '启用'}
              cancelText="取消"
              disabled={self && row.is_active}
              onConfirm={async () => {
                try {
                  await setStaffStatus(token, row.id, !row.is_active);
                  message.success(row.is_active ? '账号已停用' : '账号已启用');
                  await reload();
                } catch (error) {
                  message.error(errorText(error));
                }
              }}
            >
              <Button
                type="link"
                size="small"
                disabled={self && row.is_active}
              >
                {row.is_active ? '停用' : '启用'}
              </Button>
            </Popconfirm>
          </Space>
        );
      },
    },
  ];

  return (
    <PageContainer
      title="角色与成员"
      extra={[
        <Button
          key="create"
          type="primary"
          icon={<PlusOutlined aria-hidden="true" />}
          onClick={() => setCreateOpen(true)}
        >
          创建成员账号
        </Button>,
      ]}
    >
      <div className="list-summary-strip staff-summary">
        <span>
          <b>{rows.length}</b> 位企业成员
        </span>
        <span>
          <i className="status-dot" />
          <b>{activeCount}</b> 已启用
        </span>
        <span>
          <i className="status-dot warning" />
          <b>{rows.length - activeCount}</b> 已停用
        </span>
      </div>
      <ProTable<Staff>
        rowKey="id"
        className="staff-table"
        search={false}
        headerTitle="成员列表"
        options={{ reload, density: true, setting: false }}
        loading={loading}
        dataSource={rows}
        pagination={{ defaultPageSize: 10 }}
        locale={{
          emptyText: <Blank text="暂无企业成员账号" />,
        }}
        columns={columns}
      />

      <UserProfileDrawer
        token={token}
        userId={inspectUserId}
        onClose={() => setInspectUserId(null)}
      />

      <Modal
        title="创建成员账号"
        open={createOpen}
        footer={null}
        destroyOnClose
        width={540}
        onCancel={() => setCreateOpen(false)}
      >
        <ProForm
          layout="vertical"
          submitter={{ searchConfig: { submitText: '创建账号', resetText: '取消' } }}
          onReset={() => setCreateOpen(false)}
          onFinish={async (values) => {
            try {
              await createStaff(token, {
                login: values.login,
                password: values.password,
                name: values.name,
                real_name: values.real_name,
                job_title: values.job_title,
                phone: values.phone,
                email: values.email,
                role: values.role,
              });
              message.success('成员账号已创建');
              setCreateOpen(false);
              await reload();
              return true;
            } catch (error) {
              message.error(errorText(error));
              return false;
            }
          }}
        >
          <ProFormText
            name="name"
            label="模拟名（对外展示名）"
            placeholder="例如：星辰总控 / 筑匠工长"
            rules={[{ required: true, message: '请输入模拟名' }]}
            fieldProps={{ maxLength: 80 }}
          />
          <ProFormText
            name="real_name"
            label="真实姓名"
            placeholder="例如：周明远"
            rules={[{ required: true, message: '请输入真实姓名' }]}
            fieldProps={{ maxLength: 80 }}
          />
          <ProFormSelect
            name="role"
            label="角色权限"
            initialValue="project_manager"
            options={[
              { label: '企业管理员', value: 'company_admin' },
              { label: '项目经理', value: 'project_manager' },
              { label: '主案设计师', value: 'designer' },
              { label: '工程/客服顾问', value: 'staff' },
            ]}
            rules={[{ required: true }]}
          />
          <ProFormText
            name="job_title"
            label="岗位头衔"
            placeholder="例如：高级工程项目经理"
            fieldProps={{ maxLength: 80 }}
          />
          <ProFormText
            name="phone"
            label="联系电话"
            placeholder="138-0013-8801"
            fieldProps={{ maxLength: 40 }}
          />
          <ProFormText
            name="email"
            label="工作邮箱"
            placeholder="name@renoflow.studio"
            fieldProps={{ maxLength: 160 }}
          />
          <ProFormText
            name="login"
            label="登录账号"
            rules={[{ required: true, message: '请输入登录账号' }]}
            fieldProps={{ maxLength: 80, autoComplete: 'username' }}
          />
          <ProFormText.Password
            name="password"
            label="初始密码"
            rules={[{ required: true, min: 12, message: '密码至少 12 位' }]}
            fieldProps={{ maxLength: 256, autoComplete: 'new-password' }}
          />
        </ProForm>
      </Modal>

      <Modal
        title={'修改密码 · ' + (passwordStaff?.name || '')}
        open={!!passwordStaff}
        footer={null}
        destroyOnClose
        width={500}
        onCancel={() => setPasswordStaff(undefined)}
      >
        <ProForm
          layout="vertical"
          submitter={{ searchConfig: { submitText: '保存新密码', resetText: '取消' } }}
          onReset={() => setPasswordStaff(undefined)}
          onFinish={async (values) => {
            if (!passwordStaff) return false;
            try {
              await changeStaffPassword(token, passwordStaff.id, { password: values.password });
              message.success('密码已更新');
              setPasswordStaff(undefined);
              return true;
            } catch (error) {
              message.error(errorText(error));
              return false;
            }
          }}
        >
          <ProFormText.Password
            name="password"
            label="新密码"
            rules={[{ required: true, min: 12, message: '密码至少 12 位' }]}
            fieldProps={{ maxLength: 256, autoComplete: 'new-password' }}
          />
        </ProForm>
      </Modal>
    </PageContainer>
  );
}
