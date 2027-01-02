import {
  AppstoreOutlined,
  CheckCircleFilled,
  HomeOutlined,
  LayoutOutlined,
} from '@ant-design/icons';
import { Button, Modal, Segmented, Space, Spin, Tag } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import {
  listSpatialTemplates,
  type SpatialTemplateMeta,
} from '@/services/api';

const FALLBACK_TEMPLATES: SpatialTemplateMeta[] = [
  {
    id: 'studio-45',
    name: '轻奢单身公寓 · 一室一厅一卫（套内 38.8㎡ / 建面 45㎡）',
    category: 'single',
    category_label: '单房公寓',
    layout_tag: '1室1厅1卫',
    area_sqm: 38.8,
    floors_count: 1,
    room_count: 4,
    door_count: 4,
    style: '现代原木奶油风',
    highlights: [
      '起居睡眠厅 22.9㎡ 宽敞通透，睡眠区与会客区自然分界',
      '精致 5.3㎡ 独立明厨 + 4.4㎡ 干湿分离明卫，绝不浪费面积',
      '入户玄关门直通全屋，厨卫与阳台动线紧凑顺畅',
      '南向 4.4m 观景阳台，洗烘与绿植休闲一体',
    ],
  },
  {
    id: 'flat-88-2br',
    name: '南北通透经典两居 · 两室两厅一卫（套内 75.0㎡ / 建面 88㎡）',
    category: 'multi',
    category_label: '两房户型',
    layout_tag: '2室2厅1卫',
    area_sqm: 75.0,
    floors_count: 1,
    room_count: 6,
    door_count: 6,
    style: '北欧原木极简',
    highlights: [
      '4.0m×7.4m = 29.6㎡ 南北通透大竖厅，客餐分区开阔舒展',
      '6.2㎡ 北向 L 型明厨紧邻北餐厅，4.4㎡ 干湿明卫居中不扰卧',
      '南向双开间卧室（14.4㎡ 主卧 + 9.6㎡ 次卧）全明采光',
      '7.2m 南向双联观景大阳台，全屋 6 扇独立门洞零遮挡',
    ],
  },
  {
    id: 'flat-108-3br',
    name: '万科/龙湖黄金三居 · 三室两厅两卫（套内 95㎡ / 建面 108㎡）',
    category: 'multi',
    category_label: '三房两卫旗舰',
    layout_tag: '3室2厅2卫',
    area_sqm: 95.0,
    floors_count: 1,
    room_count: 8,
    door_count: 8,
    style: '现代原木奶油风',
    highlights: [
      '4.2m×8.4m = 35.3㎡ 南北通透大竖厅，客厅餐厅宽敞大气',
      '真实 6.9㎡ L 型明厨 + 双 4.3㎡ 全明卫（真主卧套卫 + 客卫）',
      '10.8m 南向三开间采光：14.4㎡ 主卧 + 4.2m 客厅 + 9.9㎡ 南次卧',
      '全屋 8 扇实景门洞零穿行、零挡书柜，8 规则 100 分校核',
    ],
  },
  {
    id: 'flat-142-4br',
    name: '宽境大横厅改善四居 · 四室两厅两卫（套内 109.5㎡ / 建面 142㎡）',
    category: 'multi',
    category_label: '四房大平层',
    layout_tag: '4室2厅2卫',
    area_sqm: 109.5,
    floors_count: 1,
    room_count: 9,
    door_count: 9,
    style: '意式静奢原木',
    highlights: [
      '7.0m×5.2m = 36.4㎡ 真大横厅 + 7.0m 跑道景观阳台',
      '7.2㎡ 改善明厨 + 双 5㎡ 全明卫浴（主卧套卫 + 客卫）',
      '四间独立全明卧房/书房（15.2㎡ 主卧 + 11.5㎡ 老人房 + 9.0㎡ 儿童房 + 9.0㎡ 书房）',
      '北向独立入户玄关门 + 全屋 9 扇独立门洞 8 规则 100 分零冲突',
    ],
  },
  {
    id: 'duplex-165-loft',
    name: '挑空复式双层叠拼 · 上下两层含实景楼梯（套内 148.6㎡ / 建面 165㎡）',
    category: 'duplex',
    category_label: '复式 2F',
    layout_tag: '2层 · 4室2厅2卫',
    area_sqm: 148.6,
    floors_count: 2,
    room_count: 10,
    door_count: 9,
    style: '现代原木奶油风',
    highlights: [
      '1F 36.0㎡ 挑空大客餐厅（含悬浮橡木楼梯）+ 7.2㎡ 明厨 + 14.4㎡ 老人房',
      '2F 36.0㎡ 家庭起居厅 + 15.2㎡ 主卧套房（含 5.3㎡ 主卫）+ 儿童房 + 书房',
      '3D 立体双层叠放，支持一键切换「全层立体 / 1F / 2F」',
      '上下两层 9 扇实景门洞，全户型 8 规则 100 分零冲突',
    ],
  },
  {
    id: 'villa-260-3f',
    name: '独栋三层花园别墅 · 社交 / 起居 / 星空顶层（套内 223.8㎡ / 建面 260㎡）',
    category: 'villa',
    category_label: '三层别墅 3F',
    layout_tag: '3层 · 5室3厅3卫',
    area_sqm: 223.8,
    floors_count: 3,
    room_count: 14,
    door_count: 12,
    style: '意式静奢庄园',
    highlights: [
      '1F 41.6㎡ 挑高宴会大客餐厅 + 9.0㎡ 中西双厨 + 13.3㎡ 庭院露台',
      '2F 行政主卧大套房（16.0㎡ + 5.8㎡ 浴缸主卫）+ 起居厅 + 次卧套房',
      '3F 33.6㎡ 影音茶室 + 12.6㎡ 总裁书房 + 14.4㎡ 星空大露台',
      '1F→2F→3F 通高悬浮楼梯 + 独立楼层透视切换，100 分校核',
    ],
  },
];

export interface FloorplanTemplateModalProps {
  open: boolean;
  token: string;
  currentTemplateId?: string;
  applyingId?: string | null;
  onClose: () => void;
  onApply: (templateId: string) => void;
}

export default function FloorplanTemplateModal({
  open,
  token,
  currentTemplateId = 'flat-108-3br',
  applyingId = null,
  onClose,
  onApply,
}: FloorplanTemplateModalProps) {
  const [templates, setTemplates] = useState<SpatialTemplateMeta[]>(FALLBACK_TEMPLATES);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | 'single' | 'multi' | 'duplex' | 'villa'>('all');

  useEffect(() => {
    if (!open || !token) return;
    let active = true;
    setLoading(true);
    listSpatialTemplates(token)
      .then((res) => {
        if (active && res.templates?.length) setTemplates(res.templates);
      })
      .catch(() => {
        // Keep bundled fallback metadata
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, token]);

  const filtered = useMemo(() => {
    if (filter === 'all') return templates;
    return templates.filter((t) => t.category === filter);
  }, [templates, filter]);

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={880}
      destroyOnHidden
      title={
        <Space size={8}>
          <LayoutOutlined style={{ color: '#0071E3' }} aria-hidden="true" />
          <span>标准建筑户型模板库（单房 / 多房 / 复式 / 别墅）</span>
          <Tag color="blue">全户型 8 规则 100 分，零挡门</Tag>
        </Space>
      }
    >
      <div className="spatial-tpl-toolbar">
        <Segmented
          value={filter}
          onChange={(v) => setFilter(v as typeof filter)}
          options={[
            { label: `全部户型 (${templates.length})`, value: 'all' },
            { label: '单房公寓', value: 'single' },
            { label: '两房 / 三房 / 四房', value: 'multi' },
            { label: '双层复式 2F', value: 'duplex' },
            { label: '三层别墅 3F', value: 'villa' },
          ]}
        />
        <span className="spatial-tpl-note">
          每套户型均含真实入户门、房间平开门/推拉门及门前 75cm 净空校验
        </span>
      </div>

      {loading ? (
        <div style={{ padding: 48, textAlign: 'center' }}>
          <Spin />
        </div>
      ) : (
        <div className="spatial-tpl-grid">
          {filtered.map((tpl) => {
            const isCurrent = tpl.id === currentTemplateId;
            const isBusy = applyingId === tpl.id;
            return (
              <div
                key={tpl.id}
                className={`spatial-tpl-card ${isCurrent ? 'is-active' : ''}`}
                data-testid={`spatial-template-card-${tpl.id}`}
              >
                <div className="spatial-tpl-card-head">
                  <Space size={6} wrap>
                    <Tag color={tpl.floors_count > 1 ? 'blue' : 'default'}>
                      {tpl.category_label}
                    </Tag>
                    <Tag>{tpl.layout_tag}</Tag>
                    <Tag color="success">套内 {tpl.area_sqm} ㎡</Tag>
                  </Space>
                  {isCurrent && (
                    <span className="spatial-tpl-active-badge">
                      <CheckCircleFilled aria-hidden="true" /> 当前户型
                    </span>
                  )}
                </div>

                <h4>{tpl.name}</h4>

                <div className="spatial-tpl-metrics">
                  <span>
                    <HomeOutlined aria-hidden="true" /> {tpl.floors_count} 层建筑
                  </span>
                  <span>
                    <AppstoreOutlined aria-hidden="true" /> {tpl.room_count} 空间
                  </span>
                  <span>{tpl.door_count} 扇独立门洞</span>
                  <span>{tpl.style}</span>
                </div>

                <ul className="spatial-tpl-highlights">
                  {tpl.highlights.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>

                <div className="spatial-tpl-card-footer">
                  <Button
                    type={isCurrent ? 'default' : 'primary'}
                    block
                    loading={isBusy}
                    disabled={Boolean(applyingId) && !isBusy}
                    onClick={() => onApply(tpl.id)}
                  >
                    {isCurrent ? '重置为此标准户型' : `切换到「${tpl.category_label}」`}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
