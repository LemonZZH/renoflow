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
    name: '轻奢单身公寓 · 一室一厅一卫',
    category: 'single',
    category_label: '单房公寓',
    layout_tag: '1室1厅1卫',
    area_sqm: 45,
    floors_count: 1,
    room_count: 4,
    door_count: 4,
    style: '现代原木奶油风',
    highlights: ['入户独立玄关动线', '睡眠区与会客区清晰分区', '独立明厨玻璃移门防油烟', '南向大面宽观景阳台'],
  },
  {
    id: 'flat-88-2br',
    name: '南北通透两居 · 两室两厅一卫',
    category: 'multi',
    category_label: '两房户型',
    layout_tag: '2室2厅1卫',
    area_sqm: 88,
    floors_count: 1,
    room_count: 6,
    door_count: 6,
    style: '北欧原木极简',
    highlights: ['动静分区：东侧客餐厨 · 西侧双卧明卫', '所有房间直连大厅零穿行', '全明户型零暗房', '双门洞避让不挡书柜/衣柜'],
  },
  {
    id: 'flat-108-3br',
    name: '经典改善三居 · 三室两厅两卫（旗舰样板）',
    category: 'multi',
    category_label: '三房旗舰',
    layout_tag: '3室2厅2卫',
    area_sqm: 108,
    floors_count: 1,
    room_count: 6,
    door_count: 6,
    style: '现代原木奶油风',
    highlights: ['7.4m 宽境客餐厅串联全屋 5 扇室内门', '书柜靠西墙避让东侧房门，零遮挡', '独立入户玄关门 + 厨房玻璃移门直通餐桌', '全屋 7 大规范 100 分零冲突'],
  },
  {
    id: 'flat-142-4br',
    name: '宽境改善大平层 · 四室两厅双阳台',
    category: 'multi',
    category_label: '四房大平层',
    layout_tag: '4室2厅2阳台',
    area_sqm: 142,
    floors_count: 1,
    room_count: 8,
    door_count: 8,
    style: '意式静奢原木',
    highlights: ['8.8m 超大宽境横厅 + 8.8m 全景南阳台', '四间独立卧房/书房全明采光直连大厅', '动静分离：主卧/长辈房/书房居西', '零穿行全独立门洞，100分规范校验'],
  },
  {
    id: 'duplex-165-loft',
    name: '挑空复式双层叠拼 · 上下两层含实景楼梯',
    category: 'duplex',
    category_label: '复式 2F',
    layout_tag: '2层 · 4室2厅2卫',
    area_sqm: 165,
    floors_count: 2,
    room_count: 10,
    door_count: 9,
    style: '现代原木奶油风',
    highlights: ['1F 会客公区 + 老人房 · 2F 主卧套房 + 书房', '3D 立体双层叠放 + 实木玻璃护栏楼梯', '支持一键切换「全层 / 1F / 2F」', '双层独立门洞动线，100 分零遮挡'],
  },
  {
    id: 'villa-260-3f',
    name: '独栋三层花园别墅 · 社交 / 起居 / 星空顶层',
    category: 'villa',
    category_label: '三层别墅 3F',
    layout_tag: '3层 · 5室3厅3卫',
    area_sqm: 260,
    floors_count: 3,
    room_count: 14,
    door_count: 12,
    style: '意式静奢庄园',
    highlights: ['1F 礼仪会客 + 中西双厨 + 庭院露台', '2F 行政主卧套房 + 儿童房 + 起居厅', '3F 顶层影音茶室 + 总裁书房 + 星空露台', '三层通高楼梯 + 独立楼层透视切换'],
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
          <Tag color="blue">全户型 7 规则 100 分，零挡门</Tag>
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
                    <Tag color="success">{tpl.area_sqm} ㎡</Tag>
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
