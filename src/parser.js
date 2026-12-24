export const FREE_TIER_MAX_ITEMS = 5;
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const BCB_PTAX_ODATA_BASE =
    'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaPeriodo';

export const VIES_URLS = {
    CHECK_VAT: 'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number',
    CHECK_STATUS: 'https://ec.europa.eu/taxation_customs/vies/rest-api/check-status',
};

export const TRANSIENT_VIES_ERRORS = new Set([
    'MS_MAX_CONCURRENT_REQ',
    'GLOBAL_MAX_CONCURRENT_REQ',
    'SERVICE_UNAVAILABLE',
    'MS_UNAVAILABLE',
    'TIMEOUT',
    'SERVER_BUSY',
]);

export const FEDERAL_REGISTER_API_URL = 'https://www.federalregister.gov/api/v1/documents.json';

function finiteNumberOrNull(val) {
    if (val === null || val === undefined || val === '') return null;
    const num = Number(val);
    return Number.isFinite(num) ? num : null;
}

function stripHtmlTags(raw) {
    if (typeof raw !== 'string' || !raw) return null;
    const cleaned = raw
        .replace(/<(?:br|p|div|li|tr)\b[^>]*>/gi, ' ')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned || null;
}

function cleanViesField(val) {
    if (typeof val !== 'string') return null;
    const trimmed = val.replace(/\s+/g, ' ').trim();
    if (!trimmed || trimmed === '---' || trimmed === 'NOT_PROCESSED') return null;
    return trimmed;
}

/**
 * Resolve execution flags from input `mode`.
 */
export function resolveExecutionPlan({ mode = 'all' } = {}) {
    const normalized = String(mode || 'all').trim().toLowerCase();
    const validModes = ['all', 'bcb_ptax', 'eu_vies', 'us_federal_register'];
    if (!validModes.includes(normalized)) {
        throw new Error(`Invalid mode "${mode}". Expected one of: ${validModes.join(', ')}.`);
    }
    return {
        mode: normalized,
        runBcbPtax: normalized === 'all' || normalized === 'bcb_ptax',
        runEuVies: normalized === 'all' || normalized === 'eu_vies',
        runUsFederalRegister: normalized === 'all' || normalized === 'us_federal_register',
    };
}

/**
 * Cap items per source when `APIFY_USER_IS_PAYING === '0'` to prevent free-tier compute bleed.
 */
export function resolveEffectiveItemCap(maxItems = 25, apifyUserIsPaying = undefined) {
    const parsed = Number.isFinite(Number(maxItems))
        ? Math.max(1, Math.min(500, Math.trunc(Number(maxItems))))
        : 25;

    if (apifyUserIsPaying === '0') {
        return {
            effectiveMaxItems: Math.min(parsed, FREE_TIER_MAX_ITEMS),
            isFreeTierCapped: parsed > FREE_TIER_MAX_ITEMS,
        };
    }

    return { effectiveMaxItems: parsed, isFreeTierCapped: false };
}


/**
 * Convert ISO `YYYY-MM-DD` date string to Brazil BCB OData `MM-DD-YYYY` format.
 */
export function formatBcbOdataDate(isoDate) {
    const clean = String(isoDate || '').trim();
    if (!ISO_DATE_RE.test(clean)) {
        throw new Error(`Invalid ISO date "${isoDate}": expected YYYY-MM-DD.`);
    }
    const [year, month, day] = clean.split('-');
    const m = Number(month);
    const d = Number(day);
    if (m < 1 || m > 12 || d < 1 || d > 31) {
        throw new Error(`Out-of-range calendar date "${isoDate}".`);
    }
    return `${month}-${day}-${year}`;
}

/**
 * Compute default 7-day ISO date window for BCB PTAX queries.
 */
export function resolveDefaultPtaxWindow(startDate, endDate, now = new Date()) {
    const endIso = endDate ? String(endDate).trim() : now.toISOString().slice(0, 10);
    formatBcbOdataDate(endIso);
    let startIso = startDate ? String(startDate).trim() : '';
    if (!startIso) {
        const endMs = Date.parse(`${endIso}T00:00:00Z`);
        startIso = new Date(endMs - 7 * 86400_000).toISOString().slice(0, 10);
    }
    formatBcbOdataDate(startIso);
    return { startIso, endIso };
}

/**
 * Build Brazil Central Bank PTAX OData query URL (`CotacaoMoedaPeriodo`).
 */
export function buildBcbPtaxUrl({ currency = 'USD', startDate, endDate, top = 25 } = {}) {
    const cleanCurrency = String(currency || 'USD').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cleanCurrency)) {
        throw new Error(`Invalid ISO currency "${currency}": expected 3-letter code like USD or EUR.`);
    }
    const { startIso, endIso } = resolveDefaultPtaxWindow(startDate, endDate);
    const bcbStart = formatBcbOdataDate(startIso);
    const bcbEnd = formatBcbOdataDate(endIso);
    const safeTop = Math.max(1, Math.min(500, Math.trunc(Number(top) || 25)));

    const params = new URLSearchParams({
        '@moeda': `'${cleanCurrency}'`,
        '@dataInicial': `'${bcbStart}'`,
        '@dataFinalCotacao': `'${bcbEnd}'`,
        '$top': String(safeTop),
        '$format': 'json',
    });
    return `${BCB_PTAX_ODATA_BASE}(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?${params.toString()}`;
}

/**
 * Normalize Brazil Central Bank PTAX OData JSON response into dataset records.
 */
export function normalizeBcbPtaxItems(json, currency = 'USD') {
    const cleanCurrency = String(currency || 'USD').trim().toUpperCase();
    const rows = Array.isArray(json?.value) ? json.value : [];
    return rows.map((row) => {
        const quotedAt = row?.dataHoraCotacao ? String(row.dataHoraCotacao).trim() : null;
        const dateMatch = quotedAt ? quotedAt.match(/^(\d{4}-\d{2}-\d{2})/) : null;
        const date = dateMatch ? dateMatch[1] : null;
        const bulletin = row?.tipoBoletim ? String(row.tipoBoletim).trim() : 'Quote';
        const buyRate = finiteNumberOrNull(row?.cotacaoCompra);
        const sellRate = finiteNumberOrNull(row?.cotacaoVenda);

        return {
            record_type: 'bcb_ptax_rate',
            jurisdiction: 'BR',
            reference_id: `${cleanCurrency}/BRL-${date || 'unknown'}-${bulletin}`,
            date,
            quoted_at: quotedAt,
            currency: cleanCurrency,
            bulletin_type: bulletin,
            buy_rate: buyRate,
            sell_rate: sellRate,
            parity_buy: finiteNumberOrNull(row?.paridadeCompra),
            parity_sell: finiteNumberOrNull(row?.paridadeVenda),
            title_or_entity: `BCB PTAX ${cleanCurrency}/BRL (${bulletin})`,
            status_or_value: `Buy ${buyRate ?? 'n/a'} / Sell ${sellRate ?? 'n/a'} BRL`,
            valid: null,
            url: BCB_PTAX_ODATA_BASE,
        };
    });
}


/**
 * Split and normalize an EU / Northern Ireland (`XI`) / Greece (`EL`) VAT identifier.
 */
export function parseEuVatInput(rawVatId) {
    const cleaned = String(rawVatId || '')
        .toUpperCase()
        .replace(/[\s.-]+/g, '')
        .trim();

    const match = cleaned.match(/^([A-Z]{2})([A-Z0-9]{2,14})$/);
    if (!match) {
        throw new Error(`Invalid EU VAT ID "${rawVatId}": expected 2-letter country prefix + VAT number (e.g. IE6388047V, XI123456789, EL094014201).`);
    }

    // VIES uses 'EL' for Greece (users occasionally supply ISO 'GR') and 'XI' for Northern Ireland
    const countryCode = match[1] === 'GR' ? 'EL' : match[1];
    const vatNumber = match[2];
    return {
        countryCode,
        vatNumber,
        normalizedVatId: `${countryCode}${vatNumber}`,
    };
}

/**
 * Normalize European Commission VIES REST response (handles both valid checks and `errorWrappers`).
 */
export function normalizeViesResult(json, inputVat = '') {
    const fallbackParsed = (() => {
        try {
            return inputVat ? parseEuVatInput(inputVat) : null;
        } catch {
            return null;
        }
    })();

    const countryCode = String(json?.countryCode || fallbackParsed?.countryCode || '').toUpperCase() || null;
    const vatNumber = String(json?.vatNumber || fallbackParsed?.vatNumber || '').toUpperCase() || null;
    const referenceId = countryCode && vatNumber ? `${countryCode}${vatNumber}` : String(inputVat || '');
    const rawErrors = Array.isArray(json?.errorWrappers)
        ? json.errorWrappers.map((w) => String(w?.error || '').trim()).filter(Boolean)
        : [];
    const userError = typeof json?.userError === 'string' ? json.userError.trim().toUpperCase() : '';
    if (userError && userError !== 'VALID' && userError !== 'INVALID') {
        rawErrors.push(userError);
    }
    const errorCodes = [...new Set(rawErrors)];
    const actionSucceed = json?.actionSucceed !== false && errorCodes.length === 0;
    const rawValid = json?.valid === true || json?.isValid === true;
    const valid = actionSucceed ? rawValid : null;
    const validationState = !actionSucceed ? 'INDETERMINATE' : (valid ? 'VALID' : 'INVALID');
    const retryable = errorCodes.some((c) => TRANSIENT_VIES_ERRORS.has(c.toUpperCase()));
    const requestDate = json?.requestDate ? String(json.requestDate) : null;
    const date = requestDate && /^\d{4}-\d{2}-\d{2}/.test(requestDate) ? requestDate.slice(0, 10) : null;
    const traderName = cleanViesField(json?.name) || cleanViesField(json?.traderName);
    const address = cleanViesField(json?.address);
    const statusLabel = !actionSucceed
        ? `VIES_ERROR: ${errorCodes.join(', ') || 'UNAVAILABLE'}`
        : valid
            ? 'VALID'
            : 'INVALID';

    return {
        record_type: 'eu_vies_vat_check',
        jurisdiction: countryCode || 'EU',
        reference_id: referenceId,
        country_code: countryCode,
        vat_number: vatNumber,
        date,
        request_date: requestDate,
        valid,
        validation_state: validationState,
        action_succeed: actionSucceed,
        retryable,
        error_codes: errorCodes,
        request_identifier: cleanViesField(json?.requestIdentifier),
        title_or_entity: traderName || referenceId,
        address,
        status_or_value: statusLabel,
        currency: null,
        buy_rate: null,
        sell_rate: null,
        url: VIES_URLS.CHECK_VAT,
    };
}

/**
 * Build US Federal Register API v1 documents search URL.
 */
export function buildFederalRegisterUrl({ query = 'tariff customs Section 301', perPage = 25, page = 1 } = {}) {
    const cleanQuery = String(query ?? '').trim();
    const safePerPage = Math.max(1, Math.min(100, Math.trunc(Number(perPage) || 25)));
    const safePage = Math.max(1, Math.trunc(Number(page) || 1));

    const params = new URLSearchParams({
        per_page: String(safePerPage),
        page: String(safePage),
    });
    if (cleanQuery) {
        params.set('conditions[term]', cleanQuery);
    }
    return `${FEDERAL_REGISTER_API_URL}?${params.toString()}`;
}

/**
 * Normalize a US Federal Register API v1 document object.
 */
export function normalizeFederalRegisterDoc(doc) {
    const agencies = Array.isArray(doc?.agencies)
        ? doc.agencies.map((a) => a?.name || a?.raw_name).filter(Boolean)
        : [];
    const docType = doc?.type ? String(doc.type).trim() : null;
    const docNumber = doc?.document_number ? String(doc.document_number).trim() : null;
    const title = doc?.title ? String(doc.title).trim() : '';
    const htmlUrl = doc?.html_url || null;
    const pdfUrl = doc?.pdf_url || doc?.public_inspection_pdf_url || null;

    return {
        record_type: 'us_federal_register_rule',
        jurisdiction: 'US',
        reference_id: docNumber,
        document_number: docNumber,
        document_type: docType,
        date: doc?.publication_date ? String(doc.publication_date).slice(0, 10) : null,
        title_or_entity: title,
        title,
        agencies,
        abstract: doc?.abstract ? String(doc.abstract).trim() : null,
        excerpts: stripHtmlTags(doc?.excerpts),
        status_or_value: [docType, agencies[0]].filter(Boolean).join(' - ') || 'Federal Register Document',
        currency: null,
        buy_rate: null,
        sell_rate: null,
        valid: null,
        pdf_url: pdfUrl,
        url: htmlUrl || pdfUrl || FEDERAL_REGISTER_API_URL,
    };
}
