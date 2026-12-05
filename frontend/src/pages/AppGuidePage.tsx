/**
 * Daily Reporter V3 — App Map & Field User Guide (`/guide`)
 *
 * Complete, plain-English reference map of every screen, button, dictation mode,
 * AI tool, day-copy method, submission step, and PMWeb Chrome Extension control.
 */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Compass,
  KeyRound,
  Mic,
  Sparkles,
  CopyPlus,
  Send,
  Puzzle,
  MapPin,
  ArrowRight,
} from 'lucide-react';

interface SectionDef {
  id: string;
  title: string;
  icon: React.ReactNode;
}

const GUIDE_SECTIONS: SectionDef[] = [
  { id: 'sec-map', title: '1. App Map — Where Everything Lives', icon: <Compass size={15} /> },
  { id: 'sec-setup', title: '2. First Open, API Key & Defaults Wizard', icon: <KeyRound size={15} /> },
  { id: 'sec-dictate', title: '3. Every Way Dictation Can Run (5 Modes)', icon: <Mic size={15} /> },
  { id: 'sec-ai', title: '4. How to Use Every AI Tool & Station Index', icon: <Sparkles size={15} /> },
  { id: 'sec-copy', title: '5. Copying One Day Over to Another Day', icon: <CopyPlus size={15} /> },
  { id: 'sec-submit', title: '6. Saving, Auditing, Exporting & Submitting', icon: <Send size={15} /> },
  { id: 'sec-pmweb', title: '7. PMWeb Chrome Extension Setup & Controls', icon: <Puzzle size={15} /> },
];

export function AppGuidePage() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState('');

  function jumpTo(id: string) {
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const q = filter.trim().toLowerCase();
  function matches(text: string): boolean {
    if (!q) return true;
    return text.toLowerCase().includes(q);
  }

  return (
    <div className="doc" style={{ maxWidth: '1040px' }}>
      <header className="doc-masthead">
        <div className="doc-header" style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div
              className="mono"
              style={{
                fontSize: '0.6875rem',
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: 'var(--color-accent)',
                marginBottom: '6px',
              }}
            >
              OPERATOR MANUAL // DR-03 WORKBENCH
            </div>
            <h1 className="doc-title" style={{ fontSize: '1.9rem' }}>
              App Map & Step-by-Step Field Guide
            </h1>
            <p style={{ margin: '6px 0 0', fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
              Exact screen locations, button names, and steps from first sign-in through PMWeb submission.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/tools?tab=stations')}>
              <MapPin size={14} /> Open Station Index
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/report/new')}>
              Start a Report <ArrowRight size={14} />
            </button>
          </div>
        </div>

        {/* Quick Section Jump Buttons + Filter */}
        <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <input
            type="search"
            className="input"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter guide by keyword (e.g. API key, dictate, copy day, Kleinfelder, Sunday night, attach photos)..."
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {GUIDE_SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: '0.75rem' }}
                onClick={() => jumpTo(s.id)}
              >
                {s.icon} {s.title}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* =====================================================================
          SECTION 1: APP MAP
         ===================================================================== */}
      {matches('app map where everything lives left rail chassis three panes mobile bottom bar command deck report log backfill tasks email specs calculators extension settings') && (
        <section id="sec-map" className="doc-section">
          <div className="doc-section-head">
            <span className="doc-section-label">1. App Map — Where Every Screen & Button Lives</span>
            <span className="doc-section-rule" />
          </div>

          <div className="wb-plate" style={{ marginBottom: '14px', fontSize: '0.84rem', lineHeight: 1.55 }}>
            <strong>Screen Layout (Desktop vs. Phone):</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: '20px' }}>
              <li>
                <strong>Left Rail (Desktop):</strong> Holds your <strong>Active Workspace</strong> switcher (`+ New`, `Team`, `Join`), the orange <strong>03 New Daily Report</strong> button, numbered modules `01` through `13`, the <strong>SERVER LINK</strong> and <strong>GEMINI AI KEY</strong> status lights, and the <strong>Day Stone / Night Shift</strong> theme switch.
              </li>
              <li>
                <strong>Center Stage:</strong> Your active working screen. The top strip shows your contract number, prime contractor, save state (`SAVED` / `UNSAVED EDITS`), and the <strong>Defaults Wizard</strong> button.
              </li>
              <li>
                <strong>Right Telemetry Rail (Desktop, collapsible):</strong> When editing a report, shows live Crew Count, Labor Hours, Equipment Units, Cloud Photo count, and a 1-click <strong>Export Word (.docx)</strong> button. On other screens, shows your Workspace Spec Plate and Chrome Extension pairing light.
              </li>
              <li>
                <strong>Phone Layout:</strong> Top bar holds your Workspace dropdown, `Defaults`, and `Day / Night` toggle. Bottom bar holds your main navigation tabs.
              </li>
            </ul>
          </div>

          <div className="card" style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%', fontSize: '0.8125rem' }}>
              <thead>
                <tr>
                  <th style={{ width: '190px' }}>Left-Rail Module</th>
                  <th style={{ width: '130px' }}>Path</th>
                  <th>What Is Inside & When You Use It</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>01 Command Deck</strong></td>
                  <td className="mono">/</td>
                  <td>Home screen showing today's report status, scheduled meetings, open follow-ups, quick PDF search, inline trench/pipe volume calculators, and tracker counts.</td>
                </tr>
                <tr>
                  <td><strong>02 Daily Reports</strong></td>
                  <td className="mono">/reporting</td>
                  <td>Launchpad with <strong>Quick Create</strong> (auto-fills weather + defaults), <strong>New Report</strong>, <strong>Scan Document</strong>, <strong>Voice Dictation</strong>, <strong>Talk It Through</strong>, <strong>Backfill Reports</strong>, and recent reports.</td>
                </tr>
                <tr>
                  <td><strong>03 New Daily Report</strong></td>
                  <td className="mono">/report/new</td>
                  <td>Full report editor: Prior-Shift Continuity banner, General Info & Weather, Master Schedule, Activities list (with Dictate, Scan, Rewrite, Check, Drop In Ticket), Daily Field Photos, and floating bottom-right <strong>Report Chat</strong> button.</td>
                </tr>
                <tr>
                  <td><strong>04 Report Log</strong></td>
                  <td className="mono">/history</td>
                  <td>Searchable archive of all Draft and Submitted reports by date, keyword, or status. Click any row to open `/report/:id`, export Word, or delete a draft.</td>
                </tr>
                <tr>
                  <td><strong>05 Scan & Dictate</strong></td>
                  <td className="mono">/scan</td>
                  <td>Standalone uploader for timesheets, Extra Work tickets, Consultant site-visit sheets, or voice recordings before attaching them to a report.</td>
                </tr>
                <tr>
                  <td><strong>06 Makeup Backfill</strong></td>
                  <td className="mono">/backfill</td>
                  <td>Drop a whole folder of scanned contractor timesheets and sub emails across multiple past dates; groups them by date, filters out-of-scope tunnel sheets, and builds one draft report per date.</td>
                </tr>
                <tr>
                  <td><strong>07 Tasks & Meetings</strong></td>
                  <td className="mono">/tasks</td>
                  <td>Scheduled reminders, checklists, and a 2-hour meeting recorder that turns meeting audio into structured minutes and can push a summary bullet straight into that date's daily report.</td>
                </tr>
                <tr>
                  <td><strong>08 Email Studio</strong></td>
                  <td className="mono">/email</td>
                  <td>Drafts field update emails in your voice and manages project contacts.</td>
                </tr>
                <tr>
                  <td><strong>09 Specs & Calculators</strong></td>
                  <td className="mono">/tools</td>
                  <td>Six tabs: <strong>Station Index</strong> (drawing stations + Plan PDF upload), <strong>PDF Search</strong> (deep spec/submittal Q&A), <strong>Pipe Volume</strong>, <strong>Excavation</strong>, <strong>Converter</strong>, and <strong>Concrete</strong>.</td>
                </tr>
                <tr>
                  <td><strong>10 PMWeb Extension</strong></td>
                  <td className="mono">/extension</td>
                  <td>1-click download of `PMWeb-AutoFill-Extension.zip`, live Chrome pairing check, and 4-step install walkthrough.</td>
                </tr>
                <tr>
                  <td><strong>11 Workspace Settings</strong></td>
                  <td className="mono">/settings</td>
                  <td>Three tabs: <strong>Workspace & Defaults</strong> (project, RE, shift hours, companies, vocabulary, Gemini API key, Carbon toggle, Word save folder), <strong>Resource Codes</strong> (custom LL-/LE- codes), and <strong>Templates</strong>.</td>
                </tr>
                <tr>
                  <td><strong>12 Operators & Access</strong></td>
                  <td className="mono">/users</td>
                  <td>Admin-only screen to approve accounts, reset passwords, or manage operator access.</td>
                </tr>
                <tr>
                  <td><strong>13 App Map & Guide</strong></td>
                  <td className="mono">/guide</td>
                  <td>This manual.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* =====================================================================
          SECTION 2: FIRST OPEN, API KEY & DEFAULTS WIZARD
         ===================================================================== */}
      {matches('first open create account sign in google ai studio gemini api key free paid hydrogen carbon defaults wizard workspace') && (
        <section id="sec-setup" className="doc-section">
          <div className="doc-section-head">
            <span className="doc-section-label">2. First Open, Getting Your Gemini API Key & Defaults Wizard</span>
            <span className="doc-section-rule" />
          </div>

          <div style={{ display: 'grid', gap: '12px' }}>
            <div className="wb-plate">
              <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: '6px' }}>
                Step A — Create Your Account & Sign In
              </div>
              <ol style={{ margin: 0, paddingLeft: '20px', fontSize: '0.84rem', lineHeight: 1.6 }}>
                <li>Open the app URL in Google Chrome (or open the desktop/phone app).</li>
                <li>On first visit, click <strong>Create Account</strong> on the sign-in screen.</li>
                <li>Enter your full name, initials (used in Word filenames like `Daily-TW-12-04-2026.docx`), email, password, and the team invite code if prompted (`MCN-TEAM-2026` on the Team server).</li>
              </ol>
            </div>

            <div className="wb-plate">
              <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: '6px' }}>
                Step B — Get & Save Your Google Gemini API Key (One-Time Setup)
              </div>
              <ol style={{ margin: 0, paddingLeft: '20px', fontSize: '0.84rem', lineHeight: 1.6 }}>
                <li>Click <strong>GEMINI AI KEY: SETUP</strong> at the bottom-left of the screen (or go to <strong>11 Workspace Settings</strong> and click <strong>Step-by-Step Key Guide & Tester</strong>).</li>
                <li>Go to <strong>aistudio.google.com/apikey</strong> and sign in with your Google account.</li>
                <li>Click <strong>Create API key</strong> and copy the key (starts with `AIza...`).</li>
                <li>Paste it into the key box in the app and click <strong>Verify & Save Key</strong>. Your key is encrypted inside the server database — clearing browser history or switching between phone and PC never erases it.</li>
                <li>
                  <strong>Free Key vs. Paid Key:</strong> A free Google AI Studio key runs all everyday features on <strong>Gemini 4 Hydrogen</strong> at zero cost. If you attach billing in Google AI Studio, the app automatically uses <strong>Gemini 4 Carbon</strong> for four heavy tasks (Plan PDF Station Indexing, Smart PDF Spec Search, Pre-Submit DRB Audit, and Master Schedule / Dispatch Parsing) and falls back to Hydrogen automatically if a key is on the Free tier. You can toggle Carbon anytime in <strong>11 Workspace Settings</strong>.
                </li>
              </ol>
            </div>

            <div className="wb-plate">
              <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: '6px' }}>
                Step C — Complete the 4-Step Defaults Wizard
              </div>
              <ol style={{ margin: 0, paddingLeft: '20px', fontSize: '0.84rem', lineHeight: 1.6 }}>
                <li>The <strong>Defaults Wizard</strong> opens automatically on your first sign-in (re-open anytime via <strong>Defaults Wizard</strong> in the top bar).</li>
                <li><strong>Step 1 (Project & Role):</strong> Enter Project Name, Contract Number, Location, ZIP code (for automatic weather), Prime Contractor, Resident Engineer, and your Name/Initials.</li>
                <li><strong>Step 2 (Shift Hours):</strong> Set your normal shift start/stop (for report headers) and the contractor's normal shift start/stop (for crew/equipment rows).</li>
                <li><strong>Step 3 (Contractors & Codes):</strong> Pick which contractors appear in your Company dropdowns and keep standard PMWeb `LL-` / `LE-` codes enabled.</li>
                <li><strong>Step 4 (Word Filename & Save Folder):</strong> Confirm your `.docx` naming pattern and optionally pick a local PC folder so Word exports save straight into that folder.</li>
              </ol>
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          SECTION 3: ALL 5 WAYS DICTATION CAN RUN
         ===================================================================== */}
      {matches('dictation voice mic talk it through walk me through it dictate all bulk smart dictate report chat transcribe') && (
        <section id="sec-dictate" className="doc-section">
          <div className="doc-section-head">
            <span className="doc-section-label">3. Every Way Dictation Can Run (All 5 Voice Modes)</span>
            <span className="doc-section-rule" />
          </div>

          <p style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)', marginBottom: '12px' }}>
            Every voice mode uses a two-pass design: Pass 1 transcribes what you actually said in plain text (never forcing JSON during audio, which prevents hallucination), and Pass 2 structures your verified words using your Project Station Index and Inspector Voice rules.
          </p>

          <div className="card" style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%', fontSize: '0.8125rem' }}>
              <thead>
                <tr>
                  <th style={{ width: '185px' }}>Dictation Mode</th>
                  <th style={{ width: '205px' }}>Where to Click It</th>
                  <th>How It Works & Best Time to Use It</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>1. Dictate All (Whole-Day Split)</strong></td>
                  <td>Inside a report, <strong>Activities</strong> header, <strong>Dictate All</strong> button (or `02 Daily Reports`, `Voice Dictation`)</td>
                  <td>
                    <strong>Best when dictating your entire shift in one recording.</strong> Tap <strong>Dictate All</strong>, speak through every crew and location in any order, then tap Stop. Step 1 shows you the full transcript so you can review or edit any word. Click <strong>Build Activities</strong>: the AI splits each location into its own Activity card, fills Manpower & Equipment rows with PMWeb codes, orders bullets chronologically, inserts verified plan stations, writes General Notes, and asks clarifying questions if anything was unclear.
                  </td>
                </tr>
                <tr>
                  <td><strong>2. Smart Dictate (Single Activity)</strong></td>
                  <td>Expand one Activity card, top-right of `Work Summary`, <strong>Dictate</strong></td>
                  <td>
                    <strong>Best when adding or updating one specific location.</strong> Tap <strong>Dictate</strong> inside that activity, speak what happened there (including crew, equipment, start/stop times, and quantities), and tap <strong>Stop</strong>. Merges bullets, stations, manpower, and equipment directly into that single activity without touching other activities.
                  </td>
                </tr>
                <tr>
                  <td><strong>3. Talk It Through (Back-and-Forth Conversation)</strong></td>
                  <td>`01 Command Deck` or `02 Daily Reports`, <strong>Talk It Through</strong> (`/report/talk`)</td>
                  <td>
                    <strong>Best while driving or walking the site at end of shift.</strong> The assistant interviews you out loud like a colleague. Speak naturally; one sentence can answer four fields at once. It tracks what is still missing across locations, asks follow-ups only for gaps, saves draft progress across phone and PC, and writes the full report when all required items are settled.
                  </td>
                </tr>
                <tr>
                  <td><strong>4. Walk Me Through It (Guided Checklist)</strong></td>
                  <td>Click <strong>03 New Daily Report</strong> then pick project, OR click <strong>Walk me through it</strong> at the top-right of an open report</td>
                  <td>
                    <strong>Best when you want structured question-by-question prompts.</strong> Steps through each section one question at a time by voice or typing (`Locations`, `Start/Stop Time`, `Traffic Control`, `Work Performed`, `Crew`, `Equipment`, `Visitors/Testing`), then composes the report.
                  </td>
                </tr>
                <tr>
                  <td><strong>5. Report Chat Voice Mic (Surgical Edits)</strong></td>
                  <td>Bottom-right floating orange <strong>Sparkles</strong> button on any open report, then tap the <strong>Mic</strong> icon</td>
                  <td>
                    <strong>Best for hands-free edits to a report already on screen.</strong> Tap the mic and say commands like <em>"Change company to Picket Fences on Activity 2"</em>, <em>"Bring over the same crew from August 14"</em>, or <em>"Add that Kleinfelder took four passing density tests from 97.9 to 98.9 percent on Nobel"</em>. Shows a preview diff, then click <strong>Apply</strong>.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* =====================================================================
          SECTION 4: EVERY AI ASSISTANT & RE SUPERPOWER
         ===================================================================== */}
      {matches('ai assistant report chat rewrite check proofread station index upload plan pdf drop in ticket kleinfelder scan photos audit claim shield sync trackers') && (
        <section id="sec-ai" className="doc-section">
          <div className="doc-section-head">
            <span className="doc-section-label">4. How to Use Every AI Tool & Resident Engineer Feature</span>
            <span className="doc-section-rule" />
          </div>

          <div style={{ display: 'grid', gap: '10px', fontSize: '0.83rem' }}>
            <div className="wb-plate">
              <strong>A. Drawing & Station Index (`09 Specs & Calculators`, `Station Index` tab):</strong>
              <p style={{ margin: '4px 0 0', color: 'var(--color-text-secondary)' }}>
                Holds verified plan station spreads for your project. On Morena Conveyance North workspaces, 118 drawing-verified locations (parks, tunnels, 21 street blocks, vaults, manways, CP test stations, all 111 curb ramps, and all 314 traffic loops) are pre-loaded. On any other project, upload your contract Plan Set PDF under <strong>Upload Contract Plan Set PDF</strong> and click <strong>Index Plan Stations</strong>. Inside any Activity card, typing a location shows 1-click <strong>Apply 48-in FM</strong> / <strong>Apply 30-in Brine</strong> buttons—or asks you to pick the exact block if you typed a multi-mile street like `Genesee Ave` without a cross street.
              </p>
            </div>

            <div className="wb-plate">
              <strong>B. Floating Report Chat (`Sparkles` button at bottom-right of `/report/:id`):</strong>
              <p style={{ margin: '4px 0 0', color: 'var(--color-text-secondary)' }}>
                Controls the entire report by text or voice. Can edit General Info, add/merge/delete activities, move manpower between activities, pull real crews from another date's report when you mention the date, and reference your uploaded paving/digout schedule. Always shows an <strong>Apply / Discard</strong> preview before changing your report.
              </p>
            </div>

            <div className="wb-plate">
              <strong>C. Inside-Activity Toolbar (`Rewrite`, `Check`, `AI Assistant`, `Media`, `Scan Timesheet`):</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: '20px', color: 'var(--color-text-secondary)', lineHeight: 1.55 }}>
                <li><strong>Rewrite:</strong> Polishes rough notes into direct, past-tense Resident Engineer bullets with zero parentheses, preserving `Start Time:` / `End Time:` at the top and citing contract tolerances when you state a test result.</li>
                <li><strong>Check:</strong> Proofreads without overwriting your words—highlights AI buzzwords, parenthetical clutter, wrong tense, or vague counts so you can click <strong>Apply</strong> or <strong>Ignore</strong> one item at a time.</li>
                <li><strong>AI Assistant:</strong> Checks Who / What / Where / When on that single activity, asks short questions only for what is missing, and generates finished bullets.</li>
                <li><strong>Scan Timesheet / Camera / Media:</strong> Reads a foreman's handwritten timesheet or job photo/video directly into that activity's Manpower, Equipment, and Summary.</li>
              </ul>
            </div>

            <div className="wb-plate">
              <strong>D. Drop In Ticket / Test (`Activities` header, `Drop In Ticket / Test`):</strong>
              <p style={{ margin: '4px 0 0', color: 'var(--color-text-secondary)' }}>
                Upload a Kleinfelder compaction PDF, CWI weld inspection sheet, Cal Portland concrete batch ticket, RJ Noble asphalt ticket, or subcontractor daily email. Reads every density %, psi, mix ID, load/tonnage figure, and arrival/departure time, adds outside inspectors to Consultant Manpower, and merges the bullets into an existing or new activity.
              </p>
            </div>

            <div className="wb-plate">
              <strong>E. Scan Photos Into Report (`Daily Field Photos` section, `Scan Photos Into Report`):</strong>
              <p style={{ margin: '4px 0 0', color: 'var(--color-text-secondary)' }}>
                Reads every uploaded shift photo for that date using the <strong>visual burned-in Timemark / camera stamp</strong> (never the 12-hour filename!), flags any Google Photos "AI-generated content" watermark, extracts ticket/gauge numbers, and lets you add any missed work location to your report in one click.
              </p>
            </div>

            <div className="wb-plate">
              <strong>F. RE & DRB Audit + Claim Shield (Top-right of report, `RE & DRB Audit`):</strong>
              <p style={{ margin: '4px 0 0', color: 'var(--color-text-secondary)' }}>
                Run right before submitting. Flags 0-hour rows, missing Start/End times, blank stations (with 1-click <strong>Apply Station</strong>), backfill/paving/concrete missing test info, MCN concrete subcontractor mix-ups (`AR Concrete` vs `Brino Builders`), and subtle liability wording. Whenever `extra work`, `T&M`, `waterline break`, `utility strike`, or `standby` appears, <strong>Claim Shield</strong> prompts for the 4 Dispute Review Board facts (clock times, idle vs re-tasked crew, plan/DigAlert reference, and RE direction) and offers 1-click <strong>Flag Activity Rows as Extra Work</strong>.
              </p>
            </div>

            <div className="wb-plate">
              <strong>G. Sync Trackers (Top-right of report, `Sync Trackers`):</strong>
              <p style={{ margin: '4px 0 0', color: 'var(--color-text-secondary)' }}>
                Extracts installed pipe LF, asphalt tons, concrete CY/SF, curb ramps, traffic loops, excavation runs, punch list items, and as-built redlines from today's report into Project Trackers (`/trackers`) with automatic report-ID deduplication so nothing is ever counted twice.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          SECTION 5: COPYING A DAY OVER TO ANOTHER DAY
         ===================================================================== */}
      {matches('copy day over another day duplicate save as copy continuity carry over crews yesterday') && (
        <section id="sec-copy" className="doc-section">
          <div className="doc-section-head">
            <span className="doc-section-label">5. Every Way to Copy One Day Over to Another Day (3 Ways)</span>
            <span className="doc-section-rule" />
          </div>

          <div style={{ display: 'grid', gap: '10px', fontSize: '0.84rem' }}>
            <div className="wb-plate">
              <strong>Way 1 — Carry Over Crews & Locations Only (Recommended for Today's Shift):</strong>
              <ol style={{ margin: '6px 0 0', paddingLeft: '20px', lineHeight: 1.6 }}>
                <li>Open today's new or draft report.</li>
                <li>At the top above General Info, look at the <strong>Prior Shift Continuity</strong> banner.</li>
                <li>Click <strong>Carry Over Crews & Locations</strong>. It copies the prior shift's Work Areas, Stations, Manpower rows, and Equipment rows into today's report with <strong>blank summaries</strong> so yesterday's prose never leaks into today.</li>
              </ol>
            </div>

            <div className="wb-plate">
              <strong>Way 2 — Duplicate an Entire Past Report (`Save as a copy` icon):</strong>
              <ol style={{ margin: 0, paddingLeft: '20px', lineHeight: 1.6 }}>
                <li>Go to <strong>04 Report Log</strong> (`/history`) and click the report you want to copy.</li>
                <li>In the report header's top-right action bar, change <strong>Report Date</strong> in General Info to the new target date.</li>
                <li>Click the <strong>Save as a copy</strong> icon button (double-floppy icon at the far left of the `Save` / `Submit` bar, next to `Export to Word`).</li>
                <li>The app creates a brand-new Draft report with its own ID on the new date while leaving the original date's report untouched.</li>
              </ol>
            </div>

            <div className="wb-plate">
              <strong>Way 3 — Pull Specific Crews or Activities From Any Named Date by Voice / Chat:</strong>
              <ol style={{ margin: 0, paddingLeft: '20px', lineHeight: 1.6 }}>
                <li>Inside today's report, open <strong>Report Chat</strong> (bottom-right Sparkles button) or use <strong>Smart Dictate</strong> / <strong>Dictate All</strong>.</li>
                <li>Say or type the exact date you want to pull from, such as: <em>"Bring over the OHLA pipe crew and equipment from 11/18"</em> or <em>"Same crew as yesterday at Marian Bear Park."</em></li>
                <li>The backend looks up that exact date's saved report and copies its real trades, names, quantities, and companies—never guessing.</li>
              </ol>
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          SECTION 6: SAVING, EXPORTING & SUBMITTING
         ===================================================================== */}
      {matches('save auto-save submit word docx export preview') && (
        <section id="sec-submit" className="doc-section">
          <div className="doc-section-head">
            <span className="doc-section-label">6. Saving, Auditing, Exporting to Word & Submitting</span>
            <span className="doc-section-rule" />
          </div>

          <div className="wb-plate" style={{ fontSize: '0.84rem', lineHeight: 1.65 }}>
            <ol style={{ margin: 0, paddingLeft: '20px' }}>
              <li>
                <strong>First Save & Auto-Save:</strong> A brand-new report stays in memory until you click <strong>Save</strong> the first time. Once saved once, every edit auto-saves automatically after 2 seconds (`SAVED` badge in the top bar).
              </li>
              <li>
                <strong>Stamp Crew End Times:</strong> Inside each Activity card, confirm or type the crew's finish time in the <strong>End Time</strong> box above the resource tables and click <strong>Apply End Time</strong> so every row calculates exact hours.
              </li>
              <li>
                <strong>Run RE & DRB Audit:</strong> Click <strong>RE & DRB Audit</strong> at the top-right to verify zero 0-hour rows, complete stations, and clean inspector wording.
              </li>
              <li>
                <strong>Preview & Export Word (.docx):</strong> Click <strong>Preview report</strong> to inspect the exact formatted layout, or click the <strong>Export to Word</strong> icon (or <strong>Export Word (.docx)</strong> in the right-hand telemetry rail) to save <code className="mono">{'<Project> - Daily-<Initials>-<MM-DD-YYYY>.docx'}</code> with the 6-column Consolidated Resource table.
              </li>
              <li>
                <strong>Submit:</strong> Click the primary <strong>Submit</strong> button at the top-right of the report. That marks the report `submitted` in your Report Log and saves your finished Word document. (Submitting inside PMWeb itself is done with the Chrome Extension below.)
              </li>
            </ol>
          </div>
        </section>
      )}

      {/* =====================================================================
          SECTION 7: PMWEB CHROME EXTENSION SETUP & USAGE
         ===================================================================== */}
      {matches('pmweb chrome extension install load unpacked developer mode token sync side panel alt+shift+p auto-fill everything queue attach photos shift sunday night day type submit drafts') && (
        <section id="sec-pmweb" className="doc-section">
          <div className="doc-section-head">
            <span className="doc-section-label">7. PMWeb Chrome Extension — Setup & How Every Button Works</span>
            <span className="doc-section-rule" />
          </div>

          <div style={{ display: 'grid', gap: '12px', fontSize: '0.84rem' }}>
            <div className="wb-plate">
              <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: '6px' }}>
                Part A — One-Time Chrome Extension Setup (2 Minutes)
              </div>
              <ol style={{ margin: 0, paddingLeft: '20px', lineHeight: 1.6 }}>
                <li>In this app, click <strong>10 PMWeb Extension</strong> (`/extension`) in the left rail and click <strong>Download Extension (.zip)</strong>. (Each server stamps its own URL into the ZIP automatically.)</li>
                <li>Right-click `PMWeb-AutoFill-Extension.zip` in your Downloads folder and click <strong>Extract All...</strong> so you have a normal unzipped folder.</li>
                <li>Open a new tab in Google Chrome, type `chrome://extensions` in the address bar, and press Enter.</li>
                <li>Flip the <strong>Developer mode</strong> switch in the top-right corner to <strong>ON</strong>.</li>
                <li>Click <strong>Load unpacked</strong> in the top-left corner and select the unzipped `PMWeb-AutoFill-Extension` folder (the folder that holds `manifest.json`).</li>
                <li>Switch back to this app tab and click <strong>Verify Pairing Now</strong> (or refresh once). The extension automatically picks up your sign-in token and active workspace—no manual token pasting needed. (If you ever open PMWeb without opening the app first and see `Sign-in needed`, go to `11 Workspace Settings`, click `Copy Token`, and paste it once.)</li>
              </ol>
            </div>

            <div className="wb-plate">
              <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: '6px' }}>
                Part B — Opening the Side Panel Inside PMWeb
              </div>
              <ul style={{ margin: 0, paddingLeft: '20px', lineHeight: 1.6 }}>
                <li>When you open any PMWeb Daily Report page (`*.pmweb.com`), a white <strong>PMWeb Auto-Fill</strong> side panel appears down the right side of the page.</li>
                <li>Press <strong>Alt + Shift + P</strong> (or click the puzzle-piece toolbar icon and click <strong>Show the side panel on PMWeb</strong>) anytime to hide or reopen the side panel.</li>
                <li>In the toolbar popup, confirm the <strong>Workspace</strong> dropdown matches the project you are filing.</li>
              </ul>
            </div>

            <div className="card" style={{ overflowX: 'auto' }}>
              <table className="table" style={{ width: '100%', fontSize: '0.8125rem' }}>
                <thead>
                  <tr>
                    <th style={{ width: '210px' }}>Extension Section / Button</th>
                    <th>Exact Steps & What It Does Inside PMWeb</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td><strong>1. Report Picker & Search</strong></td>
                    <td>Search by date (`8/14` or `2026-08-14`), project, or activity name, then click the report row to select it. Split shifts on the same date display their shift hours so you pick the exact one. Click <strong>Refresh list</strong> after saving a new report in the app.</td>
                  </tr>
                  <tr>
                    <td><strong>2. Auto-Fill Everything (Single Report)</strong></td>
                    <td>
                      1) Type the PMWeb <strong>Record #</strong> (e.g. `1470`) or leave blank if you are already standing inside that open PMWeb record.<br />
                      2) Pick <strong>Shift</strong> (`Day`, `Evening`, or `Night`). <strong>Important Sunday Night Rule:</strong> Every Shift dropdown starts at `Day`. For a Sunday night shift, you MUST switch Shift to <strong>Night</strong> before clicking Auto-Fill so PMWeb sets Day Type to `1 -Working Day` instead of `2 -Non-Working Day` (Saturday, daytime Sunday, and City holidays automatically set `2 -Non-Working Day`).<br />
                      3) Choose <strong>Rows already on Labor and Equipment</strong>: `Add to what is there` (normal empty record) or `Fill the rows already there`.<br />
                      4) Click <strong>Auto-Fill Everything</strong>. It runs all phases automatically: Main tab weather & shift times, Safety tab, On-Site Activities (`Location - Company - Description` split cleanly), Combined 11-column Labor & Equipment picker, City Day Type verification, and General Notes tab.
                    </td>
                  </tr>
                  <tr>
                    <td><strong>3. Queue (Batch Multiple Days)</strong></td>
                    <td>Tick the <strong>Queue</strong> checkbox next to several reports in the Report list. In the <strong>Queue</strong> section, type each report's PMWeb Record # and pick its Shift (`Day` / `Evening` / `Night`), then click <strong>Run the next one</strong> to step through filing each queued report cleanly.</td>
                  </tr>
                  <tr>
                    <td><strong>4. One Step at a Time (Individual Controls)</strong></td>
                    <td>
                      Use these if a PMWeb page timed out mid-run so you never duplicate tabs that already succeeded:<br />
                      • <strong>Fetch resources</strong> then <strong>Fill Labor and Equipment</strong>: fills only the 11-column Labor & Equipment tab.<br />
                      • <strong>Fetch activities</strong> then <strong>Fill activities</strong>: fills only the On-Site Activities grid.<br />
                      • <strong>Fill notes</strong>: writes only the General Notes tab (no re-run of Activities or Resources).
                    </td>
                  </tr>
                  <tr>
                    <td><strong>5. Attach Photos</strong></td>
                    <td>Upload your shift photos into the report's <strong>Daily Field Photos</strong> strip inside the app first. Open that exact date's PMWeb record (saved Report Date must match) and click <strong>Attach photos</strong>. The extension skips any photo filenames already attached and uploads the rest in clean batches of up to 6 straight into PMWeb's Attachments tab.</td>
                  </tr>
                  <tr>
                    <td><strong>6. Submit Draft Reports</strong></td>
                    <td>Click <strong>Submit this Draft report</strong> to submit the currently open Draft record through PMWeb's Workflow tab, or <strong>Submit All Draft Reports</strong> (with confirmation) to batch-submit remaining Draft records.</td>
                  </tr>
                  <tr>
                    <td><strong>7. Find New PMWeb Resources</strong></td>
                    <td>Reads PMWeb's live Labor & Equipment catalog from the picker tree and syncs any newly added City resource codes back to your app workspace.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
