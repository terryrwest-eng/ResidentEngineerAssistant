/**
 * Daily Reporter V3 — Project Drawing & Landmark Station Index (`StationIndexPanel.tsx`)
 *
 * Manages per-workspace verified engineering plan station spreads:
 *   - MCN Built-In Station Index toggle (118 drawing-verified locations: Marian Bear Park,
 *     tunnels/casings, 21 street segments/intersections, AV-11..15, BO-5..9, Manways #37..54,
 *     CP Test Stations CTS-30..55 & ICCP-6, all 111 Curb Ramps #229..332, and all 314 Traffic Loops)
 *   - Upload Contract Plan PDF (`page_from` .. `page_to`) -> Gemini 4 Carbon auto-indexes stations
 *   - Search & category filter across all entries (zero truncation)
 *   - Add / Edit / Override / Delete entries
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  MapPin,
  Upload,
  Plus,
  Search,
  Edit2,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  Save,
  FileSpreadsheet,
} from 'lucide-react';
import {
  stationIndexApi,
  type StationEntry,
  type StationEntryInput,
  type UploadedPlanRecord,
} from '@/lib/reIntelligenceApi';
import { authErrorMessage } from '@/lib/authClient';

const CATEGORY_OPTIONS: { value: string; label: string }[] = [
  { value: 'all', label: 'All Categories' },
  { value: 'park_tunnel', label: 'Parks, Tunnels & Casings' },
  { value: 'street_segment', label: 'Street Segments' },
  { value: 'intersection', label: 'Intersections' },
  { value: 'vault', label: 'Vaults & Blow-Offs' },
  { value: 'manway', label: 'Manways' },
  { value: 'cp_station', label: 'CP Test Stations' },
  { value: 'curb_ramp', label: 'Curb Ramps' },
  { value: 'traffic_loops', label: 'Traffic Loops' },
  { value: 'custom', label: 'Custom Entries' },
];

const CATEGORY_LABELS: Record<string, string> = {
  park_tunnel: 'Park / Tunnel',
  street_segment: 'Street Block',
  intersection: 'Intersection',
  vault: 'Vault / Blow-Off',
  manway: 'Manway',
  cp_station: 'CP Station',
  curb_ramp: 'Curb Ramps',
  traffic_loops: 'Traffic Loops',
  custom: 'Custom',
};

const EMPTY_FORM: StationEntryInput = {
  name: '',
  category: 'street_segment',
  sta_from: '',
  sta_to: '',
  brine_from: '',
  brine_to: '',
  street: '',
  cross_from: '',
  cross_to: '',
  sheets: '',
  aliases: [],
  notes: '',
};

export function StationIndexPanel() {
  const [entries, setEntries] = useState<StationEntry[]>([]);
  const [allTotal, setAllTotal] = useState(0);
  const [customCount, setCustomCount] = useState(0);
  const [mcnAvailableCount, setMcnAvailableCount] = useState(0);
  const [useMcnBuiltin, setUseMcnBuiltin] = useState(false);
  const [uploadedPlans, setUploadedPlans] = useState<UploadedPlanRecord[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Add / Edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<StationEntryInput>(EMPTY_FORM);
  const [aliasesText, setAliasesText] = useState('');
  const [savingForm, setSavingForm] = useState(false);

  // Plan PDF Upload state (Gemini 4 Carbon)
  const [planFile, setPlanFile] = useState<File | null>(null);
  const [pageFrom, setPageFrom] = useState('1');
  const [pageTo, setPageTo] = useState('');
  const [uploadingPlan, setUploadingPlan] = useState(false);
  const planInputRef = useRef<HTMLInputElement | null>(null);

  const loadEntries = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await stationIndexApi.list(searchQuery, selectedCategory);
      setEntries(res.entries || []);
      setAllTotal(res.all_total || 0);
      setCustomCount(res.custom_count || 0);
      setMcnAvailableCount(res.mcn_available_count || 0);
      setUseMcnBuiltin(Boolean(res.use_mcn_builtin));
      setUploadedPlans(res.uploaded_plans || []);
      console.debug('[StationIndexPanel] Loaded', res.entries?.length, 'station entries');
    } catch (err) {
      console.error('[StationIndexPanel] Failed to load station index:', err);
      setErrorMsg(authErrorMessage(err, 'Could not load the Station Index.'));
    } finally {
      setLoading(false);
    }
  }, [searchQuery, selectedCategory]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadEntries();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadEntries]);

  async function handleToggleMcn(nextVal: boolean) {
    setErrorMsg('');
    try {
      const res = await stationIndexApi.updateSettings(nextVal);
      setUseMcnBuiltin(Boolean(res.use_mcn_builtin));
      await loadEntries();
      setSuccessMsg(
        nextVal
          ? `Enabled ${res.mcn_available_count} Morena Conveyance North drawing-verified locations.`
          : 'Turned off Morena Conveyance North built-in locations for this workspace.',
      );
    } catch (err) {
      console.error('[StationIndexPanel] Toggle MCN failed:', err);
      setErrorMsg(authErrorMessage(err, 'Failed to update Station Index settings.'));
    }
  }

  function openAddForm() {
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setAliasesText('');
    setShowForm(true);
  }

  function openEditForm(entry: StationEntry) {
    setEditingId(entry.id);
    setFormData({
      name: entry.name || '',
      category: entry.category || 'street_segment',
      sta_from: entry.sta_from || '',
      sta_to: entry.sta_to || '',
      brine_from: entry.brine_from || '',
      brine_to: entry.brine_to || '',
      street: entry.street || '',
      cross_from: entry.cross_from || '',
      cross_to: entry.cross_to || '',
      sheets: entry.sheets || '',
      aliases: entry.aliases || [],
      notes: entry.notes || '',
    });
    setAliasesText((entry.aliases || []).join(', '));
    setShowForm(true);
  }

  async function handleSaveEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!formData.name.trim()) {
      setErrorMsg('Enter a location or structure name.');
      return;
    }
    setSavingForm(true);
    setErrorMsg('');
    try {
      const payload: StationEntryInput = {
        ...formData,
        name: formData.name.trim(),
        aliases: aliasesText
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean),
      };
      if (editingId) {
        await stationIndexApi.updateEntry(editingId, payload);
        setSuccessMsg(`Saved station entry "${payload.name}".`);
      } else {
        await stationIndexApi.createEntry(payload);
        setSuccessMsg(`Added station entry "${payload.name}".`);
      }
      setShowForm(false);
      setEditingId(null);
      await loadEntries();
    } catch (err) {
      console.error('[StationIndexPanel] Save entry failed:', err);
      setErrorMsg(authErrorMessage(err, 'Failed to save station entry.'));
    } finally {
      setSavingForm(false);
    }
  }

  async function handleDeleteEntry(entry: StationEntry) {
    setErrorMsg('');
    try {
      await stationIndexApi.deleteEntry(entry.id);
      setSuccessMsg(`Removed custom entry "${entry.name}".`);
      await loadEntries();
    } catch (err) {
      console.error('[StationIndexPanel] Delete entry failed:', err);
      setErrorMsg(authErrorMessage(err, 'Could not delete entry.'));
    }
  }

  async function handleUploadPlanPdf(e: React.FormEvent) {
    e.preventDefault();
    if (!planFile) {
      setErrorMsg('Choose a contract Plan Set PDF file first.');
      return;
    }
    setUploadingPlan(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const pFrom = Math.max(1, parseInt(pageFrom || '1', 10) || 1);
      const pTo = Math.max(0, parseInt(pageTo || '0', 10) || 0);
      const res = await stationIndexApi.uploadPlans(planFile, pFrom, pTo);
      setSuccessMsg(
        `Indexed ${res.entries_added} new station entries from ${res.filename} (${res.pages_scanned} pages read via ${res.model_used}).`,
      );
      setPlanFile(null);
      if (planInputRef.current) planInputRef.current.value = '';
      await loadEntries();
    } catch (err) {
      console.error('[StationIndexPanel] Plan PDF upload failed:', err);
      setErrorMsg(authErrorMessage(err, 'Failed to index plan PDF. Check your Gemini API key and page range.'));
    } finally {
      setUploadingPlan(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
      {/* Top Overview & MCN Built-In Switch */}
      <div className="wb-plate" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div className="wb-micro-label">
              <span>DRAWING & LANDMARK STATION INDEX</span>
              <span>{allTotal} ACTIVE LOCATIONS</span>
            </div>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--color-text-primary)', marginTop: '4px' }}>
              Automatic Plan Station Lookup for Dictation, Rewrites, and Activity Cards
            </div>
            <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
              Whenever you say or type a known park, block, intersection, vault, manway, test station, curb ramp, or loop intersection, the AI inserts the verified plan station spread automatically with zero parentheses and refuses to guess on multi-mile streets when no cross street is given.
            </p>
          </div>

          <button type="button" className="btn btn-primary btn-sm" onClick={openAddForm}>
            <Plus size={14} /> Add Station Entry
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '10px 12px',
            background: 'var(--color-bg)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={useMcnBuiltin}
              onChange={(e) => void handleToggleMcn(e.target.checked)}
            />
            <span>
              Include Morena Conveyance North Built-In Drawing Index ({mcnAvailableCount} verified sheets, ramps, loops, vaults & blocks)
            </span>
          </label>
          <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
            Custom / Uploaded: {customCount}
          </span>
        </div>
      </div>

      {/* Upload Any Project's Plan Set PDF (Gemini 4 Carbon) */}
      <form onSubmit={handleUploadPlanPdf} className="card">
        <div className="card-header">
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.95rem' }}>
            <FileSpreadsheet size={18} style={{ color: 'var(--color-accent)' }} />
            Upload Contract Plan Set PDF — Automatic Station Indexing (Gemini 4 Carbon)
          </h3>
          <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
            Working on another project? Upload civil plan sheets, curb ramp tables, or traffic loop schedules once. Gemini 4 Carbon reads every sheet and adds all stations to this workspace permanently (falls back automatically to Gemini 4 Hydrogen on Free API keys).
          </p>
        </div>
        <div className="card-body" style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end' }}>
          <div style={{ flex: '2 1 240px' }}>
            <label className="label">Plan Set PDF (.pdf)</label>
            <input
              ref={planInputRef}
              type="file"
              accept=".pdf,application/pdf"
              className="input"
              onChange={(e) => setPlanFile(e.target.files?.[0] || null)}
            />
          </div>
          <div style={{ width: '110px' }}>
            <label className="label">Start Page</label>
            <input
              type="number"
              min={1}
              className="input mono"
              value={pageFrom}
              onChange={(e) => setPageFrom(e.target.value)}
              placeholder="1"
            />
          </div>
          <div style={{ width: '120px' }}>
            <label className="label">End Page (0=All)</label>
            <input
              type="number"
              min={0}
              className="input mono"
              value={pageTo}
              onChange={(e) => setPageTo(e.target.value)}
              placeholder="All"
            />
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={uploadingPlan || !planFile}
          >
            {uploadingPlan ? <Loader2 size={15} className="spin" /> : <Upload size={15} />}
            {uploadingPlan ? 'Indexing Plan Sheets...' : 'Index Plan Stations'}
          </button>
        </div>
        {uploadedPlans.length > 0 && (
          <div style={{ padding: '0 var(--space-md) var(--space-md)', fontSize: '0.76rem', color: 'var(--color-text-tertiary)' }}>
            <strong>Previously Indexed Plan Sets:</strong>{' '}
            {uploadedPlans.map((u, idx) => (
              <span key={`${u.filename}-${idx}`}>
                {idx > 0 ? ' · ' : ''}
                {u.filename} (pages {u.pages_scanned}, +{u.entries_added} entries via {u.model_used})
              </span>
            ))}
          </div>
        )}
      </form>

      {/* Alerts */}
      {errorMsg && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', background: 'var(--color-danger-light)', border: '1px solid var(--color-danger-border)', borderRadius: 'var(--radius-sm)', color: 'var(--color-danger)', fontSize: '0.84rem' }}>
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>{errorMsg}</span>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => setErrorMsg('')} aria-label="Dismiss error">
            <X size={14} />
          </button>
        </div>
      )}

      {successMsg && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', background: 'var(--color-success-light)', border: '1px solid var(--color-success)', borderRadius: 'var(--radius-sm)', color: 'var(--color-success)', fontSize: '0.84rem' }}>
          <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>{successMsg}</span>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => setSuccessMsg('')} aria-label="Dismiss message">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Inline Add / Edit Station Entry Form */}
      {showForm && (
        <form onSubmit={handleSaveEntry} className="card" style={{ border: '2px solid var(--color-accent)' }}>
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: '0.95rem' }}>
              {editingId ? 'Edit / Override Station Entry' : 'Add Custom Station Entry'}
            </h3>
            <button type="button" className="btn btn-ghost btn-icon" onClick={() => setShowForm(false)} aria-label="Close form">
              <X size={16} />
            </button>
          </div>
          <div className="card-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 'var(--space-md)' }}>
            <div>
              <label className="label">Location or Structure Name *</label>
              <input
                className="input"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g. Marian Bear Park or Blow-Off #5"
                required
              />
            </div>
            <div>
              <label className="label">Category</label>
              <select
                className="input"
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
              >
                {CATEGORY_OPTIONS.filter((c) => c.value !== 'all').map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Primary / 48-in FM Start Station</label>
              <input
                className="input mono"
                value={formData.sta_from}
                onChange={(e) => setFormData({ ...formData, sta_from: e.target.value })}
                placeholder="Sta 381+00"
              />
            </div>
            <div>
              <label className="label">Primary / 48-in FM End Station</label>
              <input
                className="input mono"
                value={formData.sta_to}
                onChange={(e) => setFormData({ ...formData, sta_to: e.target.value })}
                placeholder="Sta 407+00 (blank if point)"
              />
            </div>
            <div>
              <label className="label">Secondary / 30-in Brine Start Sta</label>
              <input
                className="input mono"
                value={formData.brine_from}
                onChange={(e) => setFormData({ ...formData, brine_from: e.target.value })}
                placeholder="Sta 1047+00 (optional)"
              />
            </div>
            <div>
              <label className="label">Secondary / 30-in Brine End Sta</label>
              <input
                className="input mono"
                value={formData.brine_to}
                onChange={(e) => setFormData({ ...formData, brine_to: e.target.value })}
                placeholder="Sta 1073+00 (optional)"
              />
            </div>
            <div>
              <label className="label">Primary Street</label>
              <input
                className="input"
                value={formData.street}
                onChange={(e) => setFormData({ ...formData, street: e.target.value })}
                placeholder="Genesee Ave"
              />
            </div>
            <div>
              <label className="label">Plan Sheet(s)</label>
              <input
                className="input mono"
                value={formData.sheets}
                onChange={(e) => setFormData({ ...formData, sheets: e.target.value })}
                placeholder="C-37 to C-45"
              />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="label">Spoken Aliases (comma-separated words you say in dictation)</label>
              <input
                className="input"
                value={aliasesText}
                onChange={(e) => setAliasesText(e.target.value)}
                placeholder="marian bear, marian bear park, canyon park"
              />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="label">Notes / Ramp or Loop Numbers</label>
              <input
                className="input"
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                placeholder="48-inch welded steel forcemain and 30-inch brine line"
              />
            </div>
            <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingForm}>
                {savingForm ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                Save Station Entry
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Search & Category Filter Bar */}
      <div className="card">
        <div className="card-header" style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 260px' }}>
            <Search size={16} style={{ color: 'var(--color-text-tertiary)', flexShrink: 0 }} />
            <input
              type="search"
              className="input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search street, Marian Bear, AV-15, BO-5, Manway 39, CTS-42, Ramp 292, Loop, or Sta..."
            />
          </div>
          <select
            className="input"
            style={{ width: 'auto', minWidth: '190px' }}
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
          >
            {CATEGORY_OPTIONS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
            Showing {entries.length} of {allTotal}
          </span>
        </div>

        <div className="card-body" style={{ padding: 0, overflowX: 'auto' }}>
          {loading ? (
            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--color-text-tertiary)' }}>
              <Loader2 size={20} className="spin" style={{ margin: '0 auto 6px' }} />
              Loading station entries...
            </div>
          ) : entries.length === 0 ? (
            <div style={{ padding: '28px', textAlign: 'center', color: 'var(--color-text-tertiary)', fontSize: '0.875rem' }}>
              <MapPin size={28} style={{ margin: '0 auto 8px', opacity: 0.5 }} />
              <div>No station entries match this filter.</div>
              <div style={{ fontSize: '0.78rem', marginTop: '4px' }}>
                Upload a contract Plan Set PDF above, add a custom entry, or enable MCN built-ins if working on Morena Conveyance North.
              </div>
            </div>
          ) : (
            <table className="table" style={{ width: '100%', fontSize: '0.8125rem' }}>
              <thead>
                <tr>
                  <th>Location / Structure</th>
                  <th>Type</th>
                  <th>Primary / 48-in FM</th>
                  <th>Secondary / 30-in Brine</th>
                  <th>Sheets</th>
                  <th style={{ width: '88px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => {
                  const fmRange =
                    entry.sta_from && entry.sta_to && entry.sta_from !== entry.sta_to
                      ? `${entry.sta_from} to ${entry.sta_to}`
                      : entry.sta_from || '—';
                  const brineRange =
                    entry.brine_from && entry.brine_to && entry.brine_from !== entry.brine_to
                      ? `${entry.brine_from} to ${entry.brine_to}`
                      : entry.brine_from || '—';
                  return (
                    <tr key={entry.id}>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>
                          {entry.name}
                        </div>
                        {entry.notes && (
                          <div style={{ fontSize: '0.74rem', color: 'var(--color-text-tertiary)', marginTop: '2px' }}>
                            {entry.notes}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className="badge badge-draft" style={{ fontSize: '0.68rem' }}>
                          {CATEGORY_LABELS[entry.category] || entry.category}
                        </span>
                      </td>
                      <td className="mono" style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                        {fmRange}
                      </td>
                      <td className="mono" style={{ fontSize: '0.76rem', color: 'var(--color-text-secondary)' }}>
                        {brineRange}
                      </td>
                      <td className="mono" style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
                        {entry.sheets || '—'}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          onClick={() => openEditForm(entry)}
                          title={entry.builtin ? 'Override this station in your workspace' : 'Edit station entry'}
                          style={{ width: '28px', height: '28px' }}
                        >
                          <Edit2 size={13} />
                        </button>
                        {!entry.builtin && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            onClick={() => void handleDeleteEntry(entry)}
                            title="Delete custom station entry"
                            style={{ width: '28px', height: '28px', color: 'var(--color-danger)' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
