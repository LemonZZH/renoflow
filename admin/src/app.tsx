// Adapted from Ant Design Pro v6.0.3 runtime (Alipay.inc, MIT). See UPSTREAM.md.

import {
  HomeOutlined,
  LogoutOutlined,
  MenuOutlined,
  SafetyCertificateOutlined,
  SwapOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import {
  history,
  Link,
  type RequestConfig,
  type RunTimeLayoutConfig,
  useModel,
} from '@umijs/max';
import { Avatar, Button, Dropdown, Tag, Tooltip } from 'antd';
import { useEffect, useState } from 'react';
import settings from '../config/defaultSettings';
import { ProjectShortcut } from './components/common';
import { health, type Health } from './services/api';
import {
  changeMode,
  type InitialState,
  logout,
  modeForPath,
  verify,
} from './services/session';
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
          RenoFlow<small>AI STUDIO</small>
        </strong>
      </Link>
    </div>
  );
}
function SiderProjects() {
  const { projects } = useModel('workspace');
  return (
    <div className="sider-projects">
      <span className="nav-caption">
        项目空间 <small>{projects.length}</small>
      </span>
      {projects.slice(0, 4).map((p) => (
        <ProjectShortcut key={p.id} project={p} />
      ))}
      {!projects.length && <p>将已核对的线索转为项目，开始协作。</p>}
      <div className="sider-assist">
        <SafetyCertificateOutlined aria-hidden="true" />
        <strong>让重要决定，有据可依。</strong>
        <p>AI 辅助整理 · 人工确认后生效</p>
      </div>
    </div>
  );
}
function HeaderActions() {
  const { initialState } = useModel('@@initialState');
  const { refresh } = useModel('workspace');
  const [healthState, setHealthState] = useState<Health | undefined>();
  useEffect(() => {
    health().then(setHealthState).catch(() => setHealthState(undefined));
  }, []);
  const envLabel = healthState?.demo_mode ? '演示沙箱' : '生产工作台';
  return (
    <div className="header-actions-bar">
      {healthState?.model && (
        <Tooltip title={`当前接入模型：${healthState.model}`}>
          <Tag
            variant="filled"
            color="blue"
            className="header-pill header-model-tag"
          >
            <span className="header-model-tag-text">{healthState.model}</span>
          </Tag>
        </Tooltip>
      )}
      <Tag
        variant="filled"
        color={healthState?.demo_mode ? 'orange' : 'geekblue'}
        className="header-pill"
      >
        {envLabel}
      </Tag>
      <span className="header-divider" aria-hidden="true" />
      <Tooltip title="刷新工作台数据">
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
      <Dropdown
        menu={{
          items: [
            {
              key: 'logout',
              icon: <LogoutOutlined aria-hidden="true" />,
              label: '退出登录',
              onClick: () => logout('admin'),
            },
          ],
        }}
      >
        <Button type="text" className="user-menu">
          <Avatar
            size={26}
            style={{
              background: 'linear-gradient(135deg, #1E3A5F, #2563EB)',
              color: '#FFFFFF',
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
        <small>项目协作与客户服务</small>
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
  headerContentRender: () => (
    <span className="header-caption">
      RenoFlow Studio <span>/</span> AI 协作与人工确认工作台
    </span>
  ),
  actionsRender: () => [<HeaderActions key="actions" />],
  footerRender: () => (
    <div className="app-footer">
      RenoFlow AI Studio <span>结构化提取 · Function Calling 审批 · pgvector RAG · 全链路可观测</span>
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
