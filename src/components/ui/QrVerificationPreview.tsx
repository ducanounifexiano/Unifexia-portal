import { useEffect, useState } from 'react';

interface QrVerificationPreviewProps {
  folio: string;
  verificationCode: string;
}

export function QrVerificationPreview({
  folio,
  verificationCode,
}: QrVerificationPreviewProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const verifyPath = `/verificar?folio=${encodeURIComponent(folio)}&codigo=${encodeURIComponent(verificationCode)}`;
  const fullUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${verifyPath}` : verifyPath;

  useEffect(() => {
    let active = true;
    void import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(fullUrl, {
          width: 140,
          margin: 1,
          color: { dark: '#1a1816', light: '#ffffff' },
        }),
      )
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [fullUrl]);

  return (
    <div className="inline-flex flex-col items-start gap-2 border border-hairline bg-surface p-3">
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={`Código QR de verificación para folio ${folio}`}
          className="h-28 w-28"
        />
      ) : (
        <div className="h-28 w-28 bg-surface-muted flex items-center justify-center text-xs text-ink-muted">
          QR
        </div>
      )}
      <span className="font-mono text-[11px] text-ink-muted break-all max-w-[140px]">
        {folio} · {verificationCode}
      </span>
    </div>
  );
}
