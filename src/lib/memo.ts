import { SalesRecord } from '../types';
import { formatINR, formatShortDateTime } from './pricing';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function generateDeliveryMemoBlob(
  record: SalesRecord
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  const items = record.items || [];
  const width = 840;
  const rowHeight = 54;
  const height = Math.max(760, 560 + items.length * rowHeight);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Background
  ctx.fillStyle = '#F6F9FC';
  ctx.fillRect(0, 0, width, height);

  // Outer card
  drawRoundedRect(ctx, 28, 28, width - 56, height - 56, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#D5E0EC';
  ctx.stroke();

  // Header band
  drawRoundedRect(ctx, 28, 28, width - 56, 132, 24);
  ctx.fillStyle = '#1D4B7A';
  ctx.fill();
  ctx.fillRect(28, 120, width - 56, 40);

  ctx.fillStyle = '#FAF5E9';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('K9 DAIRY DELIGHTS', 64, 86);

  ctx.fillStyle = '#D5E0EC';
  ctx.font = '600 18px sans-serif';
  ctx.fillText('OFFICIAL WHOLESALE DELIVERY MEMO', 64, 122);

  // Paid badge in header
  drawRoundedRect(ctx, width - 220, 62, 156, 48, 12);
  ctx.fillStyle = '#DCFCE7';
  ctx.fill();
  ctx.fillStyle = '#166534';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DELIVERED', width - 142, 92);
  ctx.textAlign = 'left';

  // Meta band
  drawRoundedRect(ctx, 56, 186, width - 112, 134, 16);
  ctx.fillStyle = '#FAF5E9';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E5DAC1';
  ctx.stroke();

  ctx.fillStyle = '#4E657E';
  ctx.font = '600 15px sans-serif';
  ctx.fillText('MEMO / ORDER ID', 80, 218);
  ctx.fillText('DELIVERED ON', 440, 218);

  ctx.fillStyle = '#132B45';
  ctx.font = 'bold 21px monospace';
  ctx.fillText(`#${record.orderId}`, 80, 246);
  ctx.font = 'bold 19px sans-serif';
  ctx.fillText(
    formatShortDateTime(record.deliveredAt || record.createdAt),
    440,
    246
  );

  ctx.fillStyle = '#4E657E';
  ctx.font = '600 15px sans-serif';
  ctx.fillText('SHOP / CUSTOMER', 80, 280);
  ctx.fillText('DELIVERY ADDRESS / PHONE', 440, 280);

  ctx.fillStyle = '#132B45';
  ctx.font = 'bold 18px sans-serif';
  const shopLabel = record.ownerName
    ? `${record.customerName} (${record.ownerName})`
    : record.customerName;
  ctx.fillText(shopLabel.slice(0, 32), 80, 305);
  ctx.font = '500 17px sans-serif';
  ctx.fillText(
    `${record.deliveryAddress || 'Aizawl'} · ${record.phone}`.slice(0, 36),
    440,
    305
  );

  // Table header
  let y = 358;
  ctx.fillStyle = '#EAF0F6';
  drawRoundedRect(ctx, 56, y, width - 112, 44, 10);
  ctx.fill();

  ctx.fillStyle = '#132B45';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('ITEM', 76, y + 28);
  ctx.textAlign = 'right';
  ctx.fillText('QTY', 500, y + 28);
  ctx.fillText('RATE', 620, y + 28);
  ctx.fillText('AMOUNT', width - 76, y + 28);
  ctx.textAlign = 'left';

  y += 56;

  // Line items
  for (const item of items) {
    ctx.fillStyle = '#132B45';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(item.name, 76, y + 24);
    if (item.bulkApplied) {
      ctx.fillStyle = '#166534';
      ctx.font = '600 13px sans-serif';
      ctx.fillText('20+ Bulk Rate', 76, y + 43);
    }

    ctx.fillStyle = '#132B45';
    ctx.font = '600 18px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${item.quantity} cups`, 500, y + 26);
    ctx.fillText(`Rs ${item.unitPrice}`, 620, y + 26);
    ctx.font = 'bold 18px monospace';
    ctx.fillText(`Rs ${item.lineTotal}`, width - 76, y + 26);
    ctx.textAlign = 'left';

    ctx.strokeStyle = '#EAF0F6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(56, y + rowHeight - 4);
    ctx.lineTo(width - 56, y + rowHeight - 4);
    ctx.stroke();

    y += rowHeight;
  }

  y += 18;

  // Totals
  if (record.bulkSavings > 0) {
    ctx.fillStyle = '#4E657E';
    ctx.font = '500 17px sans-serif';
    ctx.fillText('Regular Wholesale Subtotal', 76, y);
    ctx.textAlign = 'right';
    ctx.fillText(`Rs ${record.subtotalRegular}`, width - 76, y);
    ctx.textAlign = 'left';
    y += 30;

    ctx.fillStyle = '#166534';
    ctx.font = '600 17px sans-serif';
    ctx.fillText('Wholesale 20+ Cup Savings', 76, y);
    ctx.textAlign = 'right';
    ctx.fillText(`-Rs ${record.bulkSavings}`, width - 76, y);
    ctx.textAlign = 'left';
    y += 34;
  }

  drawRoundedRect(ctx, 56, y, width - 112, 68, 14);
  ctx.fillStyle = '#1D4B7A';
  ctx.fill();

  ctx.fillStyle = '#FAF5E9';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(
    `TOTAL (${record.totalCups} CUPS) · ${
      record.cashCollected ? 'PAID' : 'DELIVERED'
    }`,
    80,
    y + 42
  );
  ctx.textAlign = 'right';
  ctx.font = 'bold 28px monospace';
  ctx.fillText(`Rs ${record.totalAmount}`, width - 80, y + 44);
  ctx.textAlign = 'left';

  y += 98;

  ctx.fillStyle = '#4E657E';
  ctx.font = '500 15px sans-serif';
  if (record.cashCollectedBy) {
    ctx.fillText(`Confirmed & Collected by: ${record.cashCollectedBy}`, 64, y);
    y += 24;
  }
  ctx.fillText(
    'Thank you for choosing K9 Dairy Delights Wholesale Supply.',
    64,
    y
  );

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export function buildTextMemo(record: SalesRecord): string {
  const lines = [
    'K9 DAIRY DELIGHTS — DELIVERY MEMO',
    '====================================',
    `Order ID   : #${record.orderId}`,
    `Shop Name  : ${record.customerName}${
      record.ownerName ? ` (${record.ownerName})` : ''
    }`,
    `Phone      : ${record.phone}`,
    `Address    : ${record.deliveryAddress}`,
    `Delivered  : ${formatShortDateTime(record.deliveredAt || record.createdAt)}`,
    '------------------------------------',
    ...record.items.map(
      (i) =>
        `${i.name} x ${i.quantity} @ ${formatINR(i.unitPrice)} = ${formatINR(
          i.lineTotal
        )}${i.bulkApplied ? ' (Bulk)' : ''}`
    ),
    '------------------------------------',
    ...(record.bulkSavings > 0
      ? [`Bulk Savings: -${formatINR(record.bulkSavings)}`]
      : []),
    `Total Cups : ${record.totalCups}`,
    `Total Paid : ${formatINR(record.totalAmount)}`,
    ...(record.cashCollectedBy
      ? [`Collected  : ${record.cashCollectedBy}`]
      : []),
    '====================================',
  ];
  return lines.join('\n');
}

export async function downloadDeliveryMemo(record: SalesRecord): Promise<void> {
  const blob = await generateDeliveryMemoBlob(record);
  if (blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `K9-Memo-${record.orderId}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return;
  }

  const textBlob = new Blob([buildTextMemo(record)], {
    type: 'text/plain;charset=utf-8',
  });
  const url = URL.createObjectURL(textBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `K9-Memo-${record.orderId}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
