import { useEffect, useRef, useState, useMemo, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer } from 'lucide-react';
import { buildPayslipBody, PAYSLIP_CSS } from '../lib/exportUtils';
import { getEmployeeDisplayName } from '../lib/utils';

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

const DESKTOP_SCALE = 0.78;

export default function PayslipModal({ ep, periodLabel, onClose }) {
  const iframeRef = useRef(null);
  const [iframeH, setIframeH] = useState(0);
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;

  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    function handleEsc(e) {
      if (e.key === 'Escape') onCloseRef.current();
    }
    function handleMessage(e) {
      if (e.data === 'payslip-esc') onCloseRef.current();
      if (typeof e.data === 'string' && e.data.startsWith('payslip-h:')) {
        setIframeH(parseInt(e.data.slice(10), 10) || 0);
      }
    }
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('message', handleMessage);
    return () => {
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('message', handleMessage);
    };
  }, []);

  const scaleCSS = isMobile
    ? MOBILE_CSS
    : `body { transform: scale(${DESKTOP_SCALE}); transform-origin: top center; padding: 24px 40px; }`;

  const html = useMemo(() => ep ? `<!DOCTYPE html><html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Payslip – ${getEmployeeDisplayName(ep.emp)} – ${periodLabel}</title>
<style>${PAYSLIP_CSS}
${scaleCSS}
</style></head>
<body>${buildPayslipBody(ep, periodLabel)}
<script>
document.addEventListener('keydown',function(e){if(e.key==='Escape')parent.postMessage('payslip-esc','*')});
function rh(){parent.postMessage('payslip-h:'+document.body.scrollHeight,'*')}
window.addEventListener('load',rh);
window.addEventListener('resize',rh);
</script>
</body></html>` : '', [ep, periodLabel, scaleCSS]);

  if (!ep) return null;

  function handlePrint(e) {
    e.stopPropagation();
    iframeRef.current?.contentWindow?.focus();
    iframeRef.current?.contentWindow?.print();
  }

  const toolbar = (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', borderBottom: '1px solid var(--glass-border)', flexShrink: 0 }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-1)' }}>{getEmployeeDisplayName(ep.emp)}</div>
        <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{periodLabel}</div>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button onClick={handlePrint} className="btn btn-ghost btn-sm" style={{ gap: 6 }}>
          <Printer size={14} /> Print
        </button>
        <button onClick={e => { e.stopPropagation(); onCloseRef.current(); }} className="btn btn-ghost btn-sm" style={{ padding: '4px 8px' }}>
          <X size={16} />
        </button>
      </div>
    </div>
  );

  const iframeStyle = isMobile
    ? { flex: 1, width: '100%', border: 'none', background: '#fff' }
    : iframeH > 0
      ? { width: '100%', height: Math.ceil(iframeH * DESKTOP_SCALE), border: 'none', background: '#fff', borderRadius: '0 0 16px 16px', overflow: 'hidden' }
      : { width: '100%', height: 600, border: 'none', background: '#fff', borderRadius: '0 0 16px 16px', overflow: 'hidden' };

  const iframeEl = (
    <iframe ref={iframeRef} srcDoc={html}
      sandbox="allow-same-origin allow-scripts allow-modals"
      style={iframeStyle}
      title={`Payslip – ${getEmployeeDisplayName(ep.emp)}`} />
  );

  if (isMobile) {
    return createPortal(
      <div style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'var(--bg-2)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {toolbar}
        {iframeEl}
      </div>,
      document.body
    );
  }

  return createPortal(
    <div className="modal-overlay" style={{ zIndex: 2100 }} onClick={() => onCloseRef.current()}>
      <div className="modal-content"
           onClick={e => e.stopPropagation()}
           style={{ maxWidth: 710, maxHeight: '85vh', height: iframeH > 0 ? 'auto' : undefined, padding: 0, display: 'flex', flexDirection: 'column', borderRadius: 16 }}>
        {toolbar}
        {iframeEl}
      </div>
    </div>,
    document.body
  );
}
