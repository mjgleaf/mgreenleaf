import { useEffect, useRef, useState } from 'react';
import { Modal, Button } from './index';

/**
 * Draw-to-sign pad (mouse, pen or touch). Resolves to a transparent PNG data URL.
 * The dashed guide line is CSS, so it is not baked into the saved signature.
 */
export default function SignaturePad({ title = 'Customer signature', subtitle = 'Sign below to acknowledge the load test results.', onSave, onClose }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  useEffect(() => {
    const c = canvasRef.current;
    const r = c.getBoundingClientRect();
    c.width = r.width * 2; c.height = r.height * 2;
    const ctx = c.getContext('2d');
    ctx.scale(2, 2);
    ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111827';
  }, []);

  const pos = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e) => {
    e.preventDefault();
    canvasRef.current.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    const ctx = canvasRef.current.getContext('2d');
    const p = pos(e);
    ctx.beginPath(); ctx.moveTo(p.x, p.y);
    setHasDrawn(true);
  };
  const move = (e) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current.getContext('2d');
    const p = pos(e);
    ctx.lineTo(p.x, p.y); ctx.stroke();
  };
  const up = () => { drawing.current = false; };
  const clear = () => {
    const c = canvasRef.current;
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
    setHasDrawn(false);
  };

  return (
    <Modal title={title} icon="signature" onClose={onClose}
      footer={<>
        <Button variant="ghost" onClick={clear} disabled={!hasDrawn}>Clear</Button>
        <div className="o-spacer" />
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" icon="check" disabled={!hasDrawn} onClick={() => onSave(canvasRef.current.toDataURL('image/png'))}>Save signature</Button>
      </>}>
      <p className="o-muted" style={{ marginTop: 0 }}>{subtitle}</p>
      <canvas ref={canvasRef} className="sig-pad" aria-label="Signature area"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} />
    </Modal>
  );
}
