import {
  ExperimentOutlined,
  HomeOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { ProForm, ProFormText } from '@ant-design/pro-components';
import { history, useModel, useSearchParams } from '@umijs/max';
import { Alert, App, Button, ConfigProvider, Divider, Segmented } from 'antd';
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

const STAFF_LOGIN_THEME = {
  token: {
    colorPrimary: '#141416',
    colorPrimaryHover: '#27272A',
    colorPrimaryActive: '#09090B',
    colorInfo: '#C83E2B',
    colorLink: '#C83E2B',
    colorSuccess: '#1F6F4A',
    colorText: '#141416',
    colorTextSecondary: '#52525B',
    colorBgContainer: '#FFFFFF',
    colorBorder: '#E4E4E7',
    borderRadius: 8,
  },
};

const CUSTOMER_LOGIN_THEME = {
  token: {
    colorPrimary: '#141416',
    colorPrimaryHover: '#27272A',
    colorPrimaryActive: '#09090B',
    colorInfo: '#C83E2B',
    colorLink: '#C83E2B',
    colorSuccess: '#1F6F4A',
    colorText: '#141416',
    colorTextSecondary: '#52525B',
    colorBgContainer: '#FFFFFF',
    colorBorder: '#E4E4E7',
    borderRadius: 8,
  },
};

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

  const isCustomer = mode === 'customer';
  const demoEnabled = Boolean(healthState?.demo_mode);
  const useSandbox =
    demoEnabled && (isCustomer || (mode === 'admin' && adminSandbox));
  const customerUnavailable = isCustomer && !demoEnabled;

  const heading = isCustomer
    ? '查看您的新家装修进度'
    : useSandbox
      ? '进入公开沙箱工作室'
      : '登录 RenoFlow Pro Studio';
  const subtitle = isCustomer
    ? '查看各房间 3D 施工进度、实拍巡检记录，并亲自确认每一笔变更。'
    : '面向家装团队的协作工作台，集中处理线索核对、项目推进与知识库检索。';

  return (
    <ConfigProvider
      theme={isCustomer ? CUSTOMER_LOGIN_THEME : STAFF_LOGIN_THEME}
    >
      <div className={`login-page ${isCustomer ? 'is-customer' : 'is-staff'}`}>
        <section className="login-story">
          <div className="brand">
            <span className="brand-symbol">
              <HomeOutlined aria-hidden="true" />
            </span>
            <strong>
              RenoFlow<small>{isCustomer ? '我的家' : 'PRO STUDIO'}</small>
            </strong>
          </div>

          {isCustomer ? (
            <div className="login-story-copy">
              <h1>
                把家的每一次蜕变，
                <br />
                装进清晰透明的进度日历。
              </h1>
              <p>
                无需反复翻找零散聊天记录。在这里随时查看每个房间的 3D
                施工阶段、验收节点与管家汇报，每一项费用或工期变动都由您亲手确认。
              </p>
              <div className="login-pillars">
                <div className="login-pillar">
                  <strong>我的家 3D 空间沙盘</strong>
                  <span>客厅、厨卫、卧室施工阶段与主材备注一眼看清</span>
                </div>
                <div className="login-pillar">
                  <strong>每笔变更亲手确认</strong>
                  <span>费用与工期影响公开透明，拒绝口头增项</span>
                </div>
                <div className="login-pillar">
                  <strong>隐私与授权由您掌控</strong>
                  <span>独立营销授权可随时撤回，并支持一键清除资料</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="login-story-copy">
              <h1>
                把分散的装修沟通，
                <br />
                变成可核对、可追踪的交付。
              </h1>
              <p>
                从客户需求与图纸上传出发，先由 AI 整理结构化草稿，再经人工审批生成正式任务、变更单与 3D 空间进度记录。
              </p>
              <div className="login-pillars">
                <div className="login-pillar">
                  <strong>需求核对与人工审批</strong>
                  <span>结构化校验、失败自动修复与置信度上限校准</span>
                </div>
                <div className="login-pillar">
                  <strong>3D 空间孪生与隐蔽工程建档</strong>
                  <span>多房间工序进度可视化，水电防水隐蔽管线可追溯</span>
                </div>
                <div className="login-pillar">
                  <strong>混合检索知识库与全链路观测</strong>
                  <span>BM25 与向量混合检索、原文页码引用及 Trace 审计</span>
                </div>
              </div>
            </div>
          )}

          <footer>
            {isCustomer
              ? '业主交付门户：您的每一条意见与确认决定都留有记录'
              : 'AI 辅助整理，人工确认每个重要决定，开源可自托管'}
          </footer>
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
                    },
                  }}
                  onFinish={async (values) => {
                    try {
                      let session: Session;
                      if (useSandbox) {
                        const payload: Record<string, string | boolean> = {
                          name: values.name,
                          role: mode === 'admin' ? 'company_admin' : 'customer',
                          seed_showcase: true,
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
                        session = await post<Session>(
                          '/auth/password-login',
                          '',
                          {
                            login: values.login,
                            password: values.password,
                          },
                        );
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
                      label={isCustomer ? '业主称呼' : '体验称呼'}
                      placeholder={
                        isCustomer ? '填写您的称呼（如：林女士）' : '填写你的体验称呼'
                      }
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
            {isCustomer
              ? 'RenoFlow 我的家，透明可追溯的业主装修交付门户'
              : 'RenoFlow Pro Studio — Open source renovation delivery workbench'}
          </footer>
        </section>
      </div>
    </ConfigProvider>
  );
}
