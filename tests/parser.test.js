import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    FREE_TIER_MAX_ITEMS,
    VIES_URLS,
    buildBcbPtaxUrl,
    buildFederalRegisterUrl,
    formatBcbOdataDate,
    normalizeBcbPtaxItems,
    normalizeFederalRegisterDoc,
    normalizeViesResult,
    parseEuVatInput,
    resolveDefaultPtaxWindow,
    resolveEffectiveItemCap,
    resolveExecutionPlan,
} from '../src/parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ACTOR_ROOT = path.resolve(__dirname, '..');

test('resolveEffectiveItemCap enforces FREE_TIER_MAX_ITEMS (5) when APIFY_USER_IS_PAYING=0', () => {
    assert.equal(FREE_TIER_MAX_ITEMS, 5);
    assert.deepEqual(resolveEffectiveItemCap(25, '0'), {
        effectiveMaxItems: 5,
        isFreeTierCapped: true,
    });
    assert.deepEqual(resolveEffectiveItemCap(3, '0'), {
        effectiveMaxItems: 3,
        isFreeTierCapped: false,
    });
    assert.deepEqual(resolveEffectiveItemCap(100, '1'), {
        effectiveMaxItems: 100,
        isFreeTierCapped: false,
    });
    assert.deepEqual(resolveEffectiveItemCap(9999, undefined), {
        effectiveMaxItems: 500,
        isFreeTierCapped: false,
    });
});

test('resolveExecutionPlan handles all supported modes and rejects invalid modes', () => {
    assert.deepEqual(resolveExecutionPlan({ mode: 'all' }), {
        mode: 'all',
        runBcbPtax: true,
        runEuVies: true,
        runUsFederalRegister: true,
    });
    assert.deepEqual(resolveExecutionPlan({ mode: 'bcb_ptax' }), {
        mode: 'bcb_ptax',
        runBcbPtax: true,
        runEuVies: false,
        runUsFederalRegister: false,
    });
    assert.deepEqual(resolveExecutionPlan({ mode: 'eu_vies' }), {
        mode: 'eu_vies',
        runBcbPtax: false,
        runEuVies: true,
        runUsFederalRegister: false,
    });
    assert.deepEqual(resolveExecutionPlan({ mode: 'us_federal_register' }), {
        mode: 'us_federal_register',
        runBcbPtax: false,
        runEuVies: false,
        runUsFederalRegister: true,
    });
    assert.throws(() => resolveExecutionPlan({ mode: 'unknown' }), /Invalid mode/);
});


test('formatBcbOdataDate, buildBcbPtaxUrl, and normalizeBcbPtaxItems format and normalize BCB PTAX OData data', () => {
    assert.equal(formatBcbOdataDate('2026-12-01'), '12-01-2026');
    assert.throws(() => formatBcbOdataDate('01/12/2026'), /Invalid ISO date/);
    assert.throws(() => formatBcbOdataDate('2026-13-01'), /Out-of-range/);

    const win = resolveDefaultPtaxWindow(undefined, '2026-12-09');
    assert.deepEqual(win, { startIso: '2026-12-02', endIso: '2026-12-09' });

    const url = buildBcbPtaxUrl({
        currency: 'eur',
        startDate: '2026-12-01',
        endDate: '2026-12-09',
        top: 10,
    });
    assert.match(url, /CotacaoMoedaPeriodo/);
    assert.match(url, /%27EUR%27/);
    assert.match(url, /%2712-01-2026%27/);
    assert.match(url, /%2712-09-2026%27/);
    assert.match(url, /%24top=10/);

    const samplePayload = {
        value: [
            {
                paridadeCompra: 1.0909,
                paridadeVenda: 1.0911,
                cotacaoCompra: 6.07,
                cotacaoVenda: 6.0718,
                dataHoraCotacao: '2026-12-01 10:08:12.469318',
                tipoBoletim: 'Abertura',
            },
        ],
    };
    const items = normalizeBcbPtaxItems(samplePayload, 'eur');
    assert.equal(items.length, 1);
    assert.equal(items[0].record_type, 'bcb_ptax_rate');
    assert.equal(items[0].jurisdiction, 'BR');
    assert.equal(items[0].currency, 'EUR');
    assert.equal(items[0].date, '2026-12-01');
    assert.equal(items[0].bulletin_type, 'Abertura');
    assert.equal(items[0].buy_rate, 6.07);
    assert.equal(items[0].sell_rate, 6.0718);
    assert.equal(items[0].parity_buy, 1.0909);
});

test('parseEuVatInput and normalizeViesResult handle EU, XI, EL/GR VATs and VIES errorWrappers', () => {
    assert.deepEqual(parseEuVatInput('IE 6388-047V'), {
        countryCode: 'IE',
        vatNumber: '6388047V',
        normalizedVatId: 'IE6388047V',
    });
    assert.deepEqual(parseEuVatInput('XI123456789'), {
        countryCode: 'XI',
        vatNumber: '123456789',
        normalizedVatId: 'XI123456789',
    });
    assert.deepEqual(parseEuVatInput('EL094014201'), {
        countryCode: 'EL',
        vatNumber: '094014201',
        normalizedVatId: 'EL094014201',
    });
    assert.deepEqual(parseEuVatInput('gr094014201'), {
        countryCode: 'EL',
        vatNumber: '094014201',
        normalizedVatId: 'EL094014201',
    });
    assert.throws(() => parseEuVatInput('12345'), /Invalid EU VAT ID/);

    const validRes = normalizeViesResult({
        countryCode: 'IE',
        vatNumber: '6388047V',
        requestDate: '2026-12-09T04:03:40.454Z',
        valid: true,
        name: 'GOOGLE IRELAND LIMITED',
        address: '3RD FLOOR, GORDON HOUSE, DUBLIN 4',
        traderName: '---',
    }, 'IE6388047V');
    assert.equal(validRes.record_type, 'eu_vies_vat_check');
    assert.equal(validRes.valid, true);
    assert.equal(validRes.action_succeed, true);
    assert.equal(validRes.title_or_entity, 'GOOGLE IRELAND LIMITED');
    assert.equal(validRes.status_or_value, 'VALID');
    assert.equal(validRes.url, VIES_URLS.CHECK_VAT);

    const errRes = normalizeViesResult({
        actionSucceed: false,
        errorWrappers: [{ error: 'MS_MAX_CONCURRENT_REQ' }],
    }, 'DE129274202');
    assert.equal(errRes.valid, null);
    assert.equal(errRes.validation_state, 'INDETERMINATE');
    assert.equal(errRes.action_succeed, false);
    assert.equal(errRes.retryable, true);
    assert.deepEqual(errRes.error_codes, ['MS_MAX_CONCURRENT_REQ']);
    assert.match(errRes.status_or_value, /VIES_ERROR: MS_MAX_CONCURRENT_REQ/);

    const topUserErr = normalizeViesResult({
        valid: false,
        userError: 'MS_UNAVAILABLE',
    }, 'DE129274202');
    assert.equal(topUserErr.valid, null);
    assert.equal(topUserErr.validation_state, 'INDETERMINATE');
    assert.equal(topUserErr.action_succeed, false);
    assert.equal(topUserErr.retryable, true);
    assert.deepEqual(topUserErr.error_codes, ['MS_UNAVAILABLE']);

    const altValid = normalizeViesResult({
        isValid: true,
        userError: 'VALID',
        name: 'ACME GMBH',
    }, 'DE129274202');
    assert.equal(altValid.valid, true);
    assert.equal(altValid.validation_state, 'VALID');
    assert.equal(altValid.action_succeed, true);
    assert.equal(altValid.retryable, false);
});


test('buildFederalRegisterUrl and normalizeFederalRegisterDoc strip HTML highlights and preserve metadata', () => {
    const url = buildFederalRegisterUrl({ query: 'tariff customs Section 301', perPage: 15, page: 2 });
    assert.match(url, /federalregister\.gov\/api\/v1\/documents\.json/);
    assert.match(url, /per_page=15/);
    assert.match(url, /page=2/);
    assert.match(url, /Section\+301/);

    const normalized = normalizeFederalRegisterDoc({
        document_number: '2026-11158',
        type: 'Notice',
        publication_date: '2026-06-04',
        title: 'Notice of Determination Pursuant to Section 301',
        abstract: 'Proposed tariff action.',
        html_url: 'https://www.federalregister.gov/d/2026-11158',
        pdf_url: 'https://www.govinfo.gov/content/pkg/FR-2026-06-04/pdf/2026-11158.pdf',
        agencies: [{ name: 'Trade Representative, Office of United States' }],
        excerpts: 'Pursuant to <span class="match">Section</span> <span class="match">301</span>(b).',
    });

    assert.equal(normalized.record_type, 'us_federal_register_rule');
    assert.equal(normalized.jurisdiction, 'US');
    assert.equal(normalized.reference_id, '2026-11158');
    assert.equal(normalized.date, '2026-06-04');
    assert.deepEqual(normalized.agencies, ['Trade Representative, Office of United States']);
    assert.equal(normalized.excerpts, 'Pursuant to Section 301(b).');
    assert.equal(normalized.url, 'https://www.federalregister.gov/d/2026-11158');
});

test('Actor manifests, PPE config, glama.json, n8n template, and main.js contracts match verbatim', () => {
    const actorJson = JSON.parse(fs.readFileSync(path.join(ACTOR_ROOT, '.actor', 'actor.json'), 'utf8'));
    const ppeJson = JSON.parse(fs.readFileSync(path.join(ACTOR_ROOT, '.actor', 'pay_per_event.json'), 'utf8'));
    const inputJson = JSON.parse(fs.readFileSync(path.join(ACTOR_ROOT, '.actor', 'input_schema.json'), 'utf8'));
    const pkgJson = JSON.parse(fs.readFileSync(path.join(ACTOR_ROOT, 'package.json'), 'utf8'));
    const glamaJson = JSON.parse(fs.readFileSync(path.join(ACTOR_ROOT, 'glama.json'), 'utf8'));
    const serverJson = JSON.parse(fs.readFileSync(path.join(ACTOR_ROOT, 'server.json'), 'utf8'));
    const n8nJson = JSON.parse(
        fs.readFileSync(path.join(ACTOR_ROOT, 'integrations', 'n8n_b2b_vat_fx_compliance_template.json'), 'utf8'),
    );
    const mainSource = fs.readFileSync(path.join(ACTOR_ROOT, 'src', 'main.js'), 'utf8');
    const mcpStdioSource = fs.readFileSync(path.join(ACTOR_ROOT, 'src', 'mcp_stdio.js'), 'utf8');

    assert.equal(actorJson.actorSpecification, 1);
    assert.equal(actorJson.name, 'global-b2b-fx-vat-regulatory-mcp');
    assert.equal(actorJson.minMemoryMbytes, 128);
    assert.equal(actorJson.maxMemoryMbytes, 256);
    assert.ok(actorJson.maxMemoryMbytes <= 512);
    assert.equal(actorJson.input, './input_schema.json');
    assert.equal(actorJson.dockerfile, '../Dockerfile');
    assert.equal(actorJson.storages.dataset.views.overview.display.component, 'table');

    assert.equal(ppeJson['bcb-ptax-rate'].eventPriceUsd, 0.003);
    assert.equal(ppeJson['eu-vies-vat-check'].eventPriceUsd, 0.005);
    assert.equal(ppeJson['us-federal-register-rule'].eventPriceUsd, 0.003);

    assert.deepEqual(inputJson.properties.mode.enum, ['all', 'bcb_ptax', 'eu_vies', 'us_federal_register']);
    assert.equal(inputJson.properties.maxItems.default, 25);

    assert.equal(pkgJson.type, 'module');
    assert.equal(pkgJson.dependencies.apify, '^3.2.6');
    assert.equal(pkgJson.bin['global-b2b-compliance-mcp'], './src/mcp_stdio.js');

    assert.equal(glamaJson.$schema, 'https://glama.ai/mcp/schemas/server.json');
    assert.ok(Array.isArray(glamaJson.maintainers) && glamaJson.maintainers.includes('ldc861117'));

    assert.equal(
        serverJson.$schema,
        'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
    );
    assert.equal(serverJson.name, 'io.github.ldc861117/global-b2b-compliance-mcp');
    assert.equal(serverJson.title, 'Global B2B Compliance MCP');
    assert.equal(serverJson.version, pkgJson.version);
    assert.ok(
        typeof serverJson.description === 'string'
        && serverJson.description.length > 0
        && serverJson.description.length <= 100,
    );
    assert.equal(serverJson.repository?.url, 'https://github.com/ldc861117/global-b2b-compliance-mcp');
    assert.equal(serverJson.repository?.source, 'github');
    assert.equal(serverJson.packages, undefined);

    const expectedTools = [
        { name: 'get_brazil_bcb_ptax', title: 'Get Brazil BCB PTAX FX Rates' },
        { name: 'validate_eu_vies_vat', title: 'Validate EU VIES VAT Number' },
        { name: 'search_us_federal_register', title: 'Search US Federal Register' },
    ];
    for (const { name, title } of expectedTools) {
        const escapedTitle = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        assert.match(
            mcpStdioSource,
            new RegExp(
                `name:\\s*'${name}'[\\s\\S]*?title:\\s*'${escapedTitle}'[\\s\\S]*?annotations:\\s*\\{[\\s\\S]*?title:\\s*'${escapedTitle}'[\\s\\S]*?readOnlyHint:\\s*true[\\s\\S]*?destructiveHint:\\s*false[\\s\\S]*?idempotentHint:\\s*true[\\s\\S]*?openWorldHint:\\s*true`,
            ),
        );
    }
    assert.equal((mcpStdioSource.match(/\bannotations:\s*\{/g) || []).length, 3);
    assert.equal((mcpStdioSource.match(/\breadOnlyHint:\s*true\b/g) || []).length, 3);
    assert.equal((mcpStdioSource.match(/\bdestructiveHint:\s*false\b/g) || []).length, 3);
    assert.equal((mcpStdioSource.match(/\bidempotentHint:\s*true\b/g) || []).length, 3);
    assert.equal((mcpStdioSource.match(/\bopenWorldHint:\s*true\b/g) || []).length, 3);

    assert.ok(Array.isArray(n8nJson.nodes) && n8nJson.nodes.length >= 3);

    const smitheryYaml = fs.readFileSync(path.join(ACTOR_ROOT, 'smithery.yaml'), 'utf8');
    assert.match(smitheryYaml, /startCommand:/);
    assert.match(smitheryYaml, /type:\s*stdio/);
    assert.match(smitheryYaml, /src\/mcp_stdio\.js/);
    const licenseTxt = fs.readFileSync(path.join(ACTOR_ROOT, 'LICENSE'), 'utf8');
    assert.match(licenseTxt, /MIT License/);

    assert.match(mainSource, /APIFY_USER_IS_PAYING/);
    assert.match(mainSource, /['"]bcb-ptax-rate['"]/);
    assert.match(mainSource, /['"]eu-vies-vat-check['"]/);
    assert.match(mainSource, /['"]us-federal-register-rule['"]/);
    assert.match(mainSource, /Actor\.charge\s*\(/);
    assert.match(mainSource, /Actor\.pushData\s*\(/);
});
