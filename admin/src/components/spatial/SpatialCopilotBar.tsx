import { RobotOutlined, SendOutlined } from '@ant-design/icons';
import { App, Button, Input, Space, Tag } from 'antd';
import { useState } from 'react';
import {
  runSpatialAiCommand,
  type SpatialAiCommandResult,
  type SpatialPlan,
  type SpatialRoom,
  type SpatialValidationReport,
} from '@/services/api';

const QUICK_COMMANDS = [
  '打通客厅和厨房',
  '主卧换爵士白大理石地板',
  '客厅加一台双开门冰箱',
  '次卧调整为 3800×3600mm',
];

export interface SpatialCopilotBarProps {
  projectId: string;
  token: string;
  plan: SpatialPlan;
  onApplyMutation: (next: {
    rooms: SpatialRoom[];
    demolished_walls: string[];
    validation?: SpatialValidationReport;
  }) => void;
}

export default function SpatialCopilotBar({
  projectId,
  token,
  plan,
  onApplyMutation,
}: SpatialCopilotBarProps) {
  const { message } = App.useApp();
  const [command, setCommand] = useState('');
  const [running, setRunning] = useState(false);
  const [lastResult, setLastResult] = useState<SpatialAiCommandResult | null>(
    null,
  );

  const execute = async (raw?: string) => {
    const text = (raw ?? command).trim();
    if (!text) return;
    if (!token) {
      message.warning('当前会话缺少凭证，无法执行空间 AI 指令。');
      return;
    }
    setRunning(true);
    try {
      const res = await runSpatialAiCommand(token, projectId, {
        command: text,
        rooms: plan.rooms,
        demolished_walls: plan.demolished_walls || [],
        style: plan.style,
        apply: false,
      });
      setLastResult(res);
      if (res.understood && res.rooms.length > 0) {
        onApplyMutation({
          rooms: res.rooms,
          demolished_walls: res.demolished_walls,
          validation: res.validation,
        });
        setCommand('');
        message.success(res.summary);
      } else {
        message.warning(res.summary);
      }
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '空间指令解析失败，请稍后重试。',
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className="spatial-copilot-bar"
      data-testid="spatial-copilot-bar"
      role="region"
      aria-label="3D 空间自然语言 Copilot"
    >
      <div className="spatial-copilot-input-row">
        <span className="spatial-copilot-badge" aria-hidden="true">
          <RobotOutlined />
          <span>空间 AI 指令</span>
        </span>
        <Input
          size="small"
          aria-label="输入自然语言修改 3D 空间布局"
          placeholder="例如：打通客厅和厨房，主卧换大理石地板，客厅加一台双开门冰箱…"
          value={command}
          disabled={running}
          onChange={(e) => setCommand(e.target.value)}
          onPressEnter={() => void execute()}
          style={{ flex: 1, minWidth: 220 }}
        />
        <Button
          size="small"
          type="primary"
          icon={<SendOutlined aria-hidden="true" />}
          loading={running}
          disabled={!command.trim()}
          onClick={() => void execute()}
        >
          执行修改
        </Button>
      </div>

      <div className="spatial-copilot-footer">
        <Space size={6} wrap>
          <span className="spatial-copilot-examples-label">快捷指令：</span>
          {QUICK_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              className="spatial-copilot-chip"
              disabled={running}
              onClick={() => void execute(cmd)}
            >
              {cmd}
            </button>
          ))}
        </Space>

        {lastResult && (
          <div className="spatial-copilot-feedback">
            {lastResult.understood && (
              <Tag color="green" style={{ marginInlineEnd: 0 }}>
                已执行 {lastResult.actions.length} 项（可 Ctrl/⌘+Z 撤销）
              </Tag>
            )}
            {lastResult.budget_delta_yuan !== 0 && (
              <Tag
                color={lastResult.budget_delta_yuan > 0 ? 'orange' : 'blue'}
                style={{ marginInlineEnd: 0 }}
              >
                预算变化 {lastResult.budget_delta_yuan > 0 ? '+' : ''}¥
                {lastResult.budget_delta_yuan.toLocaleString('zh-CN')}
              </Tag>
            )}
            {lastResult.warnings.length > 0 && (
              <Tag color="red" style={{ marginInlineEnd: 0 }}>
                {lastResult.warnings[0]}
              </Tag>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
