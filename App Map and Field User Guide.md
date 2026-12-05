# Resident Engineer Assistant — App Map & Field User Guide

Direct reference map of every screen, button, dictation mode, AI tool, day-copy method, submission step, and PMWeb Chrome Extension control.

- **Personal Web & Desktop URL:** https://residentengineerassistant-production.up.railway.app
- **Multi-User Team URL:** https://daily-reporter-team-production.up.railway.app

```mermaid
flowchart LR
    A["1. Sign In & Save API Key"] --> B["2. 4-Step Defaults Wizard"]
    B --> C["3. Open Report or Talk It Through"]
    C --> D["4. Dictate, Scan Tickets & Check Stations"]
    D --> E["5. Run RE & DRB Audit + Sync Trackers"]
    E --> F["6. Save, Submit & Export Word File"]
    F --> G["7. PMWeb Extension: Auto-Fill & Attach Photos"]
```

---

## 1. App Map — Where Every Screen Lives

### Desktop Three-Pane Layout
- **Left Rail:** Holds your **Active Workspace** switcher with `+ New`, `Team`, and `Join` buttons, the orange **03 New Daily Report** button, numbered modules `01` through `13`, the **SERVER LINK** and **GEMINI AI KEY** status lights, and the **Day Stone / Night Shift** theme switch.
- **Center Stage:** Your active screen. The top bar displays your contract number, prime contractor, live save status badge (`SAVED` or `UNSAVED EDITS`), the **Guide** button, and the **Defaults Wizard** button.
- **Right Telemetry Rail:** Inside an open report, displays live Crew Count, Labor Hours, Equipment Units, Cloud Photo count, and a one-click **Export Word** button. On other pages, displays your Workspace Spec Plate and Chrome Extension pairing light. Click the rail toggle on the edge anytime to collapse or expand it.
- **Phone Layout:** The top bar holds your Workspace dropdown, `Defaults`, and `Day / Night` switch. The bottom bar holds your main navigation tabs.

### Module Directory (`01` to `13`)

| Module | Page Address | What Is Inside & When to Open It |
| :--- | :--- | :--- |
| **01 Command Deck** | `/` | Home overview showing whether today's report is started, scheduled meetings, open follow-up items, quick PDF search, inline trench and pipe volume calculators, and tracker counts. |
| **02 Daily Reports** | `/reporting` | Launchpad with **Quick Create** to start today's report with weather and defaults pre-filled, **New Report**, **Scan Document**, **Voice Dictation**, **Talk It Through**, **Backfill Reports**, and recent reports. |
| **03 New Daily Report** | `/report/new` | Full report editor with the **Prior Shift Continuity** banner, **General Info** and **Fetch Weather**, **Schedule**, **Activities** list, **Daily Field Photos**, top-right **RE & DRB Audit** and **Sync Trackers** buttons, and the bottom-right floating **Report Chat** button. |
| **04 Report Log** | `/history` | Searchable archive of every Draft and Submitted report by date, keyword, or status. Click any row to open that report. |
| **05 Scan & Dictate** | `/scan` | Standalone uploader for contractor timesheets, Extra Work tickets, Consultant site-visit records, or voice recordings. |
| **06 Makeup Backfill** | `/backfill` | Drop a batch of scanned contractor timesheets and subcontractor emails across missed past dates. Groups files by work date, filters out-of-scope tunnel sheets, fetches historical weather, and builds one draft report per date. |
| **07 Tasks & Meetings** | `/tasks` | Scheduled reminders, checklists, and a two-hour meeting recorder that produces structured meeting notes and pushes a summary bullet straight into that date's daily report. |
| **08 Email Studio** | `/email` | Turns report activities or rough notes into direct Resident Engineer update emails and stores project contacts. |
| **09 Specs & Calculators** | `/tools` | Six tabs: **Station Index** for drawing station lookup and Plan PDF upload, **PDF Search** for deep spec and submittal Q&A, **Pipe Volume**, **Excavation**, **Converter**, and **Concrete**. |
| **10 PMWeb Extension** | `/extension` | One-click download of `PMWeb-AutoFill-Extension.zip`, live Chrome pairing check, and four-step installation instructions. |
| **11 Workspace Settings** | `/settings` | Three tabs: **Workspace & Defaults** for project defaults, shift times, companies, vocabulary, Gemini API key, Carbon toggle, and local Word save folder; **Resource Codes** for `LL-` and `LE-` codes; and **Templates**. |
| **12 Operators & Access** | `/users` | Admin-only page to approve team accounts, change the team invite code, reset passwords, and manage access. |
| **13 App Map & Guide** | `/guide` | Built-in searchable copy of this guide right inside the app. |

---

## 2. First Open, Getting an API Key & Setting Defaults

### Step 1: Create Your Account & Sign In
1. Open the app in Google Chrome, the Windows desktop app, or the Android app.
2. Click **Create Account** on the sign-in screen.
3. Enter your full name, your initials for Word filenames such as `Morena Conveyance North - Daily-TW-12-04-2026.docx`, your email, your password, and the team invite code if prompted. On the Team server, the invite code is `MCN-TEAM-2026` until an admin changes it on **12 Operators & Access**.

### Step 2: Get & Save Your Google Gemini API Key
1. Click **GEMINI AI KEY: SETUP** at the bottom of the left rail, or open **11 Workspace Settings** and scroll to **Step-by-Step Key Guide & Tester**.
2. Open https://aistudio.google.com/apikey in your browser and sign in with your Google account.
3. Click **Create API key** and copy the key starting with `AIza`.
4. Paste the key into the app's API Key box and click **Verify & Save Key**.
   - Your key is stored encrypted inside the server database on persistent storage. Clearing browser cache or switching between phone and PC never erases it.
   - **Free Key vs. Paid Key:** Every everyday task—including voice dictation, rewrites, report chat, photo scans, and ticket drops—runs on **Gemini 4 Hydrogen**, which works on both Free and Paid Google AI Studio keys. When **Use Gemini 4 Carbon for Deep Plan, Spec & DRB Checks** is turned on in Settings, four heavy tasks run on **Gemini 4 Carbon**: Plan PDF Station Indexing, Smart PDF Spec Search, Pre-Submit DRB Audit, and Master Schedule or Dispatch Parsing. If your key is on the Free tier, those four tasks automatically fall back to **Gemini 4 Hydrogen** without failing.

### Step 3: Complete the 4-Step Defaults Wizard
The **Defaults Wizard** opens automatically on your first sign-in, and you can reopen it anytime by clicking **Defaults Wizard** in the top bar:
1. **Project & Role:** Enter your Project Name, Contract Number, City, ZIP code for weather lookup, Prime Contractor, Resident Engineer, and your Name and Initials.
2. **Shift Hours:** Set your own normal start and stop times—which fill the report header and PMWeb's Main tab—separately from the contractor's normal start and stop times, which fill manpower and equipment rows.
3. **Contractors & Codes:** Select the contractors you want in your Company dropdowns and keep standard PMWeb `LL-` and `LE-` resource codes enabled.
4. **Word Filename & Save Folder:** Choose your Word naming pattern and optionally pick a local PC folder so exported Word files save straight into that folder.

---

## 3. Every Way Dictation Can Run — All 5 Voice Modes

Every voice mode runs in **two steps**: Step 1 transcribes what you spoke into plain text without forcing JSON so the model never invents construction work, and Step 2 structures your verified words using your Project Station Index and Resident Engineer writing rules.

| Voice Mode | Where the Button Is | How to Run It & When to Use It |
| :--- | :--- | :--- |
| **1. Dictate All** | Open a report, go to the **Activities** header, and click **Dictate All**; or open **02 Daily Reports** and click **Voice Dictation** | **Best for dictating your entire shift in one take.** Click **Dictate All**, talk through every crew and location in whatever order comes to mind, and click Stop. Review or edit the transcript shown on screen, then click **Build Activities**. Each location becomes its own Activity card with PMWeb crew and equipment codes, chronological bullets, verified plan stations, and General Notes. |
| **2. Smart Dictate** | Expand one Activity card and click **Dictate** at the top-right of `Work Summary` | **Best for adding to or updating a single location.** Click **Dictate**, speak what happened at that work area—crew, machines, hours, work performed, and quantities—and click **Stop**. Merges bullets, stations, manpower, and equipment into that one activity card only. |
| **3. Talk It Through** | Open **01 Command Deck** or **02 Daily Reports** and click **Talk It Through** | **Best while driving or walking at the end of shift.** Talks back and forth like a colleague. One sentence can answer multiple items at once, tracks what is still missing across each work area, saves your unfinished session if you switch between phone and PC, and writes the complete report once every gap is settled. |
| **4. Walk Me Through It** | Click **03 New Daily Report** and pick your project, or click **Walk me through it** at the top-right of an open report | **Best when you want fixed step-by-step prompts.** Walks through `Locations`, `Start/Stop Time`, `Traffic Control`, `Work Performed`, `Crew`, `Equipment`, and `Visitors/Testing` one prompt at a time by voice or text, then builds the report. |
| **5. Report Chat Voice Mic** | Click the orange floating **Sparkles** button at the bottom-right of any open report, then tap the **Mic** icon | **Best for hands-free edits to an open report.** Speak commands like *"Change company to Picket Fences on Activity 2"*, *"Bring over the crew from 11/18"*, or *"Add a bullet on Activity 1 that four density tests passed between 97.9 and 98.9 percent."* Review the preview and click **Apply**. |

---

## 4. How to Use Every AI Assistant & Resident Engineer Tool

1. **Drawing & Station Index** under **09 Specs & Calculators**, **Station Index** tab:
   - Stores verified plan stations per workspace. Morena Conveyance North workspaces come pre-loaded with 118 drawing-verified locations covering parks, tunnels, 21 street blocks, vaults `AV-11` through `AV-15` and `BO-5` through `BO-9`, manways `#37` through `#54`, cathodic test stations `CTS-30` through `CTS-55` and `ICCP-6`, all 111 curb ramps `#229` through `#332`, and all 314 traffic loops.
   - **Indexing Any Other Project:** Under **Upload Contract Plan Set PDF**, select your project's civil plan PDF, enter an optional page range, and click **Index Plan Stations**. Gemini 4 Carbon reads the sheets and saves your project's stations to that workspace.
   - **Inside Any Activity Card:** Typing a work location beneath `Work Area` shows one-click **Apply 48-in FM** and **Apply 30-in Brine** station buttons. Typing a multi-mile street like `Genesee Ave` without a cross street shows clickable block buttons instead of guessing a corridor station range.
2. **Floating Report Chat** via the orange **Sparkles** button at the bottom-right of an open report:
   - Updates General Info, creates or edits or deletes activities, moves crews between activities, pulls real crews from earlier dates when you name the date, and reads your uploaded paving or digout schedule. Changes only take effect after you click **Apply**.
3. **Inside-Activity Summary Toolbar** above each activity's `Work Summary` box:
   - **Rewrite:** Turns rough notes into direct, past-tense Resident Engineer bullets with zero parentheses, keeps `Start Time:` and `End Time:` at the top, and pairs stated test numbers with verified City Whitebook and Greenbook tolerances.
   - **Check:** Flags AI buzzwords, parenthetical clutter, wrong tense, or vague unquantified phrases without altering your text until you click **Apply** on the items you want.
   - **AI Assistant:** Checks Who, What, Where, and When on that single activity, asks short questions only for missing facts, and generates bullets.
   - **Scan Timesheet, Camera & Media:** Reads a foreman's paper timesheet or a site photo or video clip straight into that activity.
4. **Drop In Ticket / Test** on the **Activities** section header:
   - Upload a Kleinfelder compaction report, CWI weld sheet, Cal Portland concrete ticket, RJ Noble asphalt ticket, or subcontractor daily email. Pulls every test percentage, mix ID, tonnage or cubic-yard figure, and arrival/departure window, adds outside testers to Consultant Manpower, and merges clean bullets into an existing or new activity.
5. **Scan Photos Into Report** inside the **Daily Field Photos** section at the bottom of a report:
   - Reads every uploaded shift photo for that report date using the **burned-in visual Timemark or camera timestamp** rather than the 12-hour filename, flags any image carrying a Google Photos AI watermark, extracts readable ticket or gauge numbers, and gives one-click **Add Bullet** and **Create Activity** buttons for field work not yet written up.
6. **RE & DRB Audit + Claim Shield** at the top-right of an open report:
   - Run before submitting. Catches zero-hour rows, missing Start or End times, blank stations with one-click **Apply Station** buttons, missing test notes on backfill or paving or concrete, and MCN concrete scope mix-ups where `AR Concrete` pours curb ramps and cross gutters while `Brino Builders` pours curb and gutter, sidewalk, bus pads, and flatwork.
   - **Claim Shield:** Whenever an activity mentions `extra work`, `T&M`, `waterline break`, `utility strike`, or `standby`, prompts you for the four Dispute Review Board facts—clock start and stop, idle versus re-tasked crew and machines, plan sheet or DigAlert or ticket reference, and Resident Engineer direction—plus a one-click **Flag Activity Rows as Extra Work** button.
7. **Sync Trackers** at the top-right of an open report:
   - Pulls installed pipe footage, asphalt tonnage, concrete yardage or square footage, curb ramps, traffic loops, excavation runs, punch list items, and drawing redlines into **Project Trackers**, using the report ID so syncing a report twice never creates duplicates.

---

## 5. Copying One Day Over to Another Day — All 3 Ways

1. **Carry Over Crews & Locations Only — Best When Starting Today's Shift:**
   - Open today's report at **03 New Daily Report**.
   - In the **Prior Shift Continuity** banner right above General Info, click **Carry Over Crews & Locations**.
   - Copies the prior shift's Work Areas, Stations, Manpower rows, and Equipment rows into today's report with **blank summaries**, so yesterday's work narrative never carries over by mistake.
2. **Copy an Entire Past Report — Best When Duplicating a Full Day:**
   - Open the past report from **04 Report Log**.
   - Change **Report Date** in General Info to the new date.
   - Click the **Save as a copy** icon—the double-disk icon on the left side of the top-right `Save` and `Submit` bar. That creates a brand-new Draft report on the new date and leaves the original report untouched.
3. **Pull Specific Crews From Any Date by Voice or Chat:**
   - Open **Report Chat** or dictate into an activity and name the date, such as *"Bring over the OHLA crew and equipment from 11/18"* or *"Same crew as yesterday at Blow-Off 5."* The server reads that date's saved report and copies the exact crew and equipment rows.

---

## 6. Saving, Exporting to Word & Submitting

1. **Save & Auto-Save:** A brand-new report stays in memory until you click **Save** the first time. Once saved once, every edit auto-saves two seconds after you stop typing and updates the `SAVED` badge in the top bar.
2. **Stamp Crew End Times:** Inside each Activity card, confirm the finish time in the **End Time** bar above the resource tables and click **Apply End Time** so every crew and machine row gets exact shift hours.
3. **Run RE & DRB Audit:** Click **RE & DRB Audit** at the top-right and clear any flagged items.
4. **Export to Word:** Click **Preview report** to inspect the formatted page layout, or click **Export to Word** in the top bar or right rail to download `<Project> - Daily-<Initials>-<MM-DD-YYYY>.docx` with the six-column Consolidated Resource table.
5. **Submit in App:** Click **Submit** at the top-right to mark the report `submitted` in your Report Log and save your Word copy.

---

## 7. PMWeb Chrome Extension — Setup & Every Control Explained

### Part A: One-Time Installation in Google Chrome
1. Click **10 PMWeb Extension** in the left rail and click **Download Extension (.zip)**. On the Team server, the downloaded ZIP is automatically pre-stamped with the Team server's URL.
2. Right-click `PMWeb-AutoFill-Extension.zip` in your Downloads folder and click **Extract All...** so you have a normal unzipped folder.
3. Open a new tab in Google Chrome, type `chrome://extensions` in the address bar, and turn **Developer mode** at the top-right **ON**.
4. Click **Load unpacked** at the top-left and select the unzipped `PMWeb-AutoFill-Extension` folder that contains `manifest.json`.
5. Switch back to the app tab and click **Verify Pairing Now**, or refresh the app page once. Your sign-in token and active workspace pair automatically. If PMWeb ever says `Sign-in needed`, open **11 Workspace Settings**, click **Copy Token**, and paste it into the PMWeb panel once.

### Part B: Using Every Part of the Extension Inside PMWeb
When you open any `pmweb.com` Daily Report record in Chrome, the white **PMWeb Auto-Fill** side panel appears on the right side of the page. Press **Alt + Shift + P** anytime to hide or reopen the panel.

> [!IMPORTANT]
> **Sunday Night Shift Rule:** Every Shift box in PMWeb Auto-Fill starts on `Day`. Before running Auto-Fill for a **Sunday night shift**, change **Shift** to **Night** so PMWeb sets Day Type to `1 -Working Day` instead of `2 -Non-Working Day`. Saturdays, Sunday day shifts, and City Whitebook holidays automatically set `2 -Non-Working Day`.

1. **Workspace & Report Picker:**
   - Check that the **Workspace** dropdown in the extension matches your active project.
   - Type a date like `8/14`, project name, or location into the **Report** search box and click the report row to select it. Click **Refresh list** anytime you save fresh edits in the app.
2. **Auto-Fill Everything — Complete 5-Phase Fill:**
   - Type the PMWeb **Record #**, or leave it blank if that record is already open on screen.
   - Pick **Shift**: `Day`, `Evening`, or `Night`.
   - Set **Rows already on Labor and Equipment** to `Add to what is there` for an empty record, or `Fill the rows already there` when updating existing rows.
   - Click **Auto-Fill Everything**. Runs five phases in order:
     - **Phase 1:** Fills Main tab weather, temperature high and low, wind, and shift hours.
     - **Phase 2:** Fills Safety tab defaults and the On-Site Activities grid with Location, Company, and Description split cleanly.
     - **Phase 3:** Opens PMWeb's Labor and Equipment picker and fills all 11 Combined Resource columns—resource code, trade, company, quantity, hours, start time, finish time, and pay type.
     - **Phase 4:** Sets the City Day Type dropdown and reads the selected value back to verify PMWeb accepted it.
     - **Phase 5:** Writes the General Notes tab.
3. **Queue — Filing Several Days Back-to-Back:**
   - Check the **Queue** box beside multiple reports in the Report list.
   - Enter each queued report's PMWeb Record # and Shift, then click **Run the next one** to fill them in sequence.
4. **One Step at a Time — Individual Tab Buttons:**
   - Use these individual buttons whenever PMWeb times out midway through a run so you never double-add rows on tabs that already finished:
     - Click **Fetch resources** and then **Fill Labor and Equipment** to run only the Labor and Equipment tab.
     - Click **Fetch activities** and then **Fill activities** to run only the On-Site Activities grid.
     - Click **Fill notes** to write only the General Notes tab.
5. **Attach Photos:**
   - Upload your shift photos into the report's **Daily Field Photos** section in the app first.
   - Open that exact date's saved PMWeb record and click **Attach photos**. The extension checks that the saved Report Date matches, skips any photo filenames already on PMWeb's Attachments grid, and uploads the rest in groups of up to six photos at a time.
6. **Submit Draft Reports:**
   - Click **Submit this Draft report** to submit the open Draft record through PMWeb's Workflow tab, or click **Submit All Draft Reports** to submit remaining Draft records in batch.
7. **Find New PMWeb Resources:**
   - Reads PMWeb's live resource picker tree and saves any newly added City `LL-` or `LE-` codes back into your workspace.
