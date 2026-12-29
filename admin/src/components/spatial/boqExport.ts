/**
 * Standardized Renovation BOQ / BOM Cost Sheet CSV Exporter
 *
 * Inspired by datadrivenconstruction/OpenConstructionERP & Houzz Pro takeoffs:
 * exports UTF-8 BOM Excel-ready spreadsheet containing millimeter room dimensions,
 * 5% floor material waste calculation, hard finish breakdown, catalog SKU BOM,
 * and demolished interior wall schedule.
 */
import type { SpatialPlan } from '@/services/api';
import {
  CATALOG_CATEGORY_LABELS,
  computeFloorMaterialCost,
  computeRoomBudgetEstimate,
  ROOM_TYPE_LABELS,
} from './types';

function csvCell(value: string | number | null | undefined): string {
  const s = value == null ? '' : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildSpatialBoqCsvContent(
  plan: SpatialPlan,
  projectName = 'RenoFlow 装修项目',
): string {
  const lines: string[] = [];
  const pushRow = (cols: (string | number | null | undefined)[]) => {
    lines.push(cols.map(csvCell).join(','));
  };

  pushRow(['RenoFlow 装修工程量与主材报价清单 (BOQ / BOM)']);
  pushRow([
    '项目名称',
    projectName,
    '装修风格',
    plan.style || '定制方案',
    '套内总面积(㎡)',
    plan.total_area_sqm,
    '拆改隔墙(面)',
    plan.demolished_walls?.length || 0,
  ]);
  pushRow([]);

  // Section 1: Per-room dimensions, 5% floor waste, and room budget
  pushRow(['一、分空间面积、地材损耗（含5%）与预算汇总']);
  pushRow([
    '空间名称',
    '空间类型',
    '尺寸(mm)',
    '净面积(㎡)',
    '地材选型',
    '含5%损耗面积(㎡)',
    '地材单价(元/㎡)',
    '地材估价(元)',
    '空间总预算(元)',
  ]);

  let totalArea = 0;
  let totalWasteArea = 0;
  let totalFloorCost = 0;
  let totalRoomBudget = 0;

  for (const room of plan.rooms) {
    const floorEst = computeFloorMaterialCost(room);
    const roomBudget = computeRoomBudgetEstimate(room);
    totalArea += room.area_sqm;
    totalWasteArea += floorEst.billedAreaSqm;
    totalFloorCost += floorEst.totalYuan;
    totalRoomBudget += roomBudget;

    pushRow([
      room.name,
      ROOM_TYPE_LABELS[room.room_type] || room.room_type,
      `${Math.round(room.width * 1000)}×${Math.round(room.depth * 1000)}`,
      room.area_sqm.toFixed(1),
      room.hard_finish?.floor_material || floorEst.label,
      floorEst.billedAreaSqm.toFixed(2),
      floorEst.unitPriceSqm,
      floorEst.totalYuan,
      roomBudget,
    ]);
  }
  pushRow([
    '合计',
    `${plan.rooms.length} 个空间`,
    '-',
    totalArea.toFixed(1),
    '-',
    totalWasteArea.toFixed(2),
    '-',
    totalFloorCost,
    totalRoomBudget,
  ]);
  pushRow([]);

  // Section 2: Catalog SKU Bill of Materials
  pushRow(['二、家具 / 家电 / 固定柜 SKU 采购明细']);
  pushRow([
    '所属空间',
    'SKU 编号',
    '物品名称',
    '品类',
    '规格/尺寸(m)',
    '数量',
    '单价(元)',
    '小计(元)',
  ]);

  let totalSkuQty = 0;
  let totalSkuCost = 0;
  for (const room of plan.rooms) {
    for (const item of room.catalog_items || []) {
      const qty = Math.max(1, item.quantity || 1);
      const unit = Math.round(item.unit_price_yuan || 0);
      const sub = qty * unit;
      totalSkuQty += qty;
      totalSkuCost += sub;
      const dims =
        item.width_m && item.depth_m
          ? `${item.width_m}×${item.depth_m}${item.height_m ? `×${item.height_m}` : ''}`
          : item.variant || '-';
      const catLabel =
        CATALOG_CATEGORY_LABELS[
          item.category as keyof typeof CATALOG_CATEGORY_LABELS
        ] || item.category;
      pushRow([
        room.name,
        item.sku_id,
        item.name,
        catLabel,
        dims,
        qty,
        unit,
        sub,
      ]);
    }
  }
  pushRow(['SKU 合计', '-', '-', '-', '-', totalSkuQty, '-', totalSkuCost]);

  if ((plan.demolished_walls || []).length > 0) {
    pushRow([]);
    pushRow(['三、结构拆改隔墙记录（非承重室内隔墙）']);
    pushRow(['墙体键值', '说明']);
    for (const key of plan.demolished_walls || []) {
      pushRow([key, '标记为非承重隔墙打通，施工前须复核物业结构图与水电/燃气规范']);
    }
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function exportSpatialBoqCsv(
  plan: SpatialPlan,
  projectName?: string,
): void {
  const csv = buildSpatialBoqCsvContent(plan, projectName);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const safeName = (projectName || 'renoflow-spatial').replace(
    /[^\w\u4e00-\u9fa5-]+/g,
    '_',
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}_BOQ_报价工程量清单.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
