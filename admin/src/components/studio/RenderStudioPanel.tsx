import {
  CameraOutlined,
  PictureOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { ProCard } from '@ant-design/pro-components';
import {
  App,
  Button,
  Empty,
  Input,
  Modal,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  auditProjectRoomRender,
  type Detail,
  generateRoomRender,
  getProjectRenders,
  getSpatialPlan,
  patchRoomRender,
  type RenderProjectionMode,
  type RoomRender,
  type SpatialPlan,
  uploadRoomRender,
} from '@/services/api';
import { COLORS } from '@/theme/tokens';
import {
  buildFallbackSpatialPlan,
  normalizeSpatialPlan,
} from '../spatial/types';
import PanoramaViewerModal from './PanoramaViewerModal';
import RenderCard from './RenderCard';
import RenderGeneratorConsole from './RenderGeneratorConsole';

export interface RenderStudioPanelProps {
  projectId: string;
  token: string;
  theme?: 'staff' | 'customer';
  detail?: Detail;
  initialRoomId?: string;
  initialSnapshotDataUrl?: string;
  onClearSnapshot?: () => void;
  onJumpToSpatial?: () => void;
}

const REFERENCE_STATUS_PRIORITY: Record<string, number> = {
  approved: 0,
  published: 1,
  draft: 2,
  revision_requested: 3,
};

export default function RenderStudioPanel({
  projectId,
  token,
  theme = 'staff',
  detail,
  initialRoomId,
  initialSnapshotDataUrl,
  onClearSnapshot,
  onJumpToSpatial,
}: RenderStudioPanelProps) {
  const { message } = App.useApp();
  const isStaff = theme === 'staff';

  const [plan, setPlan] = useState<SpatialPlan>(() =>
    buildFallbackSpatialPlan(projectId, detail),
  );
  const [renders, setRenders] = useState<RoomRender[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busyRenderId, setBusyRenderId] = useState('');

  const [selectedRoomId, setSelectedRoomId] = useState<string>(
    initialRoomId || (isStaff ? 'living-dining' : 'all'),
  );
  const [extraNotes, setExtraNotes] = useState('');
  const [projectionMode, setProjectionMode] =
    useState<RenderProjectionMode>('equirectangular_360');
  const [panoramaRender, setPanoramaRender] = useState<RoomRender | null>(null);
  const [referenceRenderId, setReferenceRenderId] = useState<
    string | undefined
  >(undefined);
  const [feedbackModal, setFeedbackModal] = useState<{
    renderId: string;
    roomName: string;
  } | null>(null);
  const [feedbackText, setFeedbackText] = useState('');

  useEffect(() => {
    if (initialRoomId) {
      setSelectedRoomId(initialRoomId);
    }
  }, [initialRoomId]);

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [remotePlan, remoteRenders] = await Promise.all([
        getSpatialPlan(token, projectId).catch(() => null),
        getProjectRenders(token, projectId).catch(() => []),
      ]);
      const normalized = normalizeSpatialPlan(projectId, remotePlan, detail);
      setPlan(normalized);
      setRenders(Array.isArray(remoteRenders) ? remoteRenders : []);
      if (
        isStaff &&
        !initialRoomId &&
        !normalized.rooms.some((r) => r.id === selectedRoomId)
      ) {
        setSelectedRoomId(normalized.rooms[0]?.id || '');
      }
    } finally {
      setLoading(false);
    }
  }, [token, projectId, detail, isStaff, initialRoomId, selectedRoomId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedRoom = useMemo(() => {
    if (selectedRoomId === 'all') return null;
    return (
      plan.rooms.find((r) => r.id === selectedRoomId) || plan.rooms[0] || null
    );
  }, [plan.rooms, selectedRoomId]);

  const filteredRenders = useMemo(() => {
    if (selectedRoomId === 'all') return renders;
    return renders.filter((r) => r.room_id === selectedRoomId);
  }, [renders, selectedRoomId]);

  const roomRenderCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of renders) {
      map.set(r.room_id, (map.get(r.room_id) || 0) + 1);
    }
    return map;
  }, [renders]);

  const referenceRenderCandidates = useMemo(() => {
    if (!selectedRoom) return [];
    return renders
      .filter((r) => r.room_id !== selectedRoom.id)
      .sort((a, b) => {
        const pa = REFERENCE_STATUS_PRIORITY[a.status] ?? 9;
        const pb = REFERENCE_STATUS_PRIORITY[b.status] ?? 9;
        if (pa !== pb) return pa - pb;
        return b.created_at.localeCompare(a.created_at);
      });
  }, [renders, selectedRoom]);

  useEffect(() => {
    if (
      referenceRenderId &&
      !referenceRenderCandidates.some((r) => r.id === referenceRenderId)
    ) {
      setReferenceRenderId(undefined);
    }
  }, [referenceRenderId, referenceRenderCandidates]);

  const copyText = async (text: string, labelName: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success(`${labelName}已复制到剪贴板。`);
    } catch {
      message.warning('复制失败，请手动选中复制。');
    }
  };

  const handleGenerate = async () => {
    if (!selectedRoom) {
      message.warning('请先选择目标房间。');
      return;
    }
    setGenerating(true);
    try {
      const created = await generateRoomRender(token, projectId, {
        room_id: selectedRoom.id,
        snapshot_b64: initialSnapshotDataUrl || undefined,
        extra_notes: extraNotes.trim() || undefined,
        style: selectedRoom.hard_finish?.style_palette || plan.style,
        reference_render_id: referenceRenderId || undefined,
        projection_mode: projectionMode,
      });
      setRenders((prev) => [created, ...prev]);
      if (created.source === 'ai_generated') {
        message.success(`「${selectedRoom.name}」AI 高清效果图已生成！`);
      } else {
        message.info(
          `已为「${selectedRoom.name}」编译建筑摄影级中英文 Prompt 与构图参数（配置 AI_IMAGE_* 后可直出成图）。`,
        );
      }
      setExtraNotes('');
      onClearSnapshot?.();
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '生成效果图失败，请重试。',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleUploadRender = async (file: File) => {
    if (!selectedRoom) {
      message.warning('请先选择目标房间。');
      return false;
    }
    if (file.size > 20 * 1024 * 1024) {
      message.error('效果图单张不超过 20MB。');
      return false;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.set('file', file);
      formData.set('room_id', selectedRoom.id);
      formData.set(
        'style',
        selectedRoom.hard_finish?.style_palette || plan.style || '定制方案',
      );
      formData.set('projection_mode', projectionMode);
      if (extraNotes.trim()) {
        formData.set('notes', extraNotes.trim());
      }
      const uploaded = await uploadRoomRender(token, projectId, formData);
      setRenders((prev) => [uploaded, ...prev]);
      message.success(`设计师精修效果图已上传至「${selectedRoom.name}」。`);
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '上传效果图失败，请重试。',
      );
    } finally {
      setUploading(false);
    }
    return false;
  };

  const handlePublish = async (render: RoomRender) => {
    setBusyRenderId(render.id);
    try {
      const updated = await patchRoomRender(token, render.id, {
        status: 'published',
      });
      setRenders((prev) =>
        prev.map((r) => (r.id === updated.id ? updated : r)),
      );
      message.success(`「${render.room_name}」效果图已发布给业主确认。`);
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '发布效果图失败，请重试。',
      );
    } finally {
      setBusyRenderId('');
    }
  };

  const handleAuditRender = async (render: RoomRender) => {
    setBusyRenderId(render.id);
    try {
      const report = await auditProjectRoomRender(token, projectId, render.id);
      setRenders((prev) =>
        prev.map((r) =>
          r.id === render.id
            ? { ...r, spec_json: { ...(r.spec_json || {}), latest_audit: report } }
            : r,
        ),
      );
      message.success(
        `「${render.room_name}」质检完成：综合 ${report.overall_score} 分（${report.audit_status}）`,
      );
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '效果图一致性质检失败，请重试。',
      );
    } finally {
      setBusyRenderId('');
    }
  };

  const handleCustomerApprove = async (render: RoomRender) => {
    setBusyRenderId(render.id);
    try {
      const updated = await patchRoomRender(token, render.id, {
        status: 'approved',
        customer_feedback: '满意，按此硬软装方案深化落地。',
      });
      setRenders((prev) =>
        prev.map((r) => (r.id === updated.id ? updated : r)),
      );
      message.success(`已确认「${render.room_name}」空间效果图方案！`);
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '确认操作失败，请重试。',
      );
    } finally {
      setBusyRenderId('');
    }
  };

  const handleSubmitRevision = async () => {
    if (!feedbackModal) return;
    if (!feedbackText.trim()) {
      message.warning('请简要填写您希望调整的细节（例如颜色、灯光、家具样式）。');
      return;
    }
    setBusyRenderId(feedbackModal.renderId);
    try {
      const updated = await patchRoomRender(token, feedbackModal.renderId, {
        status: 'revision_requested',
        customer_feedback: feedbackText.trim(),
      });
      setRenders((prev) =>
        prev.map((r) => (r.id === updated.id ? updated : r)),
      );
      message.success('修改建议已同步给专属设计师。');
      setFeedbackModal(null);
      setFeedbackText('');
    } catch (err) {
      message.error(
        err instanceof Error ? err.message : '提交修改建议失败，请重试。',
      );
    } finally {
      setBusyRenderId('');
    }
  };

  return (
    <div
      className={`studio-panel-shell ${isStaff ? 'is-staff' : 'is-customer'}`}
      data-testid="render-studio-panel"
    >
      <div className="studio-panel-header">
        <div>
          <Space size={8} wrap>
            <PictureOutlined
              style={{ fontSize: 18, color: COLORS.vermilion }}
            />
            <h3>
              {isStaff
                ? '3D 空间锁定 → 效果图方案工作室'
                : '空间效果图与方案确认'}
            </h3>
            <Tag color={isStaff ? 'blue' : 'orange'}>
              {renders.length} 份效果图方案
            </Tag>
          </Space>
          <p>
            {isStaff
              ? '自动读取各空间已锁定的硬装材质、家具/家电 SKU 与固定柜体，一键编译建筑摄影级 Prompt 生成效果图或上传精修图发布给业主确认。'
              : '查看各房间实景效果图与已选硬软装配置，满意后可一键确认或直接提出调整建议。'}
          </p>
        </div>
        <Space wrap>
          {isStaff && onJumpToSpatial && (
            <Button
              size="small"
              icon={<CameraOutlined aria-hidden="true" />}
              onClick={onJumpToSpatial}
            >
              返回 3D 沙盘锁定视角
            </Button>
          )}
          <Button
            size="small"
            icon={<ReloadOutlined aria-hidden="true" />}
            loading={loading}
            onClick={() => void loadData()}
          >
            刷新
          </Button>
        </Space>
      </div>

      <div
        className="spatial-room-pills studio-room-pills"
        role="tablist"
        aria-label="按空间筛选效果图"
      >
        {!isStaff && (
          <button
            type="button"
            role="tab"
            aria-selected={selectedRoomId === 'all'}
            className={`spatial-room-pill ${selectedRoomId === 'all' ? 'is-active' : ''}`}
            onClick={() => setSelectedRoomId('all')}
          >
            <span>全部空间</span>
            <b>{renders.length}</b>
          </button>
        )}
        {plan.rooms.map((room) => {
          const active = room.id === selectedRoomId;
          const count = roomRenderCounts.get(room.id) || 0;
          return (
            <button
              key={room.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`spatial-room-pill ${active ? 'is-active' : ''}`}
              onClick={() => setSelectedRoomId(room.id)}
            >
              <span>{room.name}</span>
              {count > 0 && <b>{count}</b>}
            </button>
          );
        })}
      </div>

      {isStaff && selectedRoom && (
        <RenderGeneratorConsole
          plan={plan}
          selectedRoom={selectedRoom}
          initialSnapshotDataUrl={initialSnapshotDataUrl}
          referenceRenderId={referenceRenderId}
          referenceRenderCandidates={referenceRenderCandidates}
          projectionMode={projectionMode}
          extraNotes={extraNotes}
          generating={generating}
          uploading={uploading}
          setReferenceRenderId={setReferenceRenderId}
          setProjectionMode={setProjectionMode}
          setExtraNotes={setExtraNotes}
          handleGenerate={handleGenerate}
          handleUploadRender={handleUploadRender}
          onClearSnapshot={onClearSnapshot}
        />
      )}

      <Spin spinning={loading}>
        {filteredRenders.length === 0 ? (
          <ProCard variant="outlined" className="studio-empty-card">
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                isStaff
                  ? `「${selectedRoom?.name || '当前空间'}」暂无效果图方案，点击上方按钮立即生成或上传设计师精修图。`
                  : '设计师正在结合您锁定的 3D 硬软装方案深化空间效果图，发布后会第一时间呈现在这里。'
              }
            />
          </ProCard>
        ) : (
          <div className="studio-renders-grid">
            {filteredRenders.map((render) => (
              <RenderCard
                key={render.id}
                render={render}
                plan={plan}
                roomMatch={plan.rooms.find((r) => r.id === render.room_id)}
                token={token}
                isStaff={isStaff}
                isBusy={busyRenderId === render.id}
                copyText={copyText}
                setPanoramaRender={setPanoramaRender}
                handlePublish={handlePublish}
                handleAudit={handleAuditRender}
                handleCustomerApprove={handleCustomerApprove}
                setFeedbackModal={setFeedbackModal}
                setFeedbackText={setFeedbackText}
              />
            ))}
          </div>
        )}
      </Spin>

      <PanoramaViewerModal
        open={Boolean(panoramaRender)}
        render={panoramaRender}
        renders={renders}
        token={token}
        theme={theme}
        onClose={() => setPanoramaRender(null)}
        onSelectRender={(next) => setPanoramaRender(next)}
      />

      <Modal
        title={`为「${feedbackModal?.roomName || ''}」提出修改建议`}
        open={Boolean(feedbackModal)}
        onCancel={() => setFeedbackModal(null)}
        onOk={() => void handleSubmitRevision()}
        okText="提交给设计师"
        cancelText="取消"
        confirmLoading={Boolean(busyRenderId)}
      >
        <Typography.Paragraph type="secondary">
          请告诉我们您希望调整的色调、灯光、柜体布局或家具样式，专属设计师会基于您的意见快速迭代。
        </Typography.Paragraph>
        <Input.TextArea
          aria-label="修改意见"
          rows={4}
          maxLength={500}
          showCount
          placeholder="例如：希望客厅沙发换成浅米色三人位，茶几换成圆角实木款，灯光更暖一些…"
          value={feedbackText}
          onChange={(e) => setFeedbackText(e.target.value)}
        />
      </Modal>
    </div>
  );
}
