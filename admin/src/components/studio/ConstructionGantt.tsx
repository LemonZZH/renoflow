/**
 * Renovation Construction Gantt Timeline & Critical Path Visualizer
 *
 * Inspired by Houzz Pro & OpenConstructionERP scheduling: maps project tasks
 * onto the standard 6-stage residential renovation critical path
 * (拆改 → 水电 → 防水/48h闭水 → 泥木 → 油漆安装 → 竣工验收), showing day spans,
 * dependencies, live task status, and overall schedule completion.
 */
import { CalendarOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { ProCard } from '@ant-design/pro-components';
import { Tag } from 'antd';
import { useMemo } from 'react';
import type { Task } from '@/services/api';

interface GanttStage {
  key: string;
  label: string;
  startDay: number;
  durationDays: number;
  dependency: string;
  keywords: string[];
  critical: boolean;
}

const STANDARD_STAGES: GanttStage[] = [
  {
    key: 'demolition',
    label: '拆改与打拆清运',
    startDay: 1,
    durationDays: 5,
    dependency: '开工交底',
    keywords: ['拆', '打拆', '清运', '墙体', '复尺', '量房', '方案'],
    critical: true,
  },
  {
    key: 'mep',
    label: '水电改造与打压',
    startDay: 6,
    durationDays: 10,
    dependency: '拆改验收',
    keywords: ['水电', '管线', '强弱电', '开槽', '打压', '燃气', '点位'],
    critical: true,
  },
  {
    key: 'waterproof',
    label: '防水涂刷与 48h 闭水',
    startDay: 16,
    durationDays: 5,
    dependency: '水电验收',
    keywords: ['防水', '闭水', '止水', '厨卫'],
    critical: true,
  },
  {
    key: 'carpentry',
    label: '瓦工贴砖与木工吊顶',
    startDay: 21,
    durationDays: 14,
    dependency: '闭水签字',
    keywords: ['瓦工', '泥木', '贴砖', '吊顶', '木工', '找平', '地砖'],
    critical: true,
  },
  {
    key: 'finishing',
    label: '油漆乳胶漆与定制柜安装',
    startDay: 35,
    durationDays: 12,
    dependency: '泥木验收',
    keywords: ['油漆', '乳胶漆', '腻子', '定制柜', '橱柜', '安装', '地板', '美缝'],
    critical: false,
  },
  {
    key: 'done',
    label: '软装家电进场与竣工交付',
    startDay: 47,
    durationDays: 6,
    dependency: '安装验收',
    keywords: ['保洁', '竣工', '交付', '软装', '家电', '验收', '尾款'],
    critical: false,
  },
];

const TOTAL_DAYS = 52;

function classifyTaskStage(task: Task, idx: number): string {
  const text = `${task.title || ''} ${task.owner_role || ''}`;
  for (const stage of STANDARD_STAGES) {
    if (stage.keywords.some((kw) => text.includes(kw))) {
      return stage.key;
    }
  }
  return STANDARD_STAGES[Math.min(STANDARD_STAGES.length - 1, idx)].key;
}

export default function ConstructionGantt({ tasks }: { tasks: Task[] }) {
  const activeTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'cancelled'),
    [tasks],
  );

  const rows = useMemo(() => {
    const grouped = new Map<string, Task[]>();
    activeTasks.forEach((task, idx) => {
      const key = classifyTaskStage(task, idx);
      const list = grouped.get(key) || [];
      list.push(task);
      grouped.set(key, list);
    });

    return STANDARD_STAGES.map((stage) => {
      const stageTasks = grouped.get(stage.key) || [];
      const doneCount = stageTasks.filter((t) => t.status === 'done').length;
      const inProgressCount = stageTasks.filter(
        (t) => t.status === 'in_progress' || t.status === 'blocked',
      ).length;
      const status: 'done' | 'in_progress' | 'todo' =
        stageTasks.length > 0 && doneCount === stageTasks.length
          ? 'done'
          : doneCount > 0 || inProgressCount > 0
            ? 'in_progress'
            : 'todo';
      const pct =
        stageTasks.length > 0
          ? Math.round(
              ((doneCount + inProgressCount * 0.5) / stageTasks.length) * 100,
            )
          : 0;
      return {
        ...stage,
        tasks: stageTasks,
        doneCount,
        status,
        pct,
      };
    });
  }, [activeTasks]);

  const totalDone = activeTasks.filter((t) => t.status === 'done').length;
  const overallPct = activeTasks.length
    ? Math.round((totalDone / activeTasks.length) * 100)
    : 0;

  return (
    <ProCard
      variant="outlined"
      className="gantt-card"
      data-testid="construction-gantt"
      title={
        <span className="gantt-card-title">
          <CalendarOutlined aria-hidden="true" />
          <span>施工工序甘特图与关键路径（标准 {TOTAL_DAYS} 天工期）</span>
        </span>
      }
      extra={
        <div className="gantt-card-meta">
          <Tag color="default">
            已完成 {totalDone}/{activeTasks.length} 项任务
          </Tag>
          <Tag color={overallPct >= 80 ? 'green' : 'blue'}>
            总进度 {overallPct}%
          </Tag>
        </div>
      }
      style={{ marginBottom: 16 }}
    >
      <div className="gantt-scale-header" aria-hidden="true">
        <div className="gantt-label-col">工序阶段 / 前置依赖</div>
        <div className="gantt-track-col gantt-day-ticks">
          <span>Day 1</span>
          <span>Day 15</span>
          <span>Day 30</span>
          <span>Day 45</span>
          <span>Day {TOTAL_DAYS}</span>
        </div>
      </div>

      <div className="gantt-rows" role="list" aria-label="装修施工工序进度条">
        {rows.map((row) => {
          const leftPct = ((row.startDay - 1) / TOTAL_DAYS) * 100;
          const widthPct = (row.durationDays / TOTAL_DAYS) * 100;
          return (
            <div key={row.key} className="gantt-row" role="listitem">
              <div className="gantt-label-col">
                <div className="gantt-stage-name">
                  {row.status === 'done' && (
                    <CheckCircleOutlined
                      style={{ color: '#1F6F4A' }}
                      aria-hidden="true"
                    />
                  )}
                  <strong>{row.label}</strong>
                  {row.critical && (
                    <span className="gantt-critical-tag">关键路径</span>
                  )}
                </div>
                <small>
                  前置：{row.dependency} · 第 {row.startDay}–
                  {row.startDay + row.durationDays - 1} 天
                  {row.tasks.length > 0
                    ? ` · ${row.doneCount}/${row.tasks.length} 项`
                    : ''}
                </small>
              </div>
              <div className="gantt-track-col">
                <div className="gantt-track-rail">
                  <div
                    className={`gantt-bar is-${row.status}`}
                    style={{
                      left: `${leftPct.toFixed(2)}%`,
                      width: `${Math.max(8, widthPct).toFixed(2)}%`,
                    }}
                    title={`${row.label}：${row.durationDays} 天（完成度 ${row.pct}%）`}
                  >
                    <span
                      className="gantt-bar-fill"
                      style={{ width: `${row.pct}%` }}
                    />
                    <span className="gantt-bar-text">
                      {row.durationDays}d{row.pct > 0 ? ` · ${row.pct}%` : ''}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </ProCard>
  );
}
