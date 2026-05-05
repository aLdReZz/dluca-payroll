import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer } from 'lucide-react';
import { buildPayslipBody, PAYSLIP_CSS } from '../lib/exportUtils';

const MOBILE_CSS = `
body { padding: 14px 10px !important; font-size: 10px !important; }
.co-name { font-size: 17px !important; }
.co-addr { font-size: 9px !important; line-height: 1.4 !important; }
.ps-title { font-size: 14px !important; padding: 7px 0 !important; margin-bottom: 12px !important; }
.ei { grid-template-columns: 1fr !important; gap: 3px 0 !important; }
.ei-lbl { font-size: 10px !important; min-width: 95px !important; }
.ei-val { font-size: 10px !important; }
.sum-big { font-size: 22px !important; }
.sum-sub { font-size: 9px !important; }
.ed-wrap { grid-template-columns: 1fr !important; gap: 10px !important; }
.ed-row { font-size: 10px !important; padding: 4px 10px !important; }
.ed-tot { font-size: 11px !important; padding: 5px 10px !important; }
.net-lbl { font-size: 14px !important; }
.net-val { font-size: 20px !important; }
.net-box { padding: 10px 14px !important; margin-bottom: 14px !important; }
.hdr { margin-bottom: 14px !important; }
.box-hdr { font-size: 9px !important; padding: 4px 10px !important; }
`;

export default function PayslipModal({ ep, periodLabel, onClose }) {
  const iframeRef = useRef(null);
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;

  useEffect(() => {
    function handleEsc(e) {
      if (e.key === 'Escape') onClose();
    }
    function handleMessage(e) {
      if (e.data === 'payslip-esc') onClose();
    }
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('message', handleMessage);
    return () => {
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('message', handleMessage);
    };
  }, [onClose]);

  if (!ep) return null;

  const scaleCSS = isMobile
    ? MOBILE_CSS
    : 'body { transform: scale(0.68); transform-origin: top center; padding: 24px 40px; }';

  const html = `<!DOCTYPE html><html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Payslip – ${ep.emp.name} – ${periodLabel}</title>
<style>${PAYSLIP_CSS}
${scaleCSS}
</style></head>
<body>${buildPayslipBody(ep, periodLabel)}
<script>document.addEventListener('keydown',function(e){if(e.key==='Escape')parent.postMessage('payslip-esc','*')});</script>
</body></html>`;

  function handlePrint(e) {
    e.stopPropagation();
    iframeRef.current?.contentWindow?.focus();
    iframeRef.current?.contentWindow?.print();
  }

  const toolbar = (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', borderBottom: '1px solid var(--glass-border)', flexShrink: 0 }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-1)' }}>{ep.emp.name}</div>
        <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{periodLabel}</div>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button onClick={handlePrint} className="btn btn-ghost btn-sm" style={{ gap: 6 }}>
          <Printer size={14} /> Print
        </button>
        <button onClick={e => { e.stopPropagation(); onClose(); }} className="btn btn-ghost btn-sm" style={{ padding: '4px 8px' }}>
          <X size={16} />
        </button>
      </div>
    </div>
  );

  const iframeEl = (
    <iframe ref={iframeRef} srcDoc={html}
      sandbox="allow-same-origin allow-scripts allow-modals"
      style={{ flex: 1, width: '100%', border: 'none', background: '#fff', borderRadius: isMobile ? 0 : '0 0 16px 16px' }}
      title={`Payslip – ${ep.emp.name}`} />
  );

  // Mobile: fullscreen
  if (isMobile) {
    return createPortal(
      <div style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'var(--bg-2)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {toolbar}
        {iframeEl}
      </div>,
      document.body
    );
  }

  // Desktop: centered modal
  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content"
           onClick={e => e.stopPropagation()}
           style={{ maxWidth: 620, maxHeight: '82vh', height: '82vh', padding: 0, display: 'flex', flexDirection: 'column', borderRadius: 16 }}>
        {toolbar}
        {iframeEl}
      </div>
    </div>,
    document.body
  );
}
