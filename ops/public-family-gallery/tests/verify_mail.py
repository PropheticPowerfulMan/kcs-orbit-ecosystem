from pathlib import Path
from email import policy
from email.parser import BytesParser
import json,hashlib
q=Path('/opt/kcs-orbit/staging/public-family-gallery-20261204');messages=[]
for p in (q/'smtp').glob('*.eml'):
 m=BytesParser(policy=policy.default).parsebytes(p.read_bytes());subject=str(m['Subject'] or '')
 if 'family-proof-' not in subject and not subject.startswith('Candidature KCS - KCS-'):continue
 attachments=[{'name':a.get_filename(),'size':len(a.get_payload(decode=True)or b''),'sha256':hashlib.sha256(a.get_payload(decode=True)or b'').hexdigest()}for a in m.iter_attachments()]
 messages.append({'subject':subject,'replyTo':str(m['Reply-To']or''),'attachments':attachments})
assert any(len(m['attachments'])==2 for m in messages)
assert any(any(a['name']=='école.pdf'for a in m['attachments'])for m in messages)
assert any(any(a['name']=='birth.pdf'for a in m['attachments'])for m in messages)
from collections import Counter
import re
references=[]
for f in (q/'smtp').glob('*.eml'):
 m=BytesParser(policy=policy.default).parsebytes(f.read_bytes())
 if 'family-proof-' not in str(m['Subject']or''):continue
 body=m.get_body(preferencelist=('plain',))
 if body:references+=re.findall(r'Reference: (CONTACT-[A-Za-z0-9-]+)',body.get_content())
assert references and max(Counter(references).values())==1,'A retry sent duplicate school mail'
expectedPdf=hashlib.sha256(b'%PDF-1.4\n1 0 obj <</Type /Catalog>> endobj\ntrailer <</Root 1 0 R>>\n%%EOF').hexdigest()
assert all(a['sha256']==expectedPdf for m in messages for a in m['attachments'] if a['name'].endswith('.pdf'))
assert all(m['replyTo'].endswith('@example.invalid')for m in messages)
(q/'mail-attachment-proof.json').write_text(json.dumps({'status':'PASS','privateSmtpOnly':True,'messages':len(messages),'actualAttachmentsVerified':True,'accentedFilenamesVerified':True},indent=2));print('PRIVATE_SMTP_ATTACHMENT_PROOF_PASS',len(messages))
