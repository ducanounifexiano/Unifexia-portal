import { useEffect, useState } from 'react';

interface QrVerificationPreviewProps {
  folio?: string;
  documentNumber?: string;
  verificationCode: string;
}

export function QrVerificationPreview({
  folio = '',
  documentNumber = '',
  verificationCode,
}: QrVerificationPreviewProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const params: string[] = [];
  if (folio.trim()) {
    params.push(`folio=${encodeURIComponent(folio.trim())}`);
  }
  if (documentNumber.trim()) {
    params.push(`numero=${encodeURIComponent(documentNumber.trim())}`);
  }
  if (verificationCode.trim()) {
    params.push(`codigo=${encodeURIComponent(verificationCode.trim())}`);
  }
  const verifyPath = params.length > 0 ? `/verificar?${params.join('&')}` : '/verificar';
  const fullUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${verifyPath}` : verifyPath;

  const caption = [folio.trim(), documentNumber.trim(), verificationCode.trim()]
    .filter(Boolean)
    .join(' · ');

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
          alt={`Código QR de verificación${caption ? ` (${caption})` : ''}`}
          className="h-28 w-28"
        />
      ) : (
        <div className="h-28 w-28 bg-surface-muted flex items-center justify-center text-xs text-ink-muted">
          QR
        </div>
      )}
      <span className="font-mono text-[11px] text-ink-muted break-all max-w-[160px]">
        {caption}
      </span>
    </div>
  );
}
