import {
  ArrowRightOutlined,
  ExperimentOutlined,
  HomeOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { ProForm, ProFormText } from '@ant-design/pro-components';
import { history, useModel, useSearchParams } from '@umijs/max';
import { Alert, App, Button, Divider, Segmented, Tag } from 'antd';
import { useEffect, useState } from 'react';
import {
  type DemoSession,
  type Health,
  health,
  post,
  type Session,
} from '@/services/api';
import { type Mode, safeRedirect, verify } from '@/services/session';

const DEMO_SANDBOX_KEY = 'renoflow_demo_sandbox';

export default function Login() {
  const [query] = useSearchParams();
  const [mode, setMode] = useState<Mode>(
    query.get('mode') === 'customer' ? 'customer' : 'admin',
  );
  const [adminSandbox, setAdminSandbox] = useState(false);
  const [healthState, setHealthState] = useState<Health | undefined>();
  const [sandboxId, setSandboxId] = useState<string>(
    () => localStorage.getItem(DEMO_SANDBOX_KEY) || '',
  );
  const { setInitialState } = useModel('@@initialState');
  const { message } = App.useApp();

  useEffect(() => {
    health()
      .then(setHealthState)
      .catch(() => setHealthState(undefined));
  }, []);

  const demoEnabled = Boolean(healthState?.demo_mode);
  const useSandbox =
    demoEnabled && (mode === 'customer' || (mode === 'admin' && adminSandbox));
  const customerUnavailable = mode === 'customer' && !demoEnabled;

  const heading =
    mode === 'customer'
      ? '开始规划你的家'
      : useSandbox
        ? '进入公开沙箱工作室'
        : '登录工作室';
  const subtitle =
    mode === 'customer'
      ? '提交需求、查看进展，确认每一个重要变化。'
      : '让客户需求、项目协作、知识库检索与链路观测井然有序。';

  return (
    <div className="login-page">
      <section className="login-story">
        <div className="brand">
          <span className="brand-symbol">
            <HomeOutlined aria-hidden="true" />
          </span>
          <strong>
            RenoFlow<small>AI STUDIO</small>
          </strong>
        </div>
        <div className="login-story-copy">
          <Tag className="login-eyebrow">ARCHITECTURAL AI WORKSPACE</Tag>
          <h1>
            把分散的装修沟通，
            <br />
            变成可核对、可追踪的交付。
          </h1>
          <p>
            客户需求与图纸上传 → AI 结构化整理与工具调用 → 人工审批生成正式任务与变更 → 全链路 Trace 审计可回溯。
          </p>
          <div className="login-pillars">
            <div className="login-pillar">
              <strong>SSE 流式 &amp; 校准</strong>
              <span>结构化校验 · 失败自动修复 · 置信度上限校准</span>
            </div>
            <div className="login-pillar">
              <strong>Function Calling</strong>
              <span>读写严格分层 · 幂等写提案经人工审批落库</span>
            </div>
            <div className="login-pillar">
              <strong>pgvector 混合 RAG</strong>
              <span>BM25 + 向量 RRF · Rerank · 原文页码引用</span>
            </div>
            <div className="login-pillar">
              <strong>全链路可观测</strong>
              <span>X-Trace-Id · 分阶段耗时 · 错误分类复盘</span>
            </div>
          </div>
          <div className="login-workflow">
            <span>01 收集需求</span>
            <span>02 人工核对</span>
            <span>03 有序推进</span>
          </div>
        </div>
        <footer>AI 辅助整理 · 人工确认每个重要决定 · 开源可自托管</footer>
      </section>
      <section className="login-form-area">
        <div className="login-card">
          <Segmented
            aria-label="选择体验身份"
            size="large"
            block
            options={[
              { label: '公司工作台', value: 'admin' },
              { label: '客户体验', value: 'customer' },
            ]}
            value={mode}
            onChange={(v) => {
              setMode(v as Mode);
              if (v === 'admin') setAdminSandbox(false);
            }}
          />
          <div className="login-card-head">
            <h2>{heading}</h2>
            <p>{subtitle}</p>
          </div>

          {customerUnavailable ? (
            <div>
              <Alert
                type="info"
                showIcon
                title="客户请使用微信小程序登录"
                description="正式环境客户身份通过微信小程序 wx.login 认证，不开放浏览器免密登录。如需在浏览器体验完整双端流程，部署方可在环境变量开启 DEMO_MODE=true 启用独立隔离沙箱。"
              />
              <Button
                type="primary"
                block
                size="large"
                onClick={() => setMode('admin')}
              >
                切换到公司工作台登录
              </Button>
            </div>
          ) : (
            <>
              <ProForm
                layout="vertical"
                requiredMark="optional"
                initialValues={
                  useSandbox
                    ? { name: mode === 'admin' ? '工作室管理员' : '体验客户' }
                    : { login: 'admin' }
                }
                key={`${mode}-${useSandbox ? 'demo' : 'password'}`}
                submitter={{
                  searchConfig: {
                    submitText: useSandbox
                      ? mode === 'admin'
                        ? '进入企业沙箱'
                        : '进入客户沙箱'
                      : '登录工作台',
                  },
                  resetButtonProps: false,
                  submitButtonProps: {
                    type: 'primary',
                    size: 'large',
                    block: true,
                    icon: <ArrowRightOutlined aria-hidden="true" />,
                  },
                }}
                onFinish={async (values) => {
                  try {
                    let session: Session;
                    if (useSandbox) {
                      const payload: Record<string, string> = {
                        name: values.name,
                        role: mode === 'admin' ? 'company_admin' : 'customer',
                      };
                      if (sandboxId) payload.sandbox_id = sandboxId;
                      const demo = await post<DemoSession>(
                        '/auth/demo-login',
                        '',
                        payload,
                      );
                      localStorage.setItem(DEMO_SANDBOX_KEY, demo.sandbox_id);
                      setSandboxId(demo.sandbox_id);
                      session = demo;
                    } else {
                      session = await post<Session>('/auth/password-login', '', {
                        login: values.login,
                        password: values.password,
                      });
                    }
                    localStorage.setItem(
                      'renoflow_' + mode,
                      JSON.stringify(session),
                    );
                    const verified = await verify(mode);
                    await setInitialState(verified);
                    history.replace(safeRedirect(query.get('redirect'), mode));
                    return true;
                  } catch (e) {
                    if (useSandbox && sandboxId) {
                      localStorage.removeItem(DEMO_SANDBOX_KEY);
                      setSandboxId('');
                    }
                    message.error((e as Error).message);
                    return false;
                  }
                }}
              >
                {useSandbox ? (
                  <ProFormText
                    name="name"
                    label="体验称呼"
                    placeholder="填写你的体验称呼"
                    fieldProps={{
                      size: 'large',
                      maxLength: 120,
                      prefix: <UserOutlined aria-hidden="true" />,
                    }}
                    rules={[{ required: true, message: '请填写体验称呼' }]}
                  />
                ) : (
                  <>
                    <ProFormText
                      name="login"
                      label="账号"
                      placeholder="输入员工账号"
                      fieldProps={{
                        size: 'large',
                        maxLength: 120,
                        autoComplete: 'username',
                        prefix: <UserOutlined aria-hidden="true" />,
                      }}
                      rules={[{ required: true, message: '请输入员工账号' }]}
                    />
                    <ProFormText.Password
                      name="password"
                      label="密码"
                      placeholder="输入员工密码"
                      fieldProps={{
                        size: 'large',
                        maxLength: 256,
                        autoComplete: 'current-password',
                        prefix: <LockOutlined aria-hidden="true" />,
                      }}
                      rules={[{ required: true, message: '请输入员工密码' }]}
                    />
                  </>
                )}
                <div className="login-disclosure">
                  <SafetyCertificateOutlined aria-hidden="true" />
                  <span>
                    {useSandbox
                      ? `独立隔离沙箱（${sandboxId || '首次进入自动创建'}），受每日 AI 额度（${healthState?.demo_daily_limit ?? 30} 次）与频控保护。`
                      : `当前接入模型：${healthState?.model || 'OpenAI 兼容模型'}（${healthState?.db_backend || 'sqlite'}）。`}
                    <br />
                    {useSandbox
                      ? '同浏览器切换企业与客户角色共享当前沙箱；请勿填写真实个人信息。'
                      : '员工账号由服务端密码哈希校验，客户微信登录在小程序中完成。'}
                    {useSandbox && sandboxId && (
                      <>
                        {' '}
                        <Button
                          type="link"
                          size="small"
                          style={{ padding: 0, height: 'auto' }}
                          onClick={() => {
                            localStorage.removeItem(DEMO_SANDBOX_KEY);
                            localStorage.removeItem('renoflow_admin');
                            localStorage.removeItem('renoflow_customer');
                            setSandboxId('');
                            message.info(
                              '已重置独立沙箱，下次进入将创建全新隔离空间。',
                            );
                          }}
                        >
                          重置独立沙箱
                        </Button>
                      </>
                    )}
                  </span>
                </div>
              </ProForm>

              {mode === 'admin' && demoEnabled && (
                <>
                  <Divider plain className="login-or-divider">
                    或
                  </Divider>
                  <Button
                    block
                    size="large"
                    icon={
                      useSandbox ? (
                        <LockOutlined aria-hidden="true" />
                      ) : (
                        <ExperimentOutlined aria-hidden="true" />
                      )
                    }
                    onClick={() => setAdminSandbox((prev) => !prev)}
                  >
                    {useSandbox
                      ? '返回员工账号密码登录'
                      : '使用公开隔离沙箱免密体验'}
                  </Button>
                </>
              )}
            </>
          )}
        </div>
        <footer>
          RenoFlow AI Studio · Open source, built for transparent renovation
          delivery.
        </footer>
      </section>
    </div>
  );
}
