import {
  CheckCircleOutlined,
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
import { ApiError, changeStaffPassword, createStaff, date, listStaff, setStaffStatus, type Staff } from '@/services/api';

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
      title: '员工',
      dataIndex: 'name',
      render: (_, row) => <strong>{row.name}</strong>,
    },
    {
      title: '登录账号',
      dataIndex: 'login_name',
      copyable: true,
      render: (_, row) => row.login_name || '未设置（仅演示账号）',
    },
    {
      title: '权限',
      dataIndex: 'role',
      responsive: ['md'],
      render: (_, row) => (
        <Tag color={row.role === 'company_admin' ? 'gold' : 'blue'}>
          {row.role === 'company_admin' ? '企业管理员' : '员工'}
        </Tag>
      ),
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
      responsive: ['lg'],
      render: (_, row) => date(row.created_at),
    },
    {
      title: '操作',
      valueType: 'option',
      render: (_, row) => {
        const self = row.id === currentUserId;
        return (
          <Space size={8} wrap>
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
              description={
                row.is_active
                  ? '停用后无法登录企业工作台。'
                  : '启用后可继续使用原密码登录。'
              }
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
                title={self && row.is_active ? '当前登录账号不能停用' : undefined}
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
      title="员工账号"
      subTitle="管理企业工作台的登录账号、权限和可用状态。"
      extra={[
        <Button
          key="create"
          type="primary"
          icon={<PlusOutlined aria-hidden="true" />}
          onClick={() => setCreateOpen(true)}
        >
          创建员工账号
        </Button>,
      ]}
    >
      <div className="list-summary-strip staff-summary">
        <span>
          <b>{rows.length}</b> 个企业账号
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
        headerTitle="账号列表"
        options={{ reload, density: true, setting: false }}
        loading={loading}
        dataSource={rows}
        pagination={{ defaultPageSize: 10 }}
        locale={{
          emptyText: <Blank text="还没有企业员工账号，请先创建一个账号。" />,
        }}
        columns={columns}
      />
      <Modal
        title="创建员工账号"
        open={createOpen}
        footer={null}
        destroyOnClose
        width={520}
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
                role: values.role,
              });
              message.success('员工账号已创建');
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
            label="员工姓名"
            rules={[{ required: true, message: '请输入员工姓名' }]}
            fieldProps={{ maxLength: 80, autoComplete: 'name' }}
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
          <ProFormText.Password
            name="confirmPassword"
            label="确认密码"
            dependencies={['password']}
            rules={[
              { required: true, message: '请再次输入密码' },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  return !value || getFieldValue('password') === value
                    ? Promise.resolve()
                    : Promise.reject(new Error('两次输入的密码不一致'));
                },
              }),
            ]}
            fieldProps={{ maxLength: 256, autoComplete: 'new-password' }}
          />
          <ProFormSelect
            name="role"
            label="权限"
            initialValue="staff"
            options={[
              { label: '员工', value: 'staff' },
              { label: '企业管理员', value: 'company_admin' },
            ]}
            extra="企业管理员可以管理员工账号和查看操作记录。"
            rules={[{ required: true }]}
          />
        </ProForm>
      </Modal>
      <Modal
        title={'修改密码 · ' + (passwordStaff?.name || '')}
        open={!!passwordStaff}
        footer={null}
        destroyOnClose
        width={520}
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
          <ProFormText.Password
            name="confirmPassword"
            label="确认新密码"
            dependencies={['password']}
            rules={[
              { required: true, message: '请再次输入新密码' },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  return !value || getFieldValue('password') === value
                    ? Promise.resolve()
                    : Promise.reject(new Error('两次输入的密码不一致'));
                },
              }),
            ]}
            fieldProps={{ maxLength: 256, autoComplete: 'new-password' }}
          />
        </ProForm>
      </Modal>
    </PageContainer>
  );
}
