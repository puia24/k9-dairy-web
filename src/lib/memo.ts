import { SalesRecord } from '../types';
import { formatINR, formatShortDateTime } from './pricing';

const AUTHORIZED_SIGNATURE_SRC = '/assets/aistudio/My_Signature_Final_ccfe4f8f.png';
const OFFICIAL_LOGO_SRC = '/assets/aistudio/image_efa00e05_008eba53.svg';

function loadLocalImage(
  src: string,
  timeoutMs = 1500
): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      finish(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
    img.src = src;
  });
}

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

/**
 * Generates an A5-proportioned (148mm x 210mm -> 1180 x 1674 px) PNG Delivery Memo.
 */
export async function generateDeliveryMemoBlob(
  record: SalesRecord
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  const items = record.items || [];
  const width = 1180;
  const rowHeight = 76;
  const height = Math.max(1674, 1180 + items.length * rowHeight);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // White A5 sheet background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Outer crisp border
  drawRoundedRect(ctx, 36, 36, width - 72, height - 72, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#D5E0EC';
  ctx.stroke();

  // Header band
  drawRoundedRect(ctx, 36, 36, width - 72, 168, 24);
  ctx.fillStyle = '#1D4B7A';
  ctx.fill();
  ctx.fillRect(36, 152, width - 72, 52);

  const [logoImg, sigImg] = await Promise.all([
    loadLocalImage(OFFICIAL_LOGO_SRC),
    loadLocalImage(AUTHORIZED_SIGNATURE_SRC),
  ]);

  let titleStartX = 82;
  if (logoImg) {
    const boxSize = 104;
    const boxX = 78;
    const boxY = 68;
    drawRoundedRect(ctx, boxX, boxY, boxSize, boxSize, 18);
    ctx.fillStyle = '#FEFFFF';
    ctx.fill();
    ctx.drawImage(logoImg, boxX + 4, boxY + 4, boxSize - 8, boxSize - 8);
    titleStartX = boxX + boxSize + 24;
  }

  ctx.fillStyle = '#FAF5E9';
  ctx.font = 'bold 44px sans-serif';
  ctx.fillText('K9 DAIRY DELIGHTS', titleStartX, 112);

  ctx.fillStyle = '#D5E0EC';
  ctx.font = '600 22px sans-serif';
  ctx.fillText('OFFICIAL WHOLESALE DELIVERY MEMO (A5)', titleStartX, 154);

  // Status badge in header
  drawRoundedRect(ctx, width - 270, 78, 190, 56, 14);
  ctx.fillStyle = '#DCFCE7';
  ctx.fill();
  ctx.fillStyle = '#166534';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    record.cashCollected ? 'PAID & DELIVERED' : 'DELIVERED',
    width - 175,
    114
  );
  ctx.textAlign = 'left';

  // Customer & Order Meta Box
  drawRoundedRect(ctx, 76, 240, width - 152, 194, 18);
  ctx.fillStyle = '#FAF5E9';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E5DAC1';
  ctx.stroke();

  ctx.fillStyle = '#4E657E';
  ctx.font = '600 18px sans-serif';
  ctx.fillText('MEMO / ORDER ID', 108, 282);
  ctx.fillText('DELIVERED DATE & TIME', 620, 282);

  ctx.fillStyle = '#132B45';
  ctx.font = 'bold 28px monospace';
  ctx.fillText(`#${record.orderId}`, 108, 320);
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(
    formatShortDateTime(record.deliveredAt || record.createdAt),
    620,
    320
  );

  ctx.fillStyle = '#4E657E';
  ctx.font = '600 18px sans-serif';
  ctx.fillText('SHOP / CUSTOMER', 108, 368);
  ctx.fillText('ADDRESS / MOBILE / PAYMENT', 620, 368);

  ctx.fillStyle = '#132B45';
  ctx.font = 'bold 24px sans-serif';
  const shopLabel = record.ownerName
    ? `${record.customerName} (${record.ownerName})`
    : record.customerName;
  ctx.fillText(shopLabel.slice(0, 32), 108, 404);
  ctx.font = '600 22px sans-serif';
  ctx.fillText(
    `${record.deliveryAddress || 'Aizawl'} · ${record.phone} · ${
      record.paymentMode
    }`.slice(0, 40),
    620,
    404
  );

  // Table header
  let y = 476;
  ctx.fillStyle = '#EAF0F6';
  drawRoundedRect(ctx, 76, y, width - 152, 58, 12);
  ctx.fill();

  ctx.fillStyle = '#132B45';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('ITEM DESCRIPTION', 104, y + 36);
  ctx.textAlign = 'right';
  ctx.fillText('QTY', 690, y + 36);
  ctx.fillText('RATE', 865, y + 36);
  ctx.fillText('AMOUNT', width - 104, y + 36);
  ctx.textAlign = 'left';

  y += 74;

  // Line items
  for (const item of items) {
    ctx.fillStyle = '#132B45';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(item.name, 104, y + 32);
    if (item.bulkApplied) {
      ctx.fillStyle = '#166534';
      ctx.font = '600 17px sans-serif';
      ctx.fillText('20+ Cup Bulk Rate Applied', 104, y + 58);
    }

    ctx.fillStyle = '#1D4B7A';
    ctx.font = 'bold 25px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${item.quantity} cups`, 690, y + 34);
    ctx.fillStyle = '#132B45';
    ctx.font = '600 22px monospace';
    ctx.fillText(`Rs ${item.unitPrice}`, 865, y + 34);
    ctx.font = 'bold 24px monospace';
    ctx.fillText(`Rs ${item.lineTotal}`, width - 104, y + 34);
    ctx.textAlign = 'left';

    ctx.strokeStyle = '#EAF0F6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(76, y + rowHeight - 4);
    ctx.lineTo(width - 76, y + rowHeight - 4);
    ctx.stroke();

    y += rowHeight;
  }

  y += 28;

  // Totals
  if (record.bulkSavings > 0) {
    ctx.fillStyle = '#4E657E';
    ctx.font = '600 22px sans-serif';
    ctx.fillText('Regular Wholesale Subtotal', 104, y);
    ctx.textAlign = 'right';
    ctx.fillText(`Rs ${record.subtotalRegular}`, width - 104, y);
    ctx.textAlign = 'left';
    y += 40;

    ctx.fillStyle = '#166534';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('Wholesale 20+ Cup Bulk Savings', 104, y);
    ctx.textAlign = 'right';
    ctx.fillText(`-Rs ${record.bulkSavings}`, width - 104, y);
    ctx.textAlign = 'left';
    y += 46;
  }

  drawRoundedRect(ctx, 76, y, width - 152, 88, 16);
  ctx.fillStyle = '#1D4B7A';
  ctx.fill();

  ctx.fillStyle = '#FAF5E9';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(
    `TOTAL (${record.totalCups} CUPS) · ${
      record.cashCollected ? 'PAID' : 'DELIVERED'
    }`,
    108,
    y + 54
  );
  ctx.textAlign = 'right';
  ctx.font = 'bold 36px monospace';
  ctx.fillText(`Rs ${record.totalAmount}`, width - 108, y + 56);
  ctx.textAlign = 'left';

  // Signature & Footer positioned near bottom of A5 page
  const footerY = height - 210;
  ctx.fillStyle = '#4E657E';
  ctx.font = '600 20px sans-serif';
  if (record.cashCollectedBy) {
    ctx.fillText(
      `Confirmed & Collected by: ${record.cashCollectedBy}`,
      84,
      footerY - 36
    );
  }

  const leftCenterX = (84 + 420) / 2;
  const rightCenterX = (width - 420 + (width - 84)) / 2;

  if (sigImg) {
    const maxW = 240;
    const maxH = 112;
    const scale = Math.min(maxW / sigImg.naturalWidth, maxH / sigImg.naturalHeight);
    const drawW = sigImg.naturalWidth * scale;
    const drawH = sigImg.naturalHeight * scale;
    const drawX = rightCenterX - drawW / 2;
    const drawY = footerY + 54 - drawH;
    ctx.drawImage(sigImg, drawX, drawY, drawW, drawH);
  }

  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(84, footerY + 60);
  ctx.lineTo(420, footerY + 60);
  ctx.moveTo(width - 420, footerY + 60);
  ctx.lineTo(width - 84, footerY + 60);
  ctx.stroke();

  ctx.fillStyle = '#4E657E';
  ctx.font = '600 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Receiver Signature', leftCenterX, footerY + 90);
  ctx.fillText('K9 Dairy Delights · Authorized', rightCenterX, footerY + 90);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#64748B';
  ctx.font = '500 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    'Thank you for choosing K9 Dairy Delights Wholesale Supply.',
    width / 2,
    height - 64
  );
  ctx.textAlign = 'left';

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export function buildTextMemo(record: SalesRecord): string {
  const lines = [
    'K9 DAIRY DELIGHTS — DELIVERY MEMO (A5)',
    '======================================',
    `Order ID   : #${record.orderId}`,
    `Shop Name  : ${record.customerName}${
      record.ownerName ? ` (${record.ownerName})` : ''
    }`,
    `Phone      : ${record.phone}`,
    `Address    : ${record.deliveryAddress}`,
    `Delivered  : ${formatShortDateTime(record.deliveredAt || record.createdAt)}`,
    '--------------------------------------',
    ...record.items.map(
      (i) =>
        `${i.name} x ${i.quantity} @ ${formatINR(i.unitPrice)} = ${formatINR(
          i.lineTotal
        )}${i.bulkApplied ? ' (Bulk)' : ''}`
    ),
    '--------------------------------------',
    ...(record.bulkSavings > 0
      ? [`Bulk Savings: -${formatINR(record.bulkSavings)}`]
      : []),
    `Total Cups : ${record.totalCups}`,
    `Total Paid : ${formatINR(record.totalAmount)}`,
    ...(record.cashCollectedBy
      ? [`Collected  : ${record.cashCollectedBy}`]
      : []),
    '======================================',
  ];
  return lines.join('\n');
}

export async function downloadDeliveryMemo(record: SalesRecord): Promise<void> {
  const blob = await generateDeliveryMemoBlob(record);
  if (blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `K9-A5-Memo-${record.orderId}.png`;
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
  link.download = `K9-A5-Memo-${record.orderId}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  styles?: Partial<CSSStyleDeclaration>,
  textContent?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (styles) {
    Object.assign(node.style, styles);
  }
  if (textContent !== undefined) {
    node.textContent = textContent;
  }
  return node;
}

/**
 * Opens the browser/system print dialog formatted for A5 portrait paper (148mm x 210mm).
 */
export function printDeliveryMemo(record: SalesRecord): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const existing = document.getElementById('k9-a5-print-root');
  if (existing) existing.remove();

  const root = createEl('div');
  root.id = 'k9-a5-print-root';

  const sheet = createEl('div', {
    border: '1.5px solid #cbd5e1',
    borderRadius: '10px',
    padding: '12px 14px',
    backgroundColor: '#ffffff',
    color: '#132b45',
    fontSize: '10.5pt',
    lineHeight: '1.38',
    boxSizing: 'border-box',
  });

  // Header
  const header = createEl('div', {
    backgroundColor: '#1d4b7a',
    color: '#faf5e9',
    padding: '10px 12px',
    borderRadius: '8px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '10px',
  });

  const brandRow = createEl('div', {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  });
  const logoBadge = createEl('div', {
    width: '38px',
    height: '38px',
    borderRadius: '8px',
    backgroundColor: '#feffff',
    padding: '2px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: '0',
    boxSizing: 'border-box',
  });
  const logoPrintEl = document.createElement('img');
  logoPrintEl.src = OFFICIAL_LOGO_SRC;
  logoPrintEl.alt = 'K9 Dairy Delights logo';
  Object.assign(logoPrintEl.style, {
    width: '100%',
    height: '100%',
    objectFit: 'contain',
    display: 'block',
  });
  logoBadge.appendChild(logoPrintEl);
  brandRow.appendChild(logoBadge);

  const brandBlock = createEl('div');
  brandBlock.appendChild(
    createEl(
      'div',
      { fontWeight: '800', fontSize: '14pt', letterSpacing: '-0.01em' },
      'K9 DAIRY DELIGHTS'
    )
  );
  brandBlock.appendChild(
    createEl(
      'div',
      { fontSize: '8pt', color: '#d5e0ec', fontWeight: '600', marginTop: '2px' },
      'OFFICIAL WHOLESALE DELIVERY MEMO (A5)'
    )
  );
  brandRow.appendChild(brandBlock);
  header.appendChild(brandRow);

  const statusPill = createEl(
    'div',
    {
      backgroundColor: '#dcfce7',
      color: '#166534',
      fontWeight: '800',
      fontSize: '8.5pt',
      padding: '4px 8px',
      borderRadius: '6px',
      whiteSpace: 'nowrap',
    },
    record.cashCollected ? 'PAID & DELIVERED' : 'DELIVERED'
  );
  header.appendChild(statusPill);
  sheet.appendChild(header);

  // Meta Info Box
  const metaBox = createEl('div', {
    backgroundColor: '#faf5e9',
    border: '1px solid #e5dac1',
    borderRadius: '8px',
    padding: '8px 10px',
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '6px 12px',
    marginBottom: '10px',
    fontSize: '8.5pt',
  });

  const addMetaCell = (label: string, value: string, mono = false) => {
    const cell = createEl('div');
    cell.appendChild(
      createEl(
        'div',
        { color: '#4e657e', fontSize: '7.5pt', fontWeight: '700' },
        label
      )
    );
    cell.appendChild(
      createEl(
        'div',
        {
          color: '#132b45',
          fontWeight: '700',
          fontFamily: mono ? 'monospace' : 'inherit',
          marginTop: '1px',
        },
        value
      )
    );
    metaBox.appendChild(cell);
  };

  addMetaCell('MEMO / ORDER ID', `#${record.orderId}`, true);
  addMetaCell(
    'DELIVERED ON',
    formatShortDateTime(record.deliveredAt || record.createdAt)
  );
  addMetaCell(
    'SHOP / CUSTOMER',
    record.ownerName
      ? `${record.customerName} (${record.ownerName})`
      : record.customerName
  );
  addMetaCell(
    'ADDRESS / PHONE',
    `${record.deliveryAddress || 'Aizawl'} · ${record.phone} (${
      record.paymentMode
    })`
  );
  sheet.appendChild(metaBox);

  // Items Table
  const table = createEl('table', {
    width: '100%',
    borderCollapse: 'collapse',
    marginBottom: '10px',
    fontSize: '9.5pt',
  });

  const thead = createEl('thead');
  const headRow = createEl('tr', {
    backgroundColor: '#eaf0f6',
    color: '#132b45',
  });
  const headers: Array<{ label: string; align: 'left' | 'right' }> = [
    { label: 'ITEM', align: 'left' },
    { label: 'QTY', align: 'right' },
    { label: 'RATE', align: 'right' },
    { label: 'AMOUNT', align: 'right' },
  ];
  for (const h of headers) {
    headRow.appendChild(
      createEl(
        'th',
        {
          textAlign: h.align,
          padding: '6px 8px',
          fontSize: '8pt',
          fontWeight: '800',
          borderBottom: '1.5px solid #cbd5e1',
        },
        h.label
      )
    );
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = createEl('tbody');
  for (const item of record.items || []) {
    const tr = createEl('tr');
    const nameTd = createEl('td', {
      padding: '7px 8px',
      borderBottom: '1px solid #e2e8f0',
      fontWeight: '700',
    });
    nameTd.appendChild(createEl('div', undefined, item.name));
    if (item.bulkApplied) {
      nameTd.appendChild(
        createEl(
          'div',
          { fontSize: '7.5pt', color: '#166534', fontWeight: '600' },
          '20+ Bulk Rate'
        )
      );
    }

    tr.appendChild(nameTd);
    tr.appendChild(
      createEl(
        'td',
        {
          padding: '7px 8px',
          borderBottom: '1px solid #e2e8f0',
          textAlign: 'right',
          fontWeight: '800',
          fontFamily: 'monospace',
          color: '#1d4b7a',
        },
        `${item.quantity} cups`
      )
    );
    tr.appendChild(
      createEl(
        'td',
        {
          padding: '7px 8px',
          borderBottom: '1px solid #e2e8f0',
          textAlign: 'right',
          fontFamily: 'monospace',
        },
        formatINR(item.unitPrice)
      )
    );
    tr.appendChild(
      createEl(
        'td',
        {
          padding: '7px 8px',
          borderBottom: '1px solid #e2e8f0',
          textAlign: 'right',
          fontWeight: '700',
          fontFamily: 'monospace',
        },
        formatINR(item.lineTotal)
      )
    );
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  sheet.appendChild(table);

  // Bulk Savings if any
  if (record.bulkSavings > 0) {
    const subRow = createEl('div', {
      display: 'flex',
      justifyContent: 'space-between',
      fontSize: '8.5pt',
      color: '#4e657e',
      marginBottom: '3px',
    });
    subRow.appendChild(createEl('span', undefined, 'Regular Wholesale Subtotal'));
    subRow.appendChild(
      createEl('span', { fontFamily: 'monospace' }, formatINR(record.subtotalRegular))
    );
    sheet.appendChild(subRow);

    const savRow = createEl('div', {
      display: 'flex',
      justifyContent: 'space-between',
      fontSize: '8.5pt',
      color: '#166534',
      fontWeight: '700',
      marginBottom: '8px',
    });
    savRow.appendChild(createEl('span', undefined, 'Wholesale 20+ Cup Savings'));
    savRow.appendChild(
      createEl('span', { fontFamily: 'monospace' }, `-${formatINR(record.bulkSavings)}`)
    );
    sheet.appendChild(savRow);
  }

  // Grand Total Bar
  const totalBar = createEl('div', {
    backgroundColor: '#1d4b7a',
    color: '#faf5e9',
    borderRadius: '8px',
    padding: '9px 12px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '14px',
  });
  totalBar.appendChild(
    createEl(
      'span',
      { fontWeight: '700', fontSize: '9.5pt' },
      `TOTAL (${record.totalCups} CUPS) · ${
        record.cashCollected ? 'PAID' : 'DELIVERED'
      }`
    )
  );
  totalBar.appendChild(
    createEl(
      'span',
      { fontWeight: '800', fontSize: '13pt', fontFamily: 'monospace' },
      formatINR(record.totalAmount)
    )
  );
  sheet.appendChild(totalBar);

  if (record.cashCollectedBy) {
    sheet.appendChild(
      createEl(
        'div',
        { fontSize: '8pt', color: '#4e657e', marginBottom: '14px' },
        `Confirmed & Collected by: ${record.cashCollectedBy}`
      )
    );
  }

  // Signature Footer
  const sigRow = createEl('div', {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: '24px',
    marginTop: '14px',
    fontSize: '8pt',
    color: '#4e657e',
  });

  const receiverCol = createEl('div', {
    flex: '1',
    textAlign: 'center',
  });
  receiverCol.appendChild(createEl('div', { height: '42px' }));
  receiverCol.appendChild(
    createEl(
      'div',
      {
        borderTop: '1px solid #94a3b8',
        paddingTop: '4px',
        fontWeight: '600',
        textAlign: 'center',
      },
      'Receiver Signature'
    )
  );

  const authCol = createEl('div', {
    flex: '1',
    textAlign: 'center',
  });
  const sigWrap = createEl('div', {
    height: '46px',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingBottom: '3px',
  });
  const sigImgEl = createEl('img', {
    maxHeight: '44px',
    maxWidth: '150px',
    objectFit: 'contain',
    display: 'block',
  });
  sigImgEl.src = AUTHORIZED_SIGNATURE_SRC;
  sigImgEl.alt = 'Authorized Signature';
  sigWrap.appendChild(sigImgEl);
  authCol.appendChild(sigWrap);
  authCol.appendChild(
    createEl(
      'div',
      {
        borderTop: '1px solid #94a3b8',
        paddingTop: '4px',
        fontWeight: '600',
        textAlign: 'center',
      },
      'K9 Dairy Delights · Authorized'
    )
  );

  sigRow.appendChild(receiverCol);
  sigRow.appendChild(authCol);
  sheet.appendChild(sigRow);

  sheet.appendChild(
    createEl(
      'div',
      {
        marginTop: '10px',
        textAlign: 'center',
        fontSize: '7.5pt',
        color: '#64748b',
      },
      'Thank you for choosing K9 Dairy Delights Wholesale Supply.'
    )
  );

  root.appendChild(sheet);
  document.body.appendChild(root);
  document.body.classList.add('k9-printing-a5');

  const cleanup = () => {
    document.body.classList.remove('k9-printing-a5');
    root.remove();
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup);
  setTimeout(cleanup, 60000);

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    requestAnimationFrame(() => {
      window.print();
    });
  };

  if (sigImgEl.complete) {
    triggerPrint();
  } else {
    const fallbackTimer = setTimeout(triggerPrint, 800);
    sigImgEl.onload = () => {
      clearTimeout(fallbackTimer);
      triggerPrint();
    };
    sigImgEl.onerror = () => {
      clearTimeout(fallbackTimer);
      triggerPrint();
    };
  }
}
