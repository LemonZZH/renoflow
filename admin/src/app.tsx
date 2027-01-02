// Adapted from Ant Design Pro v6.0.3 runtime (Alipay.inc, MIT). See UPSTREAM.md.

import {
  HomeOutlined,
  LogoutOutlined,
  MenuOutlined,
  SwapOutlined,
  SyncOutlined,
  UserSwitchOutlined,
} from '@ant-design/icons';
import {
  history,
  Link,
  type RequestConfig,
  type RunTimeLayoutConfig,
  useModel,
} from '@umijs/max';
import { Avatar, Button, Dropdown, Tooltip } from 'antd';
import { useEffect, useState } from 'react';
import settings from '../config/defaultSettings';
import { ProjectShortcut } from './components/common';
import {
  type DemoSession,
  health,
  type Health,
  label,
  post,
} from './services/api';
import {
  changeMode,
  type InitialState,
  logout,
  modeForPath,
  verify,
} from './services/session';
import { COLORS } from './theme/tokens';
import './global.css';
export async function getInitialState(): Promise<InitialState> {
  const path = history.location.pathname;
  const mode =
    path === '/login' &&
    new URLSearchParams(history.location.search).get('mode') === 'customer'
      ? 'customer'
      : modeForPath(path);
  const state = await verify(mode);
  if (!state.currentUser && !['/login', '/403', '/404'].includes(path)) {
    history.replace(
      '/login?mode=' +
        mode +
        '&redirect=' +
        encodeURIComponent(path + history.location.search),
    );
  }
  return state;
}
function WorkspaceBrand() {
  const { setInitialState } = useModel('@@initialState');
  return (
    <div className="brand-wrap">
      <Button
        className="mobile-menu"
        aria-label="导航菜单"
        type="text"
        icon={<MenuOutlined aria-hidden="true" />}
        onClick={() =>
          setInitialState((s) => ({
            ...s!,
            navCollapsed: s?.navCollapsed === false,
          }))
        }
      />
      <Link
        to="/overview"
        className="brand"
        onClick={() => {
          if (window.innerWidth < 992)
            setInitialState((s) => ({ ...s!, navCollapsed: true }));
        }}
      >
        <span className="brand-symbol">
          <HomeOutlined aria-hidden="true" />
        </span>
        <strong>
          RenoFlow<small>PRO STUDIO</small>
        </strong>
      </Link>
    </div>
  );
}
function SiderProjects() {
  const { projects } = useModel('workspace');
  if (!projects.length) return null;
  return (
    <div className="sider-projects">
      <span className="nav-caption">
        项目空间 <small>{projects.length}</small>
      </span>
      {projects.slice(0, 4).map((p) => (
        <ProjectShortcut key={p.id} project={p} />
      ))}
    </div>
  );
}

const DEMO_ROLES = [
  { role: 'company_admin', name: '工作室管理员', label: '企业管理员 · 工作室管理员' },
  { role: 'project_manager', name: '筑匠工长', label: '项目经理 · 筑匠工长' },
  { role: 'designer', name: '蓝图主案', label: '主案设计师 · 蓝图主案' },
  { role: 'staff', name: '暖居顾问', label: '工程/客服顾问 · 暖居顾问' },
] as const;

function HeaderActions() {
  const { initialState } = useModel('@@initialState');
  const { refresh } = useModel('workspace');
  const [healthState, setHealthState] = useState<Health | undefined>();
  useEffect(() => {
    health().then(setHealthState).catch(() => setHealthState(undefined));
  }, []);

  async function switchDemoRole(role: string, name: string) {
    const sandboxId = localStorage.getItem('renoflow_sandbox_id') || undefined;
    const session = await post<DemoSession>('/auth/demo-login', '', {
      name,
      role,
      sandbox_id: sandboxId,
    });
    if (session.sandbox_id) {
      localStorage.setItem('renoflow_sandbox_id', session.sandbox_id);
    }
    localStorage.setItem('renoflow_admin', JSON.stringify(session));
    window.location.reload();
  }

  const envLabel = healthState?.demo_mode ? '演示沙箱' : '生产工作台';
  const currentRole = initialState?.currentUser?.role || 'staff';
  const menuItems = [
    ...(healthState?.demo_mode
      ? [
          {
            key: 'role-switch',
            type: 'group' as const,
            label: '切换权限视角（体验 RBAC）',
            children: DEMO_ROLES.map((item) => ({
              key: 'switch-' + item.role,
              icon: <UserSwitchOutlined aria-hidden="true" />,
              label:
                item.label + (currentRole === item.role ? '（当前）' : ''),
              disabled: currentRole === item.role,
              onClick: () => void switchDemoRole(item.role, item.name),
            })),
          },
          { type: 'divider' as const },
        ]
      : []),
    {
      key: 'logout',
      icon: <LogoutOutlined aria-hidden="true" />,
      label: '退出登录',
      onClick: () => logout('admin'),
    },
  ];

  return (
    <div className="header-actions-bar">
      <div className="rf-header-telemetry">
        {healthState?.model && (
          <Tooltip title={`当前接入模型：${healthState.model}`}>
            <span className="header-model-tag-text">{healthState.model}</span>
          </Tooltip>
        )}
        <span className="rf-telemetry-sep" aria-hidden="true" />
        <span className={healthState?.demo_mode ? 'rf-env-demo' : 'rf-env-prod'}>
          {envLabel}
        </span>
        <span className="rf-telemetry-sep" aria-hidden="true" />
        <span className="rf-role-text">{label(currentRole)}</span>
      </div>
      <span className="header-divider" aria-hidden="true" />
      <Tooltip title="刷新">
        <Button
          aria-label="刷新数据"
          type="text"
          className="header-icon-btn"
          icon={<SyncOutlined aria-hidden="true" />}
          onClick={refresh}
        />
      </Tooltip>
      <Button
        className="header-switch-btn"
        icon={<SwapOutlined aria-hidden="true" />}
        onClick={() => changeMode('customer')}
      >
        客户体验
      </Button>
      <Dropdown menu={{ items: menuItems }}>
        <Button type="text" className="user-menu">
          <Avatar
            size={26}
            style={{
              background: COLORS.graphiteInk,
              color: COLORS.surfaceWhite,
              fontWeight: 600,
              fontSize: 12,
            }}
          >
            {(initialState?.currentUser?.name || '管')[0]}
          </Avatar>
          <span>{initialState?.currentUser?.name}</span>
        </Button>
      </Dropdown>
    </div>
  );
}
export const layout: RunTimeLayoutConfig = ({
  initialState,
  setInitialState,
}) => ({
  ...settings,
  collapsed: initialState?.navCollapsed,
  onCollapse: (navCollapsed) =>
    setInitialState((s) => ({ ...s!, navCollapsed })),
  menu: { locale: false },
  pure:
    !initialState?.currentUser || initialState.currentUser.role === 'customer',
  headerTitleRender: () => <WorkspaceBrand />,
  menuHeaderRender: false,
  menuExtraRender: () => (
    <div className="workspace-chip">
      <Avatar shape="square">R</Avatar>
      <span>
        <strong>家装工作室</strong>
      </span>
    </div>
  ),
  menuFooterRender: () => <SiderProjects />,
  collapsedButtonRender: () => (
    <Button
      aria-label="展开或收起导航"
      type="text"
      icon={<MenuOutlined aria-hidden="true" />}
    />
  ),
  menuItemRender: (item, dom) =>
    item.path ? (
      <Link
        to={item.path}
        aria-label={item.name}
        onClick={() => {
          if (window.innerWidth < 992)
            setInitialState((s) => ({ ...s!, navCollapsed: true }));
        }}
      >
        {dom}
      </Link>
    ) : (
      dom
    ),
  headerContentRender: () => null,
  actionsRender: () => [<HeaderActions key="actions" />],
  footerRender: () => (
    <div className="app-footer">
      <span>RenoFlow Pro Studio 家装交付与知识库工作台</span>
    </div>
  ),
  unAccessible: (
    <div className="access-result">
      <h1>403</h1>
      <h2>该页面仅限企业成员</h2>
      <Button onClick={() => changeMode('customer')}>返回客户体验</Button>
    </div>
  ),
  noFound: <div>页面不存在</div>,
  onPageChange: () => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    if (!initialState?.currentUser)
      history.replace(
        '/login?redirect=' + encodeURIComponent(history.location.pathname),
      );
  },
});
export const request: RequestConfig = {
  timeout: 150000,
  errorConfig: {
    errorHandler: (error) => {
      throw error;
    },
  },
};
