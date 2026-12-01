import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { parseRcbcPaste } from '../lib/reviewedHistoryImport';
import './accounting.css';

export default function HistoryImportInput({ onChooseFile, onPreview, onClose }) {
  const dialog = useRef(null);
  const [text, setText] = useState(''), [error, setError] = useState('');
  useEffect(() => { const element = dialog.current; element.showModal(); return () => element.close(); }, []);
  function preview() {
    try { onPreview(parseRcbcPaste(text)); }
    catch (failure) { setError(failure.message); }
  }
  return createPortal(<dialog ref={dialog} className="accounting-dialog" aria-labelledby="history-source-title" onCancel={e => { e.preventDefault(); onClose(); }}>
    <div className="accounting-dialog-header"><div><h2 id="history-source-title">Import accounting history</h2><p>Preview and check the records before saving.</p></div><button className="accounting-icon-button" aria-label="Close import options" onClick={onClose}><X size={20}/></button></div>
    <div className="accounting-fields">
      <div><button className="accounting-button" onClick={onChooseFile}>Choose Excel workbook</button><p className="accounting-help">Reviewed Cash/G-Cash workbook or the sales/expense workbook with its RCBC tab.</p></div>
      <label>Or paste RCBC spreadsheet rows<textarea aria-label="RCBC spreadsheet rows" rows={8} value={text} onChange={e => { setText(e.target.value); setError(''); }} placeholder="Copy columns A–G, including DATE, TRANSACTION, DEBIT, CREDIT, BALANCE, REMARKS and NOTE." style={{width:'100%',resize:'vertical',fontFamily:'inherit',fontSize:12,padding:10,background:'var(--surface)',color:'var(--text-1)',border:'1px solid var(--border)',borderRadius:8}} /></label>
      <p className="accounting-help">Copy the complete RCBC history, starting with the header and first deposit. Running balances and duplicate checks must pass before records can be imported.</p>
      {error && <p className="accounting-error" role="alert">{error}</p>}
    </div><div className="accounting-dialog-actions"><button className="accounting-button" onClick={onClose}>Cancel</button><button className="accounting-button primary" disabled={!text.trim()} onClick={preview}>Preview RCBC records</button></div>
  </dialog>, document.body);
}
