import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer } from 'lucide-react';
import { buildPayslipBody, PAYSLIP_CSS } from '../lib/exportUtils';

export default function PayslipModal({ ep, periodLabel, onClose }) {
  const iframeRef = useRef(null);

  useEffect(() => {
    function handleEsc(e) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  if (!ep) return null;

  const html = `<!DOCTYPE html><html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Payslip – ${ep.emp.name} – ${periodLabel}</title>
<style>${PAYSLIP_CSS}</style></head>
<body>${buildPayslipBody(ep, periodLabel)}</body></html>`;

  function handlePrint(e) {
    e.stopPropagation();
    iframeRef.current?.contentWindow?.focus();
    iframeRef.current?.contentWindow?.print();
  }

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content"
           onClick={e => e.stopPropagation()}
           style={{ maxWidth: 860, maxHeight: '94vh', height: '94vh', padding: 0, display: 'flex', flexDirection: 'column', borderRadius: 16 }}>
        {/* Toolbar */}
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
        {/* iframe */}
        <iframe ref={iframeRef} srcDoc={html}
          sandbox="allow-same-origin allow-scripts allow-modals"
          style={{ flex: 1, width: '100%', border: 'none', background: '#fff', borderRadius: '0 0 16px 16px' }}
          title={`Payslip – ${ep.emp.name}`} />
      </div>
    </div>,
    document.body
  );
}
