import { CheckCircleFilled } from '@ant-design/icons';
import { Skeleton, Space, Spin } from 'antd';
import { COLORS } from '@/theme/tokens';

export const JOURNEY_STAGES = [
  { key: 'intake', title: '需求提交', desc: '记录居住想法与户型偏好' },
  { key: 'plan', title: '方案核对', desc: '确认预算、风格与排期' },
  { key: 'build', title: '施工透明', desc: '3D 进度、水电节点与变更留痕' },
  { key: 'handover', title: '圆满交付', desc: '验收闭环与售后资料归档' },
] as const;

export function CustomerSpatialFallback() {
  return (
    <div
      className="spatial-twin-shell is-customer"
      style={{ padding: 24, minHeight: 500 }}
      aria-busy="true"
    >
      <Space style={{ marginBottom: 18 }}>
        <Spin size="small" />
        <span style={{ fontWeight: 600, color: COLORS.graphiteInk }}>
          正在加载您的 3D 新家实景沙盘…
        </span>
      </Space>
      <Skeleton active paragraph={{ rows: 8 }} />
    </div>
  );
}

export function CustomerStudioFallback({ text }: { text: string }) {
  return (
    <div
      className="studio-panel-shell is-customer"
      style={{ padding: 22, minHeight: 260 }}
      aria-busy="true"
    >
      <Space style={{ marginBottom: 14 }}>
        <Spin size="small" />
        <span style={{ fontWeight: 600, color: COLORS.graphiteInk }}>
          {text}
        </span>
      </Space>
      <Skeleton active paragraph={{ rows: 4 }} />
    </div>
  );
}

export function JourneyStepper({ activeStep }: { activeStep: number }) {
  return (
    <ol className="rf-journey-stepper" aria-label="您的装修旅程阶段">
      {JOURNEY_STAGES.map((stage, index) => {
        const done = index < activeStep;
        const current = index === activeStep;
        return (
          <li
            key={stage.key}
            className={`rf-journey-step ${done ? 'is-done' : ''} ${current ? 'is-current' : ''}`}
          >
            <div className="rf-journey-marker" aria-hidden="true">
              {done ? <CheckCircleFilled /> : <span>0{index + 1}</span>}
            </div>
            <div className="rf-journey-copy">
              <strong>{stage.title}</strong>
              <small>{stage.desc}</small>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
