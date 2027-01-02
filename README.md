# Global B2B FX (BCB PTAX), EU VIES VAT & US Federal Register MCP

Zero-key official government compliance data service for **AI Agents, ERP/Treasury pipelines, Customs & Tax teams, and n8n workflows**:

> **Quick Start — Choose Your Execution Path**
> - **Hosted Cloud API & n8n Endpoint (Apify PPE — Zero Setup)**: [**Run on Apify Store →**](https://apify.com/andy_lyu/global-b2b-fx-vat-regulatory-mcp?utm_source=github&utm_medium=readme&utm_campaign=p04) · [**Open Apify Console →**](https://console.apify.com/actors/D38qmpKHwbjgfkySR?utm_source=github&utm_medium=readme&utm_campaign=p04) · [**Web Docs & Hub →**](https://amazon-vat.metamirror.club/b2b-vat-ptax-api-mcp.html?utm_source=github&utm_medium=readme&utm_campaign=p04) · `$0.003`–`$0.005`/record (VIES `INDETERMINATE` outages excluded; free trial capped at `5` items/source).
> - **Free Local Stdio MCP (MIT)**: `node src/mcp_stdio.js` for single-machine IDE testing (Claude Desktop, Cursor, Cline) — requires local Node 20+ runtime.

| Dimension | Free Local Stdio (`MIT`) | Hosted Apify Cloud PPE (`apify.com`) |
| --- | --- | --- |
| **Setup & Runtime** | Local Node 20+ process (`node src/mcp_stdio.js`) | Zero-install 24/7 cloud HTTPS/MCP endpoint (`mcp.apify.com`) |
| **Best For** | Local IDE / CLI prototyping | Production n8n (`#26394`), ERP/Treasury & scheduled pipelines |
| **Volume & Billing** | Unlimited local runs | `5` free items/source trial; pay-per-success (`$0.003`–`$0.005`/record) |

1. **Brazil Central Bank (BCB) PTAX OData API** — Official `CotacaoMoedaPeriodo` buy/sell/parity FX bulletins (`USD`, `EUR`, `GBP`, `JPY`, etc.) directly from `olinda.bcb.gov.br`.
2. **European Commission VIES VAT Validation REST API** — Live EU / Northern Ireland (`XI`) / Greece (`EL`) VAT verification (`ec.europa.eu/taxation_customs/vies/rest-api`) with automatic transient throttle retries (`MS_MAX_CONCURRENT_REQ`).
3. **US Federal Register API v1** — Official tariff, customs, Section 301, export control, and agency rulemaking notices (`federalregister.gov/api/v1/documents.json`).

Built on pure Node.js 20 (`256 MB` RAM, zero headless browsers) for ultra-low compute cost and reliable Pay-Per-Event (PPE) execution.

## Pay-Per-Event (PPE) Pricing

| Event Name | Price (USD) | Equivalent | When Charged |
| :--- | :--- | :--- | :--- |
| `bcb-ptax-rate` | **$0.003** | **$3.00 / 1,000 quotes** | Charged once per official BCB PTAX bulletin quote emitted. |
| `eu-vies-vat-check` | **$0.005** | **$5.00 / 1,000 checks** | Charged once per EU/XI/EL VAT validation record emitted. |
| `us-federal-register-rule` | **$0.003** | **$3.00 / 1,000 docs** | Charged once per matched Federal Register document emitted. |

- **Free-Tier Protection**: Runs with `APIFY_USER_IS_PAYING=0` are capped at **5 items per source**.
- **Selective Execution**: Set `"mode"` to `"bcb_ptax"`, `"eu_vies"`, `"us_federal_register"`, or `"all"` to control billing precisely.

## Connect via MCP (Apify MCP Server or Local Stdio)

### Option A: Remote Apify MCP Server (Claude Desktop, Cursor, Windsurf)
```json
{
  "mcpServers": {
    "global-b2b-compliance": {
      "url": "https://mcp.apify.com?tools=D38qmpKHwbjgfkySR",
      "headers": {
        "Authorization": "Bearer <YOUR_APIFY_API_TOKEN>"
      }
    }
  }
}
```
- **Console / API Endpoint**: `https://console.apify.com/actors/D38qmpKHwbjgfkySR` (`https://api.apify.com/v2/acts/D38qmpKHwbjgfkySR/run-sync-get-dataset-items`)

### Option B: Zero-Dependency Local Stdio MCP (`glama.json` / PulseMCP)
```json
{
  "mcpServers": {
    "global-b2b-compliance-local": {
      "command": "node",
      "args": ["/path/to/global-b2b-compliance-mcp/src/mcp_stdio.js"]
    }
  }
}
```

Tools exposed by `src/mcp_stdio.js`:
- `get_brazil_bcb_ptax` (`currency`, `startDate`, `endDate`, `maxItems`)
- `validate_eu_vies_vat` (`vatNumber` — supports `EU`, `XI`, `EL`/`GR`)
- `search_us_federal_register` (`query`, `maxItems`)

## EU VIES Pass-Through & Official Disclaimer

- **Indeterminate State on Member-State Outages**: Transient VIES failures (`MS_UNAVAILABLE`, `MS_MAX_CONCURRENT_REQ`, `TIMEOUT`, `SERVICE_UNAVAILABLE`) return `valid: null` and `validation_state: "INDETERMINATE"` (`retryable: true`) instead of falsely marking a customer VAT ID `INVALID`, and are **excluded from `eu-vies-vat-check` PPE charges**.
- **Real-Time Pass-Through Only**: This service acts solely as an on-demand pass-through client to the official European Commission VIES REST API with zero database caching, bulk harvesting, or commercial resale of VIES datasets. Users must comply with the official European Commission VIES disclaimer for B2B tax compliance verification.

## n8n Workflow Template

Import [`integrations/n8n_b2b_vat_fx_compliance_template.json`](./integrations/n8n_b2b_vat_fx_compliance_template.json) directly into **n8n** to run BCB PTAX, EU VIES VAT, and Apify Actor compliance checks on schedule or webhook.

---

## 🇪🇸 Resumen en Español — Cumplimiento B2B Global (PTAX Brasil, IVA VIES UE y Federal Register EE. UU.)

Servicio de inteligencia regulatoria y fiscal sin claves externas:
- **Banco Central do Brasil (PTAX)**: Cotizaciones oficiales de compra/venta y paridad (`USD`, `EUR`, etc.) mediante OData.
- **Comisión Europea (VIES REST API)**: Verificación oficial de números de IVA (`VAT`) de la UE, Irlanda del Norte (`XI`) y Grecia (`EL`/`GR`).
- **US Federal Register API**: Búsqueda estructurada de decretos arancelarios, aduanas, Sección 301 y regulaciones federales de EE. UU.

Precios transparentes **Pay-Per-Event**: `bcb-ptax-rate` (**$0.003**), `eu-vies-vat-check` (**$0.005**) y `us-federal-register-rule` (**$0.003**), con tope gratuito de **5 registros por fuente** (`APIFY_USER_IS_PAYING=0`).

---

## 🇧🇷 Resumo em Português — Compliance B2B Global (PTAX BCB, VAT VIES UE e Federal Register EUA)

Conector oficial sem necessidade de API keys para times fiscais, tesouraria, comércio exterior e agentes de IA:
- **Banco Central do Brasil (PTAX OData)**: Cotações oficiais de abertura, intermediárias e fechamento (`CotacaoMoedaPeriodo`).
- **Comissão Europeia (VIES VAT)**: Validação oficial de VAT europeu (`EU`, `XI`, `EL`) com retentativa automática contra limites temporários (`MS_MAX_CONCURRENT_REQ`).
- **US Federal Register**: Monitoramento de tarifas, regras aduaneiras e investigações Section 301 diretamente da API oficial americana.

Modelo **Pay-Per-Event**: `bcb-ptax-rate` (**US$ 0,003**), `eu-vies-vat-check` (**US$ 0,005**) e `us-federal-register-rule` (**US$ 0,003**), com limite automático de **5 itens por fonte** no plano gratuito.

---

## Try Online & Inspect on Glama

You can view this server on the [Glama MCP Server Directory](https://glama.ai/mcp/servers/ldc861117/global-b2b-compliance-mcp) to:

- Browse all exposed MCP tools, input schemas, and quality scores
- Test the server online before installing using [Glama MCP Inspector](https://glama.ai/mcp/inspector)

[![Global B2B Compliance MCP MCP server](https://glama.ai/mcp/servers/ldc861117/global-b2b-compliance-mcp/badges/card.svg)](https://glama.ai/mcp/servers/ldc861117/global-b2b-compliance-mcp)
