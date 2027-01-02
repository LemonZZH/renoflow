import {
  BulbOutlined,
  CheckCircleOutlined,
  CloudUploadOutlined,
  ExperimentOutlined,
  FileProtectOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  SwapOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { ProCard } from '@ant-design/pro-components';
import {
  Alert,
  App,
  Button,
  Empty,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  Upload,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import {
  analyzeProjectReference,
  approveAndApplyProposal,
  type CompanyCapabilities,
  type DesignProposal,
  generateProjectProposals,
  getCompanyCapabilities,
  getProjectProposals,
  type PriceDisplayMode,
  type ReferenceDNA,
  releaseProposalPrice,
  uploadReferenceAsset,
} from '@/services/api';
import PricingPolicyDrawer from './PricingPolicyDrawer';

export interface SmartProposalPanelProps {
  projectId: string;
  token: string;
  theme?: 'staff' | 'customer';
  userRole?: string;
  onAppliedToSpatial?: () => void;
}

const HOUSEHOLD_TAG_OPTIONS = [
  '有娃',
  '养宠',
  '老人同住',
  '居家办公',
  '高频做饭',
  '收纳强需求',
];

const CRAFT_TAG_OPTIONS = [
  { value: 'microcement_seamless', label: '全屋无缝微水泥' },
  { value: 'flat_ceiling_no_main_light', label: '无主灯满吊大平顶' },
  { value: 'open_kitchen_gas', label: '开放式厨房通燃气' },
  { value: 'large_tile_900x1800', label: '900×1800 大板薄贴' },
  { value: 'trimless_invisible_door', label: '无踢脚线 / 隐形门' },
  { value: 'curved_arch_gypsum', label: '弧形石膏异形吊顶' },
  { value: 'wet_zone_wood_floor', label: '厨卫铺实木地板' },
];

const PRICE_MODE_LABELS: Record<string, string> = {
  manual_approval_only: '仅人工核价放行（业主端隐藏价格）',
  conservative_range_only: '保守参考区间展示',
  rule_engine_itemized: '规则引擎分项估价',
};

const TIER_LABELS: Record<string, string> = {
  lite: '轻享实用档',
  standard: '品质标准档',
  bespoke: '高定臻选档',
};

export default function SmartProposalPanel({
  projectId,
  token,
  theme = 'staff',
  userRole = 'designer',
  onAppliedToSpatial,
}: SmartProposalPanelProps) {
  const { message } = App.useApp();
  const isStaff = theme === 'staff';

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [uploadingRef, setUploadingRef] = useState(false);
  const [busyId, setBusyId] = useState('');

  const [caps, setCaps] = useState<CompanyCapabilities | null>(null);
  const [priceMode, setPriceMode] = useState<PriceDisplayMode>(
    'manual_approval_only',
  );
  const [proposals, setProposals] = useState<DesignProposal[]>([]);
  const [refDna, setRefDna] = useState<ReferenceDNA | null>(null);
  const [policyDrawerOpen, setPolicyDrawerOpen] = useState(false);

  // Staff generator inputs
  const [uploadedRefs, setUploadedRefs] = useState<
    { id: string; filename: string }[]
  >([]);
  const [targetBudgetYuan, setTargetBudgetYuan] = useState<number | null>(
    240000,
  );
  const [ceilingHeightM, setCeilingHeightM] = useState<number>(2.58);
  const [isOldHouse, setIsOldHouse] = useState<boolean>(true);
  const [householdTags, setHouseholdTags] = useState<string[]>(['有娃']);
  const [preferredStyleCode, setPreferredStyleCode] = useState<
    string | undefined
  >(undefined);
  const [requestedCrafts, setRequestedCrafts] = useState<string[]>([
    'microcement_seamless',
    'flat_ceiling_no_main_light',
  ]);
  const [styleNote, setStyleNote] = useState<string>(
    '业主收藏了小红书原木奶油+微水泥灵感图，希望视觉显大、环保好打理。',
  );

  // Manual price release modal
  const [releaseModal, setReleaseModal] = useState<DesignProposal | null>(null);
  const [releaseAmount, setReleaseAmount] = useState<number>(0);
  const [releaseNote, setReleaseNote] = useState<string>(
    '按公司标准价目表及量房初核放行，最终以精确复尺闭口合同为准（30 天有效）。',
  );

  const loadAll = useCallback(async () => {
    if (!token || !projectId) return;
    setLoading(true);
    try {
      const [capRes, propRes] = await Promise.all([
        getCompanyCapabilities(token).catch(() => null),
        getProjectProposals(token, projectId).catch(() => ({
          project_id: projectId,
          price_display_mode: 'manual_approval_only' as PriceDisplayMode,
          proposals: [] as DesignProposal[],
        })),
      ]);
      if (capRes) setCaps(capRes);
      setPriceMode(propRes.price_display_mode || 'manual_approval_only');
      setProposals(Array.isArray(propRes.proposals) ? propRes.proposals : []);
    } finally {
      setLoading(false);
    }
  }, [token, projectId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleUploadReference = async (file: File) => {
    if (uploadedRefs.length >= 3) {
      message.warning('最多上传 3 张灵感参考图');
      return false;
    }
    setUploadingRef(true);
    try {
      const res = await uploadReferenceAsset(token, file);
      setUploadedRefs((prev) => [
        ...prev,
        { id: res.id, filename: res.filename || file.name },
      ]);
      message.success(`灵感图「${res.filename || file.name}」已上传`);
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '灵感图上传失败，请重试',
      );
    } finally {
      setUploadingRef(false);
    }
    return false;
  };

  const handleAnalyzeReference = async () => {
    setAnalyzing(true);
    try {
      const res = await analyzeProjectReference(token, projectId, {
        reference_asset_ids: uploadedRefs.map((r) => r.id),
        style_note: styleNote,
        requested_crafts: requestedCrafts,
        preferred_style_code: preferredStyleCode,
      });
      setRefDna(res.reference_dna);
      if (res.reference_dna.detected_crafts?.length) {
        setRequestedCrafts(res.reference_dna.detected_crafts);
      }
      message.success('已完成参考图风格基因与风险工艺提取');
    } catch (err) {
      message.error(err instanceof Error ? err.message : '风格基因解析失败');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await generateProjectProposals(token, projectId, {
        target_budget_yuan: targetBudgetYuan,
        ceiling_height_m: ceilingHeightM,
        is_old_house: isOldHouse,
        household_tags: householdTags,
        preferred_style_code: preferredStyleCode,
        style_note: styleNote,
        reference_asset_ids: uploadedRefs.map((r) => r.id),
        requested_crafts: requestedCrafts,
      });
      setPriceMode(res.price_display_mode);
      setProposals((prev) => [...res.proposals, ...prev]);
      if (res.proposals[0]?.reference_dna?.summary_zh) {
        setRefDna(res.proposals[0].reference_dna as ReferenceDNA);
      }
      message.success(
        `已生成 ${res.proposals.length} 套符合公司工艺边界的落地对比方案（零大模型直出报价）`,
      );
    } catch (err) {
      message.error(err instanceof Error ? err.message : '生成落地方案失败');
    } finally {
      setGenerating(false);
    }
  };

  const handleApplyToSpatial = async (proposal: DesignProposal) => {
    setBusyId(proposal.id);
    try {
      const res = await approveAndApplyProposal(token, projectId, proposal.id);
      setProposals((prev) =>
        prev.map((p) => (p.id === res.proposal.id ? res.proposal : p)),
      );
      message.success(`方案「${proposal.title}」已审批并同步落入 3D 空间沙盘`);
      onAppliedToSpatial?.();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '落入 3D 沙盘失败');
    } finally {
      setBusyId('');
    }
  };

  const openReleaseModal = (proposal: DesignProposal) => {
    setReleaseModal(proposal);
    setReleaseAmount(
      proposal.released_price_yuan || proposal.estimated_total_yuan || 0,
    );
    setReleaseNote(
      proposal.price_release_note ||
        '按公司标准价目表及量房初核放行，最终以精确复尺闭口合同为准（30 天有效）。',
    );
  };

  const handleConfirmRelease = async () => {
    if (!releaseModal) return;
    setBusyId(releaseModal.id);
    try {
      const res = await releaseProposalPrice(
        token,
        projectId,
        releaseModal.id,
        {
          released_price_yuan: releaseAmount,
          note: releaseNote,
        },
      );
      setProposals((prev) =>
        prev.map((p) => (p.id === res.proposal.id ? res.proposal : p)),
      );
      setReleaseModal(null);
      message.success('正式报价已核定并放行至业主端');
    } catch (err) {
      message.error(err instanceof Error ? err.message : '放行报价失败');
    } finally {
      setBusyId('');
    }
  };

  const minMarginRedline = Number(caps?.policy?.min_gross_margin_pct ?? 28);
  const previewMargin =
    releaseModal && releaseAmount > 0
      ? Math.round(
          ((releaseAmount - (releaseModal.internal_cost_yuan || 0)) /
            releaseAmount) *
            1000,
        ) / 10
      : 0;
  const previewNeedsAdmin = previewMargin < minMarginRedline;

  if (loading) {
    return (
      <ProCard variant="outlined" style={{ minHeight: 260 }}>
        <Space>
          <Spin size="small" />
          <span>正在加载知识库落地与报价风控方案…</span>
        </Space>
      </ProCard>
    );
  }

  return (
    <div
      className={`proposal-studio-shell ${isStaff ? 'is-staff' : 'is-customer'}`}
      data-testid="smart-proposal-panel"
    >
      <div className="proposal-header-bar">
        <div>
          <h3>
            {isStaff
              ? '灵感参考图转译 · 公司工艺落地与零大模型报价工作台'
              : '专属设计方案与工艺落地说明'}
          </h3>
          <p>
            {isStaff
              ? '上传业主收集的小红书/网图参考，结合当前户型层高与公司工艺能力矩阵自动平替，所有金额均由确定性底价规则引擎测算。'
              : '结合您家实际户型尺寸与本公司成熟施工工艺库，透明呈现每一项风格平替依据与报价核定状态。'}
          </p>
        </div>
        {isStaff && (
          <Space wrap>
            <Tag color="blue" icon={<SafetyCertificateOutlined />}>
              当前业主端策略：{PRICE_MODE_LABELS[priceMode] || priceMode}
            </Tag>
            <Button
              data-testid="open-pricing-policy-btn"
              icon={<SettingOutlined />}
              onClick={() => setPolicyDrawerOpen(true)}
            >
              公司报价风控与工艺矩阵
            </Button>
          </Space>
        )}
      </div>

      {isStaff && (
        <ProCard variant="outlined" className="proposal-generator-card">
          <div className="proposal-generator-grid">
            <div className="proposal-field">
              <span>灵感参考图（最多 3 张，选填）</span>
              <Space wrap>
                <Upload
                  accept="image/png,image/jpeg,image/webp"
                  showUploadList={false}
                  beforeUpload={(f) => handleUploadReference(f)}
                >
                  <Button
                    icon={<CloudUploadOutlined />}
                    loading={uploadingRef}
                    disabled={uploadedRefs.length >= 3}
                  >
                    上传业主网图 / 灵感图
                  </Button>
                </Upload>
                {uploadedRefs.map((ref) => (
                  <Tag
                    key={ref.id}
                    closable
                    onClose={() =>
                      setUploadedRefs((prev) =>
                        prev.filter((x) => x.id !== ref.id),
                      )
                    }
                  >
                    {ref.filename}
                  </Tag>
                ))}
              </Space>
            </div>

            <div className="proposal-field">
              <span>目标预算（元）</span>
              <InputNumber
                min={50000}
                max={20000000}
                step={10000}
                value={targetBudgetYuan}
                onChange={(v) => setTargetBudgetYuan(v ? Number(v) : null)}
                style={{ width: '100%' }}
                formatter={(v) => (v ? `¥ ${v}` : '')}
              />
            </div>

            <div className="proposal-field">
              <span>实测净层高（米）</span>
              <InputNumber
                min={2.1}
                max={5.5}
                step={0.05}
                value={ceilingHeightM}
                onChange={(v) => setCeilingHeightM(Number(v || 2.7))}
                style={{ width: '100%' }}
              />
            </div>

            <div className="proposal-field">
              <span>公司设计风格基调</span>
              <Select
                allowClear
                placeholder="自动按灵感图与描述匹配"
                value={preferredStyleCode}
                onChange={setPreferredStyleCode}
                options={(caps?.stylebooks || []).map((s) => ({
                  value: s.style_code,
                  label: s.name,
                }))}
              />
            </div>

            <div className="proposal-field">
              <span>业主点名工艺 / 灵感图元素</span>
              <Select
                mode="multiple"
                allowClear
                placeholder="选择参考图涉及的高风险/进阶工艺"
                value={requestedCrafts}
                onChange={setRequestedCrafts}
                options={CRAFT_TAG_OPTIONS}
              />
            </div>

            <div className="proposal-field">
              <span>家庭成员画像 & 老房属性</span>
              <Space wrap>
                <Select
                  mode="multiple"
                  placeholder="家庭画像"
                  value={householdTags}
                  onChange={setHouseholdTags}
                  style={{ minWidth: 200 }}
                  options={HOUSEHOLD_TAG_OPTIONS.map((t) => ({
                    value: t,
                    label: t,
                  }))}
                />
                <Space size={6}>
                  <Switch checked={isOldHouse} onChange={setIsOldHouse} />
                  <span>老房翻新（计入拆改清运）</span>
                </Space>
              </Space>
            </div>
          </div>

          <div className="proposal-field" style={{ marginTop: 12 }}>
            <label htmlFor="proposal-style-note">业主灵感诉求与现场约束备注</label>
            <Input.TextArea
              id="proposal-style-note"
              aria-label="业主灵感诉求与现场约束备注"
              rows={2}
              value={styleNote}
              onChange={(e) => setStyleNote(e.target.value)}
              placeholder="例如：业主拿着小红书微水泥和无主灯大平顶图，预算 24 万，老房实测净层高 2.58m…"
            />
          </div>

          <div className="proposal-generator-actions">
            <Button
              icon={<ExperimentOutlined />}
              loading={analyzing}
              onClick={() => void handleAnalyzeReference()}
            >
              提取参考图风格基因
            </Button>
            <Button
              type="primary"
              data-testid="generate-kb-proposals-btn"
              icon={<BulbOutlined />}
              loading={generating}
              onClick={() => void handleGenerate()}
            >
              生成知识库落地多方案（规则引擎算价）
            </Button>
          </div>
        </ProCard>
      )}

      {refDna && isStaff && (
        <div className="proposal-dna-strip">
          <div className="proposal-dna-head">
            <strong>灵感参考图 Style DNA 已提取</strong>
            <Tag color="blue">{refDna.source}</Tag>
          </div>
          <p>{refDna.summary_zh}</p>
          <div className="proposal-swatch-row">
            {[
              refDna.color_palette?.primary,
              refDna.color_palette?.secondary,
              refDna.color_palette?.accent,
            ]
              .filter(Boolean)
              .map((hex) => (
                <span key={hex} className="proposal-swatch-pill">
                  <i style={{ background: hex }} />
                  {hex}
                </span>
              ))}
            {(refDna.detected_materials || []).map((mat) => (
              <Tag key={mat}>{mat}</Tag>
            ))}
          </div>
        </div>
      )}

      {!proposals.length ? (
        <ProCard variant="outlined">
          <Empty
            description={
              isStaff
                ? '尚未生成落地对比方案，点击上方按钮即可基于公司工艺矩阵与底价规则一键生成。'
                : '设计师正在为您定制专属落地与工艺平替方案，完成后会第一时间呈现于此。'
            }
          />
        </ProCard>
      ) : (
        <div className="proposal-cards-grid">
          {proposals.map((p) => {
            const cp = p.client_price_view;
            const isApplied = p.status === 'applied';
            const isReleased = p.price_release_status === 'released';
            return (
              <article
                key={p.id}
                className={`proposal-card ${isApplied ? 'is-applied' : ''}`}
                data-testid={`proposal-card-${p.variant_key}`}
              >
                <div className="proposal-card-head">
                  <div>
                    <Space size={6} wrap style={{ marginBottom: 4 }}>
                      <Tag color="blue">
                        {TIER_LABELS[p.budget_tier] || p.budget_tier}
                      </Tag>
                      <Tag color="default">规范合规 {p.compliance_score} 分</Tag>
                      {isApplied && (
                        <Tag color="success" icon={<CheckCircleOutlined />}>
                          已落入 3D 沙盘
                        </Tag>
                      )}
                      {isReleased && (
                        <Tag color="success" icon={<FileProtectOutlined />}>
                          已放行正式报价
                        </Tag>
                      )}
                    </Space>
                    <h4>{p.title}</h4>
                  </div>
                </div>

                <p className="proposal-card-summary">{p.summary}</p>

                {/* Transparent Craft Translation Table */}
                {p.craft_interceptions?.length > 0 && (
                  <div className="proposal-craft-table">
                    <div className="proposal-sub-title">
                      <SwapOutlined /> 灵感图工艺边界审查与公司平替对照
                    </div>
                    {p.craft_interceptions.map((item) => {
                      const isBlocked = item.verdict === 'blocked_translated';
                      const isBudget = item.verdict === 'budget_translated';
                      return (
                        <div
                          key={`${p.id}-${item.craft_code}`}
                          className="proposal-craft-row"
                        >
                          <div className="proposal-craft-row-top">
                            <strong>{item.original_element}</strong>
                            <Tag
                              color={
                                isBlocked
                                  ? 'error'
                                  : isBudget
                                    ? 'warning'
                                    : 'success'
                              }
                            >
                              {item.verdict_label}
                            </Tag>
                          </div>
                          <div className="proposal-craft-fallback">
                            落地方案：<b>{item.fallback_title}</b>
                          </div>
                          <div className="proposal-craft-reason">
                            {item.reason}{' '}
                            {item.citation && (
                              <span className="proposal-cite-inline">
                                {item.citation}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Pricing Governance Block */}
                {isStaff ? (
                  <div className="proposal-pricing-staff-box">
                    <div className="proposal-price-metrics">
                      <div>
                        <span>规则引擎底价测算（零 AI 直出）</span>
                        <strong className="tabular-nums">
                          ¥{(p.estimated_total_yuan || 0).toLocaleString()}
                        </strong>
                      </div>
                      <div>
                        <span>内部采人工成本（仅员工可见）</span>
                        <strong className="tabular-nums">
                          ¥{(p.internal_cost_yuan || 0).toLocaleString()}
                        </strong>
                      </div>
                      <div>
                        <span>预估毛利率</span>
                        <strong
                          className={`tabular-nums ${
                            p.margin_escalation_required
                              ? 'is-danger'
                              : 'is-healthy'
                          }`}
                        >
                          {(p.estimated_margin_pct ?? 0).toFixed(1)}%
                        </strong>
                      </div>
                    </div>

                    <Space size={6} wrap style={{ marginTop: 8 }}>
                      {p.floor_guard_triggered && (
                        <Tag color="warning" icon={<WarningOutlined />}>
                          已触发单方底价防线保护
                        </Tag>
                      )}
                      {p.margin_escalation_required && (
                        <Tag color="error" icon={<LockOutlined />}>
                          低于毛利红线 · 放行需管理员终审
                        </Tag>
                      )}
                      <Tag color="default">
                        业主端当前显示：{cp.display_price_label}
                      </Tag>
                    </Space>

                    {p.boq?.line_items && (
                      <div className="proposal-boq-mini">
                        <span>
                          硬装 ¥
                          {(
                            p.boq.line_items.hard_finish_yuan || 0
                          ).toLocaleString()}
                        </span>
                        <span>
                          主材/家具 ¥
                          {(
                            p.boq.line_items.catalog_sku_yuan || 0
                          ).toLocaleString()}
                        </span>
                        <span>
                          隐蔽工程 ¥
                          {(
                            p.boq.line_items.concealed_base_yuan || 0
                          ).toLocaleString()}
                        </span>
                        {(p.boq.line_items.old_house_demolition_yuan || 0) >
                          0 && (
                          <span>
                            老房拆改 ¥
                            {(
                              p.boq.line_items.old_house_demolition_yuan || 0
                            ).toLocaleString()}
                          </span>
                        )}
                        <span>
                          管理+税 ¥
                          {(
                            (p.boq.line_items.management_fee_yuan || 0) +
                            (p.boq.line_items.tax_yuan || 0)
                          ).toLocaleString()}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    className="proposal-pricing-customer-box"
                    data-testid="customer-proposal-price-box"
                  >
                    <div className="proposal-customer-price-head">
                      <span>方案报价说明</span>
                      <Tag color={cp.price_visible ? 'blue' : 'default'}>
                        {cp.price_mode === 'released_official'
                          ? '公司已核定'
                          : cp.price_visible
                            ? '参考估价'
                            : '管家核价中'}
                      </Tag>
                    </div>
                    <strong className="proposal-customer-price-val tabular-nums">
                      {cp.display_price_label}
                    </strong>
                    <p className="proposal-customer-price-note">
                      {cp.disclaimer}
                    </p>
                    {cp.boq_visible && p.boq?.line_items && (
                      <div className="proposal-boq-mini">
                        <span>
                          硬装工程 ¥
                          {(
                            p.boq.line_items.hard_finish_yuan || 0
                          ).toLocaleString()}
                        </span>
                        <span>
                          隐蔽基础 ¥
                          {(
                            p.boq.line_items.concealed_base_yuan || 0
                          ).toLocaleString()}
                        </span>
                        <span>
                          管理与税费 ¥
                          {(
                            (p.boq.line_items.management_fee_yuan || 0) +
                            (p.boq.line_items.tax_yuan || 0)
                          ).toLocaleString()}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {p.citations?.length > 0 && (
                  <div className="proposal-citations-row">
                    {p.citations.map((c, idx) => (
                      <Tag key={`${p.id}-c-${idx}`} color="blue">
                        {c.citation}
                      </Tag>
                    ))}
                  </div>
                )}

                {isStaff && (
                  <div className="proposal-card-actions">
                    <Button
                      size="small"
                      type={isApplied ? 'default' : 'primary'}
                      loading={busyId === p.id}
                      icon={<CheckCircleOutlined />}
                      onClick={() => void handleApplyToSpatial(p)}
                    >
                      {isApplied ? '重新同步到 3D 沙盘' : '审批并落入 3D 沙盘'}
                    </Button>
                    <Button
                      size="small"
                      data-testid={`release-price-btn-${p.variant_key}`}
                      icon={<FileProtectOutlined />}
                      loading={busyId === p.id}
                      onClick={() => openReleaseModal(p)}
                    >
                      {isReleased ? '调整已放行报价' : '人工核价并放行给业主'}
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <Modal
        title="人工核价并放行正式报价至业主端"
        open={Boolean(releaseModal)}
        onCancel={() => setReleaseModal(null)}
        onOk={() => void handleConfirmRelease()}
        okText="确认放行给业主"
        okButtonProps={{
          loading: Boolean(releaseModal && busyId === releaseModal.id),
          disabled: previewNeedsAdmin && userRole !== 'company_admin',
        }}
      >
        {releaseModal && (
          <div className="proposal-release-modal-body">
            <p>
              当前方案：<strong>{releaseModal.title}</strong>
            </p>
            <div className="proposal-release-stats">
              <span>
                规则引擎建议价：¥
                {(releaseModal.estimated_total_yuan || 0).toLocaleString()}
              </span>
              <span>
                内部底价成本：¥
                {(releaseModal.internal_cost_yuan || 0).toLocaleString()}
              </span>
            </div>

            <div className="proposal-field" style={{ marginTop: 12 }}>
              <span>最终放行报价（元）</span>
              <InputNumber
                min={1000}
                max={50000000}
                step={1000}
                value={releaseAmount}
                onChange={(v) => setReleaseAmount(Number(v || 0))}
                style={{ width: '100%' }}
              />
            </div>

            <Alert
              style={{ marginTop: 12 }}
              type={previewNeedsAdmin ? 'error' : 'success'}
              showIcon
              title={`放行后预估毛利率：${previewMargin.toFixed(1)}%（公司红线 ≥ ${minMarginRedline.toFixed(1)}%）`}
              description={
                previewNeedsAdmin
                  ? userRole === 'company_admin'
                    ? '当前价格低于公司毛利红线，您作为工作室管理员可执行特批放行（操作将写入审计日志）。'
                    : '低于公司毛利红线，当前账号无权直接放行，请提高报价或提交工作室管理员终审。'
                  : '符合公司毛利安全线，放行后业主端将立即展示此正式报价与有效期声明。'
              }
            />

            <div className="proposal-field" style={{ marginTop: 12 }}>
              <span>报价口径与有效期说明（展示给业主）</span>
              <Input.TextArea
                rows={3}
                maxLength={300}
                value={releaseNote}
                onChange={(e) => setReleaseNote(e.target.value)}
              />
            </div>
          </div>
        )}
      </Modal>

      <PricingPolicyDrawer
        open={policyDrawerOpen}
        onClose={() => setPolicyDrawerOpen(false)}
        token={token}
        onUpdated={(updated) => {
          setPriceMode(updated.price_display_mode);
          void loadAll();
        }}
      />
    </div>
  );
}
