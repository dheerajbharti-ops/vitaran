// ============================================================================
// VITARAN TRILINGUAL VISUAL HELP SPECIFICATION (ENGLISH | हिन्दी | ಕನ್ನಡ)
// Low-text visual workflow data: <= 4 words per diagram box, bold icons,
// Do (✓) / Don't (✗) rules, and 6 Agency Control Rules.
// Always uses "Supervisor" / "सुपरवाइजर" / "ಸೂಪರ್‌ವೈಸರ್" for SHIFT_SUPERVISOR.
// ============================================================================

export const HELP_UI_LABELS = {
  en: {
    title: 'Visual Quick-Help Guide',
    subtitle: '2-Stream Daily Flow, Role Steps & Key Rules',
    streamOverviewTab: 'Agency 2-Stream Flow',
    myRoleTab: 'My Role Workflow',
    rulesHeading: '6 Key Agency Rules',
    dosHeading: 'DO ✓',
    dontsHeading: "DON'T ✗",
    printBtn: 'Print A4 Visual Chart',
    openFullHelp: 'Open Full Visual Guide',
    roleSwitchLabel: 'Role Chart',
    scopeLockedNote: 'Showing your assigned role workflow only.',
    stepsLabel: 'Step-by-Step Guide',
    stationTag: 'Vitaran LPG Operations Portal',
    dateLabel: 'Date',
  },
  hi: {
    title: 'दृश्य त्वरित सहायता गाइड',
    subtitle: '2-स्ट्रीम दैनिक प्रवाह, भूमिका चरण व मुख्य नियम',
    streamOverviewTab: 'एजेंसी 2-स्ट्रीम प्रवाह',
    myRoleTab: 'मेरा कार्य प्रवाह',
    rulesHeading: '6 मुख्य एजेंसी नियम',
    dosHeading: 'करें ✓',
    dontsHeading: 'न करें ✗',
    printBtn: 'A4 चार्ट प्रिंट करें',
    openFullHelp: 'पूर्ण दृश्य गाइड खोलें',
    roleSwitchLabel: 'भूमिका चुनें',
    scopeLockedNote: 'केवल आपकी निर्धारित भूमिका का प्रवाह दिखाया गया है।',
    stepsLabel: 'क्रमबद्ध कार्य चरण',
    stationTag: 'वितरण एलपीजी संचालन पोर्टल',
    dateLabel: 'दिनांक',
  },
  kn: {
    title: 'ದೃಶ್ಯ ತ್ವರಿತ ಸಹಾಯ ಮಾರ್ಗದರ್ಶಿ',
    subtitle: '2-ಸ್ಟ್ರೀಮ್ ದೈನಂದಿನ ಹರಿವು, ಪಾತ್ರದ ಹಂತಗಳು ಮತ್ತು ನಿಯಮಗಳು',
    streamOverviewTab: 'ಏಜೆನ್ಸಿ 2-ಸ್ಟ್ರೀಮ್ ಹರಿವು',
    myRoleTab: 'ನನ್ನ ಪಾತ್ರದ ಹರಿವು',
    rulesHeading: '6 ಪ್ರಮುಖ ಏಜೆನ್ಸಿ ನಿಯಮಗಳು',
    dosHeading: 'ಮಾಡಿ ✓',
    dontsHeading: 'ಮಾಡಬೇಡಿ ✗',
    printBtn: 'A4 ಚಾರ್ಟ್ ಪ್ರಿಂಟ್ ಮಾಡಿ',
    openFullHelp: 'ಪೂರ್ಣ ದೃಶ್ಯ ಮಾರ್ಗದರ್ಶಿ ತೆರೆಯಿರಿ',
    roleSwitchLabel: 'ಪಾತ್ರದ ಚಾರ್ಟ್',
    scopeLockedNote: 'ನಿಮ್ಮ ನಿಯೋಜಿತ ಪಾತ್ರದ ಹರಿವನ್ನು ಮಾತ್ರ ತೋರಿಸಲಾಗುತ್ತಿದೆ.',
    stepsLabel: 'ಹಂತ-ಹಂತದ ಮಾರ್ಗದರ್ಶಿ',
    stationTag: 'ವಿತರಣ್ ಎಲ್‌ಪಿಜಿ ಕಾರ್ಯಾಚರಣೆ ಪೋರ್ಟಲ್',
    dateLabel: 'ದಿನಾಂಕ',
  },
};

export const VISUAL_HELP_SPEC = {
  overview: {
    streamA: {
      id: 'STREAM_A',
      tone: 'amber',
      title: {
        en: 'Stream A: Cylinders',
        hi: 'स्ट्रीम A: सिलेंडर',
        kn: 'ಸ್ಟ್ರೀಮ್ A: ಸಿಲಿಂಡರ್',
      },
      steps: [
        { icon: 'warehouse', label: { en: 'Godown', hi: 'गोदाम', kn: 'ಗೋದಾಮು' } },
        { icon: 'cylinder', label: { en: 'Issue', hi: 'जारी', kn: 'ನೀಡಿ' } },
        { icon: 'truck', label: { en: 'Driver', hi: 'ड्राइवर', kn: 'ಡ್ರೈವರ್' } },
        { icon: 'returnCyl', label: { en: 'Return', hi: 'वापसी', kn: 'ವಾಪಸ್' } },
        { icon: 'shieldCheck', label: { en: 'Godown Check', hi: 'गोदाम जांच', kn: 'ಗೋದಾಮು ತಾಳೆ' } },
      ],
    },
    streamB: {
      id: 'STREAM_B',
      tone: 'blue',
      title: {
        en: 'Stream B: Digital Money',
        hi: 'स्ट्रीम B: डिजिटल भुगतान',
        kn: 'ಸ್ಟ್ರೀಮ್ B: ಡಿಜಿಟಲ್ ಪಾವತಿ',
      },
      steps: [
        {
          icon: 'qrPos',
          label: { en: 'Website POS', hi: 'वेबसाइट POS', kn: 'ವೆಬ್‌ಸೈಟ್ POS' },
          badge: { en: '✗ No Cash', hi: '✗ नकद नहीं', kn: '✗ ನಗದು ಇಲ್ಲ' },
        },
        { icon: 'receipt', label: { en: 'Billing', hi: 'बिलिंग', kn: 'ಬಿಲ್ಲಿಂಗ್' } },
        { icon: 'calculator', label: { en: 'Accounts', hi: 'लेखा', kn: 'ಖಾತೆ' } },
        { icon: 'bankCheck', label: { en: 'Bank Match', hi: 'बैंक मिलान', kn: 'ಬ್ಯಾಂಕ್ ತಾಳೆ' } },
      ],
    },
    signOff: {
      id: 'SIGN_OFF',
      tone: 'green',
      title: {
        en: 'Final Sign-Off',
        hi: 'अंतिम स्वीकृति',
        kn: 'ಅಂತಿಮ ಸಹಿ',
      },
      convergeTag: {
        en: 'A + B Match',
        hi: 'A + B मिलान',
        kn: 'A + B ತಾಳೆ',
      },
      steps: [
        { icon: 'shieldCheck', label: { en: 'Manager Approve', hi: 'मैनेजर स्वीकृति', kn: 'ಮ್ಯಾನೇಜರ್ ಒಪ್ಪಿಗೆ' } },
        { icon: 'stamp', label: { en: 'Agency Head Sign-Off', hi: 'Agency Head मुहर', kn: 'Agency Head ಸಹಿ' } },
      ],
    },
  },

  roles: {
    DRIVER: {
      key: 'DRIVER',
      color: '#c2410c',
      tint: '#fff7ed',
      label: { en: 'Driver', hi: 'ड्राइवर', kn: 'ಡ್ರೈವರ್' },
      steps: [
        { icon: 'shieldCheck', label: { en: '10-Pt Check', hi: '10-बिंदु जांच', kn: '10-ಅಂಶ ತಪಾಸಣೆ' } },
        { icon: 'cylinder', label: { en: 'Load Cylinders', hi: 'सिलेंडर लोड', kn: 'ಸಿಲಿಂಡರ್ ಲೋಡ್' } },
        { icon: 'qrPos', label: { en: 'POS / UPI Only', hi: 'केवल POS / UPI', kn: 'POS / UPI ಮಾತ್ರ' } },
        { icon: 'camera', label: { en: 'Odometer Photo', hi: 'मीटर फ़ोटो', kn: 'ಮೀಟರ್ ಫೋಟೋ' } },
        { icon: 'checkCircle', label: { en: 'Close Trip', hi: 'ट्रिप बंद करें', kn: 'ಟ್ರಿಪ್ ಮುಗಿಸಿ' } },
      ],
      dos: [
        { en: 'Upright cylinders always', hi: 'सिलेंडर सीधे रखें', kn: 'ಸಿಲಿಂಡರ್ ನೇರವಾಗಿಡಿ' },
        { en: 'Agency UPI / POS only', hi: 'एजेंसी UPI / POS लें', kn: 'ಏಜೆನ್ಸಿ UPI / POS ಮಾತ್ರ' },
      ],
      donts: [
        { en: 'Never accept cash', hi: 'नकद बिल्कुल न लें', kn: 'ನಗದು ಪಡೆಯಬೇಡಿ' },
        { en: 'No personal QR code', hi: 'निजी QR उपयोग नहीं', kn: 'ವೈಯಕ್ತಿಕ QR ಬೇಡ' },
      ],
    },

    GODOWN_KEEPER: {
      key: 'GODOWN_KEEPER',
      color: '#b45309',
      tint: '#fffbeb',
      label: { en: 'Godown Keeper', hi: 'गोदाम कीपर', kn: 'ಗೋದಾಮು ಕೀಪರ್' },
      steps: [
        { icon: 'warehouse', label: { en: 'Opening Stock', hi: 'सुबह स्टॉक', kn: 'ಬೆಳಗಿನ ಸ್ಟಾಕ್' } },
        { icon: 'scale', label: { en: 'SQC Weight Check', hi: 'SQC तौल जांच', kn: 'SQC ತೂಕ ಪರೀಕ್ಷೆ' } },
        { icon: 'truck', label: { en: 'Count Gate Out', hi: 'गेट आउट गिनती', kn: 'ಗೇಟ್ ಔಟ್ ಎಣಿಕೆ' } },
        { icon: 'returnCyl', label: { en: 'Blind Gate In', hi: 'स्वतंत्र गेट इन', kn: 'ಪ್ರತ್ಯೇಕ ಗೇಟ್ ಇನ್' } },
        { icon: 'flame', label: { en: 'Safety → Manager', hi: 'सुरक्षा → मैनेजर', kn: 'ಸುರಕ್ಷತೆ → ಮ್ಯಾನೇಜರ್' } },
      ],
      dos: [
        { en: 'Blind count returns', hi: 'वापसी अलग से गिनें', kn: 'ವಾಪಸ್ ಪ್ರತ್ಯೇಕವಾಗಿ ಎಣಿಸಿ' },
        { en: 'Isolate leaking stock', hi: 'लीक सिलेंडर अलग रखें', kn: 'ಸೋರುವ ಸಿಲಿಂಡರ್ ಬೇರ್ಪಡಿಸಿ' },
      ],
      donts: [
        { en: 'Never copy driver', hi: 'ड्राइवर संख्या न लिखें', kn: 'ಡ್ರೈವರ್ ಸಂಖ್ಯೆ ನಕಲಿಸಬೇಡಿ' },
        { en: 'No open flames', hi: 'खुली आग सख्त मना', kn: 'ಬೆಂಕಿ ನಿಷೇಧಿಸಲಾಗಿದೆ' },
      ],
    },

    BILLING_CLERK: {
      key: 'BILLING_CLERK',
      color: '#1d4ed8',
      tint: '#eff6ff',
      label: { en: 'Billing Clerk', hi: 'बिलिंग क्लर्क', kn: 'ಬಿಲ್ಲಿಂಗ್ ಕ್ಲರ್ಕ್' },
      steps: [
        { icon: 'receipt', label: { en: 'Issue Bills', hi: 'बिल जारी करें', kn: 'ಬಿಲ್ ನೀಡಿ' } },
        { icon: 'qrPos', label: { en: 'Assign POS ID', hi: 'POS आईडी दें', kn: 'POS ಐಡಿ ನೀಡಿ' } },
        { icon: 'camera', label: { en: 'Tally POS Slip', hi: 'POS स्लिप मिलान', kn: 'POS ಸ್ಲಿಪ್ ತಾಳೆ' } },
        { icon: 'checkCircle', label: { en: 'DSS → Accounts', hi: 'DSS → लेखा', kn: 'DSS → ಖಾತೆ' } },
      ],
      dos: [
        { en: 'Match ₹0 variance', hi: '₹0 अंतर मिलान करें', kn: '₹0 ವ್ಯತ್ಯಾಸ ತಾಳೆ' },
        { en: 'Attach POS slip photo', hi: 'POS स्लिप फ़ोटो जोड़ें', kn: 'POS ಸ್ಲಿಪ್ ಫೋಟೋ ಸೇರಿಸಿ' },
      ],
      donts: [
        { en: 'Zero cash entries', hi: 'कोई नकद एंट्री नहीं', kn: 'ನಗದು ದಾಖಲೆ ಇಲ್ಲ' },
        { en: 'Never skip Accounts', hi: 'लेखा चरण न छोड़ें', kn: 'ಖಾತೆ ಹಂತ ಬಿಡಬೇಡಿ' },
      ],
    },

    SHIFT_SUPERVISOR: {
      key: 'SHIFT_SUPERVISOR',
      color: '#0f2942',
      tint: '#f1f5f9',
      label: { en: 'Supervisor', hi: 'सुपरवाइजर', kn: 'ಸೂಪರ್‌ವೈಸರ್' },
      steps: [
        { icon: 'fileText', label: { en: 'Verify Office Files', hi: 'ऑफिस फ़ाइल जांच', kn: 'ಕಚೇರಿ ಫೈಲ್ ತಪಾಸಣೆ' } },
        { icon: 'stamp', label: { en: 'Certify Registers', hi: 'रजिस्टर प्रमाणन', kn: 'ರಿಜಿಸ್ಟರ್ ದೃಢೀಕರಣ' } },
        { icon: 'checkCircle', label: { en: 'Check Staff Tasks', hi: 'स्टाफ कार्य जांच', kn: 'ಸಿಬ್ಬಂದಿ ಕೆಲಸ ತಪಾಸಣೆ' } },
        { icon: 'arrowUp', label: { en: 'Send → Manager', hi: 'भेजें → मैनेजर', kn: 'ಕಳುಹಿಸಿ → ಮ್ಯಾನೇಜರ್' } },
      ],
      dos: [
        { en: 'Audit serial numbers', hi: 'क्रम संख्या जांचें', kn: 'ಕ್ರಮ ಸಂಖ್ಯೆ ಪರಿಶೀಲಿಸಿ' },
        { en: 'Return incomplete work', hi: 'अधूरा काम लौटाएं', kn: 'ಅಪೂರ್ಣ ಕೆಲಸ ಹಿಂತಿರುಗಿಸಿ' },
      ],
      donts: [
        { en: 'Never hide errors', hi: 'त्रुटियां न छिपाएं', kn: 'ತಪ್ಪು ಮುಚ್ಚಿಡಬೇಡಿ' },
        { en: 'No command leaks', hi: 'आदेश स्रोत न बताएं', kn: 'ಮೇಲಧಿಕಾರಿ ವಿವರ ತಿಳಿಸಬೇಡಿ' },
      ],
    },

    ACCOUNTS: {
      key: 'ACCOUNTS',
      color: '#15803d',
      tint: '#f0fdf4',
      label: { en: 'Accounts', hi: 'लेखा', kn: 'ಖಾತೆ' },
      steps: [
        { icon: 'receipt', label: { en: 'DSS Stage 1', hi: 'DSS चरण 1', kn: 'DSS ಹಂತ 1' } },
        { icon: 'bankCheck', label: { en: 'Match Bank SDMS', hi: 'बैंक SDMS मिलान', kn: 'ಬ್ಯಾಂಕ್ SDMS ತಾಳೆ' } },
        { icon: 'shieldCheck', label: { en: 'Enter Ref No.', hi: 'रेफ नंबर भरें', kn: 'ರೆಫ್ ಸಂಖ್ಯೆ ಹಾಕಿ' } },
        { icon: 'arrowUp', label: { en: 'Submit → Manager', hi: 'भेजें → मैनेजर', kn: 'ಸಲ್ಲಿಸಿ → ಮ್ಯಾನೇಜರ್' } },
      ],
      dos: [
        { en: 'Verify bank credit', hi: 'बैंक क्रेडिट जांचें', kn: 'ಬ್ಯಾಂಕ್ ಜಮಾ ಪರಿಶೀಲಿಸಿ' },
        { en: 'Flag >₹1 gap', hi: '>₹1 अंतर रिपोर्ट करें', kn: '>₹1 ವ್ಯತ್ಯಾಸ ವರದಿ' },
      ],
      donts: [
        { en: 'Never approve blind', hi: 'बिना जांच स्वीकृति नहीं', kn: 'ಪರಿಶೀಲಿಸದೆ ಒಪ್ಪಬೇಡಿ' },
        { en: 'Zero cash allowed', hi: 'नकद बिक्री अमान्य', kn: 'ನಗದು ಮಾರಾಟ ನಿಷಿದ್ಧ' },
      ],
    },

    OPS_MANAGER: {
      key: 'OPS_MANAGER',
      color: '#0071e3',
      tint: '#eff6ff',
      label: { en: 'Manager', hi: 'मैनेजर', kn: 'ಮ್ಯಾನೇಜರ್' },
      steps: [
        { icon: 'clock', label: { en: '10:30 Morning Report', hi: '10:30 सुबह रिपोर्ट', kn: '10:30 ಬೆಳಗಿನ ವರದಿ' } },
        { icon: 'shieldCheck', label: { en: '4-Way & Godown', hi: '4-तरफ़ा व गोदाम', kn: '4-ವಿಧ ತಾಳೆ, ಗೋದಾಮು' } },
        { icon: 'stamp', label: { en: 'Approve Templates', hi: 'टेम्पलेट पुष्टि', kn: 'ಟೆಂಪ್ಲೇಟ್ ಒಪ್ಪಿಗೆ' } },
        { icon: 'lock', label: { en: '17:30 EOD Lock', hi: '17:30 EOD लॉक', kn: '17:30 EOD ಲಾಕ್' } },
        { icon: 'arrowUp', label: { en: 'Submit → Agency Head', hi: 'भेजें → Agency Head', kn: 'ಸಲ್ಲಿಸಿ → Agency Head' } },
      ],
      dos: [
        { en: 'Send reports on time', hi: 'समय पर रिपोर्ट भेजें', kn: 'ಸಮಯಕ್ಕೆ ವರದಿ ಕಳುಹಿಸಿ' },
        { en: 'Log >7d pending reason', hi: '>7 दिन बकाया कारण लिखें', kn: '>7 ದಿನ ಬಾಕಿ ಕಾರಣ ಬರೆಯಿರಿ' },
      ],
      donts: [
        { en: 'Never skip variance note', hi: 'अंतर नोट न छोड़ें', kn: 'ವ್ಯತ್ಯಾಸ ಟಿಪ್ಪಣಿ ಬಿಡಬೇಡಿ' },
        { en: 'Max 2 tasks / day', hi: 'रोज़ अधिकतम 2 कार्य', kn: 'ದಿನಕ್ಕೆ ಗರಿಷ್ಠ 2 ಕೆಲಸ' },
      ],
    },

    AGENCY_HEAD: {
      key: 'AGENCY_HEAD',
      color: '#0f172a',
      tint: '#f8fafc',
      label: { en: 'Agency Head', hi: 'प्रभारी अधिकारी (Agency Head)', kn: 'ಪ್ರಭಾರಿ ಅಧಿಕಾರಿ (Agency Head)' },
      steps: [
        { icon: 'bell', label: { en: 'Issue Directives', hi: 'निर्देश जारी करें', kn: 'ನಿರ್ದೇಶನ ನೀಡಿ' } },
        { icon: 'eye', label: { en: '10:30 / 17:30 Review', hi: '10:30 / 17:30 समीक्षा', kn: '10:30 / 17:30 ಪರಿಶೀಲನೆ' } },
        { icon: 'fileText', label: { en: '6 EOD Docs', hi: '6 EOD दस्तावेज़', kn: '6 EOD ದಾಖಲೆ' } },
        { icon: 'stamp', label: { en: 'Agency Head Sign-Off', hi: 'Agency Head मुहर', kn: 'Agency Head ಸಹಿ' } },
        { icon: 'shield', label: { en: 'Audit & Config', hi: 'ऑडिट व सेटिंग्स', kn: 'ಆಡಿಟ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್' } },
      ],
      dos: [
        { en: 'Countersign EOD stock', hi: 'EOD स्टॉक प्रमाणित करें', kn: 'EOD ಸ್ಟಾಕ್ ಸಹಿ ಮಾಡಿ' },
        { en: 'Audit role history', hi: 'भूमिका इतिहास जांचें', kn: 'ಪಾತ್ರ ಇತಿಹಾಸ ಪರಿಶೀಲಿಸಿ' },
      ],
      donts: [
        { en: 'Never alter locked hash', hi: 'लॉक हैश न बदलें', kn: 'ಲಾಕ್ ಹ್ಯಾಶ್ ಬದಲಿಸಬೇಡಿ' },
        { en: 'Keep Frontline isolated', hi: 'परिचालन स्टाफ सीमा रखें', kn: 'ಕಾರ್ಯಾಚರಣೆ ಸಿಬ್ಬಂದಿ ಗೌಪ್ಯತೆ ಕಾಪಾಡಿ' },
      ],
    },

    MECHANIC: {
      key: 'MECHANIC',
      color: '#dc2626',
      tint: '#fef2f2',
      label: { en: 'LPG Mechanic', hi: 'LPG मैकेनिक', kn: 'LPG ಮೆಕ್ಯಾನಿಕ್' },
      steps: [
        { icon: 'alert', label: { en: '1906 Leak Call', hi: '1906 लीक कॉल', kn: '1906 ಸೋರಿಕೆ ಕರೆ' } },
        { icon: 'wrench', label: { en: 'Soap Bubble Test', hi: 'साबुन बुलबुला जांच', kn: 'ಸಾಬೂನು ನೊರೆ ಪರೀಕ್ಷೆ' } },
        { icon: 'shieldCheck', label: { en: 'Fix Hose / Pin', hi: 'होज़ / पिन बदलें', kn: 'ಹೋಸ್ / ಪಿನ್ ಸರಿಪಡಿಸಿ' } },
        { icon: 'users', label: { en: 'Safety Clinic', hi: 'सुरक्षा क्लिनिक', kn: 'ಸುರಕ್ಷತಾ ಶಿಬಿರ' } },
      ],
      dos: [
        { en: 'Soap test leaks', hi: 'साबुन पानी से जांचें', kn: 'ಸಾಬೂನಿನಿಂದ ಪರೀಕ್ಷಿಸಿ' },
        { en: 'Stove above cylinder', hi: 'चूल्हा ऊपर रखें', kn: 'ಒಲೆ ಸಿಲಿಂಡರ್ ಮೇಲಿಡಿ' },
      ],
      donts: [
        { en: 'Never use matchstick', hi: 'माचिस बिल्कुल नहीं', kn: 'ಬೆಂಕಿಕಡ್ಡಿ ಬಳಸಬೇಡಿ' },
        { en: 'No expired hose', hi: 'पुराना होज़ न लगाएं', kn: 'ಹಳೆಯ ಹೋಸ್ ಬೇಡ' },
      ],
    },
  },

  rules: [
    {
      id: 'cashless_pos_upi',
      badge: '✗ / ✓',
      tone: 'blue',
      icon: 'qrPos',
      title: {
        en: 'Cashless POS / UPI Only',
        hi: 'केवल POS / UPI भुगतान',
        kn: 'POS / UPI ಮಾತ್ರ (ನಗದುರಹಿತ)',
      },
      detail: {
        en: '✗ No Cash  •  ✓ Official QR / POS',
        hi: '✗ नकद मना  •  ✓ अधिकृत QR / POS',
        kn: '✗ ನಗದು ಇಲ್ಲ  •  ✓ ಅಧಿಕೃತ QR / POS',
      },
    },
    {
      id: 'godown_verifies_returns',
      badge: '✓',
      tone: 'amber',
      icon: 'warehouse',
      title: {
        en: 'Godown Verifies Returns',
        hi: 'गोदाम वापसी सत्यापन',
        kn: 'ಗೋದಾಮು ವಾಪಸ್ ತಪಾಸಣೆ',
      },
      detail: {
        en: '✓ Blind physical gate-in count',
        hi: '✓ वापसी की अलग गिनती अनिवार्य',
        kn: '✓ ಗೇಟ್‌ನಲ್ಲಿ ಪ್ರತ್ಯೇಕ ಎಣಿಕೆ ಕಡ್ಡಾಯ',
      },
    },
    {
      id: 'three_wrong_logins_lock',
      badge: '!',
      tone: 'red',
      icon: 'lock',
      title: {
        en: '3 Wrong Logins Lock',
        hi: '3 गलत लॉगिन = लॉक',
        kn: '3 ತಪ್ಪು ಲಾಗಿನ್ = ಲಾಕ್',
      },
      detail: {
        en: '! Manager / Agency Head unlocks account',
        hi: '! मैनेजर / Agency Head अनलॉक करेंगे',
        kn: '! ಮ್ಯಾನೇಜರ್ / Agency Head ಅನ್‌ಲಾಕ್ ಮಾಡಬೇಕು',
      },
    },
    {
      id: 'two_roles_one_pay',
      badge: '✓',
      tone: 'navy',
      icon: 'users',
      title: {
        en: '2 Roles = 1 Pay',
        hi: '2 भूमिका = 1 वेतन',
        kn: '2 ಪಾತ್ರ = 1 ವೇತನ',
      },
      detail: {
        en: '✓ Max 2 roles, 1 salary role',
        hi: '✓ अधिकतम 2 काम, 1 वेतन श्रेणी',
        kn: '✓ ಗರಿಷ್ಠ 2 ಕೆಲಸ, 1 ವೇತನ',
      },
    },
    {
      id: 'approval_chain',
      badge: '→',
      tone: 'green',
      icon: 'arrowRight',
      title: {
        en: 'Daily Approval Chain',
        hi: 'दैनिक स्वीकृति क्रम',
        kn: 'ದೈನಂದಿನ ಒಪ್ಪಿಗೆ ಸರಣಿ',
      },
      detail: {
        en: 'Accounts → Manager → Agency Head',
        hi: 'लेखा → मैनेजर → Agency Head',
        kn: 'ಖಾತೆ → ಮ್ಯಾನೇಜರ್ → Agency Head',
      },
    },
    {
      id: 'manager_approves_templates',
      badge: '✓',
      tone: 'blue',
      icon: 'stamp',
      title: {
        en: 'Manager Approves Templates',
        hi: 'मैनेजर टेम्पलेट पुष्टि',
        kn: 'ಮ್ಯಾನೇಜರ್ ಟೆಂಪ್ಲೇಟ್ ಒಪ್ಪಿಗೆ',
      },
      detail: {
        en: '✓ Confirm Agency Head edits before use',
        hi: '✓ उपयोग से पहले बदलाव की पुष्टि',
        kn: '✓ ಬಳಕೆಗೂ ಮುನ್ನ ದೃಢೀಕರಣ',
      },
    },
  ],
};

export function normalizeHelpLang(lang) {
  return lang === 'hi' || lang === 'kn' ? lang : 'en';
}

export function resolveHelpRoleKey(roleKey) {
  const raw = String(roleKey || '').trim();
  if (VISUAL_HELP_SPEC.roles[raw]) return raw;
  if (raw === 'CO_DRIVER') return 'DRIVER';
  if (raw === 'SUPERADMIN' || raw === 'EXECUTIVE_DIRECTOR' || raw === 'BOARD_CHAIR') return 'AGENCY_HEAD';
  return 'DRIVER';
}
