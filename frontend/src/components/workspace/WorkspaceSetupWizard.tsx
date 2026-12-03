/**
 * Daily Reporter V3 — Account & Project Workspace Defaults Setup Wizard
 *
 * Runs automatically on first account startup (`onboarding_completed === false`),
 * whenever creating a new project workspace (`mode === 'create'`), or whenever
 * launched from Settings / Workbench ("Run Defaults Wizard").
 *
 * Captures:
 *   Step 1 — Project Name, Contract #, Location, Weather ZIP, Report Format,
 *            Your Name, Initials, Role, and Resident Engineer
 *   Step 2 — Your Normal Start/End Work Times, Contractor's Normal Start/End
 *            Work Times, Prime Contractor, Lunch Deduction, and OT Threshold
 *   Step 3 — Checklist of all PMWeb Companies (with Choose All / Clear All +
 *            Add Custom), Include All PMWeb Manpower (39 LL-) & Equipment
 *            (149 LE-) toggle, and Key Streets / Work Areas
 *   Step 4 — Word Export Filename Format Builder (live preview), Local Save
 *            Folder picker, and Personal Gemini API Key + Step-by-Step Guide
 *
 * NO click-outside-to-close (West Discipline Law).
 */

import { useState, useEffect, useMemo } from 'react';
import {
  Sliders,
  FolderOpen,
  CheckCircle2,
  KeyRound,
  Plus,
  ChevronLeft,
  ChevronRight,
  X,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { settingsApi, type AppSettings, type GeminiKeyStatus } from '@/lib/settingsApi';
import { workspaceApi } from '@/lib/workspaceClient';
import { authApi, authErrorMessage, getActiveWorkspaceId } from '@/lib/authClient';
import { useAuth } from '@/lib/authContext';
import {
  isDirectoryPickerSupported,
  pickWorkspaceExportFolder,
} from '@/lib/exportFolderStore';
import { GeminiKeyGuideModal } from '@/components/settings/GeminiKeyGuideModal';

interface WorkspaceSetupWizardProps {
  isOpen: boolean;
  mode: 'onboarding' | 'create';
  canDismiss?: boolean;
  onClose: () => void;
  onCompleted: () => Promise<void> | void;
}

const FILENAME_TOKENS: Array<{ token: string; label: string }> = [
  { token: '{project}', label: 'Project Name' },
  { token: '{contract}', label: 'Contract #' },
  { token: '{initials}', label: 'Initials' },
  { token: '{inspector}', label: 'Inspector Name' },
  { token: '{MM-DD-YYYY}', label: 'MM-DD-YYYY' },
  { token: '{YYYY-MM-DD}', label: 'YYYY-MM-DD' },
  { token: '{shift}', label: 'Shift' },
];

function deriveInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'RE';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function WorkspaceSetupWizard({
  isOpen,
  mode,
  canDismiss = true,
  onClose,
  onCompleted,
}: WorkspaceSetupWizardProps) {
  const { user, refreshUser } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [loadingInit, setLoadingInit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);

  // Base loaded settings (kept so untouched fields like templates/vocabulary stay intact)
  const [baseSettings, setBaseSettings] = useState<AppSettings | null>(null);
  const [pmwebCompanies, setPmwebCompanies] = useState<string[]>([]);
  const [laborCount, setLaborCount] = useState(39);
  const [equipCount, setEquipCount] = useState(149);
  const [keyStatus, setKeyStatus] = useState<GeminiKeyStatus | null>(null);

  // Step 1 — Project & Identity
  const [projectName, setProjectName] = useState('Morena Conveyance North');
  const [projectNumber, setProjectNumber] = useState('');
  const [projectLocation, setProjectLocation] = useState('San Diego, CA');
  const [zipCode, setZipCode] = useState('92117');
  const [reportProfile, setReportProfile] = useState<'morena' | 'morena_pipelines'>('morena');
  const [inspectorName, setInspectorName] = useState('');
  const [inspectorInitials, setInspectorInitials] = useState('');
  const [inspectorRole, setInspectorRole] = useState('Resident Engineer');
  const [residentEngineer, setResidentEngineer] = useState('');
  const [isSharedWorkspace, setIsSharedWorkspace] = useState(false);

  // Step 2 — Shift Times & Prime Contractor
  const [inspectorStart, setInspectorStart] = useState('7:00 AM');
  const [inspectorStop, setInspectorStop] = useState('3:30 PM');
  const [contractorStart, setContractorStart] = useState('7:00 AM');
  const [contractorStop, setContractorStop] = useState('3:30 PM');
  const [primeContractor, setPrimeContractor] = useState('OHL NA');
  const [autoDeductLunch, setAutoDeductLunch] = useState(true);
  const [otThreshold, setOtThreshold] = useState('8.0');

  // Step 3 — PMWeb Companies, Manpower/Equipment & Key Streets
  const [selectedCompanies, setSelectedCompanies] = useState<string[]>([]);
  const [customCompanyInput, setCustomCompanyInput] = useState('');
  const [includePmwebResources, setIncludePmwebResources] = useState(true);
  const [streetsText, setStreetsText] = useState('');

  // Step 4 — Filename Format, Local Save Folder & API Key
  const [filenameFormat, setFilenameFormat] = useState('{project} - Daily-{initials}-{MM-DD-YYYY}');
  const [saveFolderLabel, setSaveFolderLabel] = useState('');
  const [pendingFolderPickAfterCreate, setPendingFolderPickAfterCreate] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setErrorMsg('');
    setLoadingInit(true);

    Promise.all([
      settingsApi.get(),
      settingsApi.getPmwebCatalog(),
      settingsApi.getKeyStatus(),
    ])
      .then(([currentSettings, catalog, gemStatus]) => {
        setBaseSettings(currentSettings);
        setPmwebCompanies(catalog.companies || []);
        setLaborCount(catalog.labor_count || 39);
        setEquipCount(catalog.equipment_count || 149);
        setKeyStatus(gemStatus);

        const defaultName = user?.name || currentSettings.default_inspector_name || '';
        const defaultInit =
          user?.initials ||
          currentSettings.inspector_initials ||
          deriveInitials(defaultName);

        if (mode === 'create') {
          setProjectName('');
          setProjectNumber('');
          setProjectLocation('San Diego, CA');
          setZipCode(currentSettings.default_zip_code || '92117');
          setReportProfile('morena');
          setInspectorName(defaultName);
          setInspectorInitials(defaultInit);
          setInspectorRole(currentSettings.inspector_role || 'Resident Engineer');
          setResidentEngineer(currentSettings.default_resident_engineer || defaultName);
          setIsSharedWorkspace(false);

          setInspectorStart(currentSettings.inspector_start_time || '7:00 AM');
          setInspectorStop(currentSettings.inspector_stop_time || '3:30 PM');
          setContractorStart(currentSettings.contractor_start_time || '7:00 AM');
          setContractorStop(currentSettings.contractor_stop_time || '3:30 PM');
          setPrimeContractor('OHL NA');
          setAutoDeductLunch(true);
          setOtThreshold('8.0');

          setSelectedCompanies(catalog.companies || []);
          setIncludePmwebResources(true);
          setStreetsText((catalog.default_key_streets || []).join(', '));
          setFilenameFormat('{project} - Daily-{initials}-{MM-DD-YYYY}');
          setSaveFolderLabel('');
        } else {
          setProjectName(
            currentSettings.default_project ||
              user?.active_workspace?.name ||
              'Morena Conveyance North',
          );
          setProjectNumber(
            currentSettings.default_project_number ||
              currentSettings.project_number ||
              user?.active_workspace?.project_number ||
              '',
          );
          setProjectLocation(
            currentSettings.default_project_location ||
              currentSettings.project_location ||
              'San Diego, CA',
          );
          setZipCode(currentSettings.default_zip_code || '92117');
          setReportProfile(
            currentSettings.report_profile === 'morena_pipelines'
              ? 'morena_pipelines'
              : 'morena',
          );
          setInspectorName(currentSettings.default_inspector_name || defaultName);
          setInspectorInitials(defaultInit);
          setInspectorRole(currentSettings.inspector_role || 'Resident Engineer');
          setResidentEngineer(currentSettings.default_resident_engineer || defaultName);
          setIsSharedWorkspace(Boolean(user?.active_workspace?.is_shared));

          setInspectorStart(
            currentSettings.inspector_start_time || currentSettings.default_start_time || '7:00 AM',
          );
          setInspectorStop(
            currentSettings.inspector_stop_time || currentSettings.default_stop_time || '3:30 PM',
          );
          setContractorStart(
            currentSettings.contractor_start_time || currentSettings.default_start_time || '7:00 AM',
          );
          setContractorStop(
            currentSettings.contractor_stop_time || currentSettings.default_stop_time || '3:30 PM',
          );
          setPrimeContractor(
            currentSettings.prime_contractor || currentSettings.default_company || 'OHL NA',
          );
          setAutoDeductLunch(currentSettings.auto_deduct_lunch !== false);
          setOtThreshold(String(currentSettings.overtime_threshold_hours ?? 8.0));

          const existingCos =
            Array.isArray(currentSettings.companies) && currentSettings.companies.length > 0
              ? currentSettings.companies
              : catalog.companies || [];
          setSelectedCompanies(existingCos);
          setIncludePmwebResources(currentSettings.include_pmweb_resources !== false);
          const streets =
            Array.isArray(currentSettings.key_streets) && currentSettings.key_streets.length > 0
              ? currentSettings.key_streets
              : catalog.default_key_streets || [];
          setStreetsText(streets.join(', '));
          setFilenameFormat(
            currentSettings.filename_format || '{project} - Daily-{initials}-{MM-DD-YYYY}',
          );
          setSaveFolderLabel(currentSettings.export_save_folder_label || '');
        }
      })
      .catch((err) => {
        console.error('[WorkspaceSetupWizard] Failed to load defaults catalog:', err);
        setErrorMsg(authErrorMessage(err, 'Could not load PMWeb catalog defaults.'));
      })
      .finally(() => setLoadingInit(false));
  }, [isOpen, mode, user]);

  const allKnownCompanies = useMemo(() => {
    return Array.from(new Set([...pmwebCompanies, ...selectedCompanies]));
  }, [pmwebCompanies, selectedCompanies]);

  const filenamePreview = useMemo(() => {
    const sampleProj = projectName.trim() || 'Morena Conveyance North';
    const sampleContract = projectNumber.trim() || 'K-21-1801';
    const sampleInit = inspectorInitials.trim() || deriveInitials(inspectorName || 'Inspector');
    const sampleInsp = inspectorName.trim() || 'Inspector';
    const raw = (filenameFormat.trim() || '{project} - Daily-{initials}-{MM-DD-YYYY}')
      .replace(/\{project\}/gi, sampleProj)
      .replace(/\{contract\}/gi, sampleContract)
      .replace(/\{initials\}/gi, sampleInit)
      .replace(/\{inspector\}/gi, sampleInsp)
      .replace(/\{MM-DD-YYYY\}/g, '12-02-2026')
      .replace(/\{YYYY-MM-DD\}/g, '2026-12-02')
      .replace(/\{shift\}/gi, 'Day');
    return raw.toLowerCase().endsWith('.docx') ? raw : `${raw}.docx`;
  }, [filenameFormat, projectName, projectNumber, inspectorInitials, inspectorName]);

  if (!isOpen) return null;

  function toggleCompany(company: string) {
    setSelectedCompanies((prev) =>
      prev.includes(company) ? prev.filter((c) => c !== company) : [...prev, company],
    );
  }

  function handleAddCustomCompany() {
    const clean = customCompanyInput.trim();
    if (!clean) return;
    if (!selectedCompanies.includes(clean)) {
      setSelectedCompanies((prev) => [...prev, clean]);
    }
    setCustomCompanyInput('');
  }

  async function handlePickFolder() {
    if (mode === 'create') {
      setPendingFolderPickAfterCreate(true);
      setSaveFolderLabel('Will prompt to choose folder as soon as workspace is created');
      return;
    }
    const wsId = getActiveWorkspaceId() || user?.active_workspace_id || '';
    if (!wsId) return;
    try {
      const picked = await pickWorkspaceExportFolder(wsId);
      if (picked) {
        setSaveFolderLabel(picked.folderName);
      }
    } catch (err) {
      setErrorMsg(authErrorMessage(err, 'Browser blocked local folder selection.'));
    }
  }

  async function handleSaveAll() {
    const cleanProj = projectName.trim();
    if (!cleanProj) {
      setStep(1);
      setErrorMsg('Enter a Project / Workspace Name in Step 1.');
      return;
    }
    if (keyStatus?.required && !keyStatus?.has_key) {
      setGuideOpen(true);
      setErrorMsg('Your deployment requires each inspector to connect a personal Gemini API key.');
      return;
    }

    setSaving(true);
    setErrorMsg('');

    const parsedStreets = streetsText
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedOt = parseFloat(otThreshold);
    const finalCompanies =
      selectedCompanies.length > 0
        ? Array.from(new Set([primeContractor.trim(), ...selectedCompanies].filter(Boolean)))
        : [primeContractor.trim() || 'OHL NA'];

    const mergedSettings: AppSettings = {
      ...(baseSettings || {
        projects: [],
        master_lists: { manpower: [], equipment: [] },
        custom_resource_codes: { labor: [], equipment: [] },
        vocabulary: {
          protected_terms: [],
          known_acronyms: [],
          preferred_terms: [],
          banned_terms: [],
        },
        user_templates: [],
      }),
      default_project: cleanProj,
      projects: Array.from(new Set([cleanProj, ...(baseSettings?.projects || [])].filter(Boolean))),
      default_project_number: projectNumber.trim(),
      project_number: projectNumber.trim(),
      default_project_location: projectLocation.trim(),
      project_location: projectLocation.trim(),
      default_zip_code: zipCode.trim(),
      report_profile: reportProfile,
      default_inspector_name: inspectorName.trim(),
      inspector_initials: inspectorInitials.trim() || deriveInitials(inspectorName),
      inspector_role: inspectorRole.trim() || 'Resident Engineer',
      default_resident_engineer: residentEngineer.trim(),
      inspector_start_time: inspectorStart.trim() || '7:00 AM',
      inspector_stop_time: inspectorStop.trim() || '3:30 PM',
      default_start_time: inspectorStart.trim() || '7:00 AM',
      default_stop_time: inspectorStop.trim() || '3:30 PM',
      contractor_start_time: contractorStart.trim() || '7:00 AM',
      contractor_stop_time: contractorStop.trim() || '3:30 PM',
      prime_contractor: primeContractor.trim() || 'OHL NA',
      default_company: primeContractor.trim() || 'OHL NA',
      auto_deduct_lunch: autoDeductLunch,
      overtime_threshold_hours: Number.isFinite(parsedOt) && parsedOt > 0 ? parsedOt : 8.0,
      companies: finalCompanies,
      include_pmweb_resources: includePmwebResources,
      key_streets: parsedStreets,
      word_filename_prefix: cleanProj,
      filename_format: filenameFormat.trim() || '{project} - Daily-{initials}-{MM-DD-YYYY}',
      export_save_folder_label: saveFolderLabel,
    };

    try {
      if (mode === 'create') {
        const created = await workspaceApi.create({
          name: cleanProj,
          project_number: projectNumber.trim(),
          prime_contractor: primeContractor.trim() || 'OHL NA',
          report_profile: reportProfile,
          is_shared: isSharedWorkspace,
          initial_settings: mergedSettings as unknown as Record<string, unknown>,
        });
        if (pendingFolderPickAfterCreate && created.workspace?.id && isDirectoryPickerSupported()) {
          try {
            const picked = await pickWorkspaceExportFolder(created.workspace.id);
            if (picked) {
              await settingsApi.update({
                ...mergedSettings,
                export_save_folder_label: picked.folderName,
              });
            }
          } catch (folderErr) {
            console.warn('[WorkspaceSetupWizard] Post-create folder pick skipped:', folderErr);
          }
        }
      } else {
        await settingsApi.update(mergedSettings);
        const wsId = getActiveWorkspaceId() || user?.active_workspace_id;
        if (wsId && (user?.active_workspace?.role === 'owner' || user?.active_workspace?.role === 'admin')) {
          await workspaceApi.update(wsId, {
            name: cleanProj,
            project_number: projectNumber.trim(),
            prime_contractor: primeContractor.trim() || 'OHL NA',
            report_profile: reportProfile,
            is_shared: isSharedWorkspace,
          });
        }
      }

      await authApi.updateProfile({
        name: inspectorName.trim() || user?.name,
        initials: inspectorInitials.trim() || deriveInitials(inspectorName || user?.name || ''),
        onboarding_completed: true,
      });
      await refreshUser();
      await onCompleted();
      onClose();
    } catch (err) {
      console.error('[WorkspaceSetupWizard] Save failed:', err);
      setErrorMsg(authErrorMessage(err, 'Failed to save workspace defaults.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="sheet-overlay" role="dialog" aria-modal="true" aria-labelledby="ws-wizard-title">
        <div className="sheet" style={{ maxWidth: '760px' }}>
          <div className="sheet-header">
            <Sliders size={18} style={{ color: 'var(--color-accent)', flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <h2 id="ws-wizard-title" className="sheet-title">
                {mode === 'create'
                  ? 'New Project Workspace & Defaults Setup'
                  : 'Project Workspace Defaults Setup'}
              </h2>
              <p className="sheet-subtitle">
                Step {step} of 4 — Configures report headers, shift hours, PMWeb companies, resources, and Word file naming
              </p>
            </div>
            {canDismiss && (
              <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
                <X size={18} />
              </button>
            )}
          </div>

          {/* 4-Step Progress Bar */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              borderBottom: '1px solid var(--color-border)',
              background: 'var(--chassis-bg)',
            }}
          >
            {[
              { n: 1, label: '01 Project & Role' },
              { n: 2, label: '02 Hours & Prime' },
              { n: 3, label: '03 PMWeb Catalog' },
              { n: 4, label: '04 Export & AI Key' },
            ].map((item) => {
              const active = step === item.n;
              const done = step > item.n;
              return (
                <button
                  key={item.n}
                  type="button"
                  onClick={() => setStep(item.n as 1 | 2 | 3 | 4)}
                  style={{
                    padding: '10px 8px',
                    border: 'none',
                    borderRight: item.n < 4 ? '1px solid var(--color-border)' : 'none',
                    borderBottom: active ? '2px solid var(--color-accent)' : '2px solid transparent',
                    background: active ? 'var(--color-surface)' : 'transparent',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.6875rem',
                    fontWeight: active ? 700 : 600,
                    color: active
                      ? 'var(--color-accent)'
                      : done
                        ? 'var(--color-text-primary)'
                        : 'var(--color-text-tertiary)',
                    cursor: 'pointer',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {errorMsg && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 12px',
                  background: 'var(--color-danger-light)',
                  border: '1px solid var(--color-danger-border)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--color-danger)',
                  fontSize: '0.8125rem',
                }}
              >
                <AlertCircle size={15} style={{ flexShrink: 0 }} />
                <span>{errorMsg}</span>
              </div>
            )}

            {loadingInit ? (
              <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-text-tertiary)' }}>
                Loading workspace catalog...
              </div>
            ) : (
              <>
                {step === 1 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <div className="doc-grid">
                      <div className="doc-field">
                        <label className="label">Project / Workspace Name *</label>
                        <input
                          className="input"
                          value={projectName}
                          onChange={(e) => setProjectName(e.target.value)}
                          placeholder="Morena Conveyance North"
                        />
                      </div>
                      <div className="doc-field">
                        <label className="label">Contract / Project Number</label>
                        <input
                          className="input mono"
                          value={projectNumber}
                          onChange={(e) => setProjectNumber(e.target.value)}
                          placeholder="K-21-1801-DBB-3"
                        />
                      </div>
                    </div>

                    <div className="doc-grid">
                      <div className="doc-field">
                        <label className="label">Project Location</label>
                        <input
                          className="input"
                          value={projectLocation}
                          onChange={(e) => setProjectLocation(e.target.value)}
                          placeholder="San Diego, CA"
                        />
                      </div>
                      <div className="doc-field">
                        <label className="label">Weather ZIP Code</label>
                        <input
                          className="input mono"
                          value={zipCode}
                          onChange={(e) => setZipCode(e.target.value)}
                          placeholder="92117"
                        />
                      </div>
                      <div className="doc-field">
                        <label className="label">Report Format Profile</label>
                        <select
                          className="select"
                          value={reportProfile}
                          onChange={(e) => setReportProfile(e.target.value as 'morena' | 'morena_pipelines')}
                        >
                          <option value="morena">Per-Activity Tables (MCN Standard)</option>
                          <option value="morena_pipelines">8-Section Progress Narrative (Pipelines)</option>
                        </select>
                      </div>
                    </div>

                    <div style={{ height: '1px', background: 'var(--color-border)' }} />

                    <div className="doc-grid">
                      <div className="doc-field">
                        <label className="label">Your Full Name (Inspector / RE)</label>
                        <input
                          className="input"
                          value={inspectorName}
                          onChange={(e) => {
                            setInspectorName(e.target.value);
                            if (!inspectorInitials) {
                              setInspectorInitials(deriveInitials(e.target.value));
                            }
                          }}
                          placeholder="Your Name"
                        />
                      </div>
                      <div className="doc-field">
                        <label className="label">Your Initials (for Word Filenames)</label>
                        <input
                          className="input mono"
                          value={inspectorInitials}
                          onChange={(e) => setInspectorInitials(e.target.value.toUpperCase())}
                          placeholder="RE"
                          maxLength={6}
                        />
                      </div>
                    </div>

                    <div className="doc-grid">
                      <div className="doc-field">
                        <label className="label">Your Role</label>
                        <select
                          className="select"
                          value={inspectorRole}
                          onChange={(e) => setInspectorRole(e.target.value)}
                        >
                          <option value="Resident Engineer">Resident Engineer</option>
                          <option value="Field Inspector">Field Inspector</option>
                          <option value="Assistant Resident Engineer">Assistant Resident Engineer</option>
                          <option value="Construction Manager">Construction Manager</option>
                        </select>
                      </div>
                      <div className="doc-field">
                        <label className="label">Resident Engineer on Record</label>
                        <input
                          className="input"
                          value={residentEngineer}
                          onChange={(e) => setResidentEngineer(e.target.value)}
                          placeholder="Resident Engineer Name"
                        />
                      </div>
                    </div>

                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '10px 12px',
                        background: 'var(--color-bg)',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-sm)',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isSharedWorkspace}
                        onChange={(e) => setIsSharedWorkspace(e.target.checked)}
                        style={{ width: '16px', height: '16px' }}
                      />
                      <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-primary)' }}>
                        <strong>Enable Shared Team Workspace</strong> — generates an 8-character Join Code so fellow inspectors on this project can collaborate.
                      </span>
                    </label>
                  </div>
                )}

                {step === 2 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div
                      style={{
                        padding: '14px',
                        background: 'var(--color-bg)',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-md)',
                      }}
                    >
                      <div className="wb-micro-label">
                        <span>YOUR NORMAL WORK HOURS (REPORT HEADER & PMWEB MAIN TAB)</span>
                      </div>
                      <div className="doc-grid" style={{ marginTop: '8px' }}>
                        <div className="doc-field">
                          <label className="label">Your Normal Start Time</label>
                          <input
                            className="input mono"
                            value={inspectorStart}
                            onChange={(e) => setInspectorStart(e.target.value)}
                            placeholder="7:00 AM"
                          />
                        </div>
                        <div className="doc-field">
                          <label className="label">Your Normal Ending Time</label>
                          <input
                            className="input mono"
                            value={inspectorStop}
                            onChange={(e) => setInspectorStop(e.target.value)}
                            placeholder="3:30 PM"
                          />
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        padding: '14px',
                        background: 'var(--color-bg)',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-md)',
                      }}
                    >
                      <div className="wb-micro-label">
                        <span>CONTRACTOR NORMAL WORK HOURS (CREW & EQUIPMENT ROWS)</span>
                      </div>
                      <div className="doc-grid" style={{ marginTop: '8px' }}>
                        <div className="doc-field">
                          <label className="label">Contractor Starting Time</label>
                          <input
                            className="input mono"
                            value={contractorStart}
                            onChange={(e) => setContractorStart(e.target.value)}
                            placeholder="7:00 AM"
                          />
                        </div>
                        <div className="doc-field">
                          <label className="label">Contractor Ending Time</label>
                          <input
                            className="input mono"
                            value={contractorStop}
                            onChange={(e) => setContractorStop(e.target.value)}
                            placeholder="3:30 PM"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="doc-grid">
                      <div className="doc-field">
                        <label className="label">Who Is the Prime Contractor?</label>
                        <input
                          className="input"
                          value={primeContractor}
                          onChange={(e) => setPrimeContractor(e.target.value)}
                          list="wizard-prime-list"
                          placeholder="OHL NA"
                        />
                        <datalist id="wizard-prime-list">
                          {pmwebCompanies.map((c) => (
                            <option key={c} value={c} />
                          ))}
                        </datalist>
                      </div>
                      <div className="doc-field">
                        <label className="label">Overtime Split Threshold (Hours)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="1"
                          className="input mono"
                          value={otThreshold}
                          onChange={(e) => setOtThreshold(e.target.value)}
                        />
                      </div>
                    </div>

                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '10px 12px',
                        background: 'var(--color-bg)',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-sm)',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={autoDeductLunch}
                        onChange={(e) => setAutoDeductLunch(e.target.checked)}
                        style={{ width: '16px', height: '16px' }}
                      />
                      <span style={{ fontSize: '0.8125rem' }}>
                        <strong>Deduct 30-Minute Lunch Automatically</strong> when computing hours from start and stop times (7:00 AM to 3:30 PM = 8.0 hrs).
                      </span>
                    </label>
                  </div>
                )}

                {step === 3 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    {/* PMWeb Manpower & Equipment Question */}
                    <div
                      style={{
                        padding: '14px',
                        background: 'var(--color-bg)',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-md)',
                      }}
                    >
                      <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                        Do you want to include all manpower ({laborCount} LL- codes) and equipment ({equipCount} LE- codes) currently used in PMWeb?
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '10px' }}>
                        <button
                          type="button"
                          onClick={() => setIncludePmwebResources(true)}
                          style={{
                            padding: '10px 12px',
                            textAlign: 'left',
                            borderRadius: 'var(--radius-sm)',
                            border: `1px solid ${includePmwebResources ? 'var(--color-accent)' : 'var(--color-border)'}`,
                            background: includePmwebResources ? 'var(--color-accent-light)' : 'var(--color-surface)',
                            cursor: 'pointer',
                          }}
                        >
                          <div style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                            Yes — Include All PMWeb Codes
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                            Pre-loads all {laborCount} labor and {equipCount} equipment codes for instant PMWeb Auto-Fill.
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setIncludePmwebResources(false)}
                          style={{
                            padding: '10px 12px',
                            textAlign: 'left',
                            borderRadius: 'var(--radius-sm)',
                            border: `1px solid ${!includePmwebResources ? 'var(--color-accent)' : 'var(--color-border)'}`,
                            background: !includePmwebResources ? 'var(--color-accent-light)' : 'var(--color-surface)',
                            cursor: 'pointer',
                          }}
                        >
                          <div style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                            No — Custom Master Lists Only
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                            Starts clean for non-PMWeb projects or custom resource lists synced later.
                          </div>
                        </button>
                      </div>
                    </div>

                    {/* Companies Checklist with Choose All */}
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                        <label className="label" style={{ margin: 0 }}>
                          Companies to Include from PMWeb ({selectedCompanies.length} of {allKnownCompanies.length} selected)
                        </label>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            type="button"
                            className="wb-chip-btn"
                            onClick={() => setSelectedCompanies([...allKnownCompanies])}
                          >
                            Choose All
                          </button>
                          <button
                            type="button"
                            className="wb-chip-btn"
                            onClick={() => setSelectedCompanies([])}
                          >
                            Clear All
                          </button>
                        </div>
                      </div>

                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                          gap: '6px',
                          maxHeight: '200px',
                          overflowY: 'auto',
                          padding: '10px',
                          background: 'var(--color-bg)',
                          border: '1px solid var(--color-border)',
                          borderRadius: 'var(--radius-sm)',
                        }}
                      >
                        {allKnownCompanies.map((company) => {
                          const checked = selectedCompanies.includes(company);
                          return (
                            <label
                              key={company}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '5px 8px',
                                fontSize: '0.78rem',
                                background: checked ? 'var(--color-surface)' : 'transparent',
                                border: `1px solid ${checked ? 'var(--color-border)' : 'transparent'}`,
                                borderRadius: 'var(--radius-sm)',
                                cursor: 'pointer',
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleCompany(company)}
                              />
                              <span className="truncate" title={company}>
                                {company}
                              </span>
                            </label>
                          );
                        })}
                      </div>

                      <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                        <input
                          className="input"
                          value={customCompanyInput}
                          onChange={(e) => setCustomCompanyInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddCustomCompany();
                            }
                          }}
                          placeholder="Add another subcontractor or consultant firm..."
                        />
                        <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddCustomCompany}>
                          <Plus size={14} /> Add Firm
                        </button>
                      </div>
                    </div>

                    {/* Key Streets */}
                    <div>
                      <label className="label">Key Project Streets & Work Areas (comma-separated)</label>
                      <textarea
                        className="textarea"
                        value={streetsText}
                        onChange={(e) => setStreetsText(e.target.value)}
                        rows={2}
                        placeholder="Rose Canyon, Genesee, Nobel, Morena, Town Centre..."
                      />
                    </div>
                  </div>
                )}

                {step === 4 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    {/* Filename Format */}
                    <div
                      style={{
                        padding: '14px',
                        background: 'var(--color-bg)',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-md)',
                      }}
                    >
                      <label className="label">Completed Word (.docx) Filename Format</label>
                      <input
                        className="input mono"
                        value={filenameFormat}
                        onChange={(e) => setFilenameFormat(e.target.value)}
                        placeholder="{project} - Daily-{initials}-{MM-DD-YYYY}"
                      />
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '8px' }}>
                        {FILENAME_TOKENS.map((t) => (
                          <button
                            key={t.token}
                            type="button"
                            className="wb-chip-btn"
                            onClick={() => setFilenameFormat((cur) => `${cur}${t.token}`)}
                            title={`Insert ${t.label}`}
                          >
                            + {t.token}
                          </button>
                        ))}
                      </div>
                      <div style={{ marginTop: '10px', fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                        Live Preview:{' '}
                        <strong className="mono" style={{ color: 'var(--color-text-primary)' }}>
                          {filenamePreview}
                        </strong>
                      </div>
                    </div>

                    {/* Local Save Folder */}
                    <div
                      style={{
                        padding: '14px',
                        background: 'var(--color-bg)',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-md)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ flex: '1 1 260px' }}>
                        <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                          Local Folder for Completed Reports
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                          {saveFolderLabel
                            ? `Selected Folder: ${saveFolderLabel}`
                            : isDirectoryPickerSupported()
                              ? 'Choose a folder on this computer so Export Word saves directly there without asking each time.'
                              : 'Browser prompts where to save each exported Word document.'}
                        </div>
                      </div>
                      {isDirectoryPickerSupported() && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={handlePickFolder}>
                          <FolderOpen size={15} />
                          {saveFolderLabel ? 'Change Folder' : 'Choose Save Folder'}
                        </button>
                      )}
                    </div>

                    {/* Gemini API Key */}
                    <div
                      style={{
                        padding: '14px',
                        background: keyStatus?.has_key ? 'var(--color-success-light)' : 'var(--color-warning-light)',
                        border: `1px solid ${keyStatus?.has_key ? 'var(--color-success-border)' : 'var(--color-warning-border)'}`,
                        borderRadius: 'var(--radius-md)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ flex: '1 1 260px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span className={`wb-led ${keyStatus?.has_key ? 'is-ok' : 'is-warn'}`} />
                          <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                            {keyStatus?.has_key
                              ? 'Gemini AI Key Configured & Ready'
                              : 'Connect Your Gemini API Key'}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginTop: '3px' }}>
                          Stored encrypted on the server so clearing browser cache or history never removes your key.
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setGuideOpen(true)}
                      >
                        <KeyRound size={14} />
                        {keyStatus?.has_key ? 'Manage / Test Key' : 'Step-by-Step Key Guide'}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="sheet-footer" style={{ justifyContent: 'space-between' }}>
            <div>
              {step > 1 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3 | 4)}
                  disabled={saving}
                >
                  <ChevronLeft size={16} /> Previous
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              {canDismiss && (
                <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
                  Cancel
                </button>
              )}
              {step < 4 ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3 | 4)}
                >
                  Next Step <ChevronRight size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSaveAll}
                  disabled={saving}
                >
                  {saving ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />}
                  {mode === 'create' ? 'Create Workspace & Save Defaults' : 'Save Workspace Defaults'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <GeminiKeyGuideModal
        isOpen={guideOpen}
        onClose={() => setGuideOpen(false)}
        onSaved={() => {
          settingsApi
            .getKeyStatus()
            .then((s) => setKeyStatus(s))
            .catch((err) => console.warn('[WorkspaceSetupWizard] Key status refresh failed:', err));
        }}
      />
    </>
  );
}
