// PMWeb Auto-Fill - background service worker
//
// Fetches one report date's photos for the PMWeb Attachments tab.
// Primary source: the authenticated Daily Reporter cloud API (`/api/photos/<date>`),
// scoped to the signed-in user's active workspace so any inspector on any PC can
// attach photos uploaded in the web or mobile app.
// Fallback (Terry's local PC only): `http://127.0.0.1:8765` local photo server
// when zero cloud photos exist for that date.

const PHOTO_SERVER_DEFAULT = 'http://127.0.0.1:8765';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function localServerBase(base) {
    const b = String(base || PHOTO_SERVER_DEFAULT).trim().replace(/\/+$/, '');
    if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(b)) {
        return null;
    }
    return b;
}

async function getCloudAuth() {
    const stored = await chrome.storage.local.get(['apiBase', 'apiToken']);
    return {
        apiBase: String(stored.apiBase || '').trim().replace(/\/+$/, ''),
        apiToken: String(stored.apiToken || '').trim(),
    };
}

async function readJson(resp, label) {
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
        throw new Error(body.detail || body.error || `${label} answered HTTP ${resp.status}`);
    }
    return body;
}

function base64Of(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
}

async function listPhotos(msg) {
    if (!DATE_RE.test(msg.date || '')) throw new Error(`"${msg.date}" is not a report date`);

    // 1. Check authenticated cloud workspace photos first
    const { apiBase, apiToken } = await getCloudAuth();
    let cloudErr = null;
    if (apiBase && apiToken) {
        try {
            const resp = await fetch(`${apiBase}/api/photos/${msg.date}`, {
                headers: { 'Authorization': `Bearer ${apiToken}` },
                cache: 'no-store',
            });
            const body = await readJson(resp, 'Workspace photo service');
            const cloudFiles = (body.files || []).map((f) =>
                typeof f === 'string'
                    ? { name: f, size: 0, source: 'cloud' }
                    : Object.assign({}, f, { source: 'cloud' })
            );
            if (cloudFiles.length > 0) {
                return cloudFiles;
            }
        } catch (err) {
            cloudErr = err;
        }
    }

    // 2. Optional fallback to local 127.0.0.1 photo server if running on this PC
    const localBase = localServerBase(msg.base);
    if (localBase) {
        try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 2500);
            const resp = await fetch(`${localBase}/photos/${msg.date}`, {
                cache: 'no-store',
                signal: ctrl.signal,
            });
            clearTimeout(timer);
            const body = await readJson(resp, 'Local photo server');
            const localFiles = (body.files || []).map((f) =>
                typeof f === 'string'
                    ? { name: f, size: 0, source: 'local' }
                    : Object.assign({}, f, { source: 'local' })
            );
            if (localFiles.length > 0) {
                return localFiles;
            }
        } catch (_) {
            // Local server not running — normal on standard cloud workstations
        }
    }

    if (cloudErr) throw cloudErr;
    if (!apiToken) {
        throw new Error('Sign in to the Daily Reporter app first so the extension can access your workspace photos');
    }
    return [];
}

async function getPhoto(msg) {
    if (!DATE_RE.test(msg.date || '')) throw new Error(`"${msg.date}" is not a report date`);
    const encodedName = encodeURIComponent(msg.name || '');

    if (msg.source !== 'local') {
        const { apiBase, apiToken } = await getCloudAuth();
        if (apiBase && apiToken) {
            const url = `${apiBase}/api/photos/${msg.date}/${encodedName}`;
            const resp = await fetch(url, {
                headers: { 'Authorization': `Bearer ${apiToken}` },
                cache: 'no-store',
            });
            if (resp.ok) {
                const bytes = new Uint8Array(await resp.arrayBuffer());
                return {
                    name: msg.name,
                    type: resp.headers.get('Content-Type') || 'image/jpeg',
                    size: bytes.length,
                    base64: base64Of(bytes),
                };
            }
            if (msg.source === 'cloud') {
                await readJson(resp, 'Workspace photo service');
            }
        }
    }

    const localBase = localServerBase(msg.base);
    if (!localBase) {
        throw new Error(`Could not download photo "${msg.name}" from workspace storage`);
    }
    const url = `${localBase}/photos/${msg.date}/${encodedName}`;
    const resp = await fetch(url, { cache: 'no-store' });
    if (!resp.ok) await readJson(resp, 'Local photo server');
    const bytes = new Uint8Array(await resp.arrayBuffer());
    return {
        name: msg.name,
        type: resp.headers.get('Content-Type') || 'image/jpeg',
        size: bytes.length,
        base64: base64Of(bytes),
    };
}

async function agentPoll(msg) {
    const localBase = localServerBase(msg.base || 'http://127.0.0.1:8766');
    if (!localBase) return null;
    const resp = await fetch(`${localBase}/agent-cmd`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg.state || {}),
        cache: 'no-store',
    }).catch(() => null);
    if (!resp || !resp.ok) return null;
    return await resp.json().catch(() => null);
}

const HANDLERS = {
    PMWAP_PHOTOS_LIST: listPhotos,
    PMWAP_PHOTO_GET: getPhoto,
    PMWAP_AGENT_POLL: agentPoll,
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const handler = HANDLERS[msg && msg.type];
    if (!handler) return undefined;
    Promise.resolve()
        .then(() => handler(msg))
        .then(
            (data) => sendResponse({ ok: true, data }),
            (e) => sendResponse({ ok: false, error: (e && e.message) || String(e) })
        );
    return true;
});
