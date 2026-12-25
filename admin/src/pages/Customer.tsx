import {
  HomeOutlined,
  LogoutOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import { ProCard } from '@ant-design/pro-components';
import { Link, useModel, useParams } from '@umijs/max';
import { App, Button, ConfigProvider, Drawer, Layout, Space } from 'antd';
import { useEffect, useState } from 'react';
import { Blank, LoadError, Status, useJob } from '@/components/common';
import { JourneyStepper } from '@/components/customer/CustomerPrimitives';
import CustomerProjectView from '@/components/customer/CustomerProjectView';
import CustomerReceipt from '@/components/customer/CustomerReceipt';
import IntakeModal from '@/components/IntakeModal';
import {
  analyzeIntakeStream,
  api,
  type Intake,
  type Project,
} from '@/services/api';
import { changeMode, logout } from '@/services/session';
import { ANTD_THEME_CONFIG } from '@/theme/tokens';
import Forbidden from './Forbidden';

export default function Customer() {
  const { initialState } = useModel('@@initialState');
  return initialState?.currentUser?.role === 'customer' ? (
    <CustomerSpace />
  ) : (
    <Forbidden customer />
  );
}

function CustomerSpace() {
  const { id } = useParams();
  const { initialState } = useModel('@@initialState');
  const { modal } = App.useApp();
  const token = initialState?.token || '';
  const [projects, setProjects] = useState<Project[]>([]);
  const [intakes, setIntakes] = useState<Intake[]>([]);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const { run, busy } = useJob();
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let live = true;
    Promise.all([
      api<Project[]>('/projects', token),
      api<Intake[]>('/me/intakes', token),
    ])
      .then(([p, i]) => {
        if (live) {
          setProjects(p);
          setIntakes(i);
          setError('');
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [token, version]);

  const homeStage = projects.length > 0 ? 2 : intakes.length > 0 ? 1 : 0;

  return (
    <ConfigProvider theme={ANTD_THEME_CONFIG}>
      <Layout className="customer-shell rf-customer-portal">
        <Layout.Header className="customer-header">
          <div className="rf-customer-header-left">
            <Link to="/customer" className="brand rf-customer-brand">
              <span className="brand-symbol">
                <HomeOutlined aria-hidden="true" />
              </span>
              <strong>
                RenoFlow 我的家<small>业主装修交付门户</small>
              </strong>
            </Link>
            <nav className="rf-customer-nav" aria-label="业主导航">
              <Link
                to="/customer"
                className={`rf-customer-nav-pill ${!id ? 'is-active' : ''}`}
              >
                我的装修
              </Link>
              {projects[0] && (
                <Link
                  to={'/customer/projects/' + projects[0].id}
                  className={`rf-customer-nav-pill ${id === projects[0].id ? 'is-active' : ''}`}
                >
                  新家沙盘与进度
                </Link>
              )}
            </nav>
          </div>
          <Space wrap size={8}>
            <span className="customer-name">
              你好，{initialState?.currentUser?.name}
            </span>
            <Button
              icon={<SwapOutlined aria-hidden="true" />}
              onClick={() => changeMode('admin')}
            >
              公司工作台
            </Button>
            <Button
              type="text"
              aria-label="退出客户演示"
              icon={<LogoutOutlined aria-hidden="true" />}
              onClick={() => logout('customer')}
            />
          </Space>
        </Layout.Header>

        <Layout.Content className="customer-content">
          {error && <LoadError error={error} reload={reload} />}{' '}
          {id ? (
            <CustomerProjectView id={id} />
          ) : (
            <>
              <div className="customer-greeting">
                <div>
                  <h1>
                    {initialState?.currentUser?.name
                      ? `${initialState.currentUser.name}，家的进展都在这里。`
                      : '家的进展，都在这里。'}
                  </h1>
                  <p>
                    记录新家的每一份灵感与期待，实时查看 3D
                    空间施工进展，并由您亲手确认每一个重要决定。
                  </p>
                </div>
                <IntakeModal
                  customer
                  onDone={(i) => {
                    reload();
                    setSelected(i.id);
                  }}
                />
              </div>

              <JourneyStepper activeStep={homeStage} />

              <section>
                <div className="section-title">
                  <div>
                    <h2>我的装修项目</h2>
                    <p>仅展示属于您本人账号的新家工程档案。</p>
                  </div>
                  <span className="rf-editorial-count">
                    {projects.length} 套在建新家
                  </span>
                </div>
                <div
                  className={`customer-project-grid ${projects.length === 1 ? 'is-single' : ''}`}
                >
                  {projects.map((p) => (
                    <Link
                      key={p.id}
                      to={'/customer/projects/' + p.id}
                      className="customer-project-card"
                    >
                      <div className="customer-project-card-main">
                        <div className="customer-project-card-top">
                          <span className="project-number">
                            新家档案 #{p.id.slice(0, 4)}
                          </span>
                          <Status value={p.status} />
                        </div>
                        <h2>{p.name}</h2>
                        <p>{p.address || '新家地址待与设计团队确认'}</p>
                      </div>
                      <footer>进入 3D 沙盘与进度清单 →</footer>
                    </Link>
                  ))}
                </div>
                {!projects.length && (
                  <ProCard variant="outlined">
                    <Blank text="提交装修想法后，专属设计师与项目管家会与您核对并建立新家项目。" />
                  </ProCard>
                )}
              </section>

              <section className="customer-intakes">
                <div className="section-title">
                  <div>
                    <h2>我提交的需求</h2>
                    <p>已提交的想法与户型附件随时可查，AI 梳理中断可一键重试。</p>
                  </div>
                  <Button onClick={reload}>刷新需求</Button>
                </div>
                {intakes.map((i) => (
                  <ProCard
                    variant="outlined"
                    key={i.id}
                    className="intake-receipt"
                  >
                    <span className="overline">
                      需求回执 #{i.id.slice(0, 8)}
                    </span>
                    <p>{i.text || '附件需求'}</p>
                    <Space wrap>
                      <Button onClick={() => setSelected(i.id)}>
                        查看结果与授权
                      </Button>
                      <Button
                        icon={<RobotOutlined aria-hidden="true" />}
                        loading={busy}
                        onClick={() =>
                          run(async () => {
                            await analyzeIntakeStream(i.id, token);
                            setSelected(i.id);
                            reload();
                          }, '资料已整理，等待工作人员核对。')
                        }
                      >
                        AI 整理 / 重试
                      </Button>
                    </Space>
                  </ProCard>
                ))}
                {!intakes.length && (
                  <ProCard variant="outlined">
                    <Blank text="还没有需求记录，点击右上角「提交装修需求」告诉我们您理想中的家。" />
                  </ProCard>
                )}
              </section>

              <ProCard variant="outlined" className="customer-privacy">
                <SafetyCertificateOutlined aria-hidden="true" />
                <div>
                  <h2>您的新家资料，始终由您掌控。</h2>
                  <p>
                    我们仅处理您主动填写和上传的内容，不会读取微信聊天记录。工程服务与案例分享授权完全分离，您可随时撤回授权或一键清除本人资料。
                  </p>
                  <Button
                    danger
                    loading={busy}
                    onClick={() =>
                      modal.confirm({
                        title: '永久删除本人提交的全部资料？',
                        content:
                          '会删除当前身份的需求、附件和相关项目、任务、报告与营销草稿，无法恢复。只保留不含正文的操作审计。',
                        okText: '确认删除全部资料',
                        cancelText: '取消',
                        okButtonProps: { danger: true },
                        onOk: () =>
                          run(async () => {
                            await api('/me/data', token, 'DELETE');
                            setSelected('');
                            reload();
                          }, '本人资料已删除。'),
                      })
                    }
                  >
                    删除我提交的全部资料
                  </Button>
                </div>
              </ProCard>
            </>
          )}
        </Layout.Content>

        <Layout.Footer className="customer-footer">
          RenoFlow 我的家：AI 辅助梳理，经专业管家核对与您确认后生效。
          <br />
          支持微信小程序微信登录与独立隔离沙箱体验。
        </Layout.Footer>

        <Drawer
          title="需求结果与授权"
          open={!!selected}
          onClose={() => setSelected('')}
          size={600}
          destroyOnHidden
        >
          {selected && (
            <CustomerReceipt id={selected} key={selected + '-' + version} />
          )}
        </Drawer>
      </Layout>
    </ConfigProvider>
  );
}
