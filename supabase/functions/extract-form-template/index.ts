// Supabase Edge Function: extract-form-template
// Extracts a clean, structured blank printable form template (JSON fields only — zero raw HTML)
// from an uploaded sample photo using server-side Gemini Vision or OCR.space API secrets.
// Restricted to active cleared SHIFT_SUPERVISOR, OPS_MANAGER, ACCOUNTS, Agency Head, and SUPERADMIN roles.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ALLOWED_FORMAT_KEYS = [
  'SANCTION_UPTO_5000',
  'RECOMMEND_ABOVE_5000',
  'DSS_2PAGE',
  'IOCL_RECEIPT_CHECK',
  'MONTHLY_ATTENDANCE',
  'CUSTOM_AGENCY_FORM',
];

const ALLOWED_EDITOR_ROLES = ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN'];
const DATA_IMAGE_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

function getCorsPolicy(req: Request): { headers: Record<string, string>; allowed: boolean } {
  const configured = (Deno.env.get('ALLOWED_ORIGIN') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const siteUrl = (Deno.env.get('SITE_URL') || '').trim();
  const allowedList = [...configured, ...(siteUrl ? [siteUrl] : [])];
  const allowDevLocal =
    Deno.env.get('ALLOW_LOCALHOST_CORS') === 'true' ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(siteUrl);
  const reqOrigin = (req.headers.get('Origin') || '').trim();

  let allowOrigin = '';
  let allowed = false;

  if (reqOrigin) {
    const isAllowedLocal =
      allowDevLocal && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqOrigin);
    if (allowedList.includes(reqOrigin) || isAllowedLocal) {
      allowOrigin = reqOrigin;
      allowed = true;
    }
  } else if (req.method !== 'OPTIONS' && (allowedList.length > 0 || allowDevLocal)) {
    allowOrigin = allowedList[0] || '';
    allowed = true;
  }

  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
  }
  return { allowed, headers };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function cleanPlainText(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeExtractedTemplate(raw: Record<string, unknown>, formatKey: string) {
  const colsRaw = Array.isArray(raw?.table_columns) ? raw.table_columns : [];
  const table_columns = colsRaw
    .map((c) => cleanPlainText(c, 60))
    .filter(Boolean)
    .slice(0, 12);

  return {
    format_key: formatKey,
    format_title: cleanPlainText(raw?.format_title, 160),
    form_code: cleanPlainText(raw?.form_code, 80),
    header_line_1: cleanPlainText(raw?.header_line_1, 200),
    header_line_2: cleanPlainText(raw?.header_line_2, 220),
    subject_prefix: cleanPlainText(raw?.subject_prefix, 200),
    authority_clause: cleanPlainText(raw?.authority_clause, 800),
    table_columns,
    body_notes_format: cleanPlainText(raw?.body_notes_format, 2500),
    signatory_1_label: cleanPlainText(raw?.signatory_1_label, 120),
    signatory_2_label: cleanPlainText(raw?.signatory_2_label, 120),
    signatory_3_label: cleanPlainText(raw?.signatory_3_label, 120),
    signatory_4_label: cleanPlainText(raw?.signatory_4_label, 120),
    footer_note: cleanPlainText(raw?.footer_note, 400),
  };
}

Deno.serve(async (req) => {
  const cors = getCorsPolicy(req);
  if (!cors.allowed) {
    return jsonResponse({ error: 'Origin not permitted' }, 403, cors.headers);
  }
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: cors.headers });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, cors.headers);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401, cors.headers);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const { data: { user: caller }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !caller) {
      return jsonResponse({ error: 'Invalid session' }, 401, cors.headers);
    }

    const { data: callerProfile, error: profErr } = await adminClient
      .from('staff_profiles')
      .select('user_id, role, active_roles, is_active, account_locked_at, must_change_password')
      .eq('user_id', caller.id)
      .single();

    if (profErr || !callerProfile || !callerProfile.is_active || callerProfile.account_locked_at) {
      return jsonResponse({ error: 'Account inactive, locked, or profile missing' }, 403, cors.headers);
    }
    if (callerProfile.must_change_password === true) {
      return jsonResponse({ error: 'Complete mandatory password change first' }, 403, cors.headers);
    }
    const rawActive = Array.isArray(callerProfile.active_roles) && callerProfile.active_roles.length
      ? callerProfile.active_roles
      : [callerProfile.role];
    const callerRoles = Array.from(new Set(rawActive.map((r: unknown) => String(r || '').trim()).filter(Boolean)));
    const isSuper = callerRoles.includes('SUPERADMIN');
    const isExec = !isSuper && (callerRoles.includes('EXECUTIVE_DIRECTOR') || callerRoles.includes('BOARD_CHAIR'));

    const { data: cfgRow, error: cfgErr } = await adminClient
      .from('agency_config')
      .select('config_json')
      .eq('config_key', 'main')
      .maybeSingle();
    if (cfgErr) {
      return jsonResponse({ error: 'Unable to load governance configuration' }, 500, cors.headers);
    }
    const disabledRoles = Array.isArray((cfgRow?.config_json as Record<string, unknown>)?.disabledRoles)
      ? ((cfgRow?.config_json as Record<string, unknown>).disabledRoles as string[])
      : [];
    const enabledRoles = isSuper ? callerRoles : callerRoles.filter((r) => !disabledRoles.includes(r));
    if (isExec || enabledRoles.length === 0 || !enabledRoles.some((r) => ALLOWED_EDITOR_ROLES.includes(r))) {
      return jsonResponse({ error: 'Forbidden or role disabled for your account' }, 403, cors.headers);
    }

    const body = await req.json();
    const formatKey = String(body?.formatKey || '').trim();
    const imageDataUrl = String(body?.imageDataUrl || '').trim();

    if (!ALLOWED_FORMAT_KEYS.includes(formatKey)) {
      return jsonResponse({ error: 'Unsupported print format key' }, 400, cors.headers);
    }
    if (!imageDataUrl || imageDataUrl.length > 5_500_000) {
      return jsonResponse({ error: 'Sample image exceeds maximum 4 MB encoded limit' }, 400, cors.headers);
    }
    const m = imageDataUrl.match(DATA_IMAGE_RE);
    if (!m) {
      return jsonResponse({ error: 'Only JPEG, PNG, or WebP sample photos are permitted' }, 400, cors.headers);
    }
    const mimeType = m[1];
    const base64Data = m[2];

    const geminiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();
    if (geminiKey) {
      const prompt = [
        `You are extracting a blank Indian LPG gas agency printable administrative template from this uploaded sample form photo for template key "${formatKey}".`,
        'Return STRICT JSON ONLY with keys:',
        'format_title, form_code, header_line_1, header_line_2, subject_prefix, authority_clause, table_columns (array of up to 12 short column titles), body_notes_format (multiline numbered blank clauses/undertaking lines without specific personal data), signatory_1_label, signatory_2_label, signatory_3_label, signatory_4_label, footer_note.',
        'Replace specimen rupee amounts or personal names with blank placeholders such as {{AMOUNT}}, {{DATE}}, {{VOUCHER}}, {{DESCRIPTION}}, {{SANCTION_NO}}, {{FUNDING_SOURCE}}.',
        'Plain text only; never include HTML tags or scripts.',
      ].join(' ');

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: prompt },
                    { inlineData: { mimeType, data: base64Data } },
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.1,
              },
            }),
            signal: ctrl.signal,
          },
        );
        clearTimeout(timer);
        if (resp.ok) {
          const payload = await resp.json();
          const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          const parsed = JSON.parse(rawText);
          return jsonResponse(
            {
              source: 'GEMINI_VISION_AI',
              template: sanitizeExtractedTemplate(parsed, formatKey),
            },
            200,
            cors.headers,
          );
        }
      } catch (err) {
        clearTimeout(timer);
        console.error('Gemini Vision extraction error:', err);
      }
    }

    const ocrKey = (Deno.env.get('OCR_API_KEY') || '').trim();
    if (ocrKey) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10000);
      try {
        const fd = new FormData();
        fd.append('base64Image', imageDataUrl);
        fd.append('language', 'eng');
        fd.append('isTable', 'true');
        fd.append('OCREngine', '2');
        const resp = await fetch('https://api.ocr.space/parse/image', {
          method: 'POST',
          headers: { apikey: ocrKey },
          body: fd,
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (resp.ok) {
          const ocrJson = await resp.json();
          const rawText = String(ocrJson?.ParsedResults?.[0]?.ParsedText || '');
          const lines = rawText.split(/\r?\n/).map((l) => cleanPlainText(l, 220)).filter(Boolean);
          if (lines.length) {
            return jsonResponse(
              {
                source: 'SERVER_OCR_PARSER',
                rawText: cleanPlainText(rawText, 3000),
                template: sanitizeExtractedTemplate(
                  {
                    header_line_1: lines[0] || '',
                    header_line_2: lines[1] || '',
                    body_notes_format: lines.slice(2, 16).join('\n'),
                    footer_note: lines[lines.length - 1] || '',
                  },
                  formatKey,
                ),
              },
              200,
              cors.headers,
            );
          }
        }
      } catch (err) {
        clearTimeout(timer);
        console.error('OCR extraction error:', err);
      }
    }

    return jsonResponse(
      {
        source: 'SERVER_KEY_UNCONFIGURED',
        template: null,
        message:
          'Configure GEMINI_API_KEY or OCR_API_KEY on Edge Function extract-form-template for live AI photo-to-template generation.',
      },
      200,
      cors.headers,
    );
  } catch (err) {
    console.error('extract-form-template failed:', err);
    return jsonResponse({ error: 'Malformed request' }, 400, cors.headers);
  }
});
