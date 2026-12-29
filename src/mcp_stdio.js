#!/usr/bin/env node
import readline from 'node:readline';
import {
    fetchBcbPtaxRates,
    searchUsFederalRegister,
    validateEuViesVat,
} from './api.js';

const SERVER_INFO = {
    name: 'global-b2b-compliance-mcp',
    version: '1.0.0',
};

const TOOLS = [
    {
        name: 'get_brazil_bcb_ptax',
        title: 'Get Brazil BCB PTAX FX Rates',
        description: 'Fetch official Banco Central do Brasil (BCB) PTAX FX exchange rates via OData.',
        annotations: {
            title: 'Get Brazil BCB PTAX FX Rates',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true,
        },
        inputSchema: {
            type: 'object',
            properties: {
                currency: {
                    type: 'string',
                    description: '3-letter ISO currency code (e.g., USD, EUR, GBP, JPY). Defaults to USD.',
                    default: 'USD',
                },
                startDate: {
                    type: 'string',
                    description: 'Optional ISO start date (YYYY-MM-DD). Defaults to 7 days before endDate.',
                },
                endDate: {
                    type: 'string',
                    description: 'Optional ISO end date (YYYY-MM-DD). Defaults to today UTC.',
                },
                maxItems: {
                    type: 'integer',
                    description: 'Maximum PTAX quotes to return (1-100). Defaults to 10.',
                    default: 10,
                },
            },
        },
    },
    {
        name: 'validate_eu_vies_vat',
        title: 'Validate EU VIES VAT Number',
        description: 'Validate an EU, Northern Ireland (XI), or Greece (EL) VAT number via the European Commission VIES REST API.',
        annotations: {
            title: 'Validate EU VIES VAT Number',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true,
        },
        inputSchema: {
            type: 'object',
            properties: {
                vatNumber: {
                    type: 'string',
                    description: 'Full VAT ID with 2-letter country prefix (e.g., IE6388047V, DE129274202, EL094014201, XI123456789).',
                },
            },
            required: ['vatNumber'],
        },
    },
    {
        name: 'search_us_federal_register',
        title: 'Search US Federal Register',
        description: 'Search official US Federal Register documents for tariffs, customs, Section 301, export controls, and rules.',
        annotations: {
            title: 'Search US Federal Register',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true,
        },
        inputSchema: {
            type: 'object',
            properties: {
                query: {
                    type: 'string',
                    description: 'Search query (e.g., "tariff customs Section 301").',
                    default: 'tariff customs Section 301',
                },
                maxItems: {
                    type: 'integer',
                    description: 'Maximum documents to return (1-50). Defaults to 10.',
                    default: 10,
                },
            },
        },
    },
];


function writeMessage(payload) {
    process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function sendResult(id, result) {
    writeMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
    writeMessage({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
}

async function handleToolCall(name, args = {}) {
    if (name === 'get_brazil_bcb_ptax') {
        const maxItems = Math.max(1, Math.min(100, Math.trunc(Number(args.maxItems ?? 10))));
        const items = await fetchBcbPtaxRates({
            currency: args.currency || 'USD',
            startDate: args.startDate,
            endDate: args.endDate,
            maxItems,
        });
        return { count: items.length, items };
    }

    if (name === 'validate_eu_vies_vat') {
        if (!args.vatNumber) {
            throw new Error('Missing required argument: vatNumber');
        }
        return validateEuViesVat(args.vatNumber);
    }

    if (name === 'search_us_federal_register') {
        const maxItems = Math.max(1, Math.min(50, Math.trunc(Number(args.maxItems ?? 10))));
        const items = await searchUsFederalRegister({
            query: args.query ?? 'tariff customs Section 301',
            maxItems,
        });
        return { count: items.length, items };
    }

    return null;
}

async function handleRequest(msg) {
    if (!msg || typeof msg !== 'object') {
        sendError(null, -32600, 'Invalid Request');
        return;
    }
    const { id, method, params } = msg;

    // Notifications (no id) require no JSON-RPC response
    if (id === undefined && typeof method === 'string' && method.startsWith('notifications/')) {
        return;
    }

    if (method === 'initialize') {
        const protocolVersion = params?.protocolVersion || '2024-11-05';
        sendResult(id, {
            protocolVersion,
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
        });
        return;
    }

    if (method === 'ping') {
        sendResult(id, {});
        return;
    }

    if (method === 'tools/list') {
        sendResult(id, { tools: TOOLS });
        return;
    }


    if (method === 'tools/call') {
        const toolName = params?.name;
        const toolArgs = params?.arguments ?? {};
        if (!TOOLS.some((t) => t.name === toolName)) {
            sendError(id, -32602, `Unknown tool: ${toolName}`);
            return;
        }
        try {
            const output = await handleToolCall(toolName, toolArgs);
            sendResult(id, {
                content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
                isError: false,
            });
        } catch (err) {
            sendResult(id, {
                content: [{ type: 'text', text: `Tool error (${toolName}): ${err.message}` }],
                isError: true,
            });
        }
        return;
    }

    if (id !== undefined) {
        sendError(id, -32601, `Method not found: ${method}`);
    }
}

const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
});

rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
        parsed = JSON.parse(trimmed);
    } catch {
        sendError(null, -32700, 'Parse error');
        return;
    }
    Promise.resolve(handleRequest(parsed)).catch((err) => {
        sendError(parsed?.id ?? null, -32603, err?.message || 'Internal error');
    });
});
