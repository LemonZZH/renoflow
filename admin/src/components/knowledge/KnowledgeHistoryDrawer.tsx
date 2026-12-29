import { DeleteOutlined } from '@ant-design/icons';
import { Button, Drawer, Popconfirm, Segmented } from 'antd';
import { Blank, Loading } from '@/components/common';
import {
  date,
  deleteKnowledgeSession,
  type KnowledgeSessionSummary,
} from '@/services/api';

export interface KnowledgeHistoryDrawerProps {
  open: boolean;
  token: string;
  isAdmin: boolean;
  historyScope: 'mine' | 'all';
  loadingSessions: boolean;
  sessions: KnowledgeSessionSummary[];
  activeSessionId: string | null;
  setHistoryOpen: (open: boolean) => void;
  setHistoryScope: (scope: 'mine' | 'all') => void;
  openHistorySession: (sessionId: string) => Promise<void>;
  clearConversation: () => void;
  loadSessions: () => void;
}

export default function KnowledgeHistoryDrawer({
  open,
  token,
  isAdmin,
  historyScope,
  loadingSessions,
  sessions,
  activeSessionId,
  setHistoryOpen,
  setHistoryScope,
  openHistorySession,
  clearConversation,
  loadSessions,
}: KnowledgeHistoryDrawerProps) {
  return (
    <Drawer
      title="历史对话与 Token 记录"
      open={open}
      onClose={() => setHistoryOpen(false)}
      width={420}
      extra={
        isAdmin && (
          <Segmented
            size="small"
            value={historyScope}
            onChange={(v) => setHistoryScope(v as 'mine' | 'all')}
            options={[
              { label: '我的对话', value: 'mine' },
              { label: '全员对话', value: 'all' },
            ]}
          />
        )
      }
    >
      {loadingSessions && !sessions.length ? (
        <Loading />
      ) : sessions.length ? (
        <div className="rag-history-list">
          {sessions.map((sess) => (
            <div
              key={sess.id}
              className={
                'rag-history-row' +
                (activeSessionId === sess.id ? ' is-active' : '')
              }
            >
              <button
                type="button"
                className="rag-history-main"
                onClick={() => void openHistorySession(sess.id)}
              >
                <strong>{sess.title}</strong>
                <div className="rag-history-meta">
                  <span>{Math.ceil(sess.message_count / 2)} 轮对话</span>
                  <span>{sess.total_tokens.toLocaleString()} tok</span>
                  {sess.total_tool_calls > 0 && (
                    <span>{sess.total_tool_calls} 次工具</span>
                  )}
                  {historyScope === 'all' && sess.owner_name && (
                    <span>{sess.owner_name}</span>
                  )}
                  <span>{date(sess.updated_at)}</span>
                </div>
              </button>
              <Popconfirm
                title="删除这条历史对话？"
                okText="删除"
                cancelText="取消"
                onConfirm={async () => {
                  await deleteKnowledgeSession(token, sess.id);
                  if (activeSessionId === sess.id) clearConversation();
                  loadSessions();
                }}
              >
                <Button
                  type="text"
                  danger
                  size="small"
                  aria-label="删除对话"
                  icon={<DeleteOutlined aria-hidden="true" />}
                />
              </Popconfirm>
            </div>
          ))}
        </div>
      ) : (
        <Blank text="暂无历史对话，发送消息后将自动保存。" />
      )}
    </Drawer>
  );
}
