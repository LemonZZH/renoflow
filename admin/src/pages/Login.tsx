import {
  ArrowRightOutlined,
  HomeOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { LoginForm, ProFormText } from '@ant-design/pro-components';
import { history, useModel, useSearchParams } from '@umijs/max';
import { App, Button, Segmented, Tag } from 'antd';
import { useEffect, useState } from 'react';
import { type DemoSession, health, post, type Health, type Session } from '@/services/api';
import { type Mode, safeRedirect, verify } from '@/services/session';
const DEMO_SANDBOX_KEY = 'renoflow_demo_sandbox';
export default function Login() {
  const [query] = useSearchParams();
  const [mode, setMode] = useState<Mode>(
    query.get('mode') === 'customer' ? 'customer' : 'admin',
  );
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
  const demoMode = Boolean(healthState?.demo_mode && !healthState?.mock_login);
  const passwordMode = mode === 'admin' && healthState?.staff_auth === 'password';
  return (
    <div className="login-page">
      <section className="login-story">
        <div className="brand">
          <span className="brand-symbol">
            <HomeOutlined aria-hidden="true" />
          </span>
          <strong>
            RenoFlow<small>MINI</small>
          </strong>
        </div>
        <div className="login-story-copy">
          <Tag>FOR HOMES. FOR PEOPLE.</Tag>
          <h1>
            把家的想法，
            <br />
            变成清晰的进展。
          </h1>
          <p>
            从第一份需求，到每一次方案确认。
            <br />
            让沟通有回应，让下一步有依据。
          </p>
          <div className="login-workflow">
            <span>01 收集需求</span>
            <span>02 人工核对</span>
            <span>03 有序推进</span>
          </div>
        </div>
        <footer>AI 整理信息 · 人工确认每个重要决定</footer>
      </section>
      <section className="login-form-area">
        <Segmented
          aria-label="选择体验身份"
          options={[
            { label: '公司工作台', value: 'admin' },
            { label: '客户体验', value: 'customer' },
          ]}
          value={mode}
          onChange={(v) => setMode(v as Mode)}
        />
        <LoginForm
          title={mode === 'admin' ? '进入工作室' : '开始规划你的家'}
          subTitle={
            mode === 'admin'
              ? '让客户需求、项目协作与内容草稿井然有序。'
              : '提交需求、查看进展，确认每一个重要变化。'
          }
          initialValues={{
            ...(passwordMode ? { login: 'admin' } : { name: mode === 'admin' ? '工作室管理员' : '演示客户' }),
          }}
          key={`${mode}-${passwordMode ? 'password' : demoMode ? 'demo' : 'mock'}`}
          submitter={{
            searchConfig: {
              submitText: passwordMode
                ? '登录工作台'
                : mode === 'admin'
                  ? '进入企业演示'
                  : '进入客户演示',
            },
            submitButtonProps: {
              size: 'large',
              icon: <ArrowRightOutlined aria-hidden="true" />,
            },
          }}
          onFinish={async (values) => {
            try {
              let session: Session;
              if (passwordMode) {
                session = await post<Session>('/auth/password-login', '', {
                  login: values.login,
                  password: values.password,
                });
              } else if (demoMode) {
                const payload: Record<string, string> = {
                  name: values.name,
                  role: mode === 'admin' ? 'company_admin' : 'customer',
                };
                if (sandboxId) payload.sandbox_id = sandboxId;
                const demo = await post<DemoSession>('/auth/demo-login', '', payload);
                localStorage.setItem(DEMO_SANDBOX_KEY, demo.sandbox_id);
                setSandboxId(demo.sandbox_id);
                session = demo;
              } else {
                session = await post<Session>('/auth/mock-login', '', {
                  name: values.name,
                  role: mode === 'admin' ? 'company_admin' : 'customer',
                });
              }
              localStorage.setItem('renoflow_' + mode, JSON.stringify(session));
              const verified = await verify(mode);
              await setInitialState(verified);
              history.replace(safeRedirect(query.get('redirect'), mode));
              return true;
            } catch (e) {
              if (demoMode && sandboxId) {
                localStorage.removeItem(DEMO_SANDBOX_KEY);
                setSandboxId('');
              }
              message.error((e as Error).message);
              return false;
            }
          }}
        >
          {passwordMode ? (
            <>
              <ProFormText
                name="login"
                label="账号"
                placeholder="输入员工账号"
                fieldProps={{ size: 'large', maxLength: 120, autoComplete: 'username' }}
                rules={[{ required: true, message: '请输入员工账号' }]}
              />
              <ProFormText.Password
                name="password"
                label="密码"
                placeholder="输入员工密码"
                fieldProps={{ size: 'large', maxLength: 256, autoComplete: 'current-password' }}
                rules={[{ required: true, message: '请输入员工密码' }]}
              />
            </>
          ) : (
            <ProFormText
              name="name"
              label="演示称呼"
              placeholder="填写你的演示称呼"
              fieldProps={{ size: 'large', maxLength: 120 }}
              rules={[{ required: true, message: '请填写演示称呼' }]}
            />
          )}
          <div className="login-disclosure">
            <SafetyCertificateOutlined aria-hidden="true" />
            <span>
              {passwordMode
                ? '员工账号由服务端验证，客户微信登录在小程序中完成。'
                : demoMode
                  ? `公开演示沙箱（独立隔离空间${sandboxId ? ' · ' + sandboxId : ''}），受每日 AI 额度（${healthState?.demo_daily_limit ?? 30} 次）与频控保护。`
                  : '开发演示身份，无需 AppID；生产模式会切换为员工账号登录。'}
              <br />
              {passwordMode
                ? '请勿使用客户微信身份登录企业工作台。'
                : demoMode
                  ? '同浏览器切换企业与客户角色共享当前沙箱；请勿填写真实个人信息。'
                  : '请选择虚构资料体验完整流程。'}
              {demoMode && sandboxId && (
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
                      message.info('已重置演示沙箱，下次进入将创建全新隔离空间。');
                    }}
                  >
                    重置独立沙箱
                  </Button>
                </>
              )}
            </span>
          </div>
        </LoginForm>
        <footer>RenoFlow Mini · Open source, made for better homes.</footer>
      </section>
    </div>
  );
}
