import {
  AppstoreAddOutlined,
  CheckOutlined,
  SearchOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import {
  Badge,
  Button,
  Drawer,
  Empty,
  Input,
  Segmented,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { COLORS } from '@/theme/tokens';
import {
  type CatalogCategory,
  type CatalogItem,
  getCatalogItems,
  type RoomCatalogItem,
  type RoomHardFinish,
  type SpatialRoom,
} from '@/services/api';
import {
  CATALOG_CATEGORY_LABELS,
  CATALOG_FALLBACK_ITEMS,
  computeRoomBudgetEstimate,
  formatBudgetYuan,
  ROOM_TYPE_LABELS,
} from './types';

export interface CatalogPickerDrawerProps {
  open: boolean;
  token: string;
  room: SpatialRoom | null;
  onClose: () => void;
  onUpdateRoom: (patchFields: Partial<SpatialRoom>) => void;
}

const CATEGORY_TABS: { label: string; value: 'all' | CatalogCategory }[] = [
  { label: '全部选品', value: 'all' },
  { label: '硬装材质', value: 'hard_finish' },
  { label: '家具软装', value: 'furniture' },
  { label: '家用电器', value: 'appliance' },
  { label: '固定定制柜', value: 'fixed_cabinetry' },
];

export default function CatalogPickerDrawer({
  open,
  token,
  room,
  onClose,
  onUpdateRoom,
}: CatalogPickerDrawerProps) {
  const [items, setItems] = useState<CatalogItem[]>(CATALOG_FALLBACK_ITEMS);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState<'all' | CatalogCategory>('all');
  const [query, setQuery] = useState('');
  const [matchRoomOnly, setMatchRoomOnly] = useState(true);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    getCatalogItems(token)
      .then((res) => {
        if (alive && Array.isArray(res) && res.length > 0) {
          setItems(res);
        }
      })
      .catch(() => {
        if (alive) setItems(CATALOG_FALLBACK_ITEMS);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, token]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (category !== 'all' && it.category !== category) return false;
      if (
        matchRoomOnly &&
        room &&
        Array.isArray(it.room_types) &&
        it.room_types.length > 0 &&
        !it.room_types.includes(room.room_type)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        it.sku_id.toLowerCase().includes(q) ||
        (it.variant || '').toLowerCase().includes(q) ||
        (it.material_desc || it.description || '').toLowerCase().includes(q) ||
        (it.style_palette || '').toLowerCase().includes(q)
      );
    });
  }, [items, category, query, matchRoomOnly, room]);

  if (!room) return null;

  const placedItems = room.catalog_items || [];
  const currentHardFinish = room.hard_finish || {};

  const applyHardFinish = (item: CatalogItem) => {
    const nextHardFinish: RoomHardFinish = {
      sku_id: item.sku_id,
      name: item.name,
      floor_material: item.floor_material || currentHardFinish.floor_material,
      wall_finish: item.wall_finish || currentHardFinish.wall_finish,
      ceiling_type: item.ceiling_type || currentHardFinish.ceiling_type,
      style_palette: item.style_palette || currentHardFinish.style_palette,
      unit_price_per_sqm: item.unit_price_per_sqm || 1380,
    };
    const nextMaterialNote = [
      nextHardFinish.floor_material,
      nextHardFinish.wall_finish,
      nextHardFinish.ceiling_type,
    ]
      .filter(Boolean)
      .join(' · ');
    const nextRoom: SpatialRoom = {
      ...room,
      hard_finish: nextHardFinish,
      material_note: nextMaterialNote || room.material_note,
    };
    onUpdateRoom({
      hard_finish: nextHardFinish,
      material_note: nextRoom.material_note,
      budget_estimate_yuan: computeRoomBudgetEstimate(nextRoom),
    });
  };

  const addOrSwapCatalogItem = (item: CatalogItem, swapSameGlb = false) => {
    const glbModel = item.glb_model || 'kitchen_cabinet';
    const existingSameSku = placedItems.find((p) => p.sku_id === item.sku_id);
    let nextItems: RoomCatalogItem[];

    if (swapSameGlb) {
      let swapped = false;
      nextItems = placedItems.map((p) => {
        if (!swapped && p.glb_model === glbModel && p.sku_id !== item.sku_id) {
          swapped = true;
          return {
            ...p,
            sku_id: item.sku_id,
            name: item.name,
            category: item.category,
            glb_model: glbModel,
            variant: item.variant || undefined,
            unit_price_yuan: item.unit_price_yuan || 0,
            width_m: item.width_m,
            depth_m: item.depth_m,
            height_m: item.height_m,
          };
        }
        return p;
      });
      if (!swapped) {
        nextItems = [
          ...placedItems,
          {
            id: `ci-${room.id}-${Date.now().toString(36)}`,
            sku_id: item.sku_id,
            name: item.name,
            category: item.category,
            glb_model: glbModel,
            variant: item.variant || undefined,
            quantity: 1,
            unit_price_yuan: item.unit_price_yuan || 0,
            width_m: item.width_m,
            depth_m: item.depth_m,
            height_m: item.height_m,
          },
        ];
      }
    } else if (existingSameSku) {
      nextItems = placedItems.map((p) =>
        p.id === existingSameSku.id
          ? { ...p, quantity: Math.min(4, (p.quantity || 1) + 1) }
          : p,
      );
    } else {
      nextItems = [
        ...placedItems,
        {
          id: `ci-${room.id}-${Date.now().toString(36)}`,
          sku_id: item.sku_id,
          name: item.name,
          category: item.category,
          glb_model: glbModel,
          variant: item.variant || undefined,
          quantity: 1,
          unit_price_yuan: item.unit_price_yuan || 0,
          width_m: item.width_m,
          depth_m: item.depth_m,
          height_m: item.height_m,
        },
      ];
    }

    const nextRoom: SpatialRoom = { ...room, catalog_items: nextItems };
    onUpdateRoom({
      catalog_items: nextItems,
      budget_estimate_yuan: computeRoomBudgetEstimate(nextRoom),
    });
  };

  return (
    <Drawer
      title={
        <Space>
          <AppstoreAddOutlined />
          <span>为「{room.name}」选配家具 / 家电 / 硬装</span>
          <Tag color="blue">
            {ROOM_TYPE_LABELS[room.room_type] || room.room_type}
          </Tag>
        </Space>
      }
      open={open}
      onClose={onClose}
      size={640}
      destroyOnHidden
      extra={
        <Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            当前房间参考预算：
            <strong style={{ color: 'var(--brand)', marginLeft: 4 }}>
              {formatBudgetYuan(computeRoomBudgetEstimate(room))}
            </strong>
          </Typography.Text>
          <Button type="primary" size="small" onClick={onClose}>
            完成选配
          </Button>
        </Space>
      }
    >
      <div className="catalog-picker-toolbar">
        <Segmented
          block
          size="small"
          value={category}
          onChange={(v) => setCategory(v as 'all' | CatalogCategory)}
          options={CATEGORY_TABS}
        />
        <div className="catalog-picker-search-row">
          <Input
            allowClear
            aria-label="搜索产品名称、型号或风格"
            prefix={<SearchOutlined aria-hidden="true" />}
            placeholder="搜索产品名称、型号或风格（如：双开门冰箱、摇椅、绿植、原木）"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Space size={6} style={{ flexShrink: 0 }}>
            <Switch
              size="small"
              checked={matchRoomOnly}
              onChange={setMatchRoomOnly}
            />
            <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
              仅看适配{ROOM_TYPE_LABELS[room.room_type] || '当前空间'}
            </span>
          </Space>
        </div>
      </div>

      {loading ? (
        <Typography.Text type="secondary">正在加载标准化产品库…</Typography.Text>
      ) : filtered.length === 0 ? (
        <Empty
          description="当前筛选下暂无产品，可关闭「仅看适配当前空间」查看全屋产品库"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ) : (
        <div className="catalog-picker-grid">
          {filtered.map((item) => {
            const isHardFinish = item.category === 'hard_finish';
            const isActiveHard =
              isHardFinish &&
              (currentHardFinish.sku_id === item.sku_id ||
                currentHardFinish.name === item.name);
            const placedMatch = placedItems.find(
              (p) => p.sku_id === item.sku_id,
            );
            const swappableMatch =
              !isHardFinish && item.glb_model
                ? placedItems.find(
                    (p) =>
                      p.glb_model === item.glb_model &&
                      p.sku_id !== item.sku_id,
                  )
                : undefined;

            return (
              <div
                key={item.sku_id}
                className={`catalog-sku-card ${isActiveHard || placedMatch ? 'is-selected' : ''}`}
              >
                <div className="catalog-sku-head">
                  <div>
                    <Tag
                      color={
                        isHardFinish
                          ? 'gold'
                          : item.category === 'appliance'
                            ? 'cyan'
                            : item.category === 'fixed_cabinetry'
                              ? 'purple'
                              : 'blue'
                      }
                    >
                      {CATALOG_CATEGORY_LABELS[item.category] || item.category}
                    </Tag>
                    <strong>{item.name}</strong>
                  </div>
                  <span className="catalog-sku-price">
                    {isHardFinish
                      ? `¥${item.unit_price_per_sqm || 1380}/㎡`
                      : `¥${(item.unit_price_yuan || 0).toLocaleString('zh-CN')}`}
                  </span>
                </div>

                {isHardFinish ? (
                  <div className="catalog-sku-specs">
                    <span>地面：{item.floor_material}</span>
                    <span>墙面：{item.wall_finish}</span>
                    <span>吊顶：{item.ceiling_type}</span>
                    {item.clearance_note && (
                      <p>工艺提示：{item.clearance_note}</p>
                    )}
                  </div>
                ) : (
                  <div className="catalog-sku-specs">
                    <span>
                      尺寸：{(item.width_m || 0.8).toFixed(2)} ×{' '}
                      {(item.depth_m || 0.6).toFixed(2)} ×{' '}
                      {(item.height_m || 0.85).toFixed(2)} m
                    </span>
                    {item.glb_model && (
                      <span>3D 资产：{item.glb_model}.glb</span>
                    )}
                    {(item.material_desc || item.description) && (
                      <p>{item.material_desc || item.description}</p>
                    )}
                    {item.clearance_note && (
                      <p>预留/散热：{item.clearance_note}</p>
                    )}
                  </div>
                )}

                <div className="catalog-sku-actions">
                  {isHardFinish ? (
                    <Button
                      size="small"
                      type={isActiveHard ? 'default' : 'primary'}
                      icon={
                        isActiveHard ? (
                          <CheckOutlined aria-hidden="true" />
                        ) : undefined
                      }
                      onClick={() => applyHardFinish(item)}
                    >
                      {isActiveHard ? '当前已应用' : '应用硬装材质方案'}
                    </Button>
                  ) : (
                    <Space size={6} wrap>
                      {swappableMatch && (
                        <Button
                          size="small"
                          type="primary"
                          ghost
                          icon={<SwapOutlined aria-hidden="true" />}
                          onClick={() => addOrSwapCatalogItem(item, true)}
                        >
                          替换「{swappableMatch.name}」
                        </Button>
                      )}
                      <Button
                        size="small"
                        type={placedMatch ? 'default' : 'primary'}
                        onClick={() => addOrSwapCatalogItem(item, false)}
                      >
                        {placedMatch ? (
                          <Space size={4}>
                            <span>再加一件</span>
                            <Badge
                              count={placedMatch.quantity}
                              size="small"
                              color={COLORS.graphiteInk}
                            />
                          </Space>
                        ) : (
                          '加入房间 3D'
                        )}
                      </Button>
                    </Space>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Drawer>
  );
}
