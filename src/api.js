import {
    TRANSIENT_VIES_ERRORS,
    VIES_URLS,
    buildBcbPtaxUrl,
    buildFederalRegisterUrl,
    normalizeBcbPtaxItems,
    normalizeFederalRegisterDoc,
    normalizeViesResult,
    parseEuVatInput,
} from './parser.js';

const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_BACKOFF_MS = 1200;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Fetch JSON with AbortController timeout and polite exponential backoff on 429/5xx or transient payloads.
 */
export async function fetchJsonWithRetry(
    url,
    fetchOptions = {},
    {
        retries = DEFAULT_MAX_RETRIES,
        timeoutMs = DEFAULT_TIMEOUT_MS,
        backoffMs = DEFAULT_BACKOFF_MS,
        shouldRetryPayload = null,
    } = {},
) {
    let lastError;
    for (let attempt = 1; attempt <= retries; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(url, {
                ...fetchOptions,
                headers: {
                    Accept: 'application/json',
                    'User-Agent': 'global-b2b-compliance-mcp/1.0 (+https://apify.com)',
                    ...(fetchOptions.headers || {}),
                },
                signal: controller.signal,
            });

            if (response.status === 429 || response.status >= 500) {
                const err = new Error(`Upstream HTTP ${response.status} from ${url}`);
                if (attempt < retries) {
                    lastError = err;
                    await sleep(backoffMs * attempt);
                    continue;
                }
                throw err;
            }

            if (!response.ok) {
                throw new Error(`Upstream HTTP ${response.status} from ${url}`);
            }

            const json = await response.json();
            if (attempt < retries && typeof shouldRetryPayload === 'function' && shouldRetryPayload(json)) {
                await sleep(backoffMs * attempt);
                continue;
            }
            return json;
        } catch (err) {
            lastError = err;
            if (attempt >= retries) throw err;
            await sleep(backoffMs * attempt);
        } finally {
            clearTimeout(timer);
        }
    }
    throw lastError || new Error(`Failed to fetch ${url}`);
}


/**
 * Query Brazil Central Bank PTAX OData API and return normalized FX records.
 */
export async function fetchBcbPtaxRates({ currency = 'USD', startDate, endDate, maxItems = 25 } = {}) {
    const url = buildBcbPtaxUrl({ currency, startDate, endDate, top: maxItems });
    const json = await fetchJsonWithRetry(url);
    return normalizeBcbPtaxItems(json, currency).slice(0, maxItems);
}

/**
 * Query European Commission VIES availability status.
 */
export async function fetchViesStatus() {
    return fetchJsonWithRetry(VIES_URLS.CHECK_STATUS);
}

/**
 * Validate a single EU / XI / EL VAT number via European Commission VIES REST API.
 */
export async function validateEuViesVat(rawVatId) {
    const { countryCode, vatNumber } = parseEuVatInput(rawVatId);
    const json = await fetchJsonWithRetry(
        VIES_URLS.CHECK_VAT,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ countryCode, vatNumber }),
        },
        {
            shouldRetryPayload: (payload) => {
                const wrapperHit = Array.isArray(payload?.errorWrappers)
                    && payload.errorWrappers.some((w) => TRANSIENT_VIES_ERRORS.has(String(w?.error || '').trim().toUpperCase()));
                const userErr = String(payload?.userError || '').trim().toUpperCase();
                return wrapperHit || TRANSIENT_VIES_ERRORS.has(userErr);
            },
        },
    );
    return normalizeViesResult(json, rawVatId);
}

/**
 * Search US Federal Register documents via official v1 JSON API.
 */
export async function searchUsFederalRegister({ query = 'tariff customs Section 301', maxItems = 25 } = {}) {
    const url = buildFederalRegisterUrl({ query, perPage: maxItems });
    const json = await fetchJsonWithRetry(url);
    const docs = Array.isArray(json?.results) ? json.results : [];
    return docs.slice(0, maxItems).map(normalizeFederalRegisterDoc);
}
