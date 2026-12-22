import {
  DownloadOutlined,
  FileTextOutlined,
  PrinterOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { Alert, Button, Empty, Modal, Skeleton, Space, Tag } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import {
  assetDownloadUrl,
  getHandoverDossier,
  type HandoverBomSku,
  type HandoverConcealedItem,
  type HandoverConcealedRoom,
  type HandoverDossier,
  renderImageUrl,
} from '@/services/api';
import {
  CONCEALED_STATUS_META,
  CONCEALED_SYSTEM_META,
  getValidationBadge,
} from '../spatial/types';
import AuthImage from './AuthImage';

export interface HandoverDossierModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  token: string;
  theme?: 'staff' | 'customer';
}

const yuan = (v?: number | null) =>
  v == null || !Number.isFinite(v) ? '—' : `¥${Math.round(v).toLocaleString('zh-CN')}`;

const fmtTime = (v?: string | null) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString('zh-CN', { hour12: false });
};

const PASS_META: Record<string, { label: string; color: string }> = {
  pass: { label: '合格', color: 'success' },
  warning: { label: '需关注', color: 'warning' },
  fail: { label: '不合格', color: 'error' },
  pending: { label: '待判定', color: 'default' },
};

const CHANGE_STATUS: Record<string, string> = {
  proposed: '待确认',
  pending: '待确认',
  approved: '已确认',
  confirmed: '已确认',
  rejected: '已驳回',
  done: '已完成',
};

const DEFAULT_WARRANTY = [
  '防水工程自竣工验收之日起质保 5 年；给排水、电路等隐蔽工程质保 10 年（以合同约定为准）。',
  '其余施工项目质保 2 年；材料设备按厂家质保政策执行。',
  '凿墙、打孔、挂重物前请先对照本手册「隐蔽工程」章节避让管线位置。',
];

const SKU_CATEGORY_LABELS: Record<string, string> = {
  fixed_cabinetry: '定制柜体',
  appliance: '家电设备',
  furniture: '软装家具',
  hard_finish: '硬装主材',
};

function SkuTable({ rows }: { rows: HandoverBomSku[] }) {
  if (!rows.length) return <span className="rf-dossier-muted">暂无选配 SKU</span>;
  return (
    <table className="rf-dossier-table">
      <thead>
        <tr>
          <th>名称</th>
          <th>类别</th>
          <th className="is-num">数量</th>
          <th className="is-num">单价</th>
          <th className="is-num">小计</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((it, idx) => {
          const qty = it.quantity ?? 1;
          const catLabel = it.category
            ? SKU_CATEGORY_LABELS[it.category] || it.category
            : '—';
          return (
            <tr key={`${it.sku_id || it.name}-${idx}`}>
              <td>{it.name || it.sku_id || '—'}</td>
              <td>{catLabel}</td>
              <td className="is-num">{qty}</td>
              <td className="is-num">{yuan(it.unit_price_yuan)}</td>
              <td className="is-num">
                {yuan(it.subtotal_yuan ?? (it.unit_price_yuan || 0) * qty)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default function HandoverDossierModal({
  open,
  onClose,
  projectId,
  token,
  theme = 'staff',
}: HandoverDossierModalProps) {
  const [dossier, setDossier] = useState<HandoverDossier | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setDossier(await getHandoverDossier(projectId, token));
    } catch (err) {
      setError(err instanceof Error ? err.message : '交付档案生成失败，请稍后重试。');
    } finally {
      setLoading(false);
    }
  }, [projectId, token]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  // Mark the body so the print stylesheet isolates the dossier from the app shell.
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('rf-dossier-open');
    return () => document.body.classList.remove('rf-dossier-open');
  }, [open]);

  const handlePrint = () => window.print();

  const handleDownloadJson = () => {
    if (!dossier) return;
    const blob = new Blob([JSON.stringify(dossier, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `RenoFlow-交付与隐蔽档案-${dossier.project?.id || projectId}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const isVip =
    dossier?.project?.service_tier === 'vip_patrol' ||
    dossier?.project?.service_tier === 'vip';
  const bom = dossier?.budget_bom;
  const validation = dossier?.spatial_validation || null;
  const badge = validation ? getValidationBadge(validation) : null;
  const concealed: HandoverConcealedRoom[] = (() => {
    if (dossier?.concealed_rooms?.length) return dossier.concealed_rooms;
    const raw = dossier?.concealed_archive || [];
    if (!raw.length) return [];
    if ('systems' in raw[0] && Array.isArray(raw[0].systems)) {
      return raw as HandoverConcealedRoom[];
    }
    const byRoom = new Map<string, HandoverConcealedRoom>();
    for (const item of raw as HandoverConcealedItem[]) {
      const key = item.room_id || item.room_name || 'default';
      const entry = byRoom.get(key) || {
        room_id: item.room_id || key,
        room_name: item.room_name || item.room_id || '全屋',
        systems: [],
      };
      entry.systems?.push(item);
      byRoom.set(key, entry);
    }
    return Array.from(byRoom.values());
  })();
  const concealedSummary = dossier?.concealed_summary;
  const renders = dossier?.renders || [];
  const inspections = dossier?.inspections || [];
  const changes = dossier?.changes || [];
  const warranty = dossier?.warranty_terms?.length
    ? dossier.warranty_terms
    : DEFAULT_WARRANTY;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={960}
      centered
      destroyOnHidden
      footer={null}
      className={`rf-dossier-modal is-${theme}`}
      wrapProps={{ 'data-testid': 'handover-dossier-modal' }}
      title={
        <span className="rf-dossier-modal-title">
          <SafetyCertificateOutlined aria-hidden="true" /> 新家竣工交付与 10 年隐蔽工程维保手册
        </span>
      }
    >
      <div
        className={`rf-dossier is-${theme}`}
        data-testid="handover-dossier"
        id="rf-dossier-print-root"
      >
        {loading && !dossier && <Skeleton active paragraph={{ rows: 12 }} />}
        {error && (
          <Alert
            type="error"
            showIcon
            message={error}
            action={
              <Button size="small" icon={<ReloadOutlined />} onClick={() => void load()}>
                重试
              </Button>
            }
          />
        )}
        {dossier && (
          <>
            <header className="rf-dossier-head">
              <div className="rf-dossier-head-main">
                <span className="rf-dossier-code" data-testid="handover-archive-code">
                  {dossier.archive_code}
                </span>
                <h2>{dossier.project?.name || '装修项目'}</h2>
                <p>{dossier.project?.address || '地址待确认'}</p>
                <Space size={6} wrap>
                  <Tag>{dossier.project?.area_sqm || 108} ㎡</Tag>
                  {dossier.project?.style && <Tag color="gold">{dossier.project.style}</Tag>}
                  {isVip && <Tag color="purple">VIP 每日云监理</Tag>}
                  {dossier.customer?.name && <Tag>业主 {dossier.customer.name}</Tag>}
                </Space>
                <small>生成时间：{fmtTime(dossier.generated_at)}</small>
              </div>
              <Space className="rf-dossier-actions" wrap>
                <Button
                  type="primary"
                  icon={<PrinterOutlined aria-hidden="true" />}
                  onClick={handlePrint}
                >
                  打印 / 导出 PDF
                </Button>
                <Button
                  icon={<DownloadOutlined aria-hidden="true" />}
                  onClick={handleDownloadJson}
                >
                  下载 JSON 档案
                </Button>
              </Space>
            </header>

            <section className="rf-dossier-section" data-testid="dossier-section-bom">
              <h3>
                <span>1</span>预算与硬软装 BOM 清单
              </h3>
              <div className="rf-dossier-kpis">
                <div>
                  <small>总预算</small>
                  <strong>{yuan(bom?.total_budget_yuan ?? dossier.project?.budget_yuan)}</strong>
                </div>
                <div>
                  <small>硬装基数</small>
                  <strong>{yuan(bom?.hard_finish_base_yuan)}</strong>
                </div>
                <div>
                  <small>选配 SKU 合计</small>
                  <strong>{yuan(bom?.optional_sku_total_yuan)}</strong>
                </div>
                <div>
                  <small>空间数</small>
                  <strong>{bom?.rooms?.length || 0}</strong>
                </div>
              </div>
              <h4>选配 SKU 汇总</h4>
              <SkuTable rows={bom?.sku_summary || []} />
              {(bom?.rooms || []).map((room, idx) => (
                <div className="rf-dossier-room" key={`${room.room_id}-${idx}`}>
                  <div className="rf-dossier-room-head">
                    <b>{room.room_name || room.room_id}</b>
                    <span>
                      {room.area_sqm ? `${room.area_sqm} ㎡ · ` : ''}预算 {yuan(room.budget_yuan)}
                    </span>
                  </div>
                  {room.items?.length ? <SkuTable rows={room.items} /> : null}
                </div>
              ))}
            </section>

            <section className="rf-dossier-section" data-testid="dossier-section-validation">
              <h3>
                <span>2</span>3D 空间动线与碰撞体检报告
              </h3>
              {validation ? (
                <>
                  <div className="rf-dossier-kpis">
                    <div>
                      <small>校核得分</small>
                      <strong>{validation.score} 分</strong>
                    </div>
                    <div>
                      <small>结论</small>
                      <strong>{badge?.label}</strong>
                    </div>
                    <div>
                      <small>检查规则</small>
                      <strong>{validation.rules_checked} 条</strong>
                    </div>
                    <div>
                      <small>问题合计</small>
                      <strong>{validation.total_issues}</strong>
                    </div>
                  </div>
                  {validation.issues.length === 0 ? (
                    <p className="rf-dossier-muted">全部规则通过，无动线冲突或规范预警。</p>
                  ) : (
                    <ul className="rf-dossier-issues">
                      {validation.issues.map((issue) => (
                        <li key={issue.id}>
                          <Tag color={issue.severity === 'error' ? 'red' : 'orange'}>
                            {issue.severity === 'error' ? '冲突' : '提醒'}
                          </Tag>
                          <div>
                            <b>
                              {issue.room_name || issue.room_id} · {issue.title}
                            </b>
                            {issue.detail && <p>{issue.detail}</p>}
                            {issue.suggestion && <em>建议：{issue.suggestion}</em>}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <p className="rf-dossier-muted">尚未生成空间校核报告。</p>
              )}
            </section>

            <section className="rf-dossier-section" data-testid="dossier-section-concealed">
              <h3>
                <span>3</span>10 年隐蔽工程竣工维保档案
              </h3>
              {concealedSummary && (
                <p className="rf-dossier-muted">
                  共 {concealedSummary.total ?? 0} 项隐蔽系统 · 验收通过{' '}
                  {concealedSummary.verified ?? 0} 项 · 待整改 {concealedSummary.issue ?? 0} 项
                </p>
              )}
              <Alert
                type="warning"
                showIcon
                className="rf-dossier-callout"
                message="打孔 / 凿墙前请对照下表避让水电、燃气、防水层与固定柜体位置，涉及改动请联系项目经理。"
              />
              {concealed.length === 0 && <Empty description="暂无隐蔽工程档案" />}
              {concealed.map((room, idx) => (
                <div className="rf-dossier-room" key={`${room.room_id}-${idx}`}>
                  <div className="rf-dossier-room-head">
                    <b>{room.room_name || room.room_id}</b>
                  </div>
                  <table className="rf-dossier-table">
                    <thead>
                      <tr>
                        <th>系统</th>
                        <th>规格</th>
                        <th>验收状态</th>
                        <th>打孔避让 / 维保提示</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(room.systems || []).map((s, i) => {
                        const typeMeta = s.system_type
                          ? CONCEALED_SYSTEM_META[s.system_type]
                          : undefined;
                        const statusMeta = s.status
                          ? CONCEALED_STATUS_META[s.status]
                          : undefined;
                        return (
                          <tr key={`${s.id}-${i}`}>
                            <td>{s.label || typeMeta?.label || s.system_type}</td>
                            <td>{s.spec || typeMeta?.desc || '—'}</td>
                            <td>
                              {statusMeta ? (
                                <Tag color={statusMeta.tagColor}>{statusMeta.label}</Tag>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td>
                              {s.maintenance_tip ||
                                s.drilling_tip ||
                                s.checkpoint_note ||
                                '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
            </section>

            <section className="rf-dossier-section" data-testid="dossier-section-renders">
              <h3>
                <span>4</span>已确认空间效果图画廊
              </h3>
              {renders.length === 0 ? (
                <p className="rf-dossier-muted">暂无已确认的效果图。</p>
              ) : (
                <div className="rf-dossier-gallery">
                  {renders.map((r) => (
                    <figure key={r.id}>
                      <AuthImage
                        src={r.image_url || renderImageUrl(r.id)}
                        token={token}
                        alt={`${r.room_name || '空间'}效果图`}
                        height={160}
                      />
                      <figcaption>
                        <b>{r.room_name || r.room_id}</b>
                        <span>{r.style || ''}</span>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </section>

            <section className="rf-dossier-section" data-testid="dossier-section-inspections">
              <h3>
                <span>5</span>每日工地巡检与 AI 质检留痕
              </h3>
              {dossier.tasks_summary && (
                <p className="rf-dossier-muted">
                  任务完成 {dossier.tasks_summary.done ?? 0}/{dossier.tasks_summary.total ?? 0}
                  {dossier.tasks_summary.progress_pct != null
                    ? ` · 进度 ${dossier.tasks_summary.progress_pct}%`
                    : ''}
                </p>
              )}
              {inspections.length === 0 ? (
                <p className="rf-dossier-muted">暂无巡检留痕。</p>
              ) : (
                <ul className="rf-dossier-inspections">
                  {inspections.map((insp) => {
                    const meta = PASS_META[insp.pass_status || 'pending'] || PASS_META.pending;
                    const img =
                      insp.image_url || (insp.asset_id ? assetDownloadUrl(insp.asset_id) : '');
                    return (
                      <li key={insp.id}>
                        {img && (
                          <AuthImage src={img} token={token} alt="现场实拍" height={96} />
                        )}
                        <div>
                          <div className="rf-dossier-insp-head">
                            <b>{insp.room_name || '现场'}</b>
                            <Tag color={meta.color}>{meta.label}</Tag>
                            <small>{fmtTime(insp.created_at)}</small>
                          </div>
                          {(insp.summary || insp.notes) && <p>{insp.summary || insp.notes}</p>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="rf-dossier-section" data-testid="dossier-section-warranty">
              <h3>
                <span>6</span>变更确认记录与质保条款
              </h3>
              {changes.length === 0 ? (
                <p className="rf-dossier-muted">全程无变更记录。</p>
              ) : (
                <table className="rf-dossier-table">
                  <thead>
                    <tr>
                      <th>变更事项</th>
                      <th>状态</th>
                      <th className="is-num">费用影响</th>
                      <th>时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changes.map((c, i) => (
                      <tr key={`${c.id}-${i}`}>
                        <td>
                          <b>{c.title}</b>
                          {(c.description || c.impact) && (
                            <div className="rf-dossier-muted">{c.description || c.impact}</div>
                          )}
                        </td>
                        <td>{CHANGE_STATUS[c.status || ''] || c.status || '—'}</td>
                        <td className="is-num">
                          {c.cost_delta_yuan != null ? yuan(c.cost_delta_yuan) : '—'}
                        </td>
                        <td>{fmtTime(c.confirmed_at || c.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <h4>质保条款</h4>
              <ol className="rf-dossier-warranty">
                {warranty.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ol>
            </section>

            <footer className="rf-dossier-foot">
              <FileTextOutlined aria-hidden="true" /> RenoFlow 数字交付档案 ·{' '}
              {dossier.archive_code} · 请妥善保存以便未来维保与二次装修参考
            </footer>
          </>
        )}
      </div>
    </Modal>
  );
}
