import {
  CheckCircleFilled,
  CloseCircleOutlined,
  HistoryOutlined,
  LockOutlined,
  MailOutlined,
  PhoneOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Avatar,
  Descriptions,
  Drawer,
  Empty,
  Space,
  Spin,
  Tag,
  Timeline,
  Typography,
} from 'antd';
import { useEffect, useState } from 'react';
import {
  date,
  getUserProfile,
  label,
  type UserProfileDetail,
} from '@/services/api';
import { COLORS } from '@/theme/tokens';

const ROLE_COLORS: Record<string, string> = {
  company_admin: 'gold',
  project_manager: 'blue',
  designer: 'purple',
  staff: 'cyan',
  customer: 'green',
};

const ACTION_LABELS: Record<string, string> = {
  demo_login: '公开沙箱登录',
  password_login: '员工登录',
  wechat_login: '微信登录',
  create_intake: '提交需求',
  upload_asset: '上传附件',
  extract_project_facts: 'AI 整理资料',
  approve_analysis: '确认分析',
  convert_project: '创建项目',
  generate_client_update: '生成汇报',
  update_client_report: '编辑/发布汇报',
  generate_marketing_copy: '生成营销草稿',
  update_task: '更新任务',
  draft_change_order: '发起变更',
  update_change: '更新变更',
  marketing_consent: '营销授权变更',
  rag_query: '知识库 RAG 检索',
  seed_knowledge_doc: '导入内置知识库',
  index_knowledge_doc: '知识库文本入库',
  upload_knowledge_doc: '上传知识库文件',
  delete_knowledge_doc: '删除知识库文档',
  staff_created: '创建员工账号',
  staff_password_changed: '修改员工密码',
};

type Props = {
  token: string;
  userId: string | null;
  onClose: () => void;
};

export default function UserProfileDrawer({ token, userId, onClose }: Props) {
  const [profile, setProfile] = useState<UserProfileDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId || !token) {
      setProfile(null);
      setError(null);
      return;
    }
    let live = true;
    setLoading(true);
    setError(null);
    getUserProfile(token, userId)
      .then((res) => {
        if (live) setProfile(res);
      })
      .catch((err) => {
        if (live) {
          setProfile(null);
          setError(err instanceof Error ? err.message : '无法加载该用户档案');
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [token, userId]);

  const contactScopeTag =
    profile?.access_scope.contact_access === 'full' ? (
      <Tag color="green">完整可见</Tag>
    ) : profile?.access_scope.contact_access === 'masked' ? (
      <Tag color="orange">脱敏显示</Tag>
    ) : (
      <Tag icon={<LockOutlined aria-hidden="true" />}>无权查看</Tag>
    );

  return (
    <Drawer
      title="成员档案与权限"
      open={Boolean(userId)}
      onClose={onClose}
      width={500}
      destroyOnClose
    >
      {loading ? (
        <div style={{ textAlign: 'center', padding: 48 }}>
          <Spin />
        </div>
      ) : error ? (
        <Alert type="error" showIcon title={error} />
      ) : profile ? (
        <div className="user-profile-drawer">
          <div className="user-profile-hero">
            <Avatar
              size={48}
              style={{
                background: COLORS.graphiteInk,
                color: COLORS.surfaceWhite,
                fontWeight: 700,
                fontSize: 18,
                flexShrink: 0,
              }}
            >
              {profile.name[0] || <UserOutlined />}
            </Avatar>
            <div className="user-profile-hero-meta">
              <div className="user-profile-name-row">
                <strong>{profile.name}</strong>
                <Tag color={ROLE_COLORS[profile.role] || 'default'}>
                  {profile.role_label || label(profile.role)}
                </Tag>
                {!profile.is_active && <Tag color="default">已停用</Tag>}
              </div>
              <div className="user-profile-sub">
                {profile.access_scope.can_view_real_name ? (
                  <span>实名：{profile.real_name || '未登记'}</span>
                ) : (
                  <span className="user-profile-locked">
                    <LockOutlined aria-hidden="true" /> 实名仅限授权角色查看
                  </span>
                )}
                {profile.job_title && <span>· {profile.job_title}</span>}
              </div>
            </div>
          </div>

          <section className="user-profile-section">
            <div className="user-profile-section-head">
              <h4>
                <PhoneOutlined aria-hidden="true" /> 联系方式
              </h4>
              {contactScopeTag}
            </div>
            {profile.access_scope.contact_access === 'hidden' ? (
              <div className="user-profile-restricted">
                <LockOutlined aria-hidden="true" />
                <span>
                  当前身份（{profile.access_scope.viewer_role_label}
                  ）无权查看该成员私人联系方式
                </span>
              </div>
            ) : (
              <Descriptions size="small" column={1} bordered>
                <Descriptions.Item
                  label={
                    <Space size={6}>
                      <PhoneOutlined aria-hidden="true" />
                      电话
                    </Space>
                  }
                >
                  <Typography.Text
                    copyable={profile.access_scope.contact_access === 'full'}
                  >
                    {profile.phone || '未登记'}
                  </Typography.Text>
                </Descriptions.Item>
                <Descriptions.Item
                  label={
                    <Space size={6}>
                      <MailOutlined aria-hidden="true" />
                      邮箱
                    </Space>
                  }
                >
                  <Typography.Text
                    copyable={profile.access_scope.contact_access === 'full'}
                  >
                    {profile.email || '未登记'}
                  </Typography.Text>
                </Descriptions.Item>
              </Descriptions>
            )}
          </section>

          <section className="user-profile-section">
            <div className="user-profile-section-head">
              <h4>
                <SafetyCertificateOutlined aria-hidden="true" /> 角色权限
              </h4>
              <Tag>查看视角：{profile.access_scope.viewer_role_label}</Tag>
            </div>
            <div className="user-perm-grid">
              {profile.permissions.map((perm) => (
                <div
                  key={perm.key}
                  className={`user-perm-item ${perm.allowed ? 'is-allow' : 'is-deny'}`}
                >
                  {perm.allowed ? (
                    <CheckCircleFilled aria-hidden="true" />
                  ) : (
                    <CloseCircleOutlined aria-hidden="true" />
                  )}
                  <span>{perm.label}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="user-profile-section">
            <div className="user-profile-section-head">
              <h4>
                <HistoryOutlined aria-hidden="true" /> 近期操作记录
              </h4>
              {profile.access_scope.can_view_audit_logs ? (
                <Tag color="blue">{profile.recent_audits.length} 条</Tag>
              ) : (
                <Tag icon={<LockOutlined aria-hidden="true" />}>受限</Tag>
              )}
            </div>
            {!profile.access_scope.can_view_audit_logs ? (
              <div className="user-profile-restricted">
                <LockOutlined aria-hidden="true" />
                <span>
                  {profile.audit_restricted_reason ||
                    '当前角色无权查看该成员的操作记录'}
                </span>
              </div>
            ) : profile.recent_audits.length ? (
              <Timeline
                items={profile.recent_audits.map((ev) => ({
                  key: ev.id,
                  color: 'blue',
                  children: (
                    <div className="user-audit-item">
                      <Space size={6} wrap>
                        <Tag>{ACTION_LABELS[ev.action] || ev.action}</Tag>
                        <span className="user-audit-time">
                          {date(ev.created_at)}
                        </span>
                      </Space>
                      {ev.trace_id && (
                        <code className="user-audit-trace">{ev.trace_id}</code>
                      )}
                    </div>
                  ),
                }))}
              />
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="暂无操作记录"
              />
            )}
          </section>
        </div>
      ) : null}
    </Drawer>
  );
}
