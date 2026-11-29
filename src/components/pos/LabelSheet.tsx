'use client';

// A4 label sheet printer — spec §4.3 label printing / §15.3 layout.
// Renders `copies` labels in a grid sized for A4 (210×297 mm, 6 mm margins).
import { useMemo } from 'react';
import { barcodeToSvg, labelGrid } from '@/lib/barcode';
import type { LabelOptions } from '@/lib/types';

export interface LabelData {
  storeName: string;
  productName: string;
  sku: string;
  priceLabel: string; // "₹120.00/kg"
  unitLabel: string; // "per kg"
  payload: string;
  symbology: 'code128' | 'ean13';
  options: LabelOptions;
}

export default function LabelSheet({ data }: { data: LabelData }) {
  const { options } = data;
  const grid = useMemo(() => labelGrid(options.sizeMm), [options.sizeMm]);
  const pages = Math.max(1, Math.ceil(options.copies / grid.perPage));
  const size = options.sizeMm.split('x'); // ["38","25"]

  const svg = useMemo(() => {
    try {
      return barcodeToSvg(data.payload, data.symbology, { height: 10, scale: 2 });
    } catch {
      return '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><text x="4" y="24" font-size="10">INVALID PAYLOAD</text></svg>';
    }
  }, [data.payload, data.symbology]);

  const cells = Array.from({ length: options.copies });

  return (
    <div className="print-area bg-white">
      {Array.from({ length: pages }).map((_, page) => {
        const pageCells = cells.slice(page * grid.perPage, (page + 1) * grid.perPage);
        return (
          <div
            key={page}
            style={{
              width: '210mm',
              minHeight: '297mm',
              padding: '6mm',
              boxSizing: 'border-box',
              display: 'grid',
              gridTemplateColumns: `repeat(${grid.cols}, ${size[0]}mm)`,
              gridAutoRows: `${size[1]}mm`,
              gap: '1.6mm',
              justifyContent: 'start',
              alignContent: 'start',
              background: 'white',
              color: 'black',
            }}
          >
            {pageCells.map((_, i) => (
              <div
                key={i}
                className="label-cell"
                style={{ width: `${size[0]}mm`, height: `${size[1]}mm`, padding: '1mm' }}
              >
                {options.showStore && (
                  <p style={{ fontSize: '5.6pt', fontWeight: 700, lineHeight: 1.15, maxWidth: '100%', overflow: 'hidden' }}>
                    {data.storeName}
                  </p>
                )}
                {options.showName && (
                  <p style={{ fontSize: '6pt', lineHeight: 1.15, maxWidth: '100%', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                    {data.productName}
                  </p>
                )}
                <div
                  style={{ width: '100%', flex: '0 1 auto', minHeight: 0 }}
                  className="[&_svg]:h-auto [&_svg]:max-w-full"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: svg }}
                />
                <p style={{ fontSize: '5.4pt', letterSpacing: '0.4px' }}>{data.sku}</p>
                {(options.showPrice || options.showUnit || options.showDate) && (
                  <p style={{ fontSize: '5.4pt', lineHeight: 1.2, maxWidth: '100%', overflow: 'hidden' }}>
                    {[
                      options.showPrice ? data.priceLabel : '',
                      options.showUnit ? data.unitLabel : '',
                      options.showDate ? new Date().toLocaleDateString('en-IN') : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
