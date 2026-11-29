const LOGO_URL = 'https://kinshasachristianschool.org/images/kcs.jpg'
const WATERMARK_URL = 'https://kinshasachristianschool.org/images/kcs-email-watermark.png'
const SCHOOL_URL = 'https://kinshasachristianschool.org/'
const FACEBOOK_URL = 'https://www.facebook.com/KinshasaChristianSchool'
const INSTAGRAM_URL = 'https://www.instagram.com/kinshasachristianschoolknights'
const YOUTUBE_URL = 'https://www.youtube.com/@kinshasachristianschool4789'

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character] || character))
const socialLink = (href: string, label: string, glyph: string, color: string) => `<td style="padding:4px"><a href="${href}" aria-label="${label}" style="display:inline-block;border:0;border-radius:999px;color:#ffffff;text-decoration:none;font-size:11px;font-weight:700;white-space:nowrap"><span style="display:inline-block;width:28px;height:28px;line-height:28px;text-align:center;background:${color};border-radius:999px;color:#ffffff;font-size:10px;font-weight:900">${glyph}</span><span style="display:none;padding:0;vertical-align:middle;color:#ffffff">${label}</span></a></td>`

export const kcsBrandedEmailHtml = (subject: string, text: string, suppliedHtml?: string, language: 'fr' | 'en' = 'fr') => {
  const safeSubject = escapeHtml(subject)
  const preview = escapeHtml(text.replace(/\s+/g, ' ').trim().slice(0, 145))
  const content = suppliedHtml?.trim() || text.split(/\r?\n/).map((line) => line.trim() ? `<p style="margin:0 0 16px;line-height:1.75;color:#2b4059">${escapeHtml(line)}</p>` : '<div style="height:12px;line-height:12px">&nbsp;</div>').join('')
  const copy = language === 'fr' ? { official: 'Communication officielle KCS', authentic: "Message authentique transmis par l'écosystème numérique officiel KCS.", portal: 'Ouvrir le portail officiel KCS', security: "Ce message a été envoyé par un service officiel de Kinshasa Christian School. Ne communiquez jamais votre mot de passe ou votre code d'accès par email.", address: 'Macampagne, Ngaliema · Kinshasa, RDC', rights: 'Tous droits réservés' } : { official: 'Official KCS communication', authentic: 'Authentic message sent through the official KCS digital ecosystem.', portal: 'Open the official KCS portal', security: 'This message was sent by an official Kinshasa Christian School service. Never share your password or access code by email.', address: 'Macampagne, Ngaliema · Kinshasa, DRC', rights: 'All rights reserved' }
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${safeSubject}</title><style>
@media only screen and (max-width:620px){.kcs-shell{padding:12px 6px!important}.kcs-card{border-radius:18px!important}.kcs-header{padding:22px 18px!important}.kcs-body{padding:24px 18px!important}.kcs-title{font-size:23px!important}.kcs-brand-logo,.kcs-brand-copy{display:block!important;width:100%!important;padding-left:0!important}.kcs-brand-copy{padding-top:18px!important}.kcs-email-wordmark{width:78px!important;max-width:100%!important;height:78px!important;border-radius:50%!important}.kcs-footer{padding:24px 16px!important}.kcs-button{display:block!important;text-align:center!important}}
</style></head>
<body style="margin:0;padding:0;background:#edf3f9;color:#102a4c;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${preview}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background:#edf3f9"><tr><td class="kcs-shell" align="center" style="padding:30px 12px">
<table class="kcs-card" role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:680px;background:#ffffff;border:1px solid #d8e5f2;border-radius:24px;border-collapse:separate;overflow:hidden;box-shadow:0 18px 50px rgba(7,38,75,.14)">
<tr><td style="height:7px;background:#f7c600;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td class="kcs-header" style="padding:28px 30px;background:#063765"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
<td class="kcs-brand-logo" width="90" valign="middle"><a href="${SCHOOL_URL}" style="text-decoration:none"><img src="${LOGO_URL}" class="kcs-email-wordmark" width="78" height="78" alt="Logo Kinshasa Christian School" style="display:block;width:78px;height:78px;max-width:100%;border:0;border-radius:50%;box-sizing:border-box;padding:4px;background:#ffffff;object-fit:contain"></a></td>
<td class="kcs-brand-copy" valign="middle" style="padding-left:18px"><div style="margin:0 0 6px;color:#f7c600;font-size:11px;font-weight:800;letter-spacing:1.7px;text-transform:uppercase">${copy.official}</div><h1 class="kcs-title" style="margin:0;color:#ffffff;font-size:27px;line-height:1.25;font-weight:800">${safeSubject}</h1><div style="margin-top:7px;color:#c7ddf2;font-size:13px;line-height:1.4">Letting Our Light Shine</div></td>
</tr></table></td></tr>
<tr><td class="kcs-body" background="${WATERMARK_URL}" style="padding:32px 32px 28px;background-color:#ffffff;background-image:url('${WATERMARK_URL}');background-position:center;background-repeat:no-repeat;background-size:380px auto">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr><td style="padding:0 0 22px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f4f8fc;border:1px solid #dce8f4;border-left:5px solid #f7c600;border-radius:14px"><tr><td style="padding:15px 17px"><div style="color:#063765;font-size:13px;font-weight:800">Kinshasa Christian School</div><div style="margin-top:5px;color:#5b7088;font-size:12px;line-height:1.55">${copy.authentic}</div></td></tr></table></td></tr>
<tr><td style="font-size:15px;line-height:1.75;color:#2b4059">${content}</td></tr>
<tr><td style="padding-top:26px"><a class="kcs-button" href="${SCHOOL_URL}" style="display:inline-block;padding:13px 22px;background:#f7c600;border:1px solid #e6b900;border-radius:999px;color:#082c52;text-decoration:none;font-size:14px;font-weight:800">${copy.portal}</a></td></tr>
<tr><td style="padding-top:26px"><div style="height:1px;background:#e1eaf3;font-size:0;line-height:0">&nbsp;</div></td></tr>
<tr><td style="padding-top:18px;color:#6a7d91;font-size:11px;line-height:1.6">${copy.security}</td></tr>
</table></td></tr>
<tr><td class="kcs-footer" align="center" style="padding:25px 24px;background:#082f58"><a href="${SCHOOL_URL}" style="text-decoration:none"><img src="${LOGO_URL}" width="64" height="64" alt="Logo Kinshasa Christian School" style="display:inline-block;width:64px;height:64px;max-width:100%;border:0;border-radius:50%;box-sizing:border-box;padding:4px;background:#ffffff;object-fit:contain"></a><div style="margin-top:10px;color:#ffffff;font-size:14px;font-weight:800">Kinshasa Christian School</div><div style="margin-top:5px;color:#b8d0e8;font-size:11px;line-height:1.5">Macampagne, Ngaliema · Kinshasa, RDC</div>
<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:17px auto 0"><tr>${socialLink(FACEBOOK_URL, 'Facebook', '<img src="https://img.icons8.com/color/48/facebook-new.png" width="28" height="28" alt="Facebook" style="display:block;border:0">', 'transparent')}${socialLink(INSTAGRAM_URL, 'Instagram', '<img src="https://img.icons8.com/fluency/48/instagram-new.png" width="28" height="28" alt="Instagram" style="display:block;border:0">', 'transparent')}${socialLink(YOUTUBE_URL, 'YouTube', '<img src="https://img.icons8.com/color/48/youtube-play.png" width="28" height="28" alt="YouTube" style="display:block;border:0">', 'transparent')}</tr></table>
<div style="margin-top:15px;color:#91b2d2;font-size:10px;line-height:1.5">© ${new Date().getFullYear()} Kinshasa Christian School · ${copy.rights}</div></td></tr>
</table></td></tr></table></body></html>`
}

export const KCS_EMAIL_BRAND_LINKS = { logo: LOGO_URL, watermark: WATERMARK_URL, school: SCHOOL_URL, facebook: FACEBOOK_URL, instagram: INSTAGRAM_URL, youtube: YOUTUBE_URL }
