import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

export interface QrCodeSvgProps {
  value: string;
  size?: number;
}

// Offline SVG QR generator using pure JS qrcode-generator (zero CDN, zero cloud).
export function QrCodeSvg({ value, size = 180 }: QrCodeSvgProps) {
  const { moduleCount, pathData } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    const parts: string[] = [];
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) {
          parts.push(`M${col},${row}h1v1h-1z`);
        }
      }
    }
    return { moduleCount: count, pathData: parts.join('') };
  }, [value]);

  const quiet = 2;
  const viewSize = moduleCount + quiet * 2;

  return (
    <div className="qr-frame" aria-label={`QR code for ${value}`}>
      <svg
        width={size}
        height={size}
        viewBox={`${-quiet} ${-quiet} ${viewSize} ${viewSize}`}
        role="img"
        aria-label={`Scan to open ${value}`}
        shapeRendering="crispEdges"
      >
        <rect x={-quiet} y={-quiet} width={viewSize} height={viewSize} fill="#fbf7f0" />
        <path d={pathData} fill="#1f4d3a" />
      </svg>
    </div>
  );
}
