// Microsoft sign-in (MSAL device-code flow) with an encrypted on-disk token cache.
const { shell, safeStorage } = require('electron');
const fs = require('fs');
const { PublicClientApplication } = require('@azure/msal-node');
const ctx = require('../context');
const { getDataPath } = require('../paths');
const { loadSettings } = require('../storage/settings');

let msalClient = null;

function getCachePath() {
    return getDataPath('msal-cache.json');
}

const tokenCachePlugin = {
    beforeCacheAccess: async (cacheContext) => {
        const cachePath = getCachePath();
        if (fs.existsSync(cachePath)) {
            try {
                const encryptedData = fs.readFileSync(cachePath);
                let data = encryptedData;

                // Decrypt if possible (only works on the same machine/user)
                if (safeStorage.isEncryptionAvailable()) {
                    try {
                        data = safeStorage.decryptString(encryptedData);
                    } catch (e) {
                        console.warn('Failed to decrypt MSAL cache, might be from a different machine/user. Resetting cache.');
                        data = null;
                    }
                }

                if (data) {
                    cacheContext.tokenCache.deserialize(data);
                    console.log('MSAL Cache loaded and decrypted from disk.');
                }
            } catch (e) {
                console.error('Failed to load MSAL cache:', e);
            }
        }
    },
    afterCacheAccess: async (cacheContext) => {
        const cachePath = getCachePath();
        if (cacheContext.cacheHasChanged) {
            try {
                let data = cacheContext.tokenCache.serialize();
                let finalData = data;

                // Encrypt if possible
                if (safeStorage.isEncryptionAvailable()) {
                    finalData = safeStorage.encryptString(data);
                }

                fs.writeFileSync(cachePath, finalData);
                console.log('MSAL Cache encrypted and saved to disk.');
            } catch (e) {
                console.error('Failed to save MSAL cache:', e);
            }
        }
    },
};

// All delegated Microsoft Graph scopes the app uses. Interactive sign-in requests this
// full set so a single consent covers SharePoint reads AND sending mail (leak/certificate
// emails) — preventing a later background device-code prompt just for Mail.Send.
const APP_SCOPES = ['Files.Read.All', 'Sites.Read.All', 'Sites.ReadWrite.All', 'Mail.Send'];

// options.silentOnly: when true, never fall back to an interactive device-code sign-in —
//   throw instead. Background senders (leak/cert email) use this so they fail and retry
//   quietly rather than launching a Microsoft login the user never initiated.
async function getAccessToken(scopes = ['Files.Read.All', 'Sites.Read.All'], { silentOnly = false } = {}) {
    const settings = loadSettings();
    const mainWindow = ctx.mainWindow;

    // Prioritize file settings (which default to .env if empty).
    const clientId = settings.clientId || process.env.AZURE_CLIENT_ID;
    const tenantId = settings.tenantId || process.env.AZURE_TENANT_ID;

    if (!clientId || !tenantId) {
        console.error('Azure AD credentials missing');
        throw new Error('Azure AD Credentials Missing: Please enter Client ID and Tenant ID in Settings.');
    }

    // Check if configuration changed, needing a new client
    if (msalClient) {
        if (msalClient._customClientId !== clientId || msalClient._customTenantId !== tenantId) {
            console.log('Configuration changed, resetting MSAL client.');
            msalClient = null;
        }
    }

    if (!msalClient) {
        msalClient = new PublicClientApplication({
            auth: {
                clientId: clientId,
                authority: `https://login.microsoftonline.com/${tenantId}`
            },
            cache: {
                cachePlugin: tokenCachePlugin
            }
        });
        msalClient._customClientId = clientId;
        msalClient._customTenantId = tenantId;
    }

    try {
        const tokenCache = msalClient.getTokenCache();
        const accounts = await tokenCache.getAllAccounts();

        if (accounts.length > 0) {
            console.log(`Found ${accounts.length} cached accounts. Attempting silent token for: ${accounts[0].username} (scopes: ${scopes.join(', ')})`);
            const silentRequest = {
                account: accounts[0],
                scopes: scopes,
            };
            try {
                const result = await msalClient.acquireTokenSilent(silentRequest);
                console.log('✅ Silent token acquisition successful.');
                console.log('   Token expires:', result.expiresOn);
                if (mainWindow) mainWindow.webContents.send('auth-message', ''); // Clear message if successful
                return result.accessToken;
            } catch (silentError) {
                console.log('⚠️ Silent token acquisition failed:', silentError.message);
                console.log('   Error name:', silentError.name);
            }
        } else {
            console.log('⚠️ No cached accounts found in MSAL cache.');
        }
    } catch (error) {
        console.error('❌ Error accessing token cache:', error);
        // Don't return null, let flow continue to interactive or throw if critical
    }

    // Background callers (leak/certificate email) suppress interactive auth: with no
    // silent token available, throw so they can queue/retry instead of popping a login.
    if (silentOnly) {
        throw new Error('Microsoft sign-in required to send email. Open the Dashboard and click "Refresh Job List" to sign in, then try again.');
    }

    try {
        console.log('🔐 Initiating device code flow...');
        console.log('   Client ID:', clientId);
        console.log('   Tenant ID:', tenantId);

        // Consent to the full app scope set during interactive sign-in (not just the
        // scopes this call needed) so Mail.Send is granted up front alongside SharePoint.
        const interactiveScopes = [...new Set([...scopes, ...APP_SCOPES])];

        const authResponse = await msalClient.acquireTokenByDeviceCode({
            scopes: interactiveScopes,
            // No timeout - use MSAL default (900 seconds / 15 minutes)
            deviceCodeCallback: (response) => {
                console.log('📱 Device code received:', response.userCode);
                console.log('   Verification URI:', response.verificationUri);
                console.log('   Expires in:', response.expiresIn, 'seconds');
                // Open the browser for them automatically!
                if (response.verificationUri) {
                    shell.openExternal(response.verificationUri);
                }
                if (ctx.mainWindow) {
                    ctx.mainWindow.webContents.send('auth-message', response.message);
                }
            }
        });

        console.log('✅ Authentication successful!');
        console.log('   Account:', authResponse.account?.username);
        console.log('   Token expires:', authResponse.expiresOn);
        console.log('   Scopes:', authResponse.scopes?.join(', '));

        if (ctx.mainWindow) ctx.mainWindow.webContents.send('auth-message', ''); // Clear message
        return authResponse.accessToken;
    } catch (error) {
        console.error('❌ Auth Error during device code flow:');
        console.error('   Name:', error.name);
        console.error('   Message:', error.message);
        console.error('   Error code:', error.errorCode);
        console.error('   Suberror:', error.subError);

        // Propagate the actual error message
        throw new Error(`Authentication Failed: ${error.message}`);
    }
}

async function getSharePointRestToken(hostname) {
    // Acquires a SharePoint-REST-scoped delegated token using the existing MSAL client.
    // Attachment downloads on classic SP lists require this audience (Graph v1 does not expose them).
    if (!msalClient) {
        // Force Graph flow first so msalClient exists with the user's account in cache.
        await getAccessToken();
    }
    const tokenCache = msalClient.getTokenCache();
    const accounts = await tokenCache.getAllAccounts();
    if (accounts.length === 0) {
        throw new Error('No signed-in account available for SharePoint REST token');
    }
    const scopes = [`https://${hostname}/AllSites.Read`];
    try {
        const result = await msalClient.acquireTokenSilent({ account: accounts[0], scopes });
        return result.accessToken;
    } catch (silentErr) {
        console.log('⚠️ Silent SP REST token failed, running device-code consent for SP scope:', silentErr.message);
        const result = await msalClient.acquireTokenByDeviceCode({
            scopes,
            deviceCodeCallback: (response) => {
                console.log('📱 SP REST consent device code:', response.userCode);
                if (response.verificationUri) shell.openExternal(response.verificationUri);
                if (ctx.mainWindow) ctx.mainWindow.webContents.send('auth-message', response.message);
            }
        });
        if (ctx.mainWindow) ctx.mainWindow.webContents.send('auth-message', '');
        return result.accessToken;
    }
}

// Username of the signed-in account ('' if none / unknown). Best effort.
async function getSignedInUsername() {
    try {
        const accounts = await msalClient?.getTokenCache().getAllAccounts();
        return accounts?.[0]?.username || '';
    } catch (_) {
        return '';
    }
}

function logout() {
    const cachePath = getCachePath();
    if (fs.existsSync(cachePath)) fs.unlinkSync(cachePath);
    msalClient = null; // Force recreation with fresh cache state
    return { success: true };
}

module.exports = { APP_SCOPES, getAccessToken, getSharePointRestToken, getSignedInUsername, logout, getCachePath };
