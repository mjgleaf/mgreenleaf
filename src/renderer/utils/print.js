import { getElectronAPI } from './electronAPI';

// Print just one element to PDF (via the main process's printToPDF).
// The element is cloned into a body-level container and everything else is
// hidden by the `html.o-printing` print rules in screens.css, so the app page
// behind a report no longer ends up in the PDF.
export async function printElementToPDF(el, title) {
  if (!el) return { success: false, error: 'Nothing to print' };
  const host = document.createElement('div');
  host.className = 'o-print-host';
  host.appendChild(el.cloneNode(true));
  document.body.appendChild(host);
  document.documentElement.classList.add('o-printing');
  try {
    return await getElectronAPI().savePDF(title);
  } finally {
    document.documentElement.classList.remove('o-printing');
    host.remove();
  }
}

// Rasterise the first SVG chart inside `container` to a PNG and download it,
// on the current theme's card colour (v1 always used a dark background).
export function saveChartImage(container, filename) {
  const svg = container?.querySelector('.recharts-wrapper svg');
  if (!svg) return false;
  const bbox = svg.getBoundingClientRect();
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim() || '#ffffff';
  const data = new XMLSerializer().serializeToString(svg);
  const canvas = document.createElement('canvas');
  canvas.width = bbox.width * 2; canvas.height = bbox.height * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, bbox.width, bbox.height);
  const img = new Image();
  img.onload = () => {
    ctx.drawImage(img, 0, 0, bbox.width, bbox.height);
    canvas.toBlob(blob => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  };
  img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(data)));
  return true;
}

export const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').trim();
