import {
  AudioOutlined,
  StopOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { App, Button, Space, Tooltip, Upload } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, transcribeAudio } from '@/services/api';

export interface VoiceInputButtonProps {
  token: string;
  onTranscribed: (text: string) => void;
  prompt?: string;
  disabled?: boolean;
  size?: 'small' | 'middle';
  compact?: boolean;
  className?: string;
}

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const MAX_RECORD_SECONDS = 180;
const ACCEPTED_AUDIO_EXTENSIONS = '.wav,.mp3,.m4a,.webm,.ogg';

const MIME_CANDIDATES: Array<{ mime: string; ext: string }> = [
  { mime: 'audio/webm;codecs=opus', ext: 'webm' },
  { mime: 'audio/webm', ext: 'webm' },
  { mime: 'audio/mp4', ext: 'm4a' },
  { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
];

export function appendTranscribedText(
  current: string | undefined | null,
  transcript: string,
): string {
  const next = transcript.trim();
  if (!next) return current || '';
  const prev = (current || '').trimEnd();
  if (!prev) return next;
  const endsWithPunct = /[，。！？；：、,.!?;:\n]$/.test(prev);
  return endsWithPunct ? `${prev}${next}` : `${prev}，${next}`;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function pickSupportedRecorderMime(): { mime?: string; ext: string } {
  if (
    typeof MediaRecorder === 'undefined' ||
    typeof MediaRecorder.isTypeSupported !== 'function'
  ) {
    return { ext: 'webm' };
  }
  for (const item of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(item.mime)) {
      return item;
    }
  }
  return { ext: 'webm' };
}

function inferExtensionFromMime(mimeType: string, fallbackExt: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) {
    return 'm4a';
  }
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('webm')) return 'webm';
  return fallbackExt;
}

export default function VoiceInputButton({
  token,
  onTranscribed,
  prompt,
  disabled = false,
  size = 'small',
  compact = false,
  className,
}: VoiceInputButtonProps) {
  const { message } = App.useApp();
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const cleanupMedia = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    recorderRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.ondataavailable = null;
          rec.onstop = null;
          rec.stop();
        } catch {
          // ignore cleanup stop errors
        }
      }
      cleanupMedia();
    };
  }, [cleanupMedia]);

  const submitBlobForTranscription = useCallback(
    async (blob: Blob, filename: string) => {
      if (!blob.size) {
        message.warning('录音内容为空，请靠近麦克风重试。');
        return;
      }
      if (blob.size > MAX_AUDIO_BYTES) {
        message.warning('音频文件超过 25MB 上限，请缩短录音或压缩后再试。');
        return;
      }
      setTranscribing(true);
      try {
        const res = await transcribeAudio(token, blob, filename, prompt);
        if (!mountedRef.current) return;
        const text = (res.text || '').trim();
        if (!text) {
          message.warning('未识别到有效语音内容，请重试或直接输入文字。');
          return;
        }
        onTranscribed(text);
        message.success('语音已转写并填入输入框。');
      } catch (err) {
        if (!mountedRef.current) return;
        if (err instanceof ApiError && err.status === 503) {
          message.warning(
            err.message ||
              '服务端尚未配置语音识别服务（AI_ASR_BASE_URL），请直接输入文字。',
          );
        } else if (err instanceof ApiError) {
          message.warning(err.message || '语音转写失败，请重试或直接输入文字。');
        } else {
          message.warning(
            err instanceof Error
              ? err.message
              : '语音转写失败，请检查网络连接后重试。',
          );
        }
      } finally {
        if (mountedRef.current) {
          setTranscribing(false);
        }
      }
    },
    [message, onTranscribed, prompt, token],
  );

  const stopRecording = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupMedia();
        setRecording(false);
      }
    } else {
      cleanupMedia();
      setRecording(false);
    }
  }, [cleanupMedia]);

  const startRecording = useCallback(async () => {
    if (disabled || transcribing) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      message.warning(
        '当前浏览器不支持麦克风录音，可点击右侧「上传音频转写」导入录音文件。',
      );
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        message.warning(
          '麦克风权限已被拒绝，请在浏览器地址栏允许访问，或使用右侧上传音频转写。',
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        message.warning(
          '未检测到可用麦克风设备，可点击右侧上传音频文件进行转写。',
        );
      } else {
        message.warning('无法启动麦克风录音，请检查设备权限或上传音频文件。');
      }
      return;
    }

    const picked = pickSupportedRecorderMime();
    let recorder: MediaRecorder;
    try {
      recorder = picked.mime
        ? new MediaRecorder(stream, { mimeType: picked.mime })
        : new MediaRecorder(stream);
    } catch {
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        for (const track of stream.getTracks()) track.stop();
        message.warning('当前环境不支持浏览器录音，请使用右侧上传音频转写。');
        return;
      }
    }

    streamRef.current = stream;
    recorderRef.current = recorder;
    chunksRef.current = [];

    recorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = () => {
      const mimeType =
        recorder.mimeType || picked.mime || 'audio/webm';
      const ext = inferExtensionFromMime(mimeType, picked.ext);
      const blob = new Blob(chunksRef.current, { type: mimeType });
      chunksRef.current = [];
      cleanupMedia();
      if (!mountedRef.current) return;
      setRecording(false);
      setElapsedSec(0);
      void submitBlobForTranscription(blob, `voice-${Date.now()}.${ext}`);
    };

    recorder.onerror = () => {
      cleanupMedia();
      if (!mountedRef.current) return;
      setRecording(false);
      setElapsedSec(0);
      message.warning('录音过程意外中断，请重试或改用上传音频转写。');
    };

    setElapsedSec(0);
    setRecording(true);
    recorder.start(250);
    timerRef.current = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (next >= MAX_RECORD_SECONDS) {
          stopRecording();
        }
        return next;
      });
    }, 1000);
  }, [
    cleanupMedia,
    disabled,
    message,
    stopRecording,
    submitBlobForTranscription,
    transcribing,
  ]);

  const handleToggleRecord = () => {
    if (recording) {
      stopRecording();
    } else {
      void startRecording();
    }
  };

  const handleUploadAudio = (file: File) => {
    if (disabled || recording || transcribing) return false;
    void submitBlobForTranscription(file, file.name);
    return false;
  };

  const buttonText = transcribing
    ? '转写中…'
    : recording
      ? `录音中 ${formatDuration(elapsedSec)} · 点击停止`
      : '语音录入';

  return (
    <Space
      size={4}
      className={`rf-voice-input-group ${recording ? 'is-recording' : ''} ${className || ''}`.trim()}
    >
      <Tooltip
        title={
          recording
            ? '点击停止录音并自动转写为中文文字'
            : '点击开始麦克风语音录入（Whisper ASR 自动转写）'
        }
      >
        <Button
          size={size}
          type={recording ? 'primary' : 'default'}
          danger={recording}
          loading={transcribing}
          disabled={disabled}
          aria-label={buttonText}
          icon={
            recording ? (
              <StopOutlined aria-hidden="true" />
            ) : (
              <AudioOutlined aria-hidden="true" />
            )
          }
          onClick={handleToggleRecord}
        >
          {compact && !recording && !transcribing ? '语音' : buttonText}
        </Button>
      </Tooltip>

      {!recording && (
        <Upload
          accept={ACCEPTED_AUDIO_EXTENSIONS}
          showUploadList={false}
          disabled={disabled || transcribing}
          beforeUpload={handleUploadAudio}
        >
          <Tooltip title="上传音频转写（支持 .wav / .mp3 / .m4a / .webm / .ogg）">
            <Button
              size={size}
              type="text"
              disabled={disabled || transcribing}
              aria-label="上传音频转写"
              icon={<UploadOutlined aria-hidden="true" />}
              className="rf-voice-upload-btn"
            >
              {compact ? null : '上传音频转写'}
            </Button>
          </Tooltip>
        </Upload>
      )}
    </Space>
  );
}
