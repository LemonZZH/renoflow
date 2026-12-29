/**
 * Multi-Scheme A/B Snapshot Switcher & Comparison Bar
 *
 * Inspired by Maket.ai & Houzz Pro proposal options: lets designers snapshot
 * multiple layout/demolition/material variants on the same project and compare
 * area, demolished walls, estimated budget delta, and 6-rule compliance score.
 */
import {
  DeleteOutlined,
  PlusOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import { Button, Input, Space, Tag } from 'antd';
import { useState } from 'react';
import type { SpatialDesignScheme } from '@/services/api';
import { formatBudgetYuan } from './types';

export interface DesignSchemesBarProps {
  schemes: SpatialDesignScheme[];
  currentBudgetYuan: number;
  editable: boolean;
  onSaveScheme: (name: string) => void;
  onLoadScheme: (scheme: SpatialDesignScheme) => void;
  onDeleteScheme: (schemeId: string) => void;
}

export default function DesignSchemesBar({
  schemes,
  currentBudgetYuan,
  editable,
  onSaveScheme,
  onLoadScheme,
  onDeleteScheme,
}: DesignSchemesBarProps) {
  const [creating, setCreating] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  if (!editable && schemes.length === 0) return null;

  const nextDefaultName = `方案 ${String.fromCharCode(65 + (schemes.length % 26))}`;

  const submit = () => {
    const clean = (nameDraft || nextDefaultName).trim();
    if (!clean) return;
    onSaveScheme(clean);
    setNameDraft('');
    setCreating(false);
  };

  return (
    <div
      className="spatial-schemes-bar"
      data-testid="spatial-schemes-bar"
      role="region"
      aria-label="多方案 A/B 快照对比"
    >
      <div className="spatial-schemes-head">
        <span className="spatial-schemes-title">
          多方案 A/B 对比（{schemes.length}/8）
        </span>
        {editable && !creating && (
          <Button
            size="small"
            data-testid="open-save-scheme-btn"
            icon={<PlusOutlined aria-hidden="true" />}
            disabled={schemes.length >= 8}
            onClick={() => {
              setNameDraft(nextDefaultName);
              setCreating(true);
            }}
          >
            存为方案快照
          </Button>
        )}
        {editable && creating && (
          <Space size={6}>
            <Input
              size="small"
              aria-label="方案名称"
              placeholder="例如：方案 B · 开放式客餐厨"
              value={nameDraft}
              maxLength={60}
              onChange={(e) => setNameDraft(e.target.value)}
              onPressEnter={submit}
              style={{ width: 200 }}
            />
            <Button
              size="small"
              type="primary"
              data-testid="confirm-save-scheme-btn"
              onClick={submit}
            >
              确认保存
            </Button>
            <Button size="small" onClick={() => setCreating(false)}>
              取消
            </Button>
          </Space>
        )}
      </div>

      {schemes.length > 0 && (
        <div className="spatial-schemes-grid">
          {schemes.map((sc) => {
            const delta = sc.estimated_budget_yuan - currentBudgetYuan;
            return (
              <div key={sc.id} className="spatial-scheme-card">
                <div className="spatial-scheme-card-top">
                  <strong>{sc.name}</strong>
                  <Space size={4}>
                    <Tag style={{ marginInlineEnd: 0 }}>
                      {sc.validation_score} 分
                    </Tag>
                    {sc.demolished_walls.length > 0 && (
                      <Tag color="red" style={{ marginInlineEnd: 0 }}>
                        拆改 {sc.demolished_walls.length} 墙
                      </Tag>
                    )}
                  </Space>
                </div>
                <div className="spatial-scheme-card-meta">
                  <span>
                    {sc.rooms.length} 空间，{sc.total_area_sqm} ㎡
                  </span>
                  <strong>
                    {formatBudgetYuan(sc.estimated_budget_yuan)}
                    {delta !== 0 && (
                      <small className={delta > 0 ? 'is-up' : 'is-down'}>
                        {' '}
                        ({delta > 0 ? '+' : ''}
                        {formatBudgetYuan(Math.abs(delta))})
                      </small>
                    )}
                  </strong>
                </div>
                <div className="spatial-scheme-card-actions">
                  <Button
                    size="small"
                    icon={<SwapOutlined aria-hidden="true" />}
                    onClick={() => onLoadScheme(sc)}
                  >
                    切换此方案
                  </Button>
                  {editable && (
                    <Button
                      size="small"
                      type="text"
                      danger
                      aria-label={`删除${sc.name}`}
                      icon={<DeleteOutlined aria-hidden="true" />}
                      onClick={() => onDeleteScheme(sc.id)}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
