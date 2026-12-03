// Daily Reporter — token & workspace origin sync
//
// Runs on the app's own pages and copies the session token and live app origin
// into the extension's storage, so the popup and PMWeb side panel never have to
// be configured by hand. Also answers PMWEB_EXT_PING from the app's Extension
// Hub page so the app can verify live installation & pairing status.

(function syncToken() {
    const TOKEN_KEY = 'auth_token';
    const WORKSPACE_KEY = 'active_workspace_id';

    function readKey(k) {
        try {
            return localStorage.getItem(k) || '';
        } catch (e) {
            return '';
        }
    }

    function currentOrigin() {
        try {
            return window.location.origin || '';
        } catch (e) {
            return '';
        }
    }

    function notifyPagePaired(hasToken) {
        try {
            window.postMessage(
                {
                    type: 'PMWEB_EXT_STATUS',
                    installed: true,
                    paired: Boolean(hasToken),
                    origin: currentOrigin(),
                },
                window.location.origin
            );
        } catch (e) {
            // ignore
        }
    }

    function sync() {
        const token = readKey(TOKEN_KEY);
        const wsId = readKey(WORKSPACE_KEY);
        const origin = currentOrigin();

        chrome.storage.local.get(['apiToken', 'apiBase', 'activeWorkspaceId'], (stored) => {
            const updates = {};
            if (origin && stored.apiBase !== origin) {
                updates.apiBase = origin;
            }
            if (wsId && stored.activeWorkspaceId !== wsId) {
                updates.activeWorkspaceId = wsId;
            }
            if (token) {
                if (stored.apiToken !== token) {
                    updates.apiToken = token;
                }
                if (Object.keys(updates).length > 0) {
                    chrome.storage.local.set(updates, () => {
                        console.log('[token-sync] Synced app session & workspace to extension');
                        notifyPagePaired(true);
                    });
                } else {
                    notifyPagePaired(true);
                }
            } else {
                if (Object.keys(updates).length > 0) {
                    chrome.storage.local.set(updates);
                }
                if (stored.apiToken) {
                    chrome.storage.local.remove(['apiToken'], () => {
                        console.log('[token-sync] App signed out — cleared extension token');
                        notifyPagePaired(false);
                    });
                } else {
                    notifyPagePaired(false);
                }
            }
        });
    }

    sync();

    let lastSeen = readKey(TOKEN_KEY) + '|' + readKey(WORKSPACE_KEY);
    let ticks = 0;
    const MAX_TICKS = 60;
    const timer = setInterval(() => {
        const cur = readKey(TOKEN_KEY) + '|' + readKey(WORKSPACE_KEY);
        if (cur !== lastSeen) {
            lastSeen = cur;
            sync();
        }
        if (++ticks >= MAX_TICKS) clearInterval(timer);
    }, 2000);

    window.addEventListener('storage', (e) => {
        if (e.key === TOKEN_KEY || e.key === WORKSPACE_KEY) sync();
    });

    window.addEventListener('message', (e) => {
        if (e.source !== window || !e.data) return;
        if (e.data.type === 'PMWEB_EXT_PING' || e.data.type === 'PMWEB_EXT_FORCE_SYNC') {
            sync();
        }
    });
})();
