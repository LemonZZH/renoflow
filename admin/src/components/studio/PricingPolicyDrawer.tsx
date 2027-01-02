import {
  CheckCircleOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App,
  Button,
  Drawer,
  Input,
  InputNumber,
  Radio,
  Space,
  Spin,
  Tabs,
  Tag,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import {
  type CompanyCapabilities,
  type CompanyPricingPolicy,
  getCompanyCapabilities,
  type PriceDisplayMode,
  updateCompanyPricingPolicy,
} from '@/services/api';

export interface PricingPolicyDrawerProps {
  open: boolean;
  onClose: () => void;
  token: string;
  onUpdated?: (policy: CompanyPricingPolicy) => void;
}

const MODE_OPTIONS: {
  value: PriceDisplayMode;
  title: string;
  desc: string;
  tag: string;
}[] = [
  {
    value: 'manual_approval_only',
    title: '仅内部试算，人工核价放行',
    desc: '默认推荐：业主端仅展示可落地工艺与空间方案，不透出价格；由管家/管理员核价放行后呈现正式报价，杜绝低价误报纠纷。',
    tag: '最稳妥 · 默认',
  },
  {
    value: 'conservative_range_only',
    title: '仅展示保守参考区间',
    desc: '由确定性规则引擎按底价表测算后自动叠加保守上浮区间，不透出单价明细，并附带量房免责说明。',
    tag: '获客引流',
  },
  {
    value: 'rule_engine_itemized',
    title: '规则引擎分项估价直出',
    desc: '仍严禁大模型自由报价；按公司主材/工艺/隐蔽工程/管理费/税费分项规则展示估价（严守单方底价防线，隐藏内部毛利）。',
    tag: '透明估价',
  },
];

export default function PricingPolicyDrawer({
  open,
  onClose,
  token,
  onUpdated,
}: PricingPolicyDrawerProps) {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [caps, setCaps] = useState<CompanyCapabilities | null>(null);
  const [draft, setDraft] = useState<Partial<CompanyPricingPolicy>>({});

  const load = useCallback(async () => {
    if (!token || !open) return;
    setLoading(true);
    try {
      const data = await getCompanyCapabilities(token);
      setCaps(data);
      setDraft({ ...data.policy });
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '加载公司报价风控与工艺矩阵失败',
      );
    } finally {
      setLoading(false);
    }
  }, [token, open, message]);

  useEffect(() => {
    void load();
  }, [load]);

  const canEdit = Boolean(caps?.policy?.can_edit);

  const handleSave = async () => {
    if (!canEdit) return;
    setSaving(true);
    try {
      const updated = await updateCompanyPricingPolicy(token, {
        price_display_mode: draft.price_display_mode,
        floor_lite_yuan_sqm: draft.floor_lite_yuan_sqm,
        floor_standard_yuan_sqm: draft.floor_standard_yuan_sqm,
        floor_bespoke_yuan_sqm: draft.floor_bespoke_yuan_sqm,
        old_house_surcharge_yuan_sqm: draft.old_house_surcharge_yuan_sqm,
        concealed_base_yuan_sqm: draft.concealed_base_yuan_sqm,
        management_fee_pct: draft.management_fee_pct,
        tax_pct: draft.tax_pct,
        min_gross_margin_pct: draft.min_gross_margin_pct,
        range_buffer_min_pct: draft.range_buffer_min_pct,
        range_buffer_max_pct: draft.range_buffer_max_pct,
        validity_days: draft.validity_days,
        disclaimer_text: draft.disclaimer_text,
      });
      setCaps((prev) => (prev ? { ...prev, policy: updated } : prev));
      setDraft(updated);
      onUpdated?.(updated);
      message.success('公司报价风控与展示策略已保存生效');
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '保存报价策略失败，请检查参数',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      title={
        <Space>
          <SafetyCertificateOutlined />
          <span>公司报价风控、设计基因与工艺边界</span>
        </Space>
      }
      open={open}
      onClose={onClose}
      size="large"
      extra={
        canEdit ? (
          <Button
            type="primary"
            loading={saving}
            icon={<CheckCircleOutlined />}
            onClick={() => void handleSave()}
          >
            保存风控策略
          </Button>
        ) : (
          <Tag icon={<LockOutlined />} color="default">
            只读视图（需管理员修改）
          </Tag>
        )
      }
    >
      {loading && !caps ? (
        <div style={{ padding: 48, textAlign: 'center' }}>
          <Spin />
        </div>
      ) : (
        <Tabs
          defaultActiveKey="policy"
          items={[
            {
              key: 'policy',
              label: (
                <span>
                  <SettingOutlined /> 报价风控策略
                </span>
              ),
              children: (
                <div className="proposal-policy-stack">
                  <Alert
                    type="info"
                    showIcon
                    title="零大模型直出报价原则（Zero-LLM Pricing Guard）"
                    description="本系统所有价格均由公司价目表与确定性规则引擎核算，强制计入隐蔽工程、老房拆改、损耗、管理费与税费，并由单方底价与毛利红线双重兜底。"
                  />

                  <div className="proposal-policy-section">
                    <h4>客户端报价展示模式</h4>
                    <Radio.Group
                      disabled={!canEdit}
                      value={draft.price_display_mode || 'manual_approval_only'}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          price_display_mode: e.target.value,
                        }))
                      }
                      style={{ width: '100%' }}
                    >
                      <div className="proposal-mode-list">
                        {MODE_OPTIONS.map((opt) => (
                          <div
                            key={opt.value}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              if (canEdit) {
                                setDraft((p) => ({
                                  ...p,
                                  price_display_mode: opt.value,
                                }));
                              }
                            }}
                            onKeyDown={(e) => {
                              if (
                                canEdit &&
                                (e.key === 'Enter' || e.key === ' ')
                              ) {
                                e.preventDefault();
                                setDraft((p) => ({
                                  ...p,
                                  price_display_mode: opt.value,
                                }));
                              }
                            }}
                            className={`proposal-mode-card ${
                              draft.price_display_mode === opt.value
                                ? 'is-selected'
                                : ''
                            }`}
                          >
                            <Radio value={opt.value} />
                            <div className="proposal-mode-copy">
                              <div className="proposal-mode-head">
                                <strong>{opt.title}</strong>
                                <Tag
                                  color={
                                    opt.value === 'manual_approval_only'
                                      ? 'blue'
                                      : 'default'
                                  }
                                >
                                  {opt.tag}
                                </Tag>
                              </div>
                              <p>{opt.desc}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </Radio.Group>
                  </div>

                  <div className="proposal-policy-section">
                    <h4>单方底价红线与强制附加费（防低价漏项）</h4>
                    <div className="proposal-policy-grid">
                      <label className="proposal-field">
                        <span>轻享档单方底价（元/㎡）</span>
                        <InputNumber
                          disabled={!canEdit}
                          min={800}
                          max={10000}
                          step={100}
                          value={draft.floor_lite_yuan_sqm}
                          onChange={(v) =>
                            setDraft((p) => ({
                              ...p,
                              floor_lite_yuan_sqm: Number(v || 1600),
                            }))
                          }
                          style={{ width: '100%' }}
                        />
                      </label>
                      <label className="proposal-field">
                        <span>标准档单方底价（元/㎡）</span>
                        <InputNumber
                          disabled={!canEdit}
                          min={1000}
                          max={15000}
                          step={100}
                          value={draft.floor_standard_yuan_sqm}
                          onChange={(v) =>
                            setDraft((p) => ({
                              ...p,
                              floor_standard_yuan_sqm: Number(v || 2200),
                            }))
                          }
                          style={{ width: '100%' }}
                        />
                      </label>
                      <label className="proposal-field">
                        <span>高定档单方底价（元/㎡）</span>
                        <InputNumber
                          disabled={!canEdit}
                          min={1500}
                          max={30000}
                          step={100}
                          value={draft.floor_bespoke_yuan_sqm}
                          onChange={(v) =>
                            setDraft((p) => ({
                              ...p,
                              floor_bespoke_yuan_sqm: Number(v || 3200),
                            }))
                          }
                          style={{ width: '100%' }}
                        />
                      </label>
                      <label className="proposal-field">
                        <span>老房拆改清运附加（元/㎡）</span>
                        <InputNumber
                          disabled={!canEdit}
                          min={0}
                          max={3000}
                          step={20}
                          value={draft.old_house_surcharge_yuan_sqm}
                          onChange={(v) =>
                            setDraft((p) => ({
                              ...p,
                              old_house_surcharge_yuan_sqm: Number(v ?? 220),
                            }))
                          }
                          style={{ width: '100%' }}
                        />
                      </label>
                      <label className="proposal-field">
                        <span>隐蔽工程水电基础包（元/㎡）</span>
                        <InputNumber
                          disabled={!canEdit}
                          min={0}
                          max={3000}
                          step={20}
                          value={draft.concealed_base_yuan_sqm}
                          onChange={(v) =>
                            setDraft((p) => ({
                              ...p,
                              concealed_base_yuan_sqm: Number(v ?? 260),
                            }))
                          }
                          style={{ width: '100%' }}
                        />
                      </label>
                      <label className="proposal-field">
                        <span>最低毛利审批红线（%）</span>
                        <InputNumber
                          disabled={!canEdit}
                          min={5}
                          max={70}
                          step={1}
                          value={draft.min_gross_margin_pct}
                          onChange={(v) =>
                            setDraft((p) => ({
                              ...p,
                              min_gross_margin_pct: Number(v ?? 28),
                            }))
                          }
                          style={{ width: '100%' }}
                        />
                      </label>
                      <label className="proposal-field">
                        <span>工程管理费率（%）</span>
                        <InputNumber
                          disabled={!canEdit}
                          min={0}
                          max={30}
                          step={0.5}
                          value={draft.management_fee_pct}
                          onChange={(v) =>
                            setDraft((p) => ({
                              ...p,
                              management_fee_pct: Number(v ?? 8),
                            }))
                          }
                          style={{ width: '100%' }}
                        />
                      </label>
                      <label className="proposal-field">
                        <span>综合税费（%）</span>
                        <InputNumber
                          disabled={!canEdit}
                          min={0}
                          max={20}
                          step={0.1}
                          value={draft.tax_pct}
                          onChange={(v) =>
                            setDraft((p) => ({
                              ...p,
                              tax_pct: Number(v ?? 3.3),
                            }))
                          }
                          style={{ width: '100%' }}
                        />
                      </label>
                      <label className="proposal-field">
                        <span>保守区间上浮上限（%）</span>
                        <InputNumber
                          disabled={!canEdit}
                          min={1}
                          max={50}
                          step={1}
                          value={draft.range_buffer_max_pct}
                          onChange={(v) =>
                            setDraft((p) => ({
                              ...p,
                              range_buffer_max_pct: Number(v ?? 15),
                            }))
                          }
                          style={{ width: '100%' }}
                        />
                      </label>
                    </div>
                  </div>

                  <div className="proposal-policy-section">
                    <h4>客户端报价免责说明</h4>
                    <Input.TextArea
                      disabled={!canEdit}
                      rows={3}
                      maxLength={500}
                      value={draft.disclaimer_text || ''}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          disclaimer_text: e.target.value,
                        }))
                      }
                    />
                  </div>
                </div>
              ),
            },
            {
              key: 'stylebooks',
              label: `公司设计基因库 (${caps?.stylebooks?.length || 0})`,
              children: (
                <div className="proposal-cap-list">
                  {(caps?.stylebooks || []).map((sb) => (
                    <div key={sb.id} className="proposal-cap-card">
                      <div className="proposal-cap-head">
                        <strong>{sb.name}</strong>
                        <Space size={4}>
                          {sb.applicable_tiers.map((t) => (
                            <Tag key={t}>{t}</Tag>
                          ))}
                        </Space>
                      </div>
                      <p>{sb.summary}</p>
                      <div className="proposal-swatch-row">
                        {[
                          sb.color_palette?.primary,
                          sb.color_palette?.secondary,
                          sb.color_palette?.accent,
                        ]
                          .filter(Boolean)
                          .map((hex) => (
                            <span key={hex} className="proposal-swatch-pill">
                              <i style={{ background: hex }} />
                              {hex}
                            </span>
                          ))}
                        {sb.kb_citation_hint && (
                          <Tag color="blue">{sb.kb_citation_hint}</Tag>
                        )}
                      </div>
                      {sb.banned_elements?.length > 0 && (
                        <div className="proposal-cap-banned">
                          <span>负向禁渲/禁配：</span>
                          {sb.banned_elements.join('、')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ),
            },
            {
              key: 'crafts',
              label: (
                <span>
                  <ToolOutlined /> 工艺能力边界 ({caps?.crafts?.length || 0})
                </span>
              ),
              children: (
                <div className="proposal-cap-list">
                  {(caps?.crafts || []).map((craft) => {
                    const isBlocked =
                      craft.capability_level === 'unsupported_blocked';
                    return (
                      <div key={craft.id} className="proposal-cap-card">
                        <div className="proposal-cap-head">
                          <strong>{craft.name}</strong>
                          <Tag color={isBlocked ? 'error' : 'warning'}>
                            {isBlocked
                              ? '红线禁做 · 强制平替'
                              : `有条件承接 · +${craft.extra_days}天`}
                          </Tag>
                        </div>
                        <p>{craft.fallback_explanation}</p>
                        <div className="proposal-cap-fallback">
                          <strong>公司标准平替：</strong>
                          {craft.fallback_title}
                        </div>
                        {craft.kb_citation_hint && (
                          <Tag color="blue" style={{ marginTop: 6 }}>
                            {craft.kb_citation_hint}
                          </Tag>
                        )}
                      </div>
                    );
                  })}
                </div>
              ),
            },
          ]}
        />
      )}
    </Drawer>
  );
}
