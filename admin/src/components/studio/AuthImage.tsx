import { PictureOutlined } from '@ant-design/icons';
import { Image, Skeleton } from 'antd';
import { useEffect, useState } from 'react';

export interface AuthImageProps {
  src: string;
  token: string;
  alt: string;
  className?: string;
  height?: number | string;
  placeholderText?: string;
}

export default function AuthImage({
  src,
  token,
  alt,
  className,
  height = 240,
  placeholderText = '图片加载中…',
}: AuthImageProps) {
  const [objectUrl, setObjectUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [failed, setFailed] = useState<boolean>(false);

  useEffect(() => {
    if (!src) {
      setObjectUrl('');
      setLoading(false);
      setFailed(true);
      return;
    }
    if (src.startsWith('data:') || src.startsWith('blob:')) {
      setObjectUrl(src);
      setLoading(false);
      setFailed(false);
      return;
    }

    let alive = true;
    let createdUrl = '';
    setLoading(true);
    setFailed(false);

    fetch(src, {
      headers: token ? { Authorization: 'Bearer ' + token } : {},
    })
      .then((res) => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.blob();
      })
      .then((blob) => {
        if (!alive) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
        setLoading(false);
      });

    return () => {
      alive = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [src, token]);

  if (loading) {
    return (
      <div
        className={`studio-auth-image-placeholder ${className || ''}`}
        style={{ height }}
      >
        <Skeleton.Image active />
        <span>{placeholderText}</span>
      </div>
    );
  }

  if (failed || !objectUrl) {
    return (
      <div
        className={`studio-auth-image-placeholder is-empty ${className || ''}`}
        style={{ height }}
      >
        <PictureOutlined style={{ fontSize: 28, opacity: 0.45 }} />
        <span>暂无可预览图像</span>
      </div>
    );
  }

  return (
    <div className={`studio-auth-image-wrap ${className || ''}`}>
      <Image
        src={objectUrl}
        alt={alt}
        style={{
          width: '100%',
          height,
          objectFit: 'cover',
          borderRadius: 12,
          display: 'block',
        }}
      />
    </div>
  );
}
