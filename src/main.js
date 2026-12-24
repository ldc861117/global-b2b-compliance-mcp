import { Actor, log } from 'apify';
import {
    fetchBcbPtaxRates,
    fetchViesStatus,
    searchUsFederalRegister,
    validateEuViesVat,
} from './api.js';
import {
    FREE_TIER_MAX_ITEMS,
    resolveEffectiveItemCap,
    resolveExecutionPlan,
} from './parser.js';

const PPE_EVENT_BCB_PTAX = 'bcb-ptax-rate';
const PPE_EVENT_EU_VIES = 'eu-vies-vat-check';
const PPE_EVENT_US_FED_REG = 'us-federal-register-rule';

const POLITE_DELAY_MS = 400;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Charge PPE events cleanly, respect user spending limits, and push records.
 */
async function chargeAndPushRecords(records, chargeFn, { isBillable = null } = {}) {
    if (!Array.isArray(records) || records.length === 0) {
        return { pushed: 0, budgetExhausted: false };
    }
    const scrapedAt = new Date().toISOString();
    const stamped = records.map((item) => ({ ...item, scraped_at: scrapedAt }));
    const pred = typeof isBillable === 'function' ? isBillable : () => true;
    const billableTargets = stamped.filter(pred);
    let maxBillable = billableTargets.length;
    let budgetExhausted = false;

    if (billableTargets.length > 0 && typeof Actor.charge === 'function') {
        const chargeRes = await chargeFn(billableTargets.length);
        if (typeof chargeRes?.chargedCount === 'number' && chargeRes.chargedCount < billableTargets.length) {
            maxBillable = Math.max(0, chargeRes.chargedCount);
        }
        if (chargeRes?.eventChargeLimitReached) {
            budgetExhausted = true;
        }
    }

    let keptBillable = 0;
    const toPush = stamped.filter((item) => {
        if (!pred(item)) return true;
        if (keptBillable < maxBillable) {
            keptBillable += 1;
            return true;
        }
        return false;
    });
    if (toPush.length > 0) {
        await Actor.pushData(toPush);
    }
    return { pushed: toPush.length, budgetExhausted };
}

await Actor.init();

try {
    const input = (await Actor.getInput()) ?? {};
    const {
        mode = 'all',
        ptaxCurrency = 'USD',
        ptaxStartDate,
        ptaxEndDate,
        vatNumbers = ['IE6388047V'],
        federalRegisterQuery = 'tariff customs Section 301',
        maxItems = 25,
    } = input;

    const plan = resolveExecutionPlan({ mode });
    const userIsPaying = process.env.APIFY_USER_IS_PAYING;
    const { effectiveMaxItems, isFreeTierCapped } = resolveEffectiveItemCap(maxItems, userIsPaying);

    if (isFreeTierCapped) {
        log.info(`Free-plan run detected (APIFY_USER_IS_PAYING=0): capping each source at ${FREE_TIER_MAX_ITEMS} items.`);
    }

    const counts = { ptax: 0, vies: 0, federalRegister: 0 };
    let budgetExhausted = false;


    if (plan.runBcbPtax && !budgetExhausted) {
        const ptaxItems = await fetchBcbPtaxRates({
            currency: ptaxCurrency,
            startDate: ptaxStartDate,
            endDate: ptaxEndDate,
            maxItems: effectiveMaxItems,
        });
        const res = await chargeAndPushRecords(
            ptaxItems,
            (count) => Actor.charge({ eventName: PPE_EVENT_BCB_PTAX, count }),
        );
        counts.ptax = res.pushed;
        budgetExhausted = res.budgetExhausted;
    }

    if (plan.runEuVies && !budgetExhausted) {
        const targets = (Array.isArray(vatNumbers) ? vatNumbers : [])
            .map((v) => String(v || '').trim())
            .filter(Boolean)
            .slice(0, effectiveMaxItems);

        if (targets.length > 0) {
            try {
                const status = await fetchViesStatus();
                log.info(`VIES availability check: vow=${Boolean(status?.vow?.available)}`);
            } catch (err) {
                log.warning(`VIES status preflight failed (continuing with checks): ${err.message}`);
            }

            const viesRecords = [];
            for (let i = 0; i < targets.length; i += 1) {
                viesRecords.push(await validateEuViesVat(targets[i]));
                if (i + 1 < targets.length) await sleep(POLITE_DELAY_MS);
            }
            const res = await chargeAndPushRecords(
                viesRecords,
                (count) => Actor.charge({ eventName: PPE_EVENT_EU_VIES, count }),
                { isBillable: (r) => r.action_succeed !== false },
            );
            counts.vies = res.pushed;
            budgetExhausted = res.budgetExhausted;
        }
    }

    if (plan.runUsFederalRegister && !budgetExhausted) {
        const fedDocs = await searchUsFederalRegister({
            query: federalRegisterQuery,
            maxItems: effectiveMaxItems,
        });
        const res = await chargeAndPushRecords(
            fedDocs,
            (count) => Actor.charge({ eventName: PPE_EVENT_US_FED_REG, count }),
        );
        counts.federalRegister = res.pushed;
        budgetExhausted = res.budgetExhausted;
    }

    let statusMessage = `Completed: ${counts.ptax} BCB PTAX rates, ${counts.vies} EU VIES VAT checks, ${counts.federalRegister} US Federal Register documents.`;
    if (budgetExhausted) {
        statusMessage += ' Stopped cleanly at user max charge limit.';
    } else if (isFreeTierCapped) {
        statusMessage += ` (Free tier cap: ${FREE_TIER_MAX_ITEMS} items/source).`;
    }

    await Actor.exit({ statusMessage });
} catch (error) {
    log.error('Global B2B Compliance Actor execution failed', { message: error.message });
    await Actor.fail(error.message);
}
