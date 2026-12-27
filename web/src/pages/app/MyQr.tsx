import React from 'react';
import { Alert, Button, Card, CardHeader, CopyButton, Skeleton } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData } from '../../lib/auth';

export default function MyQr() {
  const { current } = useBusiness();
  const { data, loading } = useApiData<any>(current ? `/api/businesses/${current.id}/qr` : null, [current?.id]);

  if (!current) return null;
  if (loading || !data) return <Skeleton className="h-80 w-full" />;

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow">My QR</p>
        <h1 className="mt-1 font-display text-3xl">One code, permanent.</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">This code points at TapGrow, never straight at your Instagram or Google. Change a destination and the printed card keeps working.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <Card className="p-6 text-center">
          <div className="mx-auto w-fit rounded-2xl border border-hairline bg-white p-4">
            <img src={data.dataUrl} alt={`QR code for ${current.name}`} className="h-56 w-56" />
          </div>
          <p className="mt-4 break-all font-mono text-xs text-muted">{data.url}</p>
          <div className="mt-3 flex justify-center"><CopyButton value={data.url} label="Copy link" /></div>
          <div className="mt-5 grid gap-2 sm:grid-cols-3">
            <a href={data.downloads.png} download><Button variant="secondary" size="sm" className="w-full">PNG</Button></a>
            <a href={data.downloads.svg} download><Button variant="secondary" size="sm" className="w-full">SVG</Button></a>
            <a href={data.downloads.pdf} download><Button size="sm" className="w-full">Print PDF</Button></a>
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Before you print" subtitle="These keep the code scannable in real shops." />
            <ul className="space-y-3 px-5 py-4 text-sm text-ink/75 sm:px-6">
              {[
                'Print the QR at 5.8 cm square or larger. Smaller codes fail on older phone cameras.',
                'Keep the white margin around the code. It is part of how scanners find it.',
                'Do not put the code on a busy photo or tint it. Dark on white, nothing over it.',
                'The print-ready PDF is A6 at 300 dpi with the correct quiet zone.',
              ].map((line) => <li key={line} className="flex gap-2.5"><span className="text-champagne">—</span>{line}</li>)}
            </ul>
          </Card>
          <Alert tone="info" title="Your code never changes">
            Even if you change your Instagram handle, WhatsApp number or website, this QR keeps working. A replacement card is never needed for a link change.
          </Alert>
        </div>
      </div>
    </div>
  );
}
