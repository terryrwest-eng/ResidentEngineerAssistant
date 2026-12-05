# Resident Engineer Assistant — App Map & Field User Guide

Direct reference map of every screen, button, dictation mode, AI tool, day-copy method, submission step, and PMWeb Chrome Extension control.

---

## 1. App Map — Where Every Screen Lives

### Desktop Three-Pane Layout
- **Left Rail:** Holds your **Active Workspace** switcher (`+ New`, `Team`, `Join`), the orange **03 New Daily Report** button, numbered modules `01` through `13`, the **SERVER LINK** and **GEMINI AI KEY** lights, and the **Day Stone / Night Shift** theme toggle.
- **Center Stage:** Your active workspace screen. The top strip displays your contract number, prime contractor, live save badge (`SAVED` / `UNSAVED EDITS`), **Guide** button, and **Defaults Wizard** button.
- **Right Telemetry Rail (collapsible):** Inside an open report, displays live Crew Count, Labor Hours, Equipment Units, Cloud Photo count, and a 1-click **Export Word (.docx)** button. On other pages, displays your Workspace Spec Plate and Chrome Extension pairing light.
- **Phone Layout:** Top bar holds your Workspace dropdown, `Defaults`, and `Day / Night` toggle. Bottom bar holds your main navigation tabs.

### Module Directory (`01` – `13`)

| Module | Route | What Is Inside & When to Open It |
| :--- | :--- | :--- |
| **01 Command Deck** | `/` | Home overview showing whether today's report is started, scheduled meetings, open follow-up items, quick PDF search, inline trench/pipe volume calculators, and tracker counts. |
| **02 Daily Reports** | `/reporting` | Launchpad with **Quick Create** (creates today's report with weather + defaults filled in), **New Report**, **Scan Document**, **Voice Dictation**, **Talk It Through**, **Backfill Reports**, and recent reports. |
| **03 New Daily Report** | `/report/new` | Full report editor: **Prior Shift Continuity** banner, **General Info** & **Fetch Weather**, **Schedule**, **Activities** list, **Daily Field Photos**, top-right **RE & DRB Audit** / **Sync Trackers**, and bottom-right floating **Report Chat** (`Sparkles`) button. |
| **04 Report Log** | `/history` | Searchable archive of every Draft and Submitted report by date, keyword, or status. Click any row to open `/report/:id`. |
| **05 Scan & Dictate** | `/scan` | Standalone uploader for contractor timesheets, Extra Work tickets, Consultant site-visit records, or voice recordings. |
| **06 Makeup Backfill** | `/backfill` | Drop a batch of scanned contractor timesheets and subcontractor emails across missed past dates; groups by work date, filters out-of-scope tunnel sheets, fetches historical weather, and builds one draft report per date. |
| **07 Tasks & Meetings** | `/tasks` | Scheduled reminders, checklists, and a 2-hour meeting recorder that produces structured meeting notes and pushes a summary bullet straight into that date's daily report. |
| **08 Email Studio** | `/email` | Combines report activities or rough notes into direct Resident Engineer update emails and stores project contacts. |
| **09 Specs & Calculators** | `/tools` | Six tabs: **Station Index** (drawing station lookup + Plan PDF upload), **PDF Search** (deep spec/submittal Q&A), **Pipe Volume**, **Excavation**, **Converter**, and **Concrete**. |
| **10 PMWeb Extension** | `/extension` | 1-click download of `PMWeb-AutoFill-Extension.zip`, live Chrome pairing check, and 4-step installation guide. |
| **11 Workspace Settings** | `/settings` | Three tabs: **Workspace & Defaults** (project defaults, shift times, companies, vocabulary, Gemini API key, Carbon toggle, local Word save folder), **Resource Codes** (`LL-` / `LE-`), and **Templates**. |
| **12 Operators & Access** | `/users` | Admin-only page to approve team accounts, reset passwords, and manage access. |
| **13 App Map & Guide** | `/guide` | Built-in searchable version of this guide inside the app. |

---

## 2. First Open -> Getting an API Key -> Defaults Wizard

### Step 1: Create Your Account & Sign In
1. Open the app URL in Google Chrome (or launch the desktop / Android app).
2. Click **Create Account** on the sign-in screen.
3. Enter your full name, initials (used in Word filenames such as `Morena Conveyance North - Daily-TW-12-04-2026.docx`), email, password, and the invite code if prompted (`MCN-TEAM-2026` on the Team server).

### Step 2: Get & Save Your Google Gemini API Key (One-Time Setup)
1. Click **GEMINI AI KEY: SETUP** at the bottom of the left rail (or open **11 Workspace Settings** -> **Step-by-Step Key Guide & Tester**).
2. Open **https://aistudio.google.com/apikey** and sign in with your Google account.
3. Click **Create API key** and copy the key (`AIza...`).
4. Paste the key into the app's API Key box and click **Verify & Save Key**.
   - Your key is stored encrypted inside the server database on persistent storage. Clearing browser cache or switching between phone and PC never deletes it.
   - **Free Key vs. Paid Key:** Every day-to-day feature (voice dictation, rewrites, report chat, photo scans, ticket drops) runs on **Gemini 4 Hydrogen**, which works on both Free and Paid Google AI Studio keys. When **Use Gemini 4 Carbon for Deep Plan, Spec & DRB Checks** is enabled in Settings, four heavy tasks (Plan PDF Station Indexing, Smart PDF Spec Search, Pre-Submit DRB Audit, and Master Schedule / Dispatch Parsing) run on **Gemini 4 Carbon** and automatically fall back to **Gemini 4 Hydrogen** if your key is on the Free tier.

### Step 3: Complete the 4-Step Defaults Wizard
The **Defaults Wizard** launches automatically on first sign-in (re-open anytime from **Defaults Wizard** in the top bar):
1. **Project & Role:** Project Name, Contract Number, City/Location, ZIP code (for weather), Prime Contractor, Resident Engineer, and your Name/Initials.
2. **Shift Hours:** Your normal start/stop time (fills the report header and PMWeb Main tab) and the contractor's normal start/stop time (fills manpower and equipment rows).
3. **Contractors & Codes:** Select contractors for your Company dropdowns and keep standard PMWeb `LL-` / `LE-` resource codes enabled.
4. **Word Filename & Save Folder:** Set your `.docx` naming pattern and optionally select a local PC folder so Word exports save directly there.

---

## 3. Every Way Dictation Can Run (All 5 Voice Modes)

Every voice workflow runs in **two passes**: Pass 1 transcribes your audio into plain text without forcing JSON (preventing fabricated construction details), and Pass 2 structures your verified words using your Project Station Index and Resident Engineer voice rules.

| Voice Mode | Exact Button Location | How to Run It & When to Use It |
| :--- | :--- | :--- |
| **1. Dictate All (Whole-Day Split)** | Inside a report -> **Activities** header -> **Dictate All** (or `02 Daily Reports` -> `Voice Dictation`) | **Use when dictating your whole shift in one recording.** Tap **Dictate All**, talk through every crew and work area in any order, and tap Stop. Review or edit the transcript shown on screen, then click **Build Activities**. Splits each location into its own Activity card, maps Manpower & Equipment to PMWeb codes, sorts bullets chronologically, inserts verified plan stations, and writes General Notes. |
| **2. Smart Dictate (Single Activity)** | Expand one Activity card -> top-right of `Work Summary` -> **Dictate** | **Use when adding to or updating one location.** Tap **Dictate**, speak what happened at that location (work, crew, machines, hours, quantities), and tap **Stop**. Merges bullets, stations, manpower, and equipment into that single activity only. |
| **3. Talk It Through (Live Interview)** | `01 Command Deck` or `02 Daily Reports` -> **Talk It Through** (`/report/talk`) | **Use at the end of shift while driving or walking.** Speaks back and forth like a colleague. One spoken sentence can fill multiple fields at once; the app tracks every remaining gap across locations, parks your unfinished draft so you can switch between phone and PC, and writes the full report once all required slots are settled. |
| **4. Walk Me Through It (Guided Checklist)** | Click **03 New Daily Report** -> pick project, OR click **Walk me through it** at top-right of an open report | **Use when you want fixed question-by-question prompts.** Steps through each prompt (`Locations`, `Start/Stop Time`, `Traffic Control`, `Work Performed`, `Crew`, `Equipment`, `Visitors/Testing`) by voice or text, then composes the report. |
| **5. Report Chat Voice Mic (Surgical Commands)** | Orange floating **Sparkles** button (bottom-right of any open report) -> tap **Mic** | **Use for hands-free edits to a report already open.** Say instructions like *"Change company to Picket Fences on Activity 2"*, *"Bring over the crew from 11/18"*, or *"Add a bullet on Activity 1 that four density tests passed between 97.9 and 98.9 percent."* Review the preview and click **Apply**. |

---

## 4. How to Use Every AI Assistant & Resident Engineer Tool

1. **Drawing & Station Index (`09 Specs & Calculators` -> `Station Index` tab):**
   - Stores verified plan stations per workspace. Morena Conveyance North workspaces auto-load 118 drawing-verified locations (parks, tunnels, 21 street blocks, vaults `AV-11..15` & `BO-5..9`, manways `#37..54`, CP stations `CTS-30..55` & `ICCP-6`, all 111 curb ramps `#229..332`, and all 314 traffic loops).
   - **Other Projects:** Under **Upload Contract Plan Set PDF**, choose your project's civil plan PDF, set an optional page range, and click **Index Plan Stations** so Gemini 4 Carbon extracts your project's stations permanently.
   - **Inside Any Activity Card:** Typing a location beneath `Work Area` displays 1-click **Apply 48-in FM** / **Apply 30-in Brine** buttons. Typing a multi-mile street like `Genesee Ave` without a cross street displays clickable block buttons instead of guessing a corridor station range.
2. **Floating Report Chat (`Sparkles` button at bottom-right of `/report/:id`):**
   - Edits General Info, creates/updates/deletes activities, moves crews between activities, pulls real crews from past dates when you name the date, and reads your active paving/digout schedule. Nothing changes until you click **Apply**.
3. **Inside-Activity Summary Toolbar (`Rewrite`, `Check`, `AI Assistant`, `Scan Timesheet`, `Camera`, `Media`):**
   - **Rewrite:** Polishes rough notes into direct, past-tense Resident Engineer bullets with zero parentheses, keeping `Start Time:` / `End Time:` at the top and pairing stated test figures with verified City Whitebook / Greenbook tolerances.
   - **Check:** Flags AI buzzwords, parentheticals, wrong tense, or unquantified phrases without changing your text—click **Apply** or **Ignore** per item.
   - **AI Assistant:** Checks Who / What / Where / When on that single activity, asks short questions only for missing items, and generates bullets.
   - **Scan Timesheet / Camera / Media:** Uploads a foreman's handwritten timesheet or site photo/video directly into that activity.
4. **Drop In Ticket / Test (`Activities` header -> `Drop In Ticket / Test`):**
   - Upload a Kleinfelder compaction report, CWI weld sheet, Cal Portland concrete ticket, RJ Noble asphalt ticket, or subcontractor daily email. Extracts all test percentages, mix IDs, tonnages/CY, and arrival/departure hours, adds outside testers to Consultant Manpower, and merges clean bullets into an existing or new activity.
5. **Scan Photos Into Report (`Daily Field Photos` section -> `Scan Photos Into Report`):**
   - Reads every uploaded shift photo for that report date using the **visual burned-in Timemark / camera stamp** (never the 12-hour filename), warns if any image carries a Google Photos "AI-generated content" watermark, extracts visible ticket/gauge numbers, and gives 1-click **Add Bullet** / **Create Activity** buttons for any work not yet in the report.
6. **RE & DRB Audit + Claim Shield (Top-right of report -> `RE & DRB Audit`):**
   - Run before submitting. Flags 0-hour rows, missing Start/End times, blank stations (with 1-click **Apply Station**), missing test notes on backfill/paving/concrete, and MCN concrete scope mix-ups (`AR Concrete` = curb ramps & cross gutters; `Brino Builders` = curb & gutter, sidewalk, bus pads, flatwork).
   - **Claim Shield:** Whenever `extra work`, `T&M`, `waterline break`, `utility strike`, or `standby` appears in an activity, prompts for the 4 Dispute Review Board facts (clock start/stop, idle vs re-tasked crew/machines, plan/DigAlert/ticket reference, and RE field direction) plus a 1-click **Flag Activity Rows as Extra Work** button.
7. **Sync Trackers (Top-right of report -> `Sync Trackers`):**
   - Extracts installed pipe LF, asphalt tons, concrete CY/SF, curb ramps, traffic loops, excavation runs, punch list items, and drawing redlines into **Project Trackers** (`/trackers`) with automatic report-ID deduplication.

---

## 5. Copying One Day Over to Another Day (All 3 Ways)

1. **Carry Over Crews & Locations Only (Best for Starting Today's Shift):**
   - Open today's report (`/report/new`).
   - In the **Prior Shift Continuity** banner right above General Info, click **Carry Over Crews & Locations**.
   - Copies the prior shift's Work Areas, Stations, Manpower rows, and Equipment rows into today's report with **empty summaries** so yesterday's narrative never leaks into today.
2. **Duplicate a Full Past Report (`Save as a copy` Icon):**
   - Open the source report from **04 Report Log** (`/history`).
   - Change **Report Date** in General Info to the new target date.
   - Click the **Save as a copy** icon button (double-floppy icon at the left of the top-right `Save` / `Submit` bar). Creates a separate new Draft report on the new date and leaves the original report untouched.
3. **Copy Specific Crews From Any Date via Report Chat or Dictation:**
   - Open **Report Chat** (bottom-right `Sparkles` button) or dictate into an activity and name the date: *"Bring over the OHLA crew and equipment from 11/18"* or *"Same crew as yesterday at Blow-Off 5."* The server reads that exact date's saved report and copies the real rows.

---

## 6. Saving, Exporting to Word & Submitting

1. **Save & Auto-Save:** New reports stay in memory until you click **Save** the first time. After the first save, every change auto-saves after 2 seconds (`SAVED` indicator in the top bar).
2. **Stamp Crew End Times:** Inside each Activity card, enter or confirm the finish time in the **End Time** bar above the resource tables and click **Apply End Time** so every crew and machine row gets exact hours.
3. **Run RE & DRB Audit:** Click **RE & DRB Audit** at the top-right and resolve any flagged items.
4. **Export Word (`.docx`):** Click **Preview report** to inspect the print layout, or click the **Export to Word** icon (or **Export Word (.docx)** in the right telemetry rail) to save `<Project> - Daily-<Initials>-<MM-DD-YYYY>.docx` containing the 6-column Consolidated Resource table.
5. **Submit in App:** Click **Submit** at the top-right to mark the report `submitted` in your Report Log and save your Word file.

---

## 7. PMWeb Chrome Extension — Setup & Every Control Explained

### Part A: One-Time Installation in Google Chrome
1. Click **10 PMWeb Extension** (`/extension`) in the left rail and click **Download Extension (.zip)**.
2. Right-click `PMWeb-AutoFill-Extension.zip` in Downloads and choose **Extract All...** so you have an unzipped folder.
3. Open a Chrome tab to `chrome://extensions` and turn **Developer mode** (top-right switch) **ON**.
4. Click **Load unpacked** (top-left) and select the extracted `PMWeb-AutoFill-Extension` folder (the folder containing `manifest.json`).
5. Return to the app tab and click **Verify Pairing Now** (or refresh once). Your sign-in token and active workspace pair automatically. *(Fallback: if PMWeb ever prompts `Sign-in needed`, open `11 Workspace Settings` -> `Copy Token` and paste it into the panel once.)*

### Part B: Using Every Part of the Extension Inside PMWeb
When you open any `*.pmweb.com` Daily Report page, the white **PMWeb Auto-Fill** side panel opens on the right. Press **Alt + Shift + P** anytime to hide or reopen it.

1. **Workspace & Report Picker:**
   - Verify the **Workspace** dropdown in the extension popup matches your active project.
   - Search by date (`8/14`), project, or activity in the **Report** box and click the report row to select it. Click **Refresh list** after saving new changes in the app.
2. **Auto-Fill Everything (Full 5-Phase Run):**
   - Enter the PMWeb **Record #** (or leave blank if that record is already open on screen).
   - Select **Shift** (`Day`, `Evening`, or `Night`).
     - **Critical Sunday Night Rule:** Every Shift dropdown defaults to `Day`. On a **Sunday night shift**, switch **Shift** to **Night** before running Auto-Fill so PMWeb sets Day Type to `1 -Working Day` instead of `2 -Non-Working Day`. (Saturdays, daytime Sundays, and City Whitebook holidays automatically set `2 -Non-Working Day`.)
   - Set **Rows already on Labor and Equipment** to `Add to what is there` (empty record) or `Fill the rows already there`.
   - Click **Auto-Fill Everything**. Automatically fills:
     - **Phase 1:** Main tab weather, temperature, wind, and shift times.
     - **Phase 2:** Safety tab defaults and On-Site Activities grid (`Location - Company - Description` split cleanly).
     - **Phase 3:** Combined 11-column Labor & Equipment picker (`LL-` / `LE-` codes, trade, company, qty, hours, start/finish).
     - **Phase 4:** City Day Type dropdown verification (`comboSelectedText` read-back).
     - **Phase 5:** General Notes tab.
3. **Queue (Filing Multiple Days Back-to-Back):**
   - Check **Queue** beside multiple reports in the Report list.
   - Enter each queued item's PMWeb Record # and Shift (`Day` / `Evening` / `Night`), then click **Run the next one** to file them one after another.
4. **One Step at a Time (Individual Controls):**
   - If PMWeb lagged partway through a run, use these individual buttons so you never double-add rows on tabs that already finished:
     - **Fetch resources** -> **Fill Labor and Equipment** (fills only Labor & Equipment).
     - **Fetch activities** -> **Fill activities** (fills only On-Site Activities).
     - **Fill notes** (writes only the General Notes tab).
5. **Attach Photos:**
   - Upload your shift photos into the report's **Daily Field Photos** section in the app first.
   - Open the matching date's PMWeb record (saved Report Date must match) and click **Attach photos**. Skips filenames already on PMWeb's Attachments grid and uploads the rest in batches of up to 6.
6. **Submit Draft Reports:**
   - Click **Submit this Draft report** to submit the open Draft record through PMWeb's Workflow tab, or **Submit All Draft Reports** to batch-submit remaining Draft records.
7. **Find New PMWeb Resources:**
   - Reads PMWeb's live resource picker tree and saves any newly added City `LL-` / `LE-` codes back into your app workspace.
