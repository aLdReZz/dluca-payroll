import React, { useState, useRef, useEffect } from 'react';
import { Download, Upload, CheckCircle, XCircle, AlertTriangle, Cloud, Trash2, RefreshCw, HardDrive } from 'lucide-react';
import { useUserRole } from '../context/UserRoleContext';
import { exportBackup, exportBackupPerSection, importBackup, saveBackupToCloud, listCloudBackups, restoreFromCloudBackup, deleteCloudBackup } from '../lib/backupService';
import { logAction } from '../lib/auditService';
import { useAuth } from '../context/AuthContext';
import { format } from 'date-fns';

export default function BackupRestore() {
  const { isOwner } = useUserRole();
  const { user } = useAuth();
  const fileRef = useRef(null);

  const [exporting, setExporting] = useState(false);
  const [exportingSplit, setExportingSplit] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(null);
  const [toast, setToast] = useState(null);
  const [confirmModal, setConfirmModal] = useState(null); // 'file' | 'cloud' | { type: 'delete', id }
  const [pendingFile, setPendingFile] = useState(null);
  const [pendingCloudId, setPendingCloudId] = useState(null);

  // Cloud backup state
  const [cloudSaving, setCloudSaving] = useState(false);
  const [cloudBackups, setCloudBackups] = useState([]);
  const [cloudLoading, setCloudLoading] = useState(true);

  const showToast = (msg, type) => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const loadCloudList = async () => {
    setCloudLoading(true);
    try {
      const list = await listCloudBackups();
      setCloudBackups(list);
    } catch (e) {
      console.error('[Backup] Failed to load cloud backup list:', e);
      showToast(`Couldn't load cloud backups: ${e.message}`, 'error');
    } finally {
      setCloudLoading(false);
    }
  };

  useEffect(() => { loadCloudList(); }, []);

  if (!isOwner) return null;

  // ─── Local Download ──────────────────────────────────────────
  const handleExport = async () => {
    setExporting(true);
    try {
      const result = await exportBackup();
      showToast(result.errors.length > 0
        ? 'Backup downloaded (some data was skipped)'
        : 'Backup downloaded successfully!', 'success');
      if (user) logAction(user.uid, user.email, user.displayName, 'backup_export', '', {});
    } catch (e) {
      showToast(`Backup failed: ${e.message}`, 'error');
    } finally {
      setExporting(false);
    }
  };

  // ─── Per-Section Download (one file per page) ────────────────
  const handleExportPerSection = async () => {
    setExportingSplit(true);
    try {
      const result = await exportBackupPerSection();
      showToast(`Downloaded ${result.files} section file${result.files === 1 ? '' : 's'}!`, 'success');
      if (user) logAction(user.uid, user.email, user.displayName, 'backup_export', '', { mode: 'per-section', files: result.files });
    } catch (e) {
      showToast(`Backup failed: ${e.message}`, 'error');
    } finally {
      setExportingSplit(false);
    }
  };

  // ─── Local Restore ──────────────────────────────────────────
  const handleFileSelect = (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setPendingFile(files);
    setConfirmModal('file');
    e.target.value = '';
  };

  const handleRestoreFromFile = async () => {
    if (!pendingFile) return;
    setConfirmModal(null);
    setImporting(true);
    setProgress(null);
    try {
      const result = await importBackup(pendingFile, (current, total, key) => {
        setProgress({ current, total, key });
      });
      showToast(result.errors.length > 0
        ? `Restored ${result.restored}/${result.total} collections (some failed)`
        : `Restored all ${result.total} collections! Reload to see changes.`, 'success');
      if (user) logAction(user.uid, user.email, user.displayName, 'backup_restore', '', { source: 'file', restored: result.restored });
    } catch (e) {
      showToast(`Restore failed: ${e.message}`, 'error');
    } finally {
      setImporting(false);
      setProgress(null);
      setPendingFile(null);
    }
  };

  // ─── Cloud Save ──────────────────────────────────────────────
  const handleCloudSave = async () => {
    setCloudSaving(true);
    try {
      const result = await saveBackupToCloud();
      const errMsg = result.errors.length > 0
        ? ` (${result.errors.length} collections skipped)`
        : '';
      showToast(`Backup saved to cloud! (${result.sizeKB} KB)${errMsg}`, 'success');
      if (user) logAction(user.uid, user.email, user.displayName, 'backup_cloud_save', '', { backupId: result.backupId });
      loadCloudList();
    } catch (e) {
      console.error('[Backup] Cloud save failed:', e);
      showToast(`Cloud backup failed: ${e.message}`, 'error');
    } finally {
      setCloudSaving(false);
    }
  };

  // ─── Cloud Restore ──────────────────────────────────────────
  const handleCloudRestore = async () => {
    if (!pendingCloudId) return;
    setConfirmModal(null);
    setImporting(true);
    setProgress(null);
    try {
      const result = await restoreFromCloudBackup(pendingCloudId, (current, total, key) => {
        setProgress({ current, total, key });
      });
      showToast(result.errors.length > 0
        ? `Restored ${result.restored}/${result.total} collections (some failed)`
        : `Restored all ${result.total} collections! Reload to see changes.`, 'success');
      if (user) logAction(user.uid, user.email, user.displayName, 'backup_restore', '', { source: 'cloud', backupId: pendingCloudId, restored: result.restored });
    } catch (e) {
      showToast(`Restore failed: ${e.message}`, 'error');
    } finally {
      setImporting(false);
      setProgress(null);
      setPendingCloudId(null);
    }
  };

  // ─── Cloud Delete ──────────────────────────────────────────
  const handleCloudDelete = async () => {
    if (!pendingCloudId) return;
    setConfirmModal(null);
    try {
      await deleteCloudBackup(pendingCloudId);
      showToast('Backup deleted', 'success');
      if (user) logAction(user.uid, user.email, user.displayName, 'backup_cloud_delete', '', { backupId: pendingCloudId });
      loadCloudList();
    } catch (e) {
      showToast(`Delete failed: ${e.message}`, 'error');
    } finally {
      setPendingCloudId(null);
    }
  };

  const formatDate = (iso) => {
    try {
      return format(new Date(iso), 'MMM d, yyyy h:mm a');
    } catch {
      return iso;
    }
  };

  return (
    <div>
      {toast && (
        <div className="fade-in" style={{
          position: 'fixed', top: 20, right: 20, zIndex: 9999,
          background: toast.type === 'success' ? 'var(--green-light)' : 'var(--red-light)',
          border: `1px solid ${toast.type === 'success' ? 'var(--green)' : 'var(--red)'}`,
          color: toast.type === 'success' ? 'var(--green)' : 'var(--red)',
          padding: '12px 20px', borderRadius: 'var(--radius)', fontSize: 13, fontWeight: 600,
          display: 'flex', alignItems: 'center', gap: 8, boxShadow: 'var(--shadow-lg)',
        }}>
          {toast.type === 'success' ? <CheckCircle size={16} /> : <XCircle size={16} />}
          {toast.msg}
        </div>
      )}

      <div className="page-header">
        <div>
          <div className="page-title">Data Backup</div>
          <div className="page-subtitle">Save & restore your restaurant data</div>
        </div>
      </div>

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 560 }}>

        {/* ═══ Cloud Backup ═══ */}
        <div style={{
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)', padding: 24,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <div style={{
              width: 40, height: 40, borderRadius: 10,
              background: 'var(--accent-light)', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Cloud size={20} color="var(--accent)" />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-1)' }}>Cloud Backup</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>Saved to Firebase — accessible from any device</div>
            </div>
            <button
              onClick={handleCloudSave}
              disabled={cloudSaving}
              style={{
                display: 'flex', alignItems: 'center', gap: 6,
                background: 'var(--accent)', color: '#fff', border: 'none',
                borderRadius: 'var(--radius)', padding: '8px 16px',
                fontSize: 12, fontWeight: 700, cursor: cloudSaving ? 'not-allowed' : 'pointer',
                opacity: cloudSaving ? 0.6 : 1, flexShrink: 0,
              }}
            >
              <Cloud size={14} />
              {cloudSaving ? 'Saving…' : 'Save Now'}
            </button>
          </div>

          {/* Cloud backup list */}
          <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Previous Backups
              </span>
              <button onClick={loadCloudList} style={{
                background: 'none', border: 'none', color: 'var(--text-3)', cursor: 'pointer',
                display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, padding: 2,
              }}>
                <RefreshCw size={12} /> Refresh
              </button>
            </div>

            {cloudLoading ? (
              <div className="skeleton" style={{ height: 48, borderRadius: 'var(--radius-sm)' }} />
            ) : cloudBackups.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-3)', padding: '12px 0', textAlign: 'center' }}>
                No cloud backups yet. Click "Save Now" to create one.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {cloudBackups.map(b => (
                  <div key={b.id} style={{
                    display: 'flex', alignItems: 'center', gap: 10,
                    background: 'var(--surface-2)', borderRadius: 'var(--radius-sm)',
                    padding: '10px 12px',
                  }}>
                    <HardDrive size={14} color="var(--text-3)" />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>
                        {formatDate(b.createdAt)}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--text-3)' }}>
                        {b.sizeKB} KB{b.sectionCount ? ` · ${b.sectionCount} sections` : ''}
                      </div>
                    </div>
                    <button
                      onClick={() => { setPendingCloudId(b.id); setConfirmModal('cloud'); }}
                      disabled={importing}
                      style={{
                        padding: '5px 10px', borderRadius: 6,
                        border: '1px solid var(--border)', background: 'var(--surface)',
                        color: 'var(--text-2)', fontSize: 11, fontWeight: 600, cursor: 'pointer',
                      }}
                    >
                      Restore
                    </button>
                    <button
                      onClick={() => { setPendingCloudId(b.id); setConfirmModal('delete'); }}
                      style={{
                        padding: '5px 8px', borderRadius: 6,
                        border: 'none', background: 'transparent',
                        color: 'var(--text-3)', cursor: 'pointer',
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {importing && progress && (
            <div style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-2)', marginBottom: 6 }}>
                <span>Restoring {progress.key}…</span>
                <span>{progress.current}/{progress.total}</span>
              </div>
              <div style={{ height: 4, background: 'var(--surface-2)', borderRadius: 2, overflow: 'hidden' }}>
                <div style={{
                  height: '100%', background: 'var(--accent)', borderRadius: 2,
                  width: `${(progress.current / progress.total) * 100}%`,
                  transition: 'width 0.3s',
                }} />
              </div>
            </div>
          )}
        </div>

        {/* ═══ Local Download ═══ */}
        <div style={{
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)', padding: 24,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <div style={{
              width: 40, height: 40, borderRadius: 10,
              background: 'rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Download size={20} color="var(--text-2)" />
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-1)' }}>Download to Computer</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>Save JSON file(s) to your device</div>
            </div>
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-3)', lineHeight: 1.6, margin: '0 0 16px' }}>
            <strong style={{ color: 'var(--text-2)' }}>One file</strong> keeps everything together. <strong style={{ color: 'var(--text-2)' }}>Separate files</strong> saves a file per section (Sales, Attendance, Pricelist…) — your browser may ask to allow multiple downloads.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              onClick={handleExport}
              disabled={exporting || exportingSplit}
              style={{
                display: 'flex', alignItems: 'center', gap: 8,
                background: 'var(--surface-2)', color: 'var(--text-1)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)', padding: '10px 20px',
                fontSize: 13, fontWeight: 700, cursor: exporting ? 'not-allowed' : 'pointer',
                opacity: exporting ? 0.6 : 1, transition: 'opacity 0.2s',
              }}
            >
              <Download size={15} />
              {exporting ? 'Preparing…' : 'Download (one file)'}
            </button>
            <button
              onClick={handleExportPerSection}
              disabled={exporting || exportingSplit}
              style={{
                display: 'flex', alignItems: 'center', gap: 8,
                background: 'var(--surface-2)', color: 'var(--text-1)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)', padding: '10px 20px',
                fontSize: 13, fontWeight: 700, cursor: exportingSplit ? 'not-allowed' : 'pointer',
                opacity: exportingSplit ? 0.6 : 1, transition: 'opacity 0.2s',
              }}
            >
              <Download size={15} />
              {exportingSplit ? 'Preparing…' : 'Download (separate files)'}
            </button>
          </div>
        </div>

        {/* ═══ Restore from File ═══ */}
        <div style={{
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)', padding: 24,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <div style={{
              width: 40, height: 40, borderRadius: 10,
              background: 'rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Upload size={20} color="var(--text-2)" />
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-1)' }}>Restore from File</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>Import one or more backup JSON files</div>
            </div>
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-3)', lineHeight: 1.6, margin: '0 0 16px' }}>
            You can select <strong style={{ color: 'var(--text-2)' }}>multiple section files</strong> at once. Each restored section will <strong style={{ color: 'var(--red)' }}>overwrite the current data</strong> for that section.
          </p>
          <button
            onClick={() => fileRef.current?.click()}
            disabled={importing}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              background: 'var(--surface-2)', color: 'var(--text-1)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)', padding: '10px 20px',
              fontSize: 13, fontWeight: 700, cursor: importing ? 'not-allowed' : 'pointer',
              opacity: importing ? 0.6 : 1, transition: 'opacity 0.2s',
            }}
          >
            <Upload size={15} />
            {importing ? 'Restoring…' : 'Choose Backup File(s)'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            multiple
            style={{ display: 'none' }}
            onChange={handleFileSelect}
          />
        </div>
      </div>

      {/* ═══ Confirm Modals ═══ */}
      {confirmModal === 'file' && (
        <div className="modal-overlay" onClick={() => { setConfirmModal(null); setPendingFile(null); }}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 400 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div style={{ width: 44, height: 44, borderRadius: 10, background: 'rgba(239,68,68,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <AlertTriangle size={22} color="var(--red)" />
              </div>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>Restore from File?</div>
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                  {pendingFile && (pendingFile.length === 1
                    ? pendingFile[0].name
                    : `${pendingFile.length} files selected`)}
                </div>
              </div>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: 1.6, margin: '0 0 20px' }}>
              This will <strong style={{ color: 'var(--red)' }}>overwrite current data</strong> for every section found in the selected file(s).
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button onClick={() => { setConfirmModal(null); setPendingFile(null); }} style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-2)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
              <button onClick={handleRestoreFromFile} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: 'var(--red)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Yes, Restore</button>
            </div>
          </div>
        </div>
      )}

      {confirmModal === 'cloud' && (
        <div className="modal-overlay" onClick={() => { setConfirmModal(null); setPendingCloudId(null); }}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 400 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div style={{ width: 44, height: 44, borderRadius: 10, background: 'rgba(239,68,68,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <AlertTriangle size={22} color="var(--red)" />
              </div>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>Restore from Cloud?</div>
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{pendingCloudId && formatDate(pendingCloudId.replace(/-/g, ':').replace('T', ' '))}</div>
              </div>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: 1.6, margin: '0 0 20px' }}>
              This will <strong style={{ color: 'var(--red)' }}>overwrite all current data</strong> with this cloud backup.
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button onClick={() => { setConfirmModal(null); setPendingCloudId(null); }} style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-2)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
              <button onClick={handleCloudRestore} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: 'var(--red)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Yes, Restore</button>
            </div>
          </div>
        </div>
      )}

      {confirmModal === 'delete' && (
        <div className="modal-overlay" onClick={() => { setConfirmModal(null); setPendingCloudId(null); }}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 380 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-1)', marginBottom: 12 }}>Delete this backup?</div>
            <p style={{ fontSize: 12, color: 'var(--text-3)', margin: '0 0 20px' }}>This cannot be undone.</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button onClick={() => { setConfirmModal(null); setPendingCloudId(null); }} style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-2)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
              <button onClick={handleCloudDelete} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: 'var(--red)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
