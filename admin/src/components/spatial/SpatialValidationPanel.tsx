import { ReloadOutlined } from '@ant-design/icons';
import { Button, Tag } from 'antd';
import type { SpatialValidationReport } from '@/services/api';

export interface SpatialValidationPanelProps {
  validation: SpatialValidationReport;
  editable: boolean;
  isStaff: boolean;
  validating: boolean;
  handleRevalidate: () => Promise<void>;
  selectRoomWithFocus: (roomId: string) => void;
}

export default function SpatialValidationPanel({
  validation,
  editable,
  isStaff,
  validating,
  handleRevalidate,
  selectRoomWithFocus,
}: SpatialValidationPanelProps) {
  return (
    <section
      id="spatial-validation-panel"
      className="spatial-validation-panel"
      data-testid="spatial-validation-panel"
      aria-label="空间动线与碰撞校核"
    >
      <div className="spatial-validation-head">
        <div>
          <strong>3D 空间动线 / 碰撞 / 规范校核</strong>
          <span>
            已检 {validation.rules_checked} 条规则 · {validation.error_count}{' '}
            处冲突 · {validation.warning_count} 处提醒
          </span>
        </div>
        {editable && isStaff && (
          <Button
            size="small"
            icon={<ReloadOutlined aria-hidden="true" />}
            loading={validating}
            onClick={() => void handleRevalidate()}
          >
            重新校核
          </Button>
        )}
      </div>
      {validation.issues.length === 0 ? (
        <p className="spatial-validation-empty">
          全部规则通过，主通道与家具间距、开门/插座避让均满足要求。
        </p>
      ) : (
        <ul className="spatial-validation-list">
          {validation.issues.map((issue) => (
            <li key={issue.id}>
              <button
                type="button"
                className={`spatial-validation-issue is-${issue.severity}`}
                onClick={() =>
                  issue.room_id && selectRoomWithFocus(issue.room_id)
                }
              >
                <Tag color={issue.severity === 'error' ? 'red' : 'orange'}>
                  {issue.severity === 'error' ? '冲突' : '提醒'}
                </Tag>
                <span className="spatial-validation-issue-body">
                  <b>
                    {issue.room_name || issue.room_id} · {issue.title}
                  </b>
                  {issue.detail && <em>{issue.detail}</em>}
                  {issue.suggestion && <i>建议：{issue.suggestion}</i>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
