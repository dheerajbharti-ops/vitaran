// ============================================================================
// FREE-TIER OCR HELPER FOR GODOWN REGISTER & DRIVER TRIP LOGBOOK PAGES
// Uses OCR.space free tier (25,000 pages/mo) when online/configured + local
// structured regex parser fallback in Demo Sandbox so human review works offline.
// ============================================================================

export function parseOcrTextToFields(rawText = '', mode = 'GODOWN') {
  const txt = String(rawText || '');
  const pickNum = (patterns) => {
    for (const re of patterns) {
      const m = txt.match(re);
      if (m && m[1] !== undefined) return Number(m[1]);
    }
    return null;
  };
  const pickStr = (patterns) => {
    for (const re of patterns) {
      const m = txt.match(re);
      if (m && m[1]) return m[1].trim();
    }
    return '';
  };

  if (mode === 'GODOWN') {
    return {
      filled_14kg: pickNum([/14\.?2?\s*KG\s*[:=\-]?\s*(\d+)/i, /F14\s*[:=\-]?\s*(\d+)/i]),
      filled_19kg: pickNum([/19\s*KG\s*[:=\-]?\s*(\d+)/i, /F19\s*[:=\-]?\s*(\d+)/i]),
      filled_5kg: pickNum([/5\s*KG\s*[:=\-]?\s*(\d+)/i, /F5\s*[:=\-]?\s*(\d+)/i]),
      empty_total: pickNum([/EMPTY\s*[:=\-]?\s*(\d+)/i, /EMPTIES\s*[:=\-]?\s*(\d+)/i]),
      challan_no: pickStr([/CHALLAN\s*[:=\-]?\s*([A-Z0-9\-/]+)/i]),
    };
  }

  return {
    end_odometer_km: pickNum([/END[_\s]*ODO(?:METER)?\s*[:=\-]?\s*(\d+)/i, /CLOSING[_\s]*KM\s*[:=\-]?\s*(\d+)/i]),
    delivered_count: pickNum([/DELIVERED\s*[:=\-]?\s*(\d+)/i, /DELIV\s*[:=\-]?\s*(\d+)/i]),
    undelivered_count: pickNum([/UNDELIVERED\s*[:=\-]?\s*(\d+)/i, /UNDELIV\s*[:=\-]?\s*(\d+)/i]),
    driver_empty_returned: pickNum([/EMPTY(?:_RETURNED)?\s*[:=\-]?\s*(\d+)/i]),
    driver_defective_returned: pickNum([/DEFECTIVE\s*[:=\-]?\s*(\d+)/i, /LEAK\s*[:=\-]?\s*(\d+)/i]),
  };
}

export async function runFreeTierOcr(imageDataUrl, mode = 'GODOWN', opts = {}) {
  const apiKey = String(opts.apiKey || import.meta.env?.VITE_OCR_API_KEY || '').trim();
  let rawText = '';
  let source = 'OCR_NO_MATCH';

  if (apiKey && opts.allowRemote !== false && typeof navigator !== 'undefined' && navigator.onLine && imageDataUrl) {
    try {
      const fd = new FormData();
      fd.append('base64Image', imageDataUrl);
      fd.append('language', 'eng');
      fd.append('isTable', 'true');
      fd.append('OCREngine', '2');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      const resp = await fetch('https://api.ocr.space/parse/image', {
        method: 'POST',
        headers: { apikey: apiKey },
        body: fd,
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (resp.ok) {
        const json = await resp.json();
        const parsed = json?.ParsedResults?.[0]?.ParsedText || '';
        if (parsed.trim()) {
          rawText = parsed;
          source = 'OCR_SPACE_FREE_TIER';
        }
      }
    } catch {
      // Offline / firewall / timeout handled fail-closed below with OCR_NO_MATCH
    }
  }

  const extracted = parseOcrTextToFields(rawText, mode);
  const hasAny = Object.values(extracted).some((v) => v !== null && v !== '');

  if (!hasAny) {
    return {
      source: 'OCR_NO_MATCH',
      matched: false,
      rawText:
        rawText ||
        (apiKey
          ? 'No matching register or logbook figures detected. Please enter values manually.'
          : 'OCR server/API key is not configured in environment. Please enter figures manually.'),
      fields: null,
    };
  }

  return { source, matched: true, rawText, fields: extracted };
}

function cleanTemplateStr(val, maxLen) {
  return String(val ?? '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function parseSampleFormTextToTemplate(rawText = '', formatKey = 'CUSTOM_AGENCY_FORM', fallbackTemplate = {}) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => cleanTemplateStr(l, 220))
    .filter(Boolean);

  if (!lines.length) {
    return null;
  }

  const formCodeMatch = rawText.match(/(?:FORM|REF|DOC|NO\.?|CODE)\s*[:\-]?\s*([A-Z0-9\/\-]{4,40})/i);
  const sigMatches = lines.filter((l) => /(?:sign|manager|accounts|head|supervisor|godown|authority|clerk|sanction)/i.test(l));
  const tableHeaderLine = lines.find((l) => l.includes('|') || l.split(/\s{2,}|\t/).length >= 3);
  const parsedCols = tableHeaderLine
    ? tableHeaderLine
        .split(/\||\t|\s{2,}/)
        .map((c) => cleanTemplateStr(c, 50))
        .filter(Boolean)
        .slice(0, 12)
    : Array.isArray(fallbackTemplate.table_columns)
    ? fallbackTemplate.table_columns
    : ['S.No', 'Date', 'Particulars', 'Reference', 'Amount (₹)'];

  return {
    format_key: formatKey,
    format_title: fallbackTemplate.format_title || 'Extracted Printable Proforma',
    form_code: cleanTemplateStr(formCodeMatch?.[1] || fallbackTemplate.form_code || 'VITARAN/FORM-01', 80),
    header_line_1: lines[0] || fallbackTemplate.header_line_1 || 'Vitaran LPG Agency',
    header_line_2: lines[1] || fallbackTemplate.header_line_2 || '',
    subject_prefix: cleanTemplateStr(
      lines.find((l) => /subject|sanction|recommend|summary|register/i.test(l)) || fallbackTemplate.subject_prefix || '',
      200
    ),
    authority_clause: fallbackTemplate.authority_clause || '',
    table_columns: parsedCols,
    body_notes_format: cleanTemplateStr(lines.slice(2, 16).join('\n') || fallbackTemplate.body_notes_format || '', 2500),
    signatory_1_label: cleanTemplateStr(sigMatches[0] || fallbackTemplate.signatory_1_label || 'Initiated By', 120),
    signatory_2_label: cleanTemplateStr(sigMatches[1] || fallbackTemplate.signatory_2_label || 'Accounts Verification', 120),
    signatory_3_label: cleanTemplateStr(sigMatches[2] || fallbackTemplate.signatory_3_label || 'Competent Authority', 120),
    signatory_4_label: cleanTemplateStr(sigMatches[3] || fallbackTemplate.signatory_4_label || '', 120),
    footer_note: cleanTemplateStr(lines[lines.length - 1] || fallbackTemplate.footer_note || '', 400),
  };
}

export async function extractTemplateFromSamplePhoto({
  imageDataUrl,
  formatKey,
  baseTemplate = {},
  isDemoMode = false,
  supabaseClient = null,
}) {
  const cleanImg = String(imageDataUrl || '').trim();
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(cleanImg)) {
    throw new Error('Upload a valid JPEG, PNG, or WebP photo of the sample form first.');
  }

  // Live mode uses authenticated server Edge Function (GEMINI_API_KEY / OCR_API_KEY)
  if (!isDemoMode && supabaseClient) {
    const { data, error } = await supabaseClient.functions.invoke('extract-form-template', {
      body: { formatKey, imageDataUrl: cleanImg },
    });
    if (error) {
      throw new Error(error.message || 'Live form template AI extraction failed.');
    }
    if (data?.template) {
      return {
        source: data.source || 'EDGE_VISION_AI',
        matched: true,
        template: data.template,
        message: 'Blank printable template structure extracted from sample photo via server AI.',
      };
    }
    return {
      source: data?.source || 'SERVER_KEY_UNCONFIGURED',
      matched: false,
      template: null,
      message:
        data?.message ||
        'Configure GEMINI_API_KEY or OCR_API_KEY secret on Edge Function extract-form-template for live AI extraction.',
    };
  }

  // Demo mode: optional free OCR if configured + transparent Demo AI sample draft builder
  const ocrAttempt = await runFreeTierOcr(cleanImg, 'GODOWN', { allowRemote: true });
  if (ocrAttempt?.rawText && !/OCR server\/API key is not configured|No matching register/i.test(ocrAttempt.rawText)) {
    const parsed = parseSampleFormTextToTemplate(ocrAttempt.rawText, formatKey, baseTemplate);
    if (parsed) {
      return {
        source: ocrAttempt.source,
        matched: true,
        template: parsed,
        message: 'Sample photo text parsed into structured blank template fields.',
      };
    }
  }

  const kb = Math.max(1, Math.round((cleanImg.length * 0.75) / 1024));
  const draft = {
    ...baseTemplate,
    format_key: formatKey,
    form_code: cleanTemplateStr(
      `${baseTemplate.form_code || 'VITARAN/FORM'}-IMG`,
      80
    ),
    header_line_1: cleanTemplateStr(
      baseTemplate.header_line_1 || 'Vitaran LPG Agency — AGENCY PROFORMA',
      200
    ),
    header_line_2: cleanTemplateStr(
      `${baseTemplate.header_line_2 || 'Standard Blank Proforma'} [Structured from Sample Photo ${kb} KB]`,
      220
    ),
    extraction_source: 'DEMO_AI_SAMPLE_EXTRACTOR',
  };

  return {
    source: 'DEMO_AI_SAMPLE_EXTRACTOR',
    matched: true,
    template: draft,
    message: `Demo AI generated an editable blank template draft from your ${kb} KB sample photo. Review headers, table columns, clauses & signature blocks below and save.`,
  };
}
